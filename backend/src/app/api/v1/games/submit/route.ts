import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type { SubmitGameResponse, TasteSuggestionDTO } from '@/types/api';
import type { Json } from '@/types/database';
import type { GameQuestionBankRow, GameSessionRow } from '@/lib/db-types';
import { requireRole } from '@/lib/auth';
import { enforceRateLimit } from '@/lib/rate-limit';
import {
  getSupabaseAdmin,
  rpcGetUserCoinBalance,
  rpcPostCoinLedgerEntry,
} from '@/lib/supabase';
import { getOpsConfig } from '@/lib/ops-config';
import { getIstToday } from '@/lib/ist';
import {
  GAME_MIN_ELAPSED_MS,
  getTodayGameCoinsEarned,
  gradeGameSubmission,
  updateUserStreaks,
} from '@/lib/games';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

const submitGameSchema = z
  .object({
    session_id: z.string().uuid(),
    answers: z.unknown(),
    client_elapsed_ms: z.number().min(0).max(3_600_000),
  })
  .strict();

export async function POST(req: NextRequest) {
  try {
    const { userId, profile } = await requireRole(req, ['student', 'ops']);

    // Spec rate limit: /games/submit (20/min)
    enforceRateLimit({
      key: `games:submit:${userId}`,
      limit: 20,
      windowMs: 60_000,
    });

    const body = submitGameSchema.parse(await req.json());
    const supabase = getSupabaseAdmin();

    const { data: sessionData, error: sessionErr } = await supabase
      .from('game_sessions')
      .select('*')
      .eq('id', body.session_id)
      .maybeSingle();

    if (sessionErr || !sessionData) {
      throw new ApiRouteError(404, 'ERR_NOT_FOUND', 'Game session not found.');
    }

    const session = sessionData as GameSessionRow;
    if (session.user_id !== userId) {
      throw new ApiRouteError(
        403,
        'ERR_FORBIDDEN',
        'You do not own this game session.'
      );
    }

    if (session.submitted_at !== null) {
      throw new ApiRouteError(
        409,
        'ERR_IDEMPOTENCY_CONFLICT',
        'This game session has already been submitted.'
      );
    }

    // 1. Server-side anti-cheat plausibility check (>=2500ms Trivia/ToT, >=4000ms Memory Match)
    const now = new Date();
    const serverElapsedMs = now.getTime() - new Date(session.started_at).getTime();
    const minElapsedMs = GAME_MIN_ELAPSED_MS[session.game_type];

    if (serverElapsedMs < minElapsedMs || body.client_elapsed_ms < minElapsedMs) {
      throw new ApiRouteError(
        400,
        'ERR_VALIDATION',
        `Submission completed faster than allowed minimum (${minElapsedMs}ms).`
      );
    }

    const opsConfig = await getOpsConfig();

    // 2. Kill-switch guard: turning off earning_enabled in Ops strictly blocks game coin awards
    if (!session.is_practice && !opsConfig.earning_enabled) {
      throw new ApiRouteError(
        403,
        'ERR_KILL_SWITCH_ACTIVE',
        'Coin earning is temporarily paused by Campus Ops.'
      );
    }

    // 3. Load canonical questions from game_questions_bank and grade 100% server-side
    const { data: bankRows, error: bankErr } = await supabase
      .from('game_questions_bank')
      .select('*')
      .in('id', session.question_ids);

    if (bankErr || !bankRows) {
      throw new ApiRouteError(
        500,
        'ERR_VALIDATION',
        'Failed to load game questions for grading.'
      );
    }

    const rowMap = new Map(
      (bankRows as GameQuestionBankRow[]).map((r) => [r.id, r])
    );
    const orderedQuestions = session.question_ids
      .map((id) => rowMap.get(id))
      .filter((r): r is GameQuestionBankRow => Boolean(r));

    const graded = gradeGameSubmission({
      gameType: session.game_type,
      questions: orderedQuestions,
      answers: body.answers,
    });

    // 4. Enforce practice-mode zero-coins & 10-coin IST daily cap across all games
    const todayIst = getIstToday();
    const earnedToday = await getTodayGameCoinsEarned(userId, todayIst);
    const remainingCap = Math.max(0, opsConfig.daily_game_coin_cap - earnedToday);

    const coinsAwarded = session.is_practice
      ? 0
      : Math.min(graded.rawCoins, remainingCap);
    const capReached =
      !session.is_practice && earnedToday + coinsAwarded >= opsConfig.daily_game_coin_cap;

    // 5. Post atomic coin ledger entry if coins_awarded > 0
    let newBalance: number;
    if (coinsAwarded > 0) {
      const ledgerRes = await rpcPostCoinLedgerEntry({
        userId,
        delta: coinsAwarded,
        entryType: 'game_earn',
        refType: 'game_session',
        refId: session.id,
        idempotencyKey: `game:${session.id}`,
        metadata: {
          game_type: session.game_type,
          score: graded.score,
          max_score: graded.maxScore,
          play_date_ist: todayIst,
        },
      });
      newBalance = ledgerRes.new_balance;
    } else {
      const bal = await rpcGetUserCoinBalance(userId);
      newBalance = bal.active_balance;
    }

    // 6. Update IST activity streak (auto-applying freeze if 1 day missed)
    const streak = await updateUserStreaks(userId, { recordActivity: true });

    // 7. DPDP 18+ gate: ONLY generate taste suggestion if profile.is_adult_verified === true
    const allowedTag =
      profile.is_adult_verified && graded.tasteSuggestionTag
        ? graded.tasteSuggestionTag
        : null;

    await supabase
      .from('game_sessions')
      .update({
        submitted_at: now.toISOString(),
        answers_json: (body.answers ?? null) as Json,
        score: graded.score,
        coins_awarded: coinsAwarded,
        taste_suggestion_tag: allowedTag,
      })
      .eq('id', session.id);

    let tasteSuggestion: TasteSuggestionDTO | undefined;
    if (allowedTag) {
      const prettyTag =
        allowedTag.charAt(0).toUpperCase() + allowedTag.slice(1).replace(/_/g, ' ');
      tasteSuggestion = {
        session_id: session.id,
        tag: allowedTag,
        prompt: `Looks like you love ${prettyTag} — add to your Taste Profile?`,
      };
    }

    const payload: SubmitGameResponse = {
      session_id: session.id,
      score: graded.score,
      max_score: graded.maxScore,
      coins_awarded: coinsAwarded,
      is_practice: session.is_practice,
      cap_reached: capReached,
      new_balance: newBalance,
      streak,
      ...(tasteSuggestion ? { taste_suggestion: tasteSuggestion } : {}),
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
