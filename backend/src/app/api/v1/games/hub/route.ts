import type { NextRequest } from 'next/server';
import type {
  GamesHubResponse,
  GameType,
  UserStreaksDTO,
} from '@/types/api';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { getOpsConfig } from '@/lib/ops-config';
import { getIstToday } from '@/lib/ist';
import { GAME_MAX_COINS, getTodayGameCoinsEarned } from '@/lib/games';
import { apiSuccess, handleRouteError } from '@/lib/response';

const ALL_GAMES: GameType[] = ['food_trivia', 'this_or_that', 'memory_match'];

export async function GET(req: NextRequest) {
  try {
    const { userId } = await requireRole(req, ['student', 'ops']);
    const supabase = getSupabaseAdmin();
    const todayIst = getIstToday();

    const [opsConfig, earnedToday, sessionsRes, streaksRes, spinRes] = await Promise.all([
      getOpsConfig(),
      getTodayGameCoinsEarned(userId, todayIst),
      supabase
        .from('game_sessions')
        .select('game_type, submitted_at, is_practice')
        .eq('user_id', userId)
        .eq('play_date_ist', todayIst)
        .eq('is_practice', false),
      supabase
        .from('user_streaks')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle(),
      supabase
        .from('coin_ledger')
        .select('id')
        .eq('idempotency_key', `spin_thali:${userId}:${todayIst}`)
        .maybeSingle(),
    ]);

    const playedToday: Record<GameType, boolean> = {
      food_trivia: false,
      this_or_that: false,
      memory_match: false,
    };

    for (const row of sessionsRes.data ?? []) {
      const gt = row.game_type as GameType;
      if (row.submitted_at && gt in playedToday) {
        playedToday[gt] = true;
      }
    }

    const streaks: UserStreaksDTO = (streaksRes.data as UserStreaksDTO | null) ?? {
      user_id: userId,
      current_activity_streak: 0,
      longest_activity_streak: 0,
      last_active_ist_date: null,
      freezes_available: 1,
      current_order_streak: 0,
      last_order_ist_date: null,
      updated_at: new Date().toISOString(),
    };

    const payload: GamesHubResponse = {
      ist_date: todayIst,
      earned_today: earnedToday,
      daily_cap: opsConfig.daily_game_coin_cap,
      played_today: playedToday,
      games: ALL_GAMES.map((gameType) => ({
        game_type: gameType,
        played_today: playedToday[gameType],
        max_coins: GAME_MAX_COINS[gameType],
      })),
      streaks,
      kill_switches: {
        earning_enabled: opsConfig.earning_enabled,
        redemption_enabled: opsConfig.redemption_enabled,
        offers_enabled: opsConfig.offers_enabled,
      },
      spin_played_today: Boolean(spinRes.data),
      spin_max_coins: 5,
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
