import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type { PatchProfileResponse } from '@/types/api';
import type { TablesUpdate } from '@/types/database';
import type { ProfileRow } from '@/lib/db-types';
import { requireRole, toPublicProfileDto } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

const patchProfileSchema = z
  .object({
    full_name: z.string().trim().min(1).max(120).optional(),
    campus_id: z.string().uuid().nullable().optional(),
    default_drop_point_id: z.string().uuid().nullable().optional(),
    preferred_lang: z.enum(['en', 'hi']).optional(),
    date_of_birth: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'date_of_birth must be YYYY-MM-DD')
      .nullable()
      .optional(),
  })
  .strict();

export async function PATCH(req: NextRequest) {
  try {
    const { userId, profile } = await requireRole(req, ['student', 'partner', 'ops']);
    const body = patchProfileSchema.parse(await req.json());

    if (
      profile.date_of_birth !== null &&
      body.date_of_birth !== undefined &&
      body.date_of_birth !== profile.date_of_birth &&
      profile.role !== 'ops'
    ) {
      throw new ApiRouteError(
        403,
        'ERR_FORBIDDEN',
        'Date of birth cannot be modified once verified.'
      );
    }

    const updateFields: TablesUpdate<'profiles'> = {
      updated_at: new Date().toISOString(),
    };

    if (body.full_name !== undefined) updateFields.full_name = body.full_name;
    if (body.campus_id !== undefined) updateFields.campus_id = body.campus_id;
    if (body.default_drop_point_id !== undefined) {
      updateFields.default_drop_point_id = body.default_drop_point_id;
    }
    if (body.preferred_lang !== undefined) {
      updateFields.preferred_lang = body.preferred_lang;
    }
    if (
      body.date_of_birth !== undefined &&
      (profile.date_of_birth === null || profile.role === 'ops')
    ) {
      updateFields.date_of_birth = body.date_of_birth;
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('profiles')
      .update(updateFields)
      .eq('id', userId)
      .select('*')
      .single();

    if (error || !data) {
      throw new ApiRouteError(
        400,
        'ERR_VALIDATION',
        error?.message ?? 'Failed to update profile.'
      );
    }

    const payload: PatchProfileResponse = {
      profile: toPublicProfileDto(data as ProfileRow),
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
