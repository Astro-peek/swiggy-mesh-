// =============================================================================
// src/lib/scoring.ts — Exact Hard Safety Filter (FR-1.2) & 0-100 Weighted Ranker (FR-1.3)
// =============================================================================

import type {
  DietPattern,
  DishCategory,
  FeeBreakdownDTO,
  MealPeriod,
  ScoredDishDTO,
} from '@/types/api';
import type { UserTasteProfileRow } from '@/lib/db-types';

export interface CandidateDish {
  id: string;
  source_name: string;
  dish_name: string;
  price_inr: number;
  category: DishCategory;
  diet_type: DietPattern;
  meal_period: MealPeriod;
  declared_allergens: string[];
  allergen_data_verified: boolean;
  tags: string[];
  last_confirmed_at: string;
  source_origin?: 'campus_menu' | 'swiggy_food';
  rating?: number | null;
}

export type UserTasteProfile = Pick<
  UserTasteProfileRow,
  | 'diet_pattern'
  | 'declared_allergens'
  | 'budget_per_meal_inr'
  | 'liked_tags'
  | 'disliked_tags'
>;

// HARD SAFETY INVARIANT (FR-1.2) — Runs BEFORE scoring; NEVER overridden by score
export function isDishSafeForUser(
  dish: CandidateDish,
  taste: UserTasteProfile
): boolean {
  // 1. Strict Diet Hierarchy
  const allowedByDiet: Record<DietPattern, DietPattern[]> = {
    vegan: ['vegan'],
    jain: ['jain'],
    veg: ['veg', 'vegan', 'jain'],
    eggetarian: ['veg', 'vegan', 'jain', 'eggetarian'],
    non_veg: ['veg', 'vegan', 'jain', 'eggetarian', 'non_veg'],
  };

  const allowed = allowedByDiet[taste.diet_pattern];
  if (!allowed || !allowed.includes(dish.diet_type)) {
    return false;
  }

  // 2. Hard Allergen Exclusion (Fail-Closed on missing partner data!)
  const userAllergens = (taste.declared_allergens ?? []).map((a) =>
    a.trim().toLowerCase()
  );
  if (userAllergens.length > 0) {
    if (!dish.allergen_data_verified) return false; // NEVER label unverified items safe
    const dishAllergens = (dish.declared_allergens ?? []).map((a) =>
      a.trim().toLowerCase()
    );
    const conflict = dishAllergens.some((a) => userAllergens.includes(a));
    if (conflict) return false;
  }

  return true;
}

export interface DishScoreBreakdown {
  total: number;
  prefScore: number;
  budgetScore: number;
  mealScore: number;
  freshnessScore: number;
  matchReasons: string[];
}

