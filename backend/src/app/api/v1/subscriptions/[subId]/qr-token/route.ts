import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type { GenerateQrTokenResponse } from '@/types/api';
import type { MealRedemptionRow, UserSubscriptionRow } from '@/lib/db-types';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { signMealQrToken } from '@/lib/qr';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

const qrTokenSchema = z
  .object({
    meal_slot_id: z
      .string()
      .regex(
        /^\d{4}-\d{2}-\d{2}:(lunch|dinner)$/,
        'meal_slot_id must be formatted as YYYY-MM-DD:lunch or YYYY-MM-DD:dinner'
      ),
  })
  .strict();

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ subId: string }> }
) {
  try {
    const { userId, profile } = await requireRole(req, ['student', 'ops']);
    const { subId } = await context.params;
    const body = qrTokenSchema.parse(await req.json());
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
        'You do not have permission to generate a QR token for this subscription.'
      );
    }

    if (sub.status !== 'active' || sub.meals_remaining <= 0) {
      throw new ApiRouteError(
        400,
        'ERR_VALIDATION',
        'Subscription is inactive or has zero meals remaining.'
      );
    }

    if (sub.expires_at && new Date(sub.expires_at).getTime() < Date.now()) {
      throw new ApiRouteError(
        400,
        'ERR_VALIDATION',
        'Subscription has expired.'
      );
    }

    const mealDate = body.meal_slot_id.split(':')[0];

    // Prevent generating QR for a paused date
    const { data: pausedRow } = await supabase
      .from('subscription_pauses')
      .select('id')
      .eq('subscription_id', sub.id)
      .eq('meal_date', mealDate)
      .maybeSingle();

    if (pausedRow) {
      throw new ApiRouteError(
        400,
        'ERR_VALIDATION',
        'Cannot generate a meal QR pass for a paused date.'
      );
    }

    // Check existing redemption lock on UNIQUE(subscription_id, meal_slot_id)
    const { data: existingRedemption } = await supabase
      .from('meal_redemptions')
      .select('*')
      .eq('subscription_id', sub.id)
      .eq('meal_slot_id', body.meal_slot_id)
      .maybeSingle();

    if (existingRedemption) {
      const existing = existingRedemption as MealRedemptionRow;
      if (existing.status === 'redeemed') {
        throw new ApiRouteError(
          409,
          'ERR_QR_ALREADY_USED',
          'A meal has already been redeemed for this slot.'
        );
      }
    }

    const { qrPayload, qrTokenHash, expiresAt } = signMealQrToken({
      subscriptionId: sub.id,
      mealSlotId: body.meal_slot_id,
      userId: sub.user_id,
    });

    if (existingRedemption) {
      // Refresh unredeemed/expired pass token & expiry while preserving UNIQUE(subscription_id, meal_slot_id)
      const { error: updErr } = await supabase
        .from('meal_redemptions')
        .update({
          qr_token_hash: qrTokenHash,
          qr_expires_at: expiresAt,
          status: 'issued',
        })
        .eq('id', (existingRedemption as MealRedemptionRow).id)
        .neq('status', 'redeemed');

      if (updErr) {
        throw new ApiRouteError(
          500,
          'ERR_VALIDATION',
          `Failed to refresh QR pass: ${updErr.message}`
        );
      }
    } else {
      const { error: insErr } = await supabase.from('meal_redemptions').insert({
        subscription_id: sub.id,
        user_id: sub.user_id,
        partner_kitchen_id: sub.partner_kitchen_id,
        drop_point_id: sub.drop_point_id,
        meal_slot_id: body.meal_slot_id,
        qr_token_hash: qrTokenHash,
        qr_expires_at: expiresAt,
        status: 'issued',
      });

      if (insErr) {
        throw new ApiRouteError(
          409,
          'ERR_QR_ALREADY_USED',
          insErr.message || 'Unable to issue QR pass for this meal slot.'
        );
      }
    }

    const payload: GenerateQrTokenResponse = {
      qr_payload: qrPayload,
      expires_at: expiresAt,
      meal_slot_id: body.meal_slot_id,
      subscription_id: sub.id,
    };

    return apiSuccess(payload, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
