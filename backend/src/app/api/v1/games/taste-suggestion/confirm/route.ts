import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type { ConfirmTasteSuggestionResponse } from '@/types/api';
import type { GameSessionRow, UserTasteProfileRow } from '@/lib/db-types';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

const confirmSuggestionSchema = z
  .object({
    session_id: z.string().uuid(),
    accept: z.boolean(),
  })
  .strict();

export async function POST(req: NextRequest) {
  try {
    const { userId, profile } = await requireRole(req, ['student', 'ops']);
    const body = confirmSuggestionSchema.parse(await req.json());

    // STRICT DPDP 18+ GATE: Under-18 students receive 403 ERR_UNDERAGE_RESTRICTED
    if (!profile.is_adult_verified) {
      throw new ApiRouteError(
        403,
        'ERR_UNDERAGE_RESTRICTED',
        'Taste-learning suggestions are only available for 18+ verified accounts under DPDP rules.'
      );
    }

    const supabase = getSupabaseAdmin();
    const { data: sessionData, error: sessionErr } = await supabase
      .from('game_sessions')
      .select('*')
      .eq('id', body.session_id)
      .maybeSingle();

    if (sessionErr || !sessionData) {
      throw new ApiRouteError(404, 'ERR_NOT_FOUND', 'Game session not found.');
    }

    const session = sessionData as GameSessionRow;
    if (session.user_id !== userId) {
      throw new ApiRouteError(
        403,
        'ERR_FORBIDDEN',
        'You do not own this game session.'
      );
    }

    if (!session.taste_suggestion_tag) {
      throw new ApiRouteError(
        400,
        'ERR_VALIDATION',
        'No taste suggestion was generated for this game session.'
      );
    }

    const tag = session.taste_suggestion_tag.trim().toLowerCase();

    await supabase
      .from('game_sessions')
      .update({ taste_suggestion_confirmed: true })
      .eq('id', session.id);

    const { data: existingTaste } = await supabase
      .from('user_taste_profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    const currentLiked =
      (existingTaste as UserTasteProfileRow | null)?.liked_tags ?? [];
    let updatedLiked = [...currentLiked];

    if (body.accept) {
      updatedLiked = Array.from(new Set([...currentLiked, tag]));
      await supabase.from('user_taste_profiles').upsert(
        {
          user_id: userId,
          diet_pattern:
            (existingTaste as UserTasteProfileRow | null)?.diet_pattern ?? 'veg',
          declared_allergens:
            (existingTaste as UserTasteProfileRow | null)?.declared_allergens ?? [],
          budget_per_meal_inr:
            (existingTaste as UserTasteProfileRow | null)?.budget_per_meal_inr ?? 120,
          liked_tags: updatedLiked,
          disliked_tags:
            (existingTaste as UserTasteProfileRow | null)?.disliked_tags ?? [],
          location_consent:
            (existingTaste as UserTasteProfileRow | null)?.location_consent ?? false,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      );
    }

    const payload: ConfirmTasteSuggestionResponse = {
      accepted: body.accept,
      tag,
      liked_tags: updatedLiked,
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
