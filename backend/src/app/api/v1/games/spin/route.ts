import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';
import type { SpinThaliResponse } from '@/types/api';
import type { UserStreakRow } from '@/lib/db-types';
import { requireRole } from '@/lib/auth';
import { getOpsConfig } from '@/lib/ops-config';
import { getIstToday } from '@/lib/ist';
import { getTodayGameCoinsEarned } from '@/lib/games';
import {
  getSupabaseAdmin,
  rpcGetUserCoinBalance,
  rpcPostCoinLedgerEntry,
} from '@/lib/supabase';
import { apiSuccess, handleRouteError } from '@/lib/response';

const SPIN_SEGMENTS = [
  { label: 'Dal Makhani +2', coins: 2 },
  { label: 'Masala Chai +1', coins: 1 },
  { label: 'Paneer Jackpot +5', coins: 5 },
  { label: 'Biryani Boost +3', coins: 3 },
  { label: 'Samosa Treat +2', coins: 2 },
  { label: 'Royal Thali +4', coins: 4 },
] as const;

export async function POST(req: NextRequest) {
  try {
    const { userId } = await requireRole(req, ['student', 'ops']);
    const supabase = getSupabaseAdmin();
    const todayIst = getIstToday();
    const idempotencyKey = `spin_thali:${userId}:${todayIst}`;

    const [opsConfig, earnedToday, existingSpinRes, streakRes, balanceBefore] =
      await Promise.all([
        getOpsConfig(),
        getTodayGameCoinsEarned(userId, todayIst),
        supabase
          .from('coin_ledger')
          .select('id, delta')
          .eq('idempotency_key', idempotencyKey)
          .maybeSingle(),
        supabase
          .from('user_streaks')
          .select('current_activity_streak')
          .eq('user_id', userId)
          .maybeSingle(),
        rpcGetUserCoinBalance(userId),
      ]);

    const segmentIndex = crypto.randomInt(0, SPIN_SEGMENTS.length);
    const segment = SPIN_SEGMENTS[segmentIndex];
    const streakCount =
      (streakRes.data as Pick<UserStreakRow, 'current_activity_streak'> | null)
        ?.current_activity_streak ?? 0;
    const streakMultiplier = streakCount >= 7 ? 1.5 : 1;

    const alreadySpunToday = Boolean(existingSpinRes.data);
    const earningAllowed = opsConfig.earning_enabled && !alreadySpunToday;
    const remainingCap = Math.max(0, opsConfig.daily_game_coin_cap - earnedToday);
    const capReached = remainingCap <= 0;

    let coinsAwarded = 0;
    let newBalance = balanceBefore.active_balance;
    let isPractice = !earningAllowed || capReached;

    if (!isPractice) {
      const targetCoins = Math.min(
        remainingCap,
        Math.round(segment.coins * streakMultiplier)
      );
      if (targetCoins > 0) {
        const expiresAt = new Date(
          Date.now() + 60 * 24 * 60 * 60 * 1000
        ).toISOString();
        const ledger = await rpcPostCoinLedgerEntry({
          userId,
          delta: targetCoins,
          entryType: 'game_earn',
          idempotencyKey,
          refType: 'spin_thali',
          refId: todayIst,
          expiresAt,
          metadata: {
            segment_index: segmentIndex,
            segment_label: segment.label,
            streak_multiplier: streakMultiplier,
          },
        });
        coinsAwarded = ledger.was_duplicate ? 0 : targetCoins;
        newBalance = ledger.new_balance;
        if (ledger.was_duplicate) {
          isPractice = true;
        }
      }
    }

    const payload: SpinThaliResponse = {
      segment_index: segmentIndex,
      segment_label: segment.label,
      coins_awarded: coinsAwarded,
      is_practice: isPractice,
      already_spun_today: alreadySpunToday,
      cap_reached: capReached,
      new_balance: newBalance,
      streak_multiplier: streakMultiplier,
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
