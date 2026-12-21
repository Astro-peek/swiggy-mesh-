import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type { CancelSubscriptionResponse } from '@/types/api';
import type { UserSubscriptionRow } from '@/lib/db-types';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { issueRazorpayRefund } from '@/lib/razorpay';
import { writeAuditLog } from '@/lib/audit';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

const cancelSchema = z
  .object({
    reason: z.string().trim().min(2).max(500),
  })
  .strict();

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ subId: string }> }
) {
  try {
    const { userId, profile } = await requireRole(req, ['student', 'ops']);
    const { subId } = await context.params;
    const body = cancelSchema.parse(await req.json());
    const supabase = getSupabaseAdmin();

    const { data: subData, error: subErr } = await supabase
      .from('user_subscriptions')
      .select('*')
      .eq('id', subId)
      .maybeSingle();

    if (subErr || !subData) {
      throw new ApiRouteError(404, 'ERR_NOT_FOUND', 'Subscription not found.');
    }

    const sub = subData as UserSubscriptionRow;
    if (sub.user_id !== userId && profile.role !== 'ops') {
      throw new ApiRouteError(
        403,
        'ERR_FORBIDDEN',
        'You do not have permission to cancel this subscription.'
      );
    }

    if (sub.status !== 'active') {
      throw new ApiRouteError(
        400,
        'ERR_VALIDATION',
        `Only active subscriptions can be cancelled (current status: ${sub.status}).`
      );
    }

    // Exact Spec Formula: If meals_remaining == meals_total -> 100% refund; else floor((remaining/total) * amount_paid_inr)
    const refundAmountInr =
      sub.meals_remaining === sub.meals_total
        ? sub.amount_paid_inr
        : Math.floor((sub.meals_remaining * sub.amount_paid_inr) / sub.meals_total);

    const cancelledAt = new Date().toISOString();
    const { data: lockedRow, error: updErr } = await supabase
      .from('user_subscriptions')
      .update({
        status: 'cancelled',
        cancelled_at: cancelledAt,
        refund_amount_inr: refundAmountInr,
      })
      .eq('id', sub.id)
      .eq('status', 'active')
      .select('id')
      .maybeSingle();

    if (updErr) {
      throw new ApiRouteError(
        500,
        'ERR_VALIDATION',
        `Failed to cancel subscription: ${updErr.message}`
      );
    }

    if (!lockedRow) {
      throw new ApiRouteError(
        409,
        'ERR_IDEMPOTENCY_CONFLICT',
        'Subscription cancellation already processed.'
      );
    }

    let refundResult;
    try {
      refundResult = await issueRazorpayRefund({
        paymentId: sub.razorpay_payment_id,
        amountInr: refundAmountInr,
        idempotencyKey: `sub_cancel:${sub.id}`,
        notes: {
          subscription_id: sub.id,
          user_id: sub.user_id,
          reason: body.reason,
        },
      });
    } catch (refundErr) {
      await supabase
        .from('user_subscriptions')
        .update({
          status: 'active',
          cancelled_at: null,
          refund_amount_inr: null,
        })
        .eq('id', sub.id)
        .eq('status', 'cancelled');
      throw new ApiRouteError(
        502,
        'ERR_VALIDATION',
        refundErr instanceof Error
          ? refundErr.message
          : 'Razorpay refund request failed.'
      );
    }

    // Reconcile Group 20 cohort status if member leaves
    if (sub.group_id) {
      const { count } = await supabase
        .from('user_subscriptions')
        .select('id', { count: 'exact', head: true })
        .eq('group_id', sub.group_id)
        .eq('status', 'active');

      const activeCount = count ?? 0;
      const repriceDeadline = new Date(
        Date.now() + 7 * 24 * 60 * 60 * 1000
      ).toISOString();

      await supabase
        .from('subscription_groups')
        .update({
          member_count: activeCount,
          status: activeCount >= 5 ? 'active' : 'under_minimum_notice',
          reprice_deadline_at: activeCount >= 5 ? null : repriceDeadline,
        })
        .eq('id', sub.group_id);
    }

    await writeAuditLog({
      actorUserId: userId,
      actorType: profile.role === 'ops' ? 'ops_admin' : 'system',
      action: 'SUBSCRIPTION_CANCELLED',
      entityType: 'user_subscription',
      entityId: sub.id,
      payload: {
        reason: body.reason,
        meals_remaining: sub.meals_remaining,
        meals_total: sub.meals_total,
        refund_amount_inr: refundAmountInr,
        razorpay_refund_id: refundResult.refund_id,
      },
    });

    const payload: CancelSubscriptionResponse = {
      subscription_id: sub.id,
      status: 'cancelled',
      refund_amount_inr: refundAmountInr,
      razorpay_refund_id: refundResult.refund_id,
      meals_remaining: sub.meals_remaining,
      meals_total: sub.meals_total,
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
