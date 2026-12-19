import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type { PauseSubscriptionResponse } from '@/types/api';
import { requireRole } from '@/lib/auth';
import { rpcPauseSubscriptionMeal } from '@/lib/supabase';
import { apiSuccess, handleRouteError } from '@/lib/response';

const pauseSchema = z
  .object({
    meal_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'meal_date must be formatted as YYYY-MM-DD'),
  })
  .strict();

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ subId: string }> }
) {
  try {
    const { userId } = await requireRole(req, ['student', 'ops']);
    const { subId } = await context.params;
    const body = pauseSchema.parse(await req.json());

    // Atomic RPC enforces 8:00 PM IST prior-day cutoff & max 7 pauses
    const result = await rpcPauseSubscriptionMeal({
      subscriptionId: subId,
      userId,
      mealDate: body.meal_date,
    });

    const payload: PauseSubscriptionResponse = {
      subscription_id: result.subscription_id,
      meal_date: body.meal_date,
      pauses_used: result.pauses_used,
      new_expires_at: result.new_expires_at,
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
