import type { NextRequest } from 'next/server';
import type {
  ActiveSubscriptionResponse,
  DropPointDTO,
  PartnerKitchenDTO,
  SubscriptionGroupDTO,
  SubscriptionPlanDTO,
  UserSubscriptionDTO,
} from '@/types/api';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { getNextPauseCutoffIst } from '@/lib/ist';
import { apiSuccess, handleRouteError } from '@/lib/response';

export async function GET(req: NextRequest) {
  try {
    const { userId } = await requireRole(req, ['student', 'ops']);
    const supabase = getSupabaseAdmin();

    const { data: subData } = await supabase
      .from('user_subscriptions')
      .select('*')
      .eq('user_id', userId)
      .eq('status', 'active')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const nextCutoffIst = getNextPauseCutoffIst();

    if (!subData) {
      const emptyPayload: ActiveSubscriptionResponse = {
        subscription: null,
        plan: null,
        drop_point: null,
        partner_kitchen: null,
        meals_remaining: 0,
        pauses_used: 0,
        max_pauses: 7,
        paused_dates: [],
        next_cutoff_ist: nextCutoffIst,
        group_status: null,
      };
      return apiSuccess(emptyPayload);
    }

    const subscription = subData as UserSubscriptionDTO;

    const [planRes, dpRes, kitchenRes, pausesRes, groupRes] = await Promise.all([
      supabase
        .from('subscription_plans')
        .select('*')
        .eq('code', subscription.plan_code)
        .maybeSingle(),
      supabase
        .from('drop_points')
        .select('id, campus_id, name, landmark, is_active')
        .eq('id', subscription.drop_point_id)
        .maybeSingle(),
      supabase
        .from('partner_kitchens')
        .select('id, campus_id, owner_user_id, name, kitchen_cutoff_hour_ist, is_active')
        .eq('id', subscription.partner_kitchen_id)
        .maybeSingle(),
      supabase
        .from('subscription_pauses')
        .select('meal_date')
        .eq('subscription_id', subscription.id)
        .order('meal_date', { ascending: true }),
      subscription.group_id
        ? supabase
            .from('subscription_groups')
            .select('*')
            .eq('id', subscription.group_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const plan = (planRes.data as SubscriptionPlanDTO | null) ?? null;
    const group = (groupRes.data as SubscriptionGroupDTO | null) ?? null;
    const minGroupSize = plan?.min_group_size ?? 5;

    const payload: ActiveSubscriptionResponse = {
      subscription,
      plan,
      drop_point: (dpRes.data as DropPointDTO | null) ?? null,
      partner_kitchen: (kitchenRes.data as PartnerKitchenDTO | null) ?? null,
      meals_remaining: subscription.meals_remaining,
      pauses_used: subscription.pauses_used,
      max_pauses: plan?.max_pauses ?? 7,
      paused_dates: (pausesRes.data ?? []).map((p) => String(p.meal_date)),
      next_cutoff_ist: nextCutoffIst,
      group_status: group
        ? {
            ...group,
            min_group_size: minGroupSize,
            needs_members_count: Math.max(0, minGroupSize - group.member_count),
          }
        : null,
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
