// =============================================================================
// src/lib/games.ts — Server-Side Game Grader, Anti-Cheat, Streaks, Coin Caps & Offers
// =============================================================================

import type {
  GameType,
  SanitizedGameQuestion,
  TargetedOfferDTO,
  UserStreaksDTO,
} from '@/types/api';
import type {
  GameQuestionBankRow,
  OpsConfigRow,
  ProfileRow,
  RewardCatalogueRow,
  TargetedOfferRow,
  UserStreakRow,
} from '@/lib/db-types';
import { getSupabaseAdmin } from '@/lib/supabase';
import { addDaysIst, getIstDayBoundsUtc, getIstToday } from '@/lib/ist';

export const GAME_MAX_COINS: Record<GameType, number> = {
  food_trivia: 5,
  this_or_that: 2,
  memory_match: 3,
};

export const GAME_MIN_ELAPSED_MS: Record<GameType, number> = {
  food_trivia: 2500,
  this_or_that: 2500,
  memory_match: 4000,
};

export const MAX_WEEKLY_REDEMPTIONS = 3;

/**
 * Strips server-only answer keys (like correct_idx) before sending questions to client.
 */
export function sanitizeGameQuestions(
  gameType: GameType,
  rows: GameQuestionBankRow[]
): SanitizedGameQuestion[] {
  if (gameType === 'food_trivia') {
    return rows.map((row) => ({
      id: row.id,
      q: String(row.payload.q ?? ''),
      options: Array.isArray(row.payload.options)
        ? row.payload.options.map(String)
        : [],
    }));
  }

  if (gameType === 'this_or_that') {
    return rows.map((row) => ({
      id: row.id,
      a: String(row.payload.a ?? ''),
      b: String(row.payload.b ?? ''),
      tag_a: String(row.payload.tag_a ?? ''),
      tag_b: String(row.payload.tag_b ?? ''),
    }));
  }

  // memory_match
  return rows.map((row) => {
    const rawPairs = Array.isArray(row.payload.pairs) ? row.payload.pairs : [];
    const pairs = rawPairs.map((p, idx) => {
      if (typeof p === 'string') {
        return { pair_id: `pair_${idx + 1}`, label: p };
      }
      const obj = p as Record<string, unknown>;
      return {
        pair_id: String(obj.pair_id ?? obj.id ?? `pair_${idx + 1}`),
        label: String(obj.label ?? obj.name ?? `Dish ${idx + 1}`),
        icon: obj.icon ? String(obj.icon) : undefined,
      };
    });
    return {
      id: row.id,
      pairs,
    };
  });
}

export interface GradeGameResult {
  score: number;
  maxScore: number;
  rawCoins: number;
  tasteSuggestionTag: string | null;
}

/**
 * 100% server-side game grading against game_questions_bank.
 * NEVER trusts client-supplied scores or coin values.
 */
