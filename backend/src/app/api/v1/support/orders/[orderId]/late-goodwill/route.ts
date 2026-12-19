import type { NextRequest } from 'next/server';
import type { LateGoodwillResponse } from '@/types/api';
import type { OrderRow } from '@/lib/db-types';
import { requireRole } from '@/lib/auth';
import {
  getSupabaseAdmin,
  rpcGetUserCoinBalance,
  rpcPostCoinLedgerEntry,
} from '@/lib/supabase';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

const LATE_THRESHOLD_MINS = 20;
const GOODWILL_COINS = 100;

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ orderId: string }> }
) {
  try {
    const { userId, profile } = await requireRole(req, ['student', 'ops']);
    const { orderId } = await context.params;
    const supabase = getSupabaseAdmin();

    const { data: orderData, error: orderErr } = await supabase
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .maybeSingle();

    if (orderErr || !orderData) {
      throw new ApiRouteError(404, 'ERR_NOT_FOUND', 'Order not found.');
    }

    const order = orderData as OrderRow;
    if (order.user_id !== userId && profile.role !== 'ops') {
      throw new ApiRouteError(
        403,
        'ERR_FORBIDDEN',
        'You do not have permission to claim goodwill coins for this order.'
      );
    }

    if (!order.promised_delivery_at || !order.actual_delivery_at) {
      throw new ApiRouteError(
        400,
        'ERR_VALIDATION',
        'Delivery timestamps are not yet available for this order.'
      );
    }

    const delayMinutes = Math.floor(
      (new Date(order.actual_delivery_at).getTime() -
        new Date(order.promised_delivery_at).getTime()) /
        60_000
    );

    if (delayMinutes < LATE_THRESHOLD_MINS) {
      throw new ApiRouteError(
        400,
        'ERR_VALIDATION',
        `Order must be delayed by at least ${LATE_THRESHOLD_MINS} minutes to qualify for late-delivery goodwill coins (actual delay: ${Math.max(0, delayMinutes)} mins).`
      );
    }

    // Idempotent replay handling if already issued
    if (order.late_goodwill_issued) {
      const bal = await rpcGetUserCoinBalance(order.user_id);
      const replayPayload: LateGoodwillResponse = {
        order_id: order.id,
        coins_awarded: GOODWILL_COINS,
        delay_minutes: delayMinutes,
        new_balance: bal.active_balance,
        already_issued: true,
      };
      return apiSuccess(replayPayload);
    }

    // Atomically award +100 goodwill coins via post_coin_ledger_entry with canonical idempotency key 'late:' + orderId
    const ledgerRes = await rpcPostCoinLedgerEntry({
      userId: order.user_id,
      delta: GOODWILL_COINS,
      entryType: 'goodwill_late',
      refType: 'order',
      refId: order.id,
      idempotencyKey: `late:${order.id}`,
      metadata: { delay_minutes: delayMinutes },
    });

    await supabase
      .from('orders')
      .update({ late_goodwill_issued: true })
      .eq('id', order.id);

    const payload: LateGoodwillResponse = {
      order_id: order.id,
      coins_awarded: GOODWILL_COINS,
      delay_minutes: delayMinutes,
      new_balance: ledgerRes.new_balance,
      already_issued: ledgerRes.was_duplicate,
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
