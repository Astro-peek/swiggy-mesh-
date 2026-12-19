import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type { RedeemPreviewResponse } from '@/types/api';
import type { RewardCatalogueRow } from '@/lib/db-types';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin, rpcGetUserCoinBalance } from '@/lib/supabase';
import { getOpsConfig } from '@/lib/ops-config';
import {
  evaluateRedemptionPreview,
  getWeeklyRedemptionsUsed,
} from '@/lib/games';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

const redeemPreviewSchema = z
  .object({
    reward_code: z.string().trim().min(1).max(60),
    subtotal_inr: z.number().min(0).max(50_000),
  })
  .strict();

export async function POST(req: NextRequest) {
  try {
    const { userId } = await requireRole(req, ['student', 'ops']);
    const body = redeemPreviewSchema.parse(await req.json());
    const supabase = getSupabaseAdmin();

    const [opsConfig, rewardRes, balance, weeklyUsed] = await Promise.all([
      getOpsConfig(),
      supabase
        .from('reward_catalogue')
        .select('*')
        .eq('code', body.reward_code)
        .eq('is_active', true)
        .maybeSingle(),
      rpcGetUserCoinBalance(userId),
      getWeeklyRedemptionsUsed(userId),
    ]);

    if (rewardRes.error || !rewardRes.data) {
      throw new ApiRouteError(
        404,
        'ERR_NOT_FOUND',
        'Reward code not found or inactive.'
      );
    }

    const reward = rewardRes.data as RewardCatalogueRow;
    const preview: RedeemPreviewResponse = evaluateRedemptionPreview({
      opsConfig,
      reward,
      activeBalance: balance.active_balance,
      weeklyRedemptionsUsed: weeklyUsed,
      subtotalInr: body.subtotal_inr,
    });

    return apiSuccess(preview);
  } catch (err) {
    return handleRouteError(err);
  }
}