// SCORING FORMULA (FR-1.3): 40% preference + 30% budget fit + 20% meal context + 10% freshness
export function scoreDish(
  dish: CandidateDish,
  taste: UserTasteProfile,
  mealPeriod: string
): DishScoreBreakdown {
  const dishTagsLower = (dish.tags ?? []).map((t) => t.trim().toLowerCase());
  const likedLower = (taste.liked_tags ?? []).map((t) => t.trim().toLowerCase());
  const dislikedLower = (taste.disliked_tags ?? []).map((t) =>
    t.trim().toLowerCase()
  );

  const matchedLikedTags = (dish.tags ?? []).filter((t) =>
    likedLower.includes(t.trim().toLowerCase())
  );
  const likedHits = matchedLikedTags.length;
  const dislikedHits = dishTagsLower.filter((t) =>
    dislikedLower.includes(t)
  ).length;

  const prefScore = Math.max(
    0,
    Math.min(100, 60 + likedHits * 20 - dislikedHits * 35)
  );

  const budget = Math.max(1, Number(taste.budget_per_meal_inr || 120));
  const budgetRatio = Number(dish.price_inr) / budget;
  const budgetScore =
    budgetRatio <= 1.0
      ? 100
      : Math.max(0, 100 - (budgetRatio - 1.0) * 140);

  const mealScore =
    dish.meal_period === mealPeriod
      ? 100
      : dish.meal_period === 'all_day'
        ? 75
        : 30;

  const confirmedMs = dish.last_confirmed_at
    ? new Date(dish.last_confirmed_at).getTime()
    : 0;
  const ageHours =
    confirmedMs > 0 ? Math.max(0, (Date.now() - confirmedMs) / 36e5) : 999;
  const freshnessScore = ageHours <= 6 ? 100 : ageHours <= 24 ? 70 : 0;

  const total = Math.round(
    0.4 * prefScore +
      0.3 * budgetScore +
      0.2 * mealScore +
      0.1 * freshnessScore
  );

  // Build top-2 concise human-readable match reasons
  const candidateReasons: Array<{ weight: number; label: string }> = [];

  if (budgetRatio <= 1.0) {
    candidateReasons.push({
      weight: 95,
      label: `Fits your ₹${Math.round(budget)} budget`,
    });
  }
  if (matchedLikedTags.length > 0) {
    const primaryTag = matchedLikedTags[0];
    const formatted =
      primaryTag.charAt(0).toUpperCase() + primaryTag.slice(1).replace(/_/g, ' ');
    candidateReasons.push({
      weight: 90 + likedHits * 5,
      label: `Matches your ${formatted} preference`,
    });
  }
  if (dish.meal_period === mealPeriod) {
    const periodLabel =
      mealPeriod.charAt(0).toUpperCase() + mealPeriod.slice(1);
    candidateReasons.push({
      weight: 70,
      label: `Ideal for ${periodLabel}`,
    });
  }
  if (ageHours <= 6) {
    candidateReasons.push({
      weight: 60,
      label: 'Freshly confirmed campus menu',
    });
  }
  if (dish.allergen_data_verified && (taste.declared_allergens?.length ?? 0) > 0) {
    candidateReasons.push({
      weight: 85,
      label: 'Allergen-safe verified',
    });
  }

  candidateReasons.sort((a, b) => b.weight - a.weight);
  const matchReasons = candidateReasons.slice(0, 2).map((r) => r.label);
  if (matchReasons.length === 0) {
    matchReasons.push(`Matches your ${taste.diet_pattern.replace('_', ' ')} diet`);
  }

  return {
    total,
    prefScore,
    budgetScore,
    mealScore,
    freshnessScore,
    matchReasons,
  };
}

export function calculateFeeBreakdown(
  priceInr: number,
  source: 'swiggy_mcp' | 'campus_fallback'
): FeeBreakdownDTO {
  const subtotal_inr = Math.round(Number(priceInr) * 100) / 100;
  const packaging_fee_inr = source === 'swiggy_mcp' ? 12 : 5;
  const delivery_fee_inr = source === 'swiggy_mcp' ? 25 : 10; // ₹10 batched campus drop-point
  const platform_fee_inr = 5;
  const total_inr =
    Math.round(
      (subtotal_inr + packaging_fee_inr + delivery_fee_inr + platform_fee_inr) *
        100
    ) / 100;

  return {
    subtotal_inr,
    packaging_fee_inr,
    delivery_fee_inr,
    platform_fee_inr,
    total_inr,
  };
}

export function rankCandidateDishes(
  candidates: CandidateDish[],
  taste: UserTasteProfile,
  mealPeriod: string,
  source: 'swiggy_mcp' | 'campus_fallback'
): ScoredDishDTO[] {
  const safeDishes = candidates.filter((dish) => isDishSafeForUser(dish, taste));

  const scored: ScoredDishDTO[] = safeDishes.map((dish) => {
    const result = scoreDish(dish, taste, mealPeriod);
    const feeSource =
      dish.source_origin === 'swiggy_food'
        ? 'swiggy_mcp'
        : dish.source_origin === 'campus_menu'
          ? 'campus_fallback'
          : source;
    return {
      ...dish,
      score: result.total,
      match_reasons: result.matchReasons,
      fee_breakdown: calculateFeeBreakdown(dish.price_inr, feeSource),
    };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.price_inr - b.price_inr;
  });

  return scored;
}
