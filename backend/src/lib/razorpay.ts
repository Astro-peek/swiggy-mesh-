// =============================================================================
// src/lib/razorpay.ts — Razorpay Sandbox Orders, Refunds & HMAC Webhook Verifier
// =============================================================================

import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { getServerEnv } from '@/lib/env';

export interface RazorpayOrderResult {
  order_id: string;
  amount_paise: number;
  currency: 'INR';
  key_id: string;
  simulated: boolean;
}

export interface RazorpayRefundResult {
  refund_id: string;
  amount_paise: number;
  status: string;
  simulated: boolean;
}

function hasLiveRazorpayKeys(): boolean {
  const { razorpayKeyId, razorpayKeySecret } = getServerEnv();
  return (
    Boolean(razorpayKeyId) &&
    Boolean(razorpayKeySecret) &&
    !razorpayKeyId.includes('placeholder') &&
    !razorpayKeySecret.includes('your-razorpay')
  );
}

export function hasConfiguredWebhookSecret(): boolean {
  const { razorpayWebhookSecret } = getServerEnv();
  return (
    Boolean(razorpayWebhookSecret) &&
    !razorpayWebhookSecret.includes('placeholder') &&
    !razorpayWebhookSecret.includes('your-razorpay')
  );
}

/**
 * Creates a Razorpay Sandbox Order (or deterministic sandbox simulation if keys are unset).
 */
export async function createRazorpayOrder(params: {
  amountInr: number;
  receipt: string;
  notes?: Record<string, string>;
}): Promise<RazorpayOrderResult> {
  const env = getServerEnv();
  const amountPaise = Math.round(params.amountInr * 100);

  if (hasLiveRazorpayKeys()) {
    try {
      const auth = Buffer.from(
        `${env.razorpayKeyId}:${env.razorpayKeySecret}`
      ).toString('base64');

      const res = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt: params.receipt.slice(0, 40),
          notes: params.notes ?? {},
        }),
        signal: AbortSignal.timeout(8_000),
      });

      if (res.ok) {
        const json = (await res.json()) as { id: string; amount: number };
        return {
          order_id: json.id,
          amount_paise: json.amount,
          currency: 'INR',
          key_id: env.razorpayKeyId,
          simulated: false,
        };
      }
    } catch (err) {
      console.warn('[Razorpay] Order API unreachable, using sandbox simulation:', err);
    }
  }

  // Deterministic sandbox order ID tied to idempotency receipt
  const hashSuffix = createHash('sha256')
    .update(params.receipt)
    .digest('hex')
    .slice(0, 14);

  return {
    order_id: `order_sbx_${hashSuffix}`,
    amount_paise: amountPaise,
    currency: 'INR',
    key_id: env.razorpayKeyId,
    simulated: true,
  };
}

/**
 * Issues a Razorpay Sandbox Refund (or deterministic sandbox simulation if keys/payment are sandbox).
 */
export async function issueRazorpayRefund(params: {
  paymentId?: string | null;
  amountInr: number;
  idempotencyKey: string;
  notes?: Record<string, string>;
}): Promise<RazorpayRefundResult> {
  const env = getServerEnv();
  const amountPaise = Math.round(params.amountInr * 100);

  if (
    hasLiveRazorpayKeys() &&
    params.paymentId &&
    !params.paymentId.startsWith('pay_sbx_') &&
    !params.paymentId.startsWith('pay_staging_')
  ) {
    const auth = Buffer.from(
      `${env.razorpayKeyId}:${env.razorpayKeySecret}`
    ).toString('base64');

    const res = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(params.paymentId)}/refund`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          notes: params.notes ?? {},
        }),
        signal: AbortSignal.timeout(8_000),
      }
    );

    if (!res.ok) {
      const errBody = (await res.json().catch(() => null)) as {
        error?: { description?: string };
      } | null;
      throw new Error(
        `Razorpay refund failed (${res.status}): ${errBody?.error?.description ?? 'unknown error'}`
      );
    }

    const json = (await res.json()) as {
      id: string;
      amount: number;
      status: string;
    };
    return {
      refund_id: json.id,
      amount_paise: json.amount,
      status: json.status ?? 'processed',
      simulated: false,
    };
  }

  const hashSuffix = createHash('sha256')
    .update(`refund:${params.idempotencyKey}`)
    .digest('hex')
    .slice(0, 14);

  return {
    refund_id: `rfnd_sbx_${hashSuffix}`,
    amount_paise: amountPaise,
    status: 'processed',
    simulated: true,
  };
}

/**
 * Verifies Razorpay HMAC-SHA256 webhook signature with constant-time comparison.
 */
export function verifyRazorpayWebhookSignature(
  rawBody: string,
  signatureHeader: string | null
): boolean {
  const { razorpayWebhookSecret } = getServerEnv();
  if (!hasConfiguredWebhookSecret() || !signatureHeader) {
    return false;
  }

  const expectedHex = createHmac('sha256', razorpayWebhookSecret)
    .update(rawBody, 'utf8')
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'utf8');
  const receivedBuf = Buffer.from(signatureHeader.trim(), 'utf8');

  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }

  return timingSafeEqual(expectedBuf, receivedBuf);
}
