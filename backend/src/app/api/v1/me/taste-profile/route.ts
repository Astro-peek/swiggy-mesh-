import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type { PutTasteProfileResponse, TasteProfileDTO } from '@/types/api';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

const putTasteProfileSchema = z
  .object({
    diet_pattern: z.enum(['veg', 'vegan', 'jain', 'eggetarian', 'non_veg']),
    declared_allergens: z.array(z.string().trim().min(1).max(60)).max(25),
    budget_per_meal_inr: z.number().int().min(40).max(1000),
    liked_tags: z.array(z.string().trim().min(1).max(60)).max(30),
    disliked_tags: z.array(z.string().trim().min(1).max(60)).max(30),
    location_consent: z.boolean(),
  })
  .strict();

function dedupeLower(items: string[]): string[] {
  return Array.from(new Set(items.map((s) => s.trim().toLowerCase())));
}

export async function PUT(req: NextRequest) {
  try {
    const { userId } = await requireRole(req, ['student', 'ops']);
    const body = putTasteProfileSchema.parse(await req.json());

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('user_taste_profiles')
      .upsert(
        {
          user_id: userId,
          diet_pattern: body.diet_pattern,
          declared_allergens: dedupeLower(body.declared_allergens),
          budget_per_meal_inr: body.budget_per_meal_inr,
          liked_tags: dedupeLower(body.liked_tags),
          disliked_tags: dedupeLower(body.disliked_tags),
          location_consent: body.location_consent,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      )
      .select('*')
      .single();

    if (error || !data) {
      throw new ApiRouteError(
        400,
        'ERR_VALIDATION',
        error?.message ?? 'Failed to save taste profile.'
      );
    }

    const payload: PutTasteProfileResponse = {
      taste_profile: data as TasteProfileDTO,
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
