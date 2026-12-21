import type { NextRequest } from 'next/server';
import type {
  DiscoveryNudgeDTO,
  DiscoveryRecommendationsResponse,
  MealPeriod,
} from '@/types/api';
import type { CampusRow, UserTasteProfileRow } from '@/lib/db-types';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { getOpsConfig } from '@/lib/ops-config';
import { fetchDiscoveryCandidates, queryCampusFallback } from '@/lib/mcp';
import { rankCandidateDishes } from '@/lib/scoring';
import { maybeIssueDailyTargetedOffer } from '@/lib/games';
import { getIstHour } from '@/lib/ist';
import { apiSuccess, handleRouteError } from '@/lib/response';

const VALID_MEAL_PERIODS: MealPeriod[] = [
  'breakfast',
  'lunch',
  'snacks',
  'dinner',
  'all_day',
];

function inferCurrentMealPeriod(): MealPeriod {
  const hour = getIstHour();
  if (hour >= 6 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 16) return 'lunch';
  if (hour >= 16 && hour < 19) return 'snacks';
  if (hour >= 19 || hour < 2) return 'dinner';
  return 'all_day';
}

export async function GET(req: NextRequest) {
  try {
    const { userId, profile } = await requireRole(req, ['student', 'ops']);
    const supabase = getSupabaseAdmin();

    const searchParams = req.nextUrl.searchParams;
    const rawPeriod = (searchParams.get('meal_period') ?? '').toLowerCase();
    const mealPeriod: MealPeriod = VALID_MEAL_PERIODS.includes(
      rawPeriod as MealPeriod
    )
      ? (rawPeriod as MealPeriod)
      : inferCurrentMealPeriod();

    const sessionToken = (searchParams.get('session_token') ?? '').trim();
    const latParam = searchParams.get('lat');
    const lngParam = searchParams.get('lng');

    const [tasteRes, campusRes, opsConfig] = await Promise.all([
      supabase
        .from('user_taste_profiles')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle(),
      profile.campus_id
        ? supabase
            .from('campuses')
            .select('*')
            .eq('id', profile.campus_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      getOpsConfig(),
    ]);

    const taste: UserTasteProfileRow = (tasteRes.data as UserTasteProfileRow | null) ?? {
      user_id: userId,
      diet_pattern: 'veg',
      declared_allergens: [],
      budget_per_meal_inr: 120,
      liked_tags: [],
      disliked_tags: [],
      location_consent: false,
      updated_at: new Date().toISOString(),
    };

    const campus = campusRes.data as CampusRow | null;
    const lat =
      latParam !== null && latParam !== '' && !Number.isNaN(Number(latParam))
        ? Number(latParam)
        : campus?.lat ?? null;
    const lng =
      lngParam !== null && lngParam !== '' && !Number.isNaN(Number(lngParam))
        ? Number(lngParam)
        : campus?.lng ?? null;

    // 1. Fetch candidates (Swiggy MCP 8s timeout + 3m cache, or confirmed <24h campus fallback)
    let [discovery, campusMenu] = await Promise.all([
      fetchDiscoveryCandidates({
        campusId: profile.campus_id,
        locationConsent: taste.location_consent,
        mealPeriod,
        lat,
        lng,
      }),
      queryCampusFallback(profile.campus_id),
    ]);

    const swiggyLiveAvailable = discovery.source === 'swiggy_mcp';
    const swiggyPrices = swiggyLiveAvailable
      ? discovery.dishes
          .map((d) => d.price_inr)
          .filter((p) => Number.isFinite(p) && p > 0)
      : [];
    const swiggyAvgMealPriceInr =
      swiggyPrices.length > 0
        ? Math.round(
            swiggyPrices.reduce((a, b) => a + b, 0) / swiggyPrices.length
          )
        : null;

    // 2. Hard Safety Filter (FR-1.2) BEFORE 0-100 Scorer (FR-1.3)
    const swiggyRanked = rankCandidateDishes(
      discovery.dishes,
      taste,
      mealPeriod,
      discovery.source
    );
    const campusRanked = rankCandidateDishes(
      campusMenu.dishes,
      taste,
      mealPeriod,
      'campus_fallback'
    );

    let rankedItems = swiggyRanked;
    let allergenFallbackApplied = false;

    if (discovery.source === 'swiggy_mcp') {
      if (swiggyRanked.length === 0) {
        // Student has declared allergens (or strict diet) and unverified MCP items were all filtered out
        allergenFallbackApplied = (taste.declared_allergens?.length ?? 0) > 0;
        discovery = {
          source: 'campus_fallback',
          fallbackUsed: true,
          lastConfirmedAt: campusMenu.lastConfirmedAt,
          dishes: campusMenu.dishes,
        };
        rankedItems = campusRanked;
      } else {
        // Merge verified campus dishes alongside live Swiggy dishes so source filters work cleanly
        const seenIds = new Set(swiggyRanked.map((d) => d.id));
        const merged = [...swiggyRanked];
        for (const item of campusRanked) {
          if (!seenIds.has(item.id)) {
            seenIds.add(item.id);
            merged.push(item);
          }
        }
        merged.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.price_inr - b.price_inr));
        rankedItems = merged;
      }
    }

    // 3. Max-1 Session Nudge (M2) + 18+ Non-Holdout Daily Targeted Offer Gate
    let nudge: DiscoveryNudgeDTO | undefined;
    if (sessionToken && rankedItems.length > 0) {
      const { data: existingSession } = await supabase
        .from('nudge_sessions')
        .select('id, nudge_triggered')
        .eq('user_id', userId)
        .eq('session_token', sessionToken)
        .maybeSingle();

      if (!existingSession || !existingSession.nudge_triggered) {
        const topItem = rankedItems[0];
        const budgetAlternatives = rankedItems
          .filter((item) => item.price_inr <= taste.budget_per_meal_inr)
          .slice(0, 3);

        const shouldNudge =
          topItem.price_inr > taste.budget_per_meal_inr ||
          topItem.score < 75 ||
          budgetAlternatives.length > 0;

        if (shouldNudge) {
          const alternatives =
            budgetAlternatives.length > 0
              ? budgetAlternatives
              : rankedItems.slice(0, 3);

          const reason =
            topItem.price_inr > taste.budget_per_meal_inr
              ? `Top picks exceed your ₹${taste.budget_per_meal_inr} budget — here are smarter campus options.`
              : topItem.score < 75
                ? 'Want a better taste-and-budget match? Check out these curated campus picks.'
                : `Great budget-friendly matches under ₹${taste.budget_per_meal_inr} right now.`;

          // Issue targeted offer strictly gated by offers_enabled + is_adult_verified + !holdout_group + daily budget
          const offer = await maybeIssueDailyTargetedOffer({
            profile,
            opsConfig,
          });

          const { error: sessionErr } = await supabase
            .from('nudge_sessions')
            .upsert(
              {
                user_id: userId,
                session_token: sessionToken,
                nudge_triggered: true,
                offer_id: offer?.id ?? null,
              },
              { onConflict: 'user_id,session_token' }
            );

          if (!sessionErr) {
            nudge = {
              reason,
              alternatives,
              ...(offer ? { offer } : {}),
            };
          }
        }
      }
    }

    const payload: DiscoveryRecommendationsResponse = {
      source: discovery.source,
      ...(discovery.source === 'campus_fallback'
        ? { last_confirmed_at: discovery.lastConfirmedAt }
        : { last_confirmed_at: campusMenu.lastConfirmedAt }),
      items: rankedItems,
      ...(nudge ? { nudge } : {}),
      allergen_fallback_applied: allergenFallbackApplied,
      swiggy_live_available: swiggyLiveAvailable,
      swiggy_avg_meal_price_inr: swiggyAvgMealPriceInr,
    };

    return apiSuccess(payload, {
      fallbackUsed: discovery.fallbackUsed,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
