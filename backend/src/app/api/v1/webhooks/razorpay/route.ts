import type { NextRequest } from 'next/server';
import type { RazorpayWebhookResponse } from '@/types/api';
import type {
  CoinLedgerRow,
  OrderRow,
  SubscriptionPlanRow,
  UserSubscriptionRow,
} from '@/lib/db-types';
import { getSupabaseAdmin, rpcPostCoinLedgerEntry } from '@/lib/supabase';
import { verifyRazorpayWebhookSignature } from '@/lib/razorpay';
import { writeAuditLog } from '@/lib/audit';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

interface RazorpayWebhookBody {
  event?: string;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string;
        amount?: number;
        currency?: string;
        status?: string;
        notes?: Record<string, string>;
      };
    };
    order?: {
      entity?: {
        id?: string;
        amount?: number;
        amount_paid?: number;
        currency?: string;
        status?: string;
        notes?: Record<string, string>;
      };
    };
    refund?: {
      entity?: {
        id?: string;
        payment_id?: string;
        amount?: number;
        currency?: string;
        status?: string;
        notes?: Record<string, string>;
      };
    };
  };
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const signature = req.headers.get('x-razorpay-signature');

    if (!verifyRazorpayWebhookSignature(rawBody, signature)) {
      throw new ApiRouteError(
        401,
        'ERR_UNAUTHORIZED',
        'Invalid Razorpay webhook signature.'
      );
    }

    let body: RazorpayWebhookBody;
    try {
      body = JSON.parse(rawBody) as RazorpayWebhookBody;
    } catch {
      throw new ApiRouteError(400, 'ERR_VALIDATION', 'Invalid webhook JSON payload.');
    }
    const event = body.event ?? 'unknown';
    const supabase = getSupabaseAdmin();

    // 1. Subscription Activation (payment.captured / order.paid)
    if (event === 'payment.captured' || event === 'order.paid') {
      const paymentEntity = body.payload?.payment?.entity;
      const orderEntity = body.payload?.order?.entity;
      const razorpayOrderId = paymentEntity?.order_id ?? orderEntity?.id;
      const razorpayPaymentId =
        paymentEntity?.id ??
        (razorpayOrderId ? `pay_${razorpayOrderId}` : undefined);

      if (!razorpayOrderId || !razorpayPaymentId) {
        return apiSuccess<RazorpayWebhookResponse>({
          received: true,
          event,
          processed: false,
        });
      }

      if (
        event === 'payment.captured' &&
        paymentEntity?.status &&
        paymentEntity.status !== 'captured'
      ) {
        return apiSuccess<RazorpayWebhookResponse>({
          received: true,
          event,
          processed: false,
        });
      }

      if (
        event === 'order.paid' &&
        orderEntity?.status &&
        orderEntity.status !== 'paid'
      ) {
        return apiSuccess<RazorpayWebhookResponse>({
          received: true,
          event,
          processed: false,
        });
      }

      // Idempotency check on razorpay_payment_id
      const { data: alreadyByPayment } = await supabase
        .from('user_subscriptions')
        .select('id, status')
        .eq('razorpay_payment_id', razorpayPaymentId)
        .maybeSingle();

      if (alreadyByPayment) {
        return apiSuccess<RazorpayWebhookResponse>({
          received: true,
          event,
          processed: true,
        });
      }

      const { data: subData } = await supabase
        .from('user_subscriptions')
        .select('*')
        .eq('razorpay_order_id', razorpayOrderId)
        .maybeSingle();

      if (!subData) {
        return apiSuccess<RazorpayWebhookResponse>({
          received: true,
          event,
          processed: false,
        });
      }

      const sub = subData as UserSubscriptionRow;
      if (sub.status === 'active') {
        return apiSuccess<RazorpayWebhookResponse>({
          received: true,
          event,
          processed: true,
        });
      }

      // Out-of-order guard: never re-activate a cancelled or expired subscription
      if (sub.status !== 'pending_payment') {
        return apiSuccess<RazorpayWebhookResponse>({
          received: true,
          event,
          processed: false,
        });
      }

      const { data: planData } = await supabase
        .from('subscription_plans')
        .select('*')
        .eq('code', sub.plan_code)
        .maybeSingle();
      const plan = planData as SubscriptionPlanRow | null;
      const expectedPaise = Math.round(
        (plan?.price_inr ?? sub.amount_paid_inr) * 100
      );
      const paidAmount =
        paymentEntity?.amount ?? orderEntity?.amount_paid ?? orderEntity?.amount;
      const paidCurrency =
        paymentEntity?.currency ?? orderEntity?.currency ?? 'INR';

      if (
        typeof paidAmount !== 'number' ||
        paidAmount !== expectedPaise ||
        paidCurrency.toUpperCase() !== 'INR'
      ) {
        await writeAuditLog({
          actorUserId: sub.user_id,
          actorType: 'system',
          action: 'WEBHOOK_PAYMENT_MISMATCH',
          entityType: 'user_subscription',
          entityId: sub.id,
          payload: {
            event,
            expected_paise: expectedPaise,
            paid_amount: paidAmount ?? null,
            paid_currency: paidCurrency,
            razorpay_order_id: razorpayOrderId,
          },
        });
        throw new ApiRouteError(
          400,
          'ERR_VALIDATION',
          'Webhook payment amount or currency does not match plan pricing.'
        );
      }

      const validityDays = plan?.validity_days ?? 30;
      const minGroupSize = plan?.min_group_size ?? 5;

      const startsAt = new Date();
      const expiresAt = new Date(
        startsAt.getTime() + validityDays * 24 * 60 * 60 * 1000
      );

      const { data: activatedRow } = await supabase
        .from('user_subscriptions')
        .update({
          status: 'active',
          razorpay_payment_id: razorpayPaymentId,
          starts_at: startsAt.toISOString(),
          expires_at: expiresAt.toISOString(),
        })
        .eq('id', sub.id)
        .eq('status', 'pending_payment')
        .select('id')
        .maybeSingle();

      if (!activatedRow) {
        return apiSuccess<RazorpayWebhookResponse>({
          received: true,
          event,
          processed: true,
        });
      }

      // Update Group 20 cohort membership & 7-day reprice notice if < 5 active members
      if (sub.group_id) {
        const { count } = await supabase
          .from('user_subscriptions')
          .select('id', { count: 'exact', head: true })
          .eq('group_id', sub.group_id)
          .eq('status', 'active');

        const activeCount = count ?? 1;
        const meetsMin = activeCount >= minGroupSize;
        const repriceDeadline = new Date(
          Date.now() + 7 * 24 * 60 * 60 * 1000
        ).toISOString();

        await supabase
          .from('subscription_groups')
          .update({
            member_count: activeCount,
            status: meetsMin ? 'active' : 'under_minimum_notice',
            reprice_deadline_at: meetsMin ? null : repriceDeadline,
          })
          .eq('id', sub.group_id);
      }

      await writeAuditLog({
        actorUserId: sub.user_id,
        actorType: 'system',
        action: 'SUBSCRIPTION_ACTIVATED',
        entityType: 'user_subscription',
        entityId: sub.id,
        payload: {
          plan_code: sub.plan_code,
          razorpay_order_id: razorpayOrderId,
          razorpay_payment_id: razorpayPaymentId,
        },
      });

      return apiSuccess<RazorpayWebhookResponse>({
        received: true,
        event,
        processed: true,
      });
    }

    // 2. Order Cancel / Refund Webhook -> auto-post cancel_restore & refund_reverse coin ledger entries
    if (
      event === 'order.cancelled' ||
      event === 'refund.processed' ||
      event === 'payment.refunded'
    ) {
      const notes =
        body.payload?.refund?.entity?.notes ??
        body.payload?.payment?.entity?.notes ??
        body.payload?.order?.entity?.notes ??
        {};
      const orderId = notes.order_id;
      const refundEntity = body.payload?.refund?.entity;
      const refundPaymentId =
        refundEntity?.payment_id ?? body.payload?.payment?.entity?.id ?? null;
      const refundSubId = notes.subscription_id ?? null;

      // Subscription refund reconciliation
      if (refundSubId || refundPaymentId) {
        const subQuery = refundSubId
          ? supabase.from('user_subscriptions').select('*').eq('id', refundSubId).maybeSingle()
          : supabase
              .from('user_subscriptions')
              .select('*')
              .eq('razorpay_payment_id', refundPaymentId!)
              .maybeSingle();
        const { data: subRefundData } = await subQuery;

        if (subRefundData) {
          const sub = subRefundData as UserSubscriptionRow;
          const refundInr =
            typeof refundEntity?.amount === 'number'
              ? Math.floor(refundEntity.amount / 100)
              : sub.refund_amount_inr ?? sub.amount_paid_inr;

          if (sub.status !== 'cancelled') {
            await supabase
              .from('user_subscriptions')
              .update({
                status: 'cancelled',
                cancelled_at: sub.cancelled_at ?? new Date().toISOString(),
                refund_amount_inr: refundInr,
              })
              .eq('id', sub.id);

            if (sub.group_id) {
              const { count } = await supabase
                .from('user_subscriptions')
                .select('id', { count: 'exact', head: true })
                .eq('group_id', sub.group_id)
                .eq('status', 'active');
              const activeCount = count ?? 0;
              await supabase
                .from('subscription_groups')
                .update({
                  member_count: activeCount,
                  status: activeCount >= 5 ? 'active' : 'under_minimum_notice',
                  reprice_deadline_at:
                    activeCount >= 5
                      ? null
                      : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
                })
                .eq('id', sub.group_id);
            }

            await writeAuditLog({
              actorUserId: sub.user_id,
              actorType: 'system',
              action: 'SUBSCRIPTION_REFUND_RECONCILED',
              entityType: 'user_subscription',
              entityId: sub.id,
              payload: {
                event,
                refund_id: refundEntity?.id ?? null,
                refund_amount_inr: refundInr,
              },
            });
          }
        }
      }

      if (orderId) {
        const { data: orderData } = await supabase
          .from('orders')
          .select('*')
          .eq('id', orderId)
          .maybeSingle();

        if (orderData) {
          const order = orderData as OrderRow;
          const isCancel = event === 'order.cancelled';

          await supabase
            .from('orders')
            .update({ status: isCancel ? 'cancelled' : 'refunded' })
            .eq('id', order.id);

          // Find prior coin ledger entries tied to this order
          const { data: ledgerRows } = await supabase
            .from('coin_ledger')
            .select('*')
            .eq('ref_type', 'order')
            .eq('ref_id', order.id);

          const entries = (ledgerRows as CoinLedgerRow[] | null) ?? [];

          // Restore coins that were spent on this order (cancel_restore, positive delta)
          const spentEntry = entries.find((e) => e.entry_type === 'redeem_spend');
          if (spentEntry && spentEntry.delta < 0) {
            await rpcPostCoinLedgerEntry({
              userId: order.user_id,
              delta: Math.abs(spentEntry.delta),
              entryType: 'cancel_restore',
              refType: 'order',
              refId: order.id,
              idempotencyKey: `cancel_restore:${order.id}`,
              metadata: { event, original_entry_id: spentEntry.id },
            });
          }

          // Reverse coins that were earned from this order (refund_reverse, negative delta)
          const earnedEntry = entries.find((e) => e.entry_type === 'order_earn');
          if (earnedEntry && earnedEntry.delta > 0) {
            try {
              await rpcPostCoinLedgerEntry({
                userId: order.user_id,
                delta: -Math.abs(earnedEntry.delta),
                entryType: 'refund_reverse',
                refType: 'order',
                refId: order.id,
                idempotencyKey: `refund_reverse:${order.id}`,
                metadata: { event, original_entry_id: earnedEntry.id },
              });
            } catch (err) {
              // If user already spent coins (ERR_INSUFFICIENT_COINS), log audit without breaking webhook 200
              console.warn('[Webhook] Coin reversal skipped (non-negative balance invariant):', err);
            }
          }

          await writeAuditLog({
            actorUserId: order.user_id,
            actorType: 'system',
            action: isCancel
              ? 'ORDER_CANCEL_LEDGER_SYNC'
              : 'ORDER_REFUND_LEDGER_SYNC',
            entityType: 'order',
            entityId: order.id,
            payload: { event },
          });
        }
      }

      return apiSuccess<RazorpayWebhookResponse>({
        received: true,
        event,
        processed: true,
      });
    }

    return apiSuccess<RazorpayWebhookResponse>({
      received: true,
      event,
      processed: false,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
