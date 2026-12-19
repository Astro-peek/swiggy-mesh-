import type { NextRequest } from 'next/server';
import type {
  PartnerDropPointSlotSummaryDTO,
  PartnerKitchenDTO,
  PartnerKitchenSummaryResponse,
} from '@/types/api';
import type {
  DropPointRow,
  MealRedemptionRow,
  UserSubscriptionRow,
} from '@/lib/db-types';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { getIstToday } from '@/lib/ist';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

export async function GET(req: NextRequest) {
  try {
    const { userId, profile } = await requireRole(req, ['partner', 'ops']);
    const supabase = getSupabaseAdmin();

    const dateParam = req.nextUrl.searchParams.get('date') ?? getIstToday();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      throw new ApiRouteError(
        400,
        'ERR_VALIDATION',
        'date query parameter must be formatted as YYYY-MM-DD.'
      );
    }

    // Load partner kitchens owned by this user (or all active kitchens for ops)
    let kitchensQuery = supabase
      .from('partner_kitchens')
      .select(
        'id, campus_id, owner_user_id, name, kitchen_cutoff_hour_ist, is_active'
      )
      .eq('is_active', true);

    if (profile.role === 'partner') {
      kitchensQuery = kitchensQuery.eq('owner_user_id', userId);
    }

    const { data: kitchenRows, error: kitchenErr } = await kitchensQuery;
    if (kitchenErr) {
      throw new ApiRouteError(
        500,
        'ERR_VALIDATION',
        `Failed to load partner kitchens: ${kitchenErr.message}`
      );
    }

    const kitchens = (kitchenRows as PartnerKitchenDTO[] | null) ?? [];
    const kitchenIds = kitchens.map((k) => k.id);

    if (kitchenIds.length === 0) {
      return apiSuccess<PartnerKitchenSummaryResponse>({
        date: dateParam,
        kitchens: [],
        summary: [],
        totals: { committed_count: 0, redeemed_count: 0, pending_count: 0 },
      });
    }

    const slots = [`${dateParam}:lunch`, `${dateParam}:dinner`];

    const [subsRes, pausesRes, redemptionsRes, dropPointsRes] =
      await Promise.all([
        supabase
          .from('user_subscriptions')
          .select('*')
          .in('partner_kitchen_id', kitchenIds)
          .eq('status', 'active')
          .gt('meals_remaining', 0),
        supabase
          .from('subscription_pauses')
          .select('subscription_id')
          .eq('meal_date', dateParam),
        supabase
          .from('meal_redemptions')
          .select('*')
          .in('partner_kitchen_id', kitchenIds)
          .in('meal_slot_id', slots),
        supabase.from('drop_points').select('id, campus_id, name, landmark, is_active'),
      ]);

    const pausedSubIds = new Set(
      (pausesRes.data ?? []).map((p) => String(p.subscription_id))
    );

    const dropPointMap = new Map<string, string>();
    for (const dp of (dropPointsRes.data as DropPointRow[] | null) ?? []) {
      dropPointMap.set(dp.id, dp.name);
    }

    const activeSubs = ((subsRes.data as UserSubscriptionRow[] | null) ?? []).filter(
      (sub) => {
        if (pausedSubIds.has(sub.id)) return false;
        if (sub.expires_at && new Date(sub.expires_at).getTime() < Date.now()) {
          return false;
        }
        return true;
      }
    );

    const redemptions =
      (redemptionsRes.data as MealRedemptionRow[] | null) ?? [];

    // Aggregate committed & redeemed counts per (drop_point_id, meal_slot_id)
    const buckets = new Map<string, PartnerDropPointSlotSummaryDTO>();

    for (const sub of activeSubs) {
      for (const slot of slots) {
        const key = `${sub.drop_point_id}::${slot}`;
        const existing = buckets.get(key) ?? {
          drop_point_id: sub.drop_point_id,
          drop_point_name: dropPointMap.get(sub.drop_point_id) ?? 'Campus Drop Point',
          meal_slot_id: slot,
          committed_count: 0,
          redeemed_count: 0,
          pending_count: 0,
        };
        existing.committed_count += 1;
        buckets.set(key, existing);
      }
    }

    for (const red of redemptions) {
      if (red.status !== 'redeemed') continue;
      const key = `${red.drop_point_id}::${red.meal_slot_id}`;
      const existing = buckets.get(key) ?? {
        drop_point_id: red.drop_point_id,
        drop_point_name: dropPointMap.get(red.drop_point_id) ?? 'Campus Drop Point',
        meal_slot_id: red.meal_slot_id,
        committed_count: 0,
        redeemed_count: 0,
        pending_count: 0,
      };
      existing.redeemed_count += 1;
      // Ensure committed_count is at least redeemed_count (e.g., if a user's last meal just decremented meals_remaining to 0)
      if (existing.committed_count < existing.redeemed_count) {
        existing.committed_count = existing.redeemed_count;
      }
      buckets.set(key, existing);
    }

    const summary: PartnerDropPointSlotSummaryDTO[] = Array.from(
      buckets.values()
    )
      .map((entry) => ({
        ...entry,
        pending_count: Math.max(0, entry.committed_count - entry.redeemed_count),
      }))
      .sort((a, b) => {
        if (a.drop_point_name !== b.drop_point_name) {
          return a.drop_point_name.localeCompare(b.drop_point_name);
        }
        return a.meal_slot_id.localeCompare(b.meal_slot_id);
      });

    const totals = summary.reduce(
      (acc, row) => ({
        committed_count: acc.committed_count + row.committed_count,
        redeemed_count: acc.redeemed_count + row.redeemed_count,
        pending_count: acc.pending_count + row.pending_count,
      }),
      { committed_count: 0, redeemed_count: 0, pending_count: 0 }
    );

    const payload: PartnerKitchenSummaryResponse = {
      date: dateParam,
      kitchens,
      summary,
      totals,
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
