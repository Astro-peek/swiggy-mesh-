import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type { OrderCheckoutResponse, OrderDTO } from '@/types/api';
import type {
  CampusMenuItemRow,
  OrderRow,
  RewardCatalogueRow,
  TargetedOfferRow,
} from '@/lib/db-types';
import { requireRole } from '@/lib/auth';
import {
  getSupabaseAdmin,
  rpcGetUserCoinBalance,
  rpcPostCoinLedgerEntry,
} from '@/lib/supabase';
import { getOpsConfig } from '@/lib/ops-config';
import {
  evaluateRedemptionPreview,
  getWeeklyRedemptionsUsed,
  updateUserStreaks,
} from '@/lib/games';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

const orderItemSchema = z.object({
  dish_name: z.string().trim().min(1).max(160),
  qty: z.number().int().min(1).max(50),
  unit_price_inr: z.number().min(0).max(5000),
  campus_menu_item_id: z.string().uuid().optional(),
});

const checkoutOrderSchema = z
  .object({
    source: z.enum(['swiggy_mcp', 'campus_menu', 'subscription']),
    restaurant_name: z.string().trim().min(1).max(160),
    items: z.array(orderItemSchema).min(1).max(50),
    reward_code: z.string().trim().min(1).max(60).optional(),
    offer_id: z.string().uuid().optional(),
    idempotency_key: z.string().trim().min(4).max(120),
  })
  .strict();

