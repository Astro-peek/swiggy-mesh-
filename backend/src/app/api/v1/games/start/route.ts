import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type { GameType, StartGameResponse } from '@/types/api';
import type { GameQuestionBankRow, GameSessionRow } from '@/lib/db-types';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { getOpsConfig } from '@/lib/ops-config';
import { getIstToday } from '@/lib/ist';
import {
  getTodayGameCoinsEarned,
  sanitizeGameQuestions,
} from '@/lib/games';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

const startGameSchema = z
  .object({
    game_type: z.enum(['food_trivia', 'this_or_that', 'memory_match']),
  })
  .strict();

const QUESTION_COUNT_BY_GAME: Record<GameType, number> = {
  food_trivia: 5,
  this_or_that: 10,
  memory_match: 1,
};

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export async function POST(req: NextRequest) {
  try {
    const { userId } = await requireRole(req, ['student', 'ops']);
    const body = startGameSchema.parse(await req.json());
    const supabase = getSupabaseAdmin();
    const todayIst = getIstToday();

    const [opsConfig, earnedToday, existingRes, bankRes] = await Promise.all([
      getOpsConfig(),
      getTodayGameCoinsEarned(userId, todayIst),
      supabase
        .from('game_sessions')
        .select('*')
        .eq('user_id', userId)
        .eq('game_type', body.game_type)
        .eq('play_date_ist', todayIst)
        .eq('is_practice', false)
        .maybeSingle(),
      supabase
        .from('game_questions_bank')
        .select('*')
        .eq('game_type', body.game_type)
        .eq('is_active', true),
    ]);

    const bankRows = (bankRes.data as GameQuestionBankRow[] | null) ?? [];
    if (bankRows.length === 0) {
      throw new ApiRouteError(
        404,
        'ERR_NOT_FOUND',
        `No active questions configured for ${body.game_type}.`
      );
    }

    const existingRewardSession = existingRes.data as GameSessionRow | null;

    // If an unsubmitted reward session exists today AND earning is still enabled & under cap, resume it cleanly
    if (
      existingRewardSession &&
      !existingRewardSession.submitted_at &&
      opsConfig.earning_enabled &&
      earnedToday < opsConfig.daily_game_coin_cap
    ) {
      const rowMap = new Map(bankRows.map((r) => [r.id, r]));
      const orderedQuestions = existingRewardSession.question_ids
        .map((id) => rowMap.get(id))
        .filter((r): r is GameQuestionBankRow => Boolean(r));

      const resumePayload: StartGameResponse = {
        session_id: existingRewardSession.id,
        game_type: body.game_type,
        is_practice: false,
        earning_enabled: opsConfig.earning_enabled,
        questions_sanitized: sanitizeGameQuestions(
          body.game_type,
          orderedQuestions
        ),
      };
      return apiSuccess(resumePayload);
    }

    // Practice mode if kill switch is off, already played today, or daily cap reached
    const isPractice =
      !opsConfig.earning_enabled ||
      Boolean(existingRewardSession) ||
      earnedToday >= opsConfig.daily_game_coin_cap;

    const countNeeded = QUESTION_COUNT_BY_GAME[body.game_type];
    const selectedQuestions = shuffleArray(bankRows).slice(0, countNeeded);
    const questionIds = selectedQuestions.map((q) => q.id);

    const { data: sessionData, error: sessionErr } = await supabase
      .from('game_sessions')
      .insert({
        user_id: userId,
        game_type: body.game_type,
        play_date_ist: todayIst,
        is_practice: isPractice,
        question_ids: questionIds,
        started_at: new Date().toISOString(),
      })
      .select('id, is_practice')
      .single();

    if (sessionErr || !sessionData) {
      throw new ApiRouteError(
        500,
        'ERR_VALIDATION',
        sessionErr?.message ?? 'Failed to start game session.'
      );
    }

    const payload: StartGameResponse = {
      session_id: sessionData.id as string,
      game_type: body.game_type,
      is_practice: Boolean(sessionData.is_practice),
      earning_enabled: opsConfig.earning_enabled,
      questions_sanitized: sanitizeGameQuestions(
        body.game_type,
        selectedQuestions
      ),
    };

    return apiSuccess(payload, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
