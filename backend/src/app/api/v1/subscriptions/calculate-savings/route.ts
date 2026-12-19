import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type {
  CalculateSavingsResponse,
  PlanSavingsComparisonDTO,
  SubscriptionPlanDTO,
} from '@/types/api';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { apiSuccess, handleRouteError } from '@/lib/response';

const calculateSavingsSchema = z
  .object({
    meals_per_week: z.number().min(1).max(28),
    avg_order_spend_inr: z.number().min(30).max(2000),
  })
  .strict();

export async function POST(req: NextRequest) {
  try {
    await requireRole(req, ['student', 'ops']);
    const body = calculateSavingsSchema.parse(await req.json());
    const supabase = getSupabaseAdmin();

    const { data: plans } = await supabase
      .from('subscription_plans')
      .select('*')
      .eq('is_active', true)
      .order('price_inr', { ascending: true });

    const activePlans = (plans as SubscriptionPlanDTO[] | null) ?? [
      {
        code: 'flex',
        display_name: 'Flex 10',
        meals_count: 10,
        validity_days: 30,
        price_inr: 900,
        min_group_size: 1,
        max_pauses: 7,
        is_active: true,
      },
      {
        code: 'student_20',
        display_name: 'Student 20',
        meals_count: 20,
        validity_days: 30,
        price_inr: 1700,
        min_group_size: 1,
        max_pauses: 7,
        is_active: true,
      },
      {
        code: 'group_20',
        display_name: 'Group 20',
        meals_count: 20,
        validity_days: 30,
        price_inr: 1600,
        min_group_size: 5,
        max_pauses: 7,
        is_active: true,
      },
    ];

    // 4-week monthly meal baseline
    const monthlyMeals = Math.round(body.meals_per_week * 4);
    const currentMonthlySpendInr = Math.round(
      monthlyMeals * body.avg_order_spend_inr
    );

    const comparisons: PlanSavingsComparisonDTO[] = activePlans.map((plan) => {
      const extraMeals = Math.max(0, monthlyMeals - plan.meals_count);
      const monthlyCostInr = Math.round(
        plan.price_inr + extraMeals * body.avg_order_spend_inr
      );
      const savingsInr = Math.max(0, currentMonthlySpendInr - monthlyCostInr);
      const effectivePerMealInr = Math.round(plan.price_inr / plan.meals_count);

      return {
        plan_code: plan.code,
        display_name: plan.display_name,
        meals_count: plan.meals_count,
        price_inr: plan.price_inr,
        monthly_cost_inr: monthlyCostInr,
        savings_inr: savingsInr,
        effective_per_meal_inr: effectivePerMealInr,
      };
    });

    const payload: CalculateSavingsResponse = {
      current_monthly_spend_inr: currentMonthlySpendInr,
      comparisons,
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
