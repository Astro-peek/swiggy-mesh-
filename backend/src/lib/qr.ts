// =============================================================================
// src/lib/qr.ts — Single-Use 10-Min HMAC-SHA256 Meal QR Token Signer & Hasher
// =============================================================================

import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { getServerEnv } from '@/lib/env';

const QR_PREFIX = 'messplus.v1';
export const QR_TTL_MS = 10 * 60 * 1000; // 10 minutes

export interface MealQrTokenData {
  subscription_id: string;
  meal_slot_id: string;
  user_id: string;
  exp: number; // unix ms
  nonce: string;
}

export function hashQrToken(qrPayload: string): string {
  return createHash('sha256').update(qrPayload, 'utf8').digest('hex');
}

export function signMealQrToken(params: {
  subscriptionId: string;
  mealSlotId: string;
  userId: string;
}): { qrPayload: string; qrTokenHash: string; expiresAt: string } {
  const { qrHmacSecret } = getServerEnv();
  const exp = Date.now() + QR_TTL_MS;
  const payloadObj: MealQrTokenData = {
    subscription_id: params.subscriptionId,
    meal_slot_id: params.mealSlotId,
    user_id: params.userId,
    exp,
    nonce: randomBytes(12).toString('hex'),
  };

  const encoded = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString(
    'base64url'
  );
  const sig = createHmac('sha256', qrHmacSecret)
    .update(`${QR_PREFIX}.${encoded}`, 'utf8')
    .digest('hex');

  const qrPayload = `${QR_PREFIX}.${encoded}.${sig}`;
  return {
    qrPayload,
    qrTokenHash: hashQrToken(qrPayload),
    expiresAt: new Date(exp).toISOString(),
  };
}

export function verifyMealQrToken(qrPayload: string): MealQrTokenData | null {
  const { qrHmacSecret } = getServerEnv();
  const parts = qrPayload.trim().split('.');
  if (parts.length !== 4) return null;

  const [p0, p1, encoded, receivedSig] = parts;
  if (`${p0}.${p1}` !== QR_PREFIX || !encoded || !receivedSig) return null;

  const expectedSig = createHmac('sha256', qrHmacSecret)
    .update(`${QR_PREFIX}.${encoded}`, 'utf8')
    .digest('hex');

  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  const receivedBuf = Buffer.from(receivedSig, 'utf8');
  if (expectedBuf.length !== receivedBuf.length) return null;
  if (!timingSafeEqual(expectedBuf, receivedBuf)) return null;

  try {
    const decoded = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as MealQrTokenData;

    if (
      !decoded.subscription_id ||
      !decoded.meal_slot_id ||
      !decoded.user_id ||
      typeof decoded.exp !== 'number'
    ) {
      return null;
    }

    return decoded;
  } catch {
    return null;
  }
}