export async function POST(req: NextRequest) {
  try {
    const { userId, profile } = await requireRole(req, ['student', 'ops']);
    const body = checkoutOrderSchema.parse(await req.json());
    const supabase = getSupabaseAdmin();

    // 1. Idempotency check FIRST (replays return original result with zero duplicate mutations)
    const { data: existingOrder } = await supabase
      .from('orders')
      .select('*')
      .eq('idempotency_key', body.idempotency_key)
      .maybeSingle();

    if (existingOrder) {
      const order = existingOrder as OrderRow;
      if (order.user_id !== userId) {
        throw new ApiRouteError(
          409,
          'ERR_IDEMPOTENCY_CONFLICT',
          'Idempotency key conflict.'
        );
      }
      const [bal, streakRes, ledgerRes] = await Promise.all([
        rpcGetUserCoinBalance(userId),
        supabase
          .from('user_streaks')
          .select('*')
          .eq('user_id', userId)
          .maybeSingle(),
        supabase
          .from('coin_ledger')
          .select('delta, entry_type')
          .eq('ref_type', 'order')
          .eq('ref_id', order.id),
      ]);

      const ledgerEntries = ledgerRes.data ?? [];
      const originalEarned = ledgerEntries
        .filter((e) => e.entry_type === 'order_earn')
        .reduce((s, e) => s + Math.max(0, Number(e.delta ?? 0)), 0);
      const originalSpent = ledgerEntries
        .filter((e) => e.entry_type === 'redeem_spend')
        .reduce((s, e) => s + Math.abs(Number(e.delta ?? 0)), 0);

      return apiSuccess<OrderCheckoutResponse>({
        order: order as OrderDTO,
        coins_earned: originalEarned,
        coins_spent: originalSpent,
        new_balance: bal.active_balance,
        streaks: streakRes.data ?? {
          user_id: userId,
          current_activity_streak: 0,
          longest_activity_streak: 0,
          last_active_ist_date: null,
          freezes_available: 1,
          current_order_streak: 0,
          last_order_ist_date: null,
          updated_at: new Date().toISOString(),
        },
        was_duplicate: true,
      });
    }

    // 2. Server-side price recomputation (look up authoritative prices for campus menu items)
    const menuItemIds = body.items
      .map((i) => i.campus_menu_item_id)
      .filter((id): id is string => Boolean(id));

    const authoritativePrices = new Map<string, CampusMenuItemRow>();
    if (menuItemIds.length > 0) {
      const { data: menuItems } = await supabase
        .from('campus_menu_items')
        .select('*')
        .in('id', menuItemIds)
        .eq('is_confirmed', true);

      for (const row of (menuItems as CampusMenuItemRow[] | null) ?? []) {
        authoritativePrices.set(row.id, row);
      }
    }

    const normalizedItems = body.items.map((item) => {
      const dbItem = item.campus_menu_item_id
        ? authoritativePrices.get(item.campus_menu_item_id)
        : undefined;
      const unitPrice = dbItem
        ? Number(dbItem.price_inr)
        : Math.round(item.unit_price_inr * 100) / 100;

      return {
        dish_name: dbItem ? dbItem.dish_name : item.dish_name,
        qty: item.qty,
        unit_price_inr: unitPrice,
      };
    });

    const subtotalInr =
      Math.round(
        normalizedItems.reduce((sum, i) => sum + i.qty * i.unit_price_inr, 0) *
          100
      ) / 100;

    const packagingFeeInr =
      body.source === 'subscription' ? 0 : body.source === 'swiggy_mcp' ? 12 : 5;
    let deliveryFeeInr =
      body.source === 'subscription' ? 0 : body.source === 'swiggy_mcp' ? 25 : 10;
    const platformFeeInr = body.source === 'subscription' ? 0 : 5;

    const opsConfig = await getOpsConfig();

    // 3. Validate optional coin reward redemption (strict 20% / ₹50 cap, weekly 3-cap, kill switch)
    let rewardToRedeem: RewardCatalogueRow | null = null;
    let coinDiscountInr = 0;

    if (body.reward_code) {
      const [rewardRes, bal, weeklyUsed] = await Promise.all([
        supabase
          .from('reward_catalogue')
          .select('*')
          .eq('code', body.reward_code)
          .eq('is_active', true)
          .maybeSingle(),
        rpcGetUserCoinBalance(userId),
        getWeeklyRedemptionsUsed(userId),
      ]);

      if (rewardRes.error || !rewardRes.data) {
        throw new ApiRouteError(
          404,
          'ERR_NOT_FOUND',
          'Selected reward code was not found.'
        );
      }

      const reward = rewardRes.data as RewardCatalogueRow;
      const check = evaluateRedemptionPreview({
        opsConfig,
        reward,
        activeBalance: bal.active_balance,
        weeklyRedemptionsUsed: weeklyUsed,
        subtotalInr,
      });

      if (!check.eligible) {
        if (check.reason === 'ERR_KILL_SWITCH_ACTIVE') {
          throw new ApiRouteError(
            403,
            'ERR_KILL_SWITCH_ACTIVE',
            'Coin redemptions are temporarily paused by Campus Ops.'
          );
        }
        if (check.reason === 'ERR_REDEMPTION_LIMIT_REACHED') {
          throw new ApiRouteError(
            400,
            'ERR_REDEMPTION_LIMIT_REACHED',
            'Weekly limit of 3 coin redemptions reached.'
          );
        }
        if (check.reason === 'ERR_INSUFFICIENT_COINS') {
          throw new ApiRouteError(
            400,
            'ERR_INSUFFICIENT_COINS',
            'Insufficient coin balance for this reward.'
          );
        }
        throw new ApiRouteError(
          400,
          'ERR_VALIDATION',
          check.reason ?? 'Reward is not eligible for this order.'
        );
      }

      rewardToRedeem = reward;
      if (reward.reward_type === 'delivery_waiver') {
        const waiver = Math.min(deliveryFeeInr, check.discount_inr);
        deliveryFeeInr = Math.max(0, deliveryFeeInr - waiver);
        coinDiscountInr = waiver;
      } else {
        coinDiscountInr = check.discount_inr;
      }
    }

    // 4. Validate optional targeted offer (18+, non-holdout, issued, unexpired)
    let offerToRedeem: TargetedOfferRow | null = null;
    let offerDiscountInr = 0;

    if (body.offer_id) {
      if (!profile.is_adult_verified) {
        throw new ApiRouteError(
          403,
          'ERR_UNDERAGE_RESTRICTED',
          'Targeted offers are restricted to 18+ verified accounts.'
        );
      }
      if (profile.holdout_group) {
        throw new ApiRouteError(
          403,
          'ERR_FORBIDDEN',
          'Targeted offer is not eligible for this account.'
        );
      }

      const { data: offerData } = await supabase
        .from('targeted_offers')
        .select('*')
        .eq('id', body.offer_id)
        .eq('user_id', userId)
        .maybeSingle();

      if (!offerData) {
        throw new ApiRouteError(
          404,
          'ERR_NOT_FOUND',
          'Targeted offer not found.'
        );
      }

      const offer = offerData as TargetedOfferRow;
      if (
        offer.status !== 'issued' ||
        new Date(offer.expires_at).getTime() < Date.now()
      ) {
        throw new ApiRouteError(
          400,
          'ERR_VALIDATION',
          'Targeted offer is already used or expired.'
        );
      }

      if (subtotalInr < offer.min_order_inr) {
        throw new ApiRouteError(
          400,
          'ERR_VALIDATION',
          `Minimum order subtotal of ₹${offer.min_order_inr} required for this offer.`
        );
      }

      offerToRedeem = offer;
      offerDiscountInr = offer.discount_inr;
    }

    const effectiveCoinDeductionFromTotal =
      rewardToRedeem?.reward_type === 'delivery_waiver' ? 0 : coinDiscountInr;

    const totalPayableInr = Math.max(
      0,
      Math.round(
        (subtotalInr +
          packagingFeeInr +
          deliveryFeeInr +
          platformFeeInr -
          effectiveCoinDeductionFromTotal -
          offerDiscountInr) *
          100
      ) / 100
    );

    // 5. Insert confirmed order
    const promisedDeliveryAt = new Date(
      Date.now() + 30 * 60 * 1000
    ).toISOString();

    const { data: insertedOrder, error: orderErr } = await supabase
      .from('orders')
      .insert({
        user_id: userId,
        campus_id: profile.campus_id,
        source: body.source,
        restaurant_name: body.restaurant_name,
        items_json: normalizedItems,
        subtotal_inr: subtotalInr,
        packaging_fee_inr: packagingFeeInr,
        delivery_fee_inr: deliveryFeeInr,
        platform_fee_inr: platformFeeInr,
        coin_discount_inr: coinDiscountInr,
        offer_discount_inr: offerDiscountInr,
        total_payable_inr: totalPayableInr,
        status: 'confirmed',
        promised_delivery_at: promisedDeliveryAt,
        late_goodwill_issued: false,
        idempotency_key: body.idempotency_key,
      })
      .select('*')
      .single();

    if (orderErr || !insertedOrder) {
      throw new ApiRouteError(
        500,
        'ERR_VALIDATION',
        orderErr?.message ?? 'Failed to create order.'
      );
    }

    const order = insertedOrder as OrderRow;

    // 6. Atomically deduct redeemed coins via post_coin_ledger_entry
    let coinsSpent = 0;
    let latestBalance: number | null = null;

    if (rewardToRedeem) {
      try {
        const spendRes = await rpcPostCoinLedgerEntry({
          userId,
          delta: -rewardToRedeem.coin_cost,
          entryType: 'redeem_spend',
          refType: 'order',
          refId: order.id,
          idempotencyKey: `redeem:${body.idempotency_key}`,
          metadata: {
            reward_code: rewardToRedeem.code,
            discount_inr: coinDiscountInr,
          },
        });
        coinsSpent = rewardToRedeem.coin_cost;
        latestBalance = spendRes.new_balance;
      } catch (err) {
        // Roll back order status to cancelled if concurrent coin spend failed non-negative invariant
        await supabase
          .from('orders')
          .update({ status: 'cancelled' })
          .eq('id', order.id);
        throw err;
      }
    }

    // 7. Mark targeted offer redeemed
    if (offerToRedeem) {
      await supabase
        .from('targeted_offers')
        .update({ status: 'redeemed' })
        .eq('id', offerToRedeem.id);
    }

    // 8. Award +10 coins if subtotal_inr >= 99 and earning_enabled
    let coinsEarned = 0;
    if (subtotalInr >= 99 && opsConfig.earning_enabled) {
      const earnRes = await rpcPostCoinLedgerEntry({
        userId,
        delta: 10,
        entryType: 'order_earn',
        refType: 'order',
        refId: order.id,
        idempotencyKey: `order_earn:${order.id}`,
        metadata: { subtotal_inr: subtotalInr },
      });
      coinsEarned = 10;
      latestBalance = earnRes.new_balance;
    }

    if (latestBalance === null) {
      const bal = await rpcGetUserCoinBalance(userId);
      latestBalance = bal.active_balance;
    }

    // 9. Update activity & consecutive-day order streaks
    const streaks = await updateUserStreaks(userId, {
      recordActivity: true,
      recordOrder: true,
    });

    const payload: OrderCheckoutResponse = {
      order: order as OrderDTO,
      coins_earned: coinsEarned,
      coins_spent: coinsSpent,
      new_balance: latestBalance,
      streaks,
      was_duplicate: false,
    };

    return apiSuccess(payload, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