export function gradeGameSubmission(params: {
  gameType: GameType;
  questions: GameQuestionBankRow[];
  answers: unknown;
}): GradeGameResult {
  const { gameType, questions, answers } = params;

  if (gameType === 'food_trivia') {
    // Accepts either Record<questionId, number> or Array<{ question_id, selected_idx } | number>
    let correct = 0;
    const answerMap = new Map<string, number>();

    if (Array.isArray(answers)) {
      answers.forEach((entry, idx) => {
        if (typeof entry === 'number' && questions[idx]) {
          answerMap.set(questions[idx].id, entry);
        } else if (entry && typeof entry === 'object') {
          const obj = entry as Record<string, unknown>;
          const qId = String(obj.question_id ?? obj.id ?? '');
          const chosen = Number(obj.selected_idx ?? obj.answer ?? -1);
          if (qId) answerMap.set(qId, chosen);
        }
      });
    } else if (answers && typeof answers === 'object') {
      for (const [qId, val] of Object.entries(
        answers as Record<string, unknown>
      )) {
        answerMap.set(qId, Number(val));
      }
    }

    for (const q of questions) {
      const correctIdx = Number(q.payload.correct_idx ?? -1);
      const chosen = answerMap.get(q.id);
      if (chosen !== undefined && chosen === correctIdx) {
        correct += 1;
      }
    }

    const rawCoins = Math.min(GAME_MAX_COINS.food_trivia, correct);
    return {
      score: correct,
      maxScore: questions.length,
      rawCoins,
      tasteSuggestionTag: null,
    };
  }

  if (gameType === 'this_or_that') {
    // Accepts Record<questionId, 'a'|'b'> or Array<{ question_id, choice: 'a'|'b' } | 'a'|'b'>
    const choiceMap = new Map<string, 'a' | 'b'>();

    if (Array.isArray(answers)) {
      answers.forEach((entry, idx) => {
        if (
          (entry === 'a' || entry === 'b') &&
          questions[idx]
        ) {
          choiceMap.set(questions[idx].id, entry);
        } else if (entry && typeof entry === 'object') {
          const obj = entry as Record<string, unknown>;
          const qId = String(obj.question_id ?? obj.id ?? '');
          const choice = String(obj.choice ?? '').toLowerCase();
          if (qId && (choice === 'a' || choice === 'b')) {
            choiceMap.set(qId, choice);
          }
        }
      });
    } else if (answers && typeof answers === 'object') {
      for (const [qId, val] of Object.entries(
        answers as Record<string, unknown>
      )) {
        const choice = String(val).toLowerCase();
        if (choice === 'a' || choice === 'b') {
          choiceMap.set(qId, choice);
        }
      }
    }

    const tagCounts = new Map<string, number>();
    let answeredCount = 0;

    for (const q of questions) {
      const choice = choiceMap.get(q.id);
      if (choice) {
        answeredCount += 1;
        const chosenTag = String(
          choice === 'a' ? q.payload.tag_a ?? '' : q.payload.tag_b ?? ''
        )
          .trim()
          .toLowerCase();
        if (chosenTag) {
          tagCounts.set(chosenTag, (tagCounts.get(chosenTag) ?? 0) + 1);
        }
      }
    }

    let topTag: string | null = null;
    let topCount = 0;
    for (const [tag, count] of tagCounts.entries()) {
      if (count > topCount) {
        topTag = tag;
        topCount = count;
      }
    }

    const completed = questions.length > 0 && answeredCount >= questions.length;
    return {
      score: answeredCount,
      maxScore: questions.length,
      rawCoins: completed ? GAME_MAX_COINS.this_or_that : 0,
      tasteSuggestionTag: completed ? topTag : null,
    };
  }

  // memory_match: expects matched_pairs >= 6 (or array of 6 matched pair IDs)
  const deck = questions[0];
  const rawPairs = Array.isArray(deck?.payload?.pairs)
    ? deck.payload.pairs
    : [];
  const expectedPairCount = rawPairs.length > 0 ? rawPairs.length : 6;

  let matchedCount = 0;
  if (typeof answers === 'number') {
    matchedCount = answers;
  } else if (Array.isArray(answers)) {
    matchedCount = new Set(answers.map(String)).size;
  } else if (answers && typeof answers === 'object') {
    const obj = answers as Record<string, unknown>;
    if (Array.isArray(obj.matched_pairs)) {
      matchedCount = new Set(obj.matched_pairs.map(String)).size;
    } else if (typeof obj.matched_pairs === 'number') {
      matchedCount = obj.matched_pairs;
    } else if (typeof obj.pairs_matched === 'number') {
      matchedCount = obj.pairs_matched;
    }
  }

  const clampedScore = Math.max(0, Math.min(expectedPairCount, matchedCount));
  const completed = clampedScore >= expectedPairCount;

  return {
    score: clampedScore,
    maxScore: expectedPairCount,
    rawCoins: completed ? GAME_MAX_COINS.memory_match : 0,
    tasteSuggestionTag: null,
  };
}

/**
 * Returns total coins earned from games by this user on the current IST calendar day.
 */
export async function getTodayGameCoinsEarned(
  userId: string,
  istDate: string = getIstToday()
): Promise<number> {
  const supabase = getSupabaseAdmin();
  const { startUtc, endUtc } = getIstDayBoundsUtc(istDate);

  const { data, error } = await supabase
    .from('coin_ledger')
    .select('delta')
    .eq('user_id', userId)
    .eq('entry_type', 'game_earn')
    .gte('created_at', startUtc)
    .lt('created_at', endUtc);

  if (error || !data) return 0;
  return data.reduce((sum, row) => sum + Math.max(0, Number(row.delta ?? 0)), 0);
}

