import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type { RedeemQrResponse } from '@/types/api';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin, rpcRedeemMealQr } from '@/lib/supabase';
import { hashQrToken, verifyMealQrToken } from '@/lib/qr';
import { writeAuditLog } from '@/lib/audit';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

const redeemQrSchema = z
  .object({
    qr_payload: z.string().trim().min(10).max(2048),
  })
  .strict();

export async function POST(req: NextRequest) {
  try {
    const { userId, profile } = await requireRole(req, ['partner', 'ops']);
    const body = redeemQrSchema.parse(await req.json());
    const supabase = getSupabaseAdmin();

    // 1. Verify HMAC-SHA256 signature on QR payload before DB lock
    const verified = verifyMealQrToken(body.qr_payload);
    if (!verified) {
      throw new ApiRouteError(
        404,
        'ERR_NOT_FOUND',
        'Invalid or tampered meal QR code.'
      );
    }

    const qrTokenHash = hashQrToken(body.qr_payload);

    // 2. Verify partner owns the assigned partner kitchen (unless ops)
    if (profile.role === 'partner') {
      const { data: redemptionMeta } = await supabase
        .from('meal_redemptions')
        .select('partner_kitchen_id')
        .eq('qr_token_hash', qrTokenHash)
        .maybeSingle();

      if (redemptionMeta?.partner_kitchen_id) {
        const { data: kitchen } = await supabase
          .from('partner_kitchens')
          .select('owner_user_id')
          .eq('id', redemptionMeta.partner_kitchen_id)
          .maybeSingle();

        if (kitchen && kitchen.owner_user_id !== userId) {
          throw new ApiRouteError(
            403,
            'ERR_FORBIDDEN',
            'This meal QR code belongs to a different partner kitchen.'
          );
        }
      }
    }

    // 3. Call atomic RPC redeem_meal_qr (locks row, checks expiry/already-used, decrements meals_remaining)
    const redeemed = await rpcRedeemMealQr({
      qrTokenHash,
      partnerUserId: userId,
    });

    const redeemedAt = new Date().toISOString();

    const { data: studentProfile } = await supabase
      .from('profiles')
      .select('full_name')
      .eq('id', redeemed.student_user_id)
      .maybeSingle();

    const studentName = String(studentProfile?.full_name ?? 'Campus Student');

    await writeAuditLog({
      actorUserId: userId,
      actorType: profile.role === 'ops' ? 'ops_admin' : 'partner',
      action: 'MEAL_QR_REDEEMED',
      entityType: 'meal_redemption',
      entityId: redeemed.redemption_id,
      payload: {
        subscription_id: redeemed.subscription_id,
        student_user_id: redeemed.student_user_id,
        meal_slot_id: redeemed.meal_slot_id,
        meals_remaining: redeemed.meals_remaining,
      },
    });

    const payload: RedeemQrResponse = {
      redemption_id: redeemed.redemption_id,
      subscription_id: redeemed.subscription_id,
      student_name: studentName,
      meal_slot_id: redeemed.meal_slot_id,
      meals_remaining: redeemed.meals_remaining,
      redeemed_at: redeemedAt,
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
