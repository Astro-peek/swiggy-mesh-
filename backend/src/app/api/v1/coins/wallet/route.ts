import type { NextRequest } from 'next/server';
import type {
  CoinLedgerEntryDTO,
  CoinsWalletResponse,
  RewardCatalogueItemDTO,
} from '@/types/api';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin, rpcGetUserCoinBalance } from '@/lib/supabase';
import {
  getWeeklyRedemptionsUsed,
  MAX_WEEKLY_REDEMPTIONS,
} from '@/lib/games';
import { apiSuccess, handleRouteError } from '@/lib/response';

export async function GET(req: NextRequest) {
  try {
    const { userId } = await requireRole(req, ['student', 'ops']);
    const supabase = getSupabaseAdmin();

    const [balance, weeklyUsed, catalogueRes, ledgerRes] = await Promise.all([
      rpcGetUserCoinBalance(userId),
      getWeeklyRedemptionsUsed(userId),
      supabase
        .from('reward_catalogue')
        .select('*')
        .eq('is_active', true)
        .order('coin_cost', { ascending: true }),
      supabase
        .from('coin_ledger')
        .select(
          'id, delta, entry_type, ref_type, ref_id, expires_at, metadata, created_at'
        )
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(50),
    ]);

    const payload: CoinsWalletResponse = {
      active_balance: balance.active_balance,
      expiring_in_7d: balance.expiring_in_7d,
      weekly_redemptions_used: weeklyUsed,
      max_weekly_redemptions: MAX_WEEKLY_REDEMPTIONS,
      catalogue: (catalogueRes.data as RewardCatalogueItemDTO[] | null) ?? [],
      ledger_history: (ledgerRes.data as CoinLedgerEntryDTO[] | null) ?? [],
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
