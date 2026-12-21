import type { NextRequest } from 'next/server';
import type {
  GetMeResponse,
  TasteProfileDTO,
  UserStreaksDTO,
  UserSubscriptionDTO,
} from '@/types/api';
import { requireRole, toPublicProfileDto } from '@/lib/auth';
import { getSupabaseAdmin, rpcGetUserCoinBalance } from '@/lib/supabase';
import { apiSuccess, handleRouteError } from '@/lib/response';

export async function GET(req: NextRequest) {
  try {
    const { userId, profile } = await requireRole(req, [
      'student',
      'partner',
      'ops',
    ]);
    const supabase = getSupabaseAdmin();

    const [tasteRes, coinBalance, streaksRes, subRes] = await Promise.all([
      supabase
        .from('user_taste_profiles')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle(),
      rpcGetUserCoinBalance(userId),
      supabase
        .from('user_streaks')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle(),
      supabase
        .from('user_subscriptions')
        .select('*')
        .eq('user_id', userId)
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const payload: GetMeResponse = {
      profile: toPublicProfileDto(profile),
      taste_profile: (tasteRes.data as TasteProfileDTO | null) ?? null,
      coin_balance: coinBalance,
      streaks: (streaksRes.data as UserStreaksDTO | null) ?? null,
      active_subscription: (subRes.data as UserSubscriptionDTO | null) ?? null,
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