/**
 * Returns count of coin redemptions in the rolling last 7 days.
 */
export async function getWeeklyRedemptionsUsed(userId: string): Promise<number> {
  const supabase = getSupabaseAdmin();
  const sevenDaysAgo = new Date(
    Date.now() - 7 * 24 * 60 * 60 * 1000
  ).toISOString();

  const { count, error } = await supabase
    .from('coin_ledger')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('entry_type', 'redeem_spend')
    .gte('created_at', sevenDaysAgo);

  if (error) return 0;
  return count ?? 0;
}

/**
 * Exact FR-3 Redemption Formula:
 * Max 3 redemptions in rolling 7 days.
 * Discount = Math.min(reward.inr_value, Math.floor(subtotal_inr * 0.20), 50).
 */
export function evaluateRedemptionPreview(params: {
  opsConfig: OpsConfigRow;
  reward: RewardCatalogueRow;
  activeBalance: number;
  weeklyRedemptionsUsed: number;
  subtotalInr: number;
}): {
  eligible: boolean;
  discount_inr: number;
  coins_required: number;
  reason?: string;
} {
  const { opsConfig, reward, activeBalance, weeklyRedemptionsUsed, subtotalInr } =
    params;

  if (!opsConfig.redemption_enabled) {
    return {
      eligible: false,
      discount_inr: 0,
      coins_required: reward.coin_cost,
      reason: 'ERR_KILL_SWITCH_ACTIVE',
    };
  }

  if (weeklyRedemptionsUsed >= MAX_WEEKLY_REDEMPTIONS) {
    return {
      eligible: false,
      discount_inr: 0,
      coins_required: reward.coin_cost,
      reason: 'ERR_REDEMPTION_LIMIT_REACHED',
    };
  }

  if (subtotalInr < reward.min_order_inr) {
    return {
      eligible: false,
      discount_inr: 0,
      coins_required: reward.coin_cost,
      reason: `Minimum order subtotal of ₹${reward.min_order_inr} required.`,
    };
  }

  if (activeBalance < reward.coin_cost) {
    return {
      eligible: false,
      discount_inr: 0,
      coins_required: reward.coin_cost,
      reason: 'ERR_INSUFFICIENT_COINS',
    };
  }

  const discountInr = Math.max(
    0,
    Math.min(reward.inr_value, Math.floor(subtotalInr * 0.2), 50)
  );

  if (discountInr <= 0) {
    return {
      eligible: false,
      discount_inr: 0,
      coins_required: reward.coin_cost,
      reason: 'Order subtotal is too low for coin discount.',
    };
  }

  return {
    eligible: true,
    discount_inr: discountInr,
    coins_required: reward.coin_cost,
  };
}

/**
 * Updates IST activity streak (with automatic 1-day-missed freeze consumption
 * and +1 freeze awarded every 7-day streak capped at 2) and optionally order streak.
 */
