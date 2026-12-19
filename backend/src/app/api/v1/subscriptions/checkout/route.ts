import { randomBytes } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type {
  SubscriptionCheckoutResponse,
  SubscriptionGroupDTO,
  SubscriptionPlanDTO,
  UserSubscriptionDTO,
} from '@/types/api';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { createRazorpayOrder } from '@/lib/razorpay';
import { getServerEnv } from '@/lib/env';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

const checkoutSchema = z
  .object({
    plan_code: z.enum(['flex', 'student_20', 'group_20']),
    drop_point_id: z.string().uuid(),
    partner_kitchen_id: z.string().uuid(),
    group_invite_code: z.string().trim().min(4).max(32).optional(),
    idempotency_key: z.string().trim().min(4).max(120),
  })
  .strict();

function generateInviteCode(): string {
  return `MESS-${randomBytes(3).toString('hex').toUpperCase()}`;
}

export async function POST(req: NextRequest) {
  try {
    const { userId, profile } = await requireRole(req, ['student', 'ops']);
    const body = checkoutSchema.parse(await req.json());
    const supabase = getSupabaseAdmin();

    // 1. Fetch canonical plan details server-side (NEVER trust client prices)
    const { data: planData, error: planErr } = await supabase
      .from('subscription_plans')
      .select('*')
      .eq('code', body.plan_code)
      .eq('is_active', true)
      .maybeSingle();

    if (planErr || !planData) {
      throw new ApiRouteError(
        404,
        'ERR_NOT_FOUND',
        'Selected subscription plan is not available.'
      );
    }
    const plan = planData as SubscriptionPlanDTO;

    // 2. Verify drop point & partner kitchen exist and are active
    const [dpRes, kitchenRes] = await Promise.all([
      supabase
        .from('drop_points')
        .select('id, campus_id')
        .eq('id', body.drop_point_id)
        .eq('is_active', true)
        .maybeSingle(),
      supabase
        .from('partner_kitchens')
        .select('id, campus_id')
        .eq('id', body.partner_kitchen_id)
        .eq('is_active', true)
        .maybeSingle(),
    ]);

    if (!dpRes.data) {
      throw new ApiRouteError(404, 'ERR_NOT_FOUND', 'Drop point not found.');
    }
    if (!kitchenRes.data) {
      throw new ApiRouteError(
        404,
        'ERR_NOT_FOUND',
        'Partner kitchen not found.'
      );
    }

    // 3. Create or replay deterministic Razorpay order for idempotency
    const rzpOrder = await createRazorpayOrder({
      amountInr: plan.price_inr,
      receipt: `sub_${body.idempotency_key}`,
      notes: {
        user_id: userId,
        plan_code: plan.code,
        idempotency_key: body.idempotency_key,
      },
    });

    // Check if an identical checkout was already created for this razorpay_order_id
    const { data: existingSub } = await supabase
      .from('user_subscriptions')
      .select('*')
      .eq('razorpay_order_id', rzpOrder.order_id)
      .maybeSingle();

    if (existingSub) {
      const sub = existingSub as UserSubscriptionDTO;
      if (sub.user_id !== userId) {
        throw new ApiRouteError(
          409,
          'ERR_IDEMPOTENCY_CONFLICT',
          'Idempotency key already used by another request.'
        );
      }

      let existingGroup: SubscriptionGroupDTO | undefined;
      if (sub.group_id) {
        const { data: grp } = await supabase
          .from('subscription_groups')
          .select('*')
          .eq('id', sub.group_id)
          .maybeSingle();
        if (grp) existingGroup = grp as SubscriptionGroupDTO;
      }

      const replayPayload: SubscriptionCheckoutResponse = {
        subscription_id: sub.id,
        razorpay_order_id: rzpOrder.order_id,
        amount_paise: plan.price_inr * 100,
        razorpay_key_id: getServerEnv().razorpayKeyId,
        ...(existingGroup ? { group: existingGroup } : {}),
      };
      return apiSuccess(replayPayload);
    }

    // 4. For group_20, create or join drop-point cohort
    let group: SubscriptionGroupDTO | undefined;
    if (plan.code === 'group_20') {
      if (body.group_invite_code) {
        const { data: foundGroup, error: grpErr } = await supabase
          .from('subscription_groups')
          .select('*')
          .eq('invite_code', body.group_invite_code.toUpperCase())
          .maybeSingle();

        if (grpErr || !foundGroup) {
          throw new ApiRouteError(
            404,
            'ERR_NOT_FOUND',
            'Group invite code not found.'
          );
        }

        const typedGroup = foundGroup as SubscriptionGroupDTO;
        if (typedGroup.drop_point_id !== body.drop_point_id) {
          throw new ApiRouteError(
            400,
            'ERR_VALIDATION',
            'Group 20 members must share the same campus drop point.'
          );
        }
        group = typedGroup;
      } else {
        const { data: createdGroup, error: createGrpErr } = await supabase
          .from('subscription_groups')
          .insert({
            campus_id: (dpRes.data.campus_id as string) ?? profile.campus_id,
            drop_point_id: body.drop_point_id,
            invite_code: generateInviteCode(),
            creator_user_id: userId,
            member_count: 1,
            status: 'forming',
          })
          .select('*')
          .single();

        if (createGrpErr || !createdGroup) {
          throw new ApiRouteError(
            500,
            'ERR_VALIDATION',
            createGrpErr?.message ?? 'Failed to create Group 20 cohort.'
          );
        }
        group = createdGroup as SubscriptionGroupDTO;
      }
    }

    // 5. Insert pending_payment user_subscriptions row
    const { data: newSub, error: subErr } = await supabase
      .from('user_subscriptions')
      .insert({
        user_id: userId,
        plan_code: plan.code,
        drop_point_id: body.drop_point_id,
        partner_kitchen_id: body.partner_kitchen_id,
        group_id: group?.id ?? null,
        status: 'pending_payment',
        meals_total: plan.meals_count,
        meals_remaining: plan.meals_count,
        pauses_used: 0,
        amount_paid_inr: plan.price_inr,
        razorpay_order_id: rzpOrder.order_id,
      })
      .select('*')
      .single();

    if (subErr || !newSub) {
      throw new ApiRouteError(
        500,
        'ERR_VALIDATION',
        subErr?.message ?? 'Failed to create subscription checkout.'
      );
    }

    const payload: SubscriptionCheckoutResponse = {
      subscription_id: (newSub as UserSubscriptionDTO).id,
      razorpay_order_id: rzpOrder.order_id,
      amount_paise: rzpOrder.amount_paise,
      razorpay_key_id: rzpOrder.key_id,
      ...(group ? { group } : {}),
    };

    return apiSuccess(payload, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
