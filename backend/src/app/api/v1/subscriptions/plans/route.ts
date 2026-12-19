import type { NextRequest } from 'next/server';
import type {
  DropPointDTO,
  PartnerKitchenDTO,
  SubscriptionPlanDTO,
  SubscriptionPlansResponse,
} from '@/types/api';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { apiSuccess, handleRouteError } from '@/lib/response';

export async function GET(req: NextRequest) {
  try {
    const { userId, profile } = await requireRole(req, ['student', 'ops']);
    const supabase = getSupabaseAdmin();
    const sevenDaysAgoIso = new Date(
      Date.now() - 7 * 24 * 60 * 60 * 1000
    ).toISOString();

    let dropPointsQuery = supabase
      .from('drop_points')
      .select('id, campus_id, name, landmark, is_active')
      .eq('is_active', true)
      .order('name', { ascending: true });

    let kitchensQuery = supabase
      .from('partner_kitchens')
      .select('id, campus_id, owner_user_id, name, kitchen_cutoff_hour_ist, is_active')
      .eq('is_active', true)
      .order('name', { ascending: true });

    if (profile.campus_id) {
      dropPointsQuery = dropPointsQuery.eq('campus_id', profile.campus_id);
      kitchensQuery = kitchensQuery.eq('campus_id', profile.campus_id);
    }

    const [plansRes, dropPointsRes, kitchensRes, recentOrdersRes] =
      await Promise.all([
        supabase
          .from('subscription_plans')
          .select('*')
          .eq('is_active', true)
          .order('price_inr', { ascending: true }),
        dropPointsQuery,
        kitchensQuery,
        supabase
          .from('orders')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', userId)
          .neq('status', 'cancelled')
          .gte('created_at', sevenDaysAgoIso),
      ]);

    const recentOrdersCount = recentOrdersRes.count ?? 0;

    const payload: SubscriptionPlansResponse = {
      plans: (plansRes.data as SubscriptionPlanDTO[] | null) ?? [],
      drop_points: (dropPointsRes.data as DropPointDTO[] | null) ?? [],
      partner_kitchens: (kitchensRes.data as PartnerKitchenDTO[] | null) ?? [],
      recommend_subscription: recentOrdersCount >= 4,
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