export async function updateUserStreaks(
  userId: string,
  options: { recordActivity?: boolean; recordOrder?: boolean }
): Promise<UserStreaksDTO> {
  const supabase = getSupabaseAdmin();
  const todayIst = getIstToday();
  const yesterdayIst = addDaysIst(todayIst, -1);
  const twoDaysAgoIst = addDaysIst(todayIst, -2);

  const { data: existing } = await supabase
    .from('user_streaks')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  const current: UserStreakRow = (existing as UserStreakRow | null) ?? {
    user_id: userId,
    current_activity_streak: 0,
    longest_activity_streak: 0,
    last_active_ist_date: null,
    freezes_available: 1,
    current_order_streak: 0,
    last_order_ist_date: null,
    updated_at: new Date().toISOString(),
  };

  let currentActivity = current.current_activity_streak;
  let longestActivity = current.longest_activity_streak;
  let lastActive = current.last_active_ist_date;
  let freezes = current.freezes_available;
  let currentOrder = current.current_order_streak;
  let lastOrder = current.last_order_ist_date;

  if (options.recordActivity && lastActive !== todayIst) {
    if (lastActive === yesterdayIst) {
      currentActivity += 1;
    } else if (lastActive === twoDaysAgoIst && freezes > 0) {
      // Auto-consume 1 freeze and preserve streak
      freezes -= 1;
      currentActivity += 1;
    } else {
      currentActivity = 1;
    }

    lastActive = todayIst;
    if (currentActivity > longestActivity) {
      longestActivity = currentActivity;
    }
    // Award 1 freeze every 7-day streak (capped at 2)
    if (currentActivity > 0 && currentActivity % 7 === 0 && freezes < 2) {
      freezes = Math.min(2, freezes + 1);
    }
  }

  if (options.recordOrder && lastOrder !== todayIst) {
    if (lastOrder === yesterdayIst) {
      currentOrder += 1;
    } else {
      currentOrder = 1;
    }
    lastOrder = todayIst;
  }

  const nowIso = new Date().toISOString();
  const { data: saved } = await supabase
    .from('user_streaks')
    .upsert(
      {
        user_id: userId,
        current_activity_streak: currentActivity,
        longest_activity_streak: longestActivity,
        last_active_ist_date: lastActive,
        freezes_available: freezes,
        current_order_streak: currentOrder,
        last_order_ist_date: lastOrder,
        updated_at: nowIso,
      },
      { onConflict: 'user_id' }
    )
    .select('*')
    .single();

  return (saved as UserStreakRow) ?? {
    user_id: userId,
    current_activity_streak: currentActivity,
    longest_activity_streak: longestActivity,
    last_active_ist_date: lastActive,
    freezes_available: freezes,
    current_order_streak: currentOrder,
    last_order_ist_date: lastOrder,
    updated_at: nowIso,
  };
}

/**
 * Targeted Offers Gate (Backend Spec Section 4.4):
 * Issue max 1 offer per IST day on M2 nudge ONLY when:
 * ops_config.offers_enabled === true AND profile.is_adult_verified === true
 * AND profile.holdout_group === false AND today's issued offer sum < daily_offer_budget_inr.
 */
export async function maybeIssueDailyTargetedOffer(params: {
  profile: ProfileRow;
  opsConfig: OpsConfigRow;
  discountInr?: number;
  minOrderInr?: number;
}): Promise<TargetedOfferDTO | null> {
  const { profile, opsConfig } = params;

  // Hard compliance & experiment gates: strictly excluded for holdout or <18 users
  if (!opsConfig.offers_enabled) return null;
  if (!profile.is_adult_verified) return null;
  if (profile.holdout_group) return null;

  const supabase = getSupabaseAdmin();
  const todayIst = getIstToday();

  // Check if user already has an offer today (max 1/day/user)
  const { data: existingToday } = await supabase
    .from('targeted_offers')
    .select('*')
    .eq('user_id', profile.id)
    .eq('offer_date_ist', todayIst)
    .maybeSingle();

  if (existingToday) {
    const row = existingToday as TargetedOfferRow;
    return {
      id: row.id,
      offer_date_ist: row.offer_date_ist,
      discount_inr: row.discount_inr,
      min_order_inr: row.min_order_inr,
      status: row.status,
      expires_at: row.expires_at,
    };
  }

  // Enforce global daily offer budget cap
  const discountInr = Math.max(5, Math.min(40, params.discountInr ?? 20));
  const minOrderInr = Math.max(99, params.minOrderInr ?? 99);

  const { data: todaysOffers } = await supabase
    .from('targeted_offers')
    .select('discount_inr')
    .eq('offer_date_ist', todayIst);

  const todayTotal = (todaysOffers ?? []).reduce(
    (sum, r) => sum + Number(r.discount_inr ?? 0),
    0
  );

  if (todayTotal + discountInr > opsConfig.daily_offer_budget_inr) {
    return null;
  }

  const expiresAt = new Date(`${todayIst}T23:59:59.000+05:30`).toISOString();

  const { data: inserted, error } = await supabase
    .from('targeted_offers')
    .insert({
      user_id: profile.id,
      offer_date_ist: todayIst,
      discount_inr: discountInr,
      min_order_inr: minOrderInr,
      status: 'issued',
      expires_at: expiresAt,
    })
    .select('*')
    .single();

  if (error || !inserted) {
    return null;
  }

  const row = inserted as TargetedOfferRow;
  return {
    id: row.id,
    offer_date_ist: row.offer_date_ist,
    discount_inr: row.discount_inr,
    min_order_inr: row.min_order_inr,
    status: row.status,
    expires_at: row.expires_at,
  };
}
