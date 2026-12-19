import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type {
  CampusMenuItemDTO,
  ConfirmMenuResponse,
  MenuUploadDTO,
} from '@/types/api';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

const confirmItemSchema = z.object({
  id: z.string().uuid().optional(),
  dish_name: z.string().trim().min(1).max(160),
  price_inr: z.number().min(0).max(5000),
  category: z.string().trim().min(1).max(40).default('main'),
  diet_type: z.enum(['veg', 'vegan', 'jain', 'eggetarian', 'non_veg']),
  meal_period: z.enum(['breakfast', 'lunch', 'snacks', 'dinner', 'all_day']),
  declared_allergens: z.array(z.string().trim().min(1).max(60)).default([]),
  allergen_data_verified: z.boolean(),
  tags: z.array(z.string().trim().min(1).max(60)).optional().default([]),
});

const confirmMenuSchema = z
  .object({
    items: z.array(confirmItemSchema).min(1).max(200),
  })
  .strict();

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ uploadId: string }> }
) {
  try {
    const { userId, profile } = await requireRole(req, ['student', 'ops']);
    const { uploadId } = await context.params;
    const body = confirmMenuSchema.parse(await req.json());
    const supabase = getSupabaseAdmin();

    const { data: upload, error: uploadErr } = await supabase
      .from('menu_uploads')
      .select('*')
      .eq('id', uploadId)
      .maybeSingle();

    if (uploadErr || !upload) {
      throw new ApiRouteError(404, 'ERR_NOT_FOUND', 'Menu upload not found.');
    }

    const typedUpload = upload as MenuUploadDTO;
    if (typedUpload.user_id !== userId && profile.role !== 'ops') {
      throw new ApiRouteError(
        403,
        'ERR_FORBIDDEN',
        'You do not have permission to confirm this menu upload.'
      );
    }

    const nowIso = new Date().toISOString();

    // Replace draft items with explicitly confirmed searchable items
    const { error: delErr } = await supabase
      .from('campus_menu_items')
      .delete()
      .eq('upload_id', uploadId);

    if (delErr) {
      throw new ApiRouteError(
        500,
        'ERR_VALIDATION',
        `Failed to replace draft menu items: ${delErr.message}`
      );
    }

    const rowsToInsert = body.items.map((item) => ({
      upload_id: uploadId,
      campus_id: typedUpload.campus_id,
      source_name: typedUpload.source_name,
      dish_name: item.dish_name,
      price_inr: Math.round(item.price_inr * 100) / 100,
      category: item.category.toLowerCase(),
      diet_type: item.diet_type,
      meal_period: item.meal_period,
      declared_allergens: Array.from(
        new Set(item.declared_allergens.map((a) => a.toLowerCase()))
      ),
      allergen_data_verified: item.allergen_data_verified,
      tags: Array.from(new Set(item.tags.map((t) => t.toLowerCase()))),
      is_confirmed: true,
      last_confirmed_at: nowIso,
    }));

    const { data: insertedItems, error: insErr } = await supabase
      .from('campus_menu_items')
      .insert(rowsToInsert)
      .select('*');

    if (insErr || !insertedItems) {
      throw new ApiRouteError(
        500,
        'ERR_VALIDATION',
        `Failed to save confirmed menu items: ${insErr?.message ?? 'Unknown error'}`
      );
    }

    const { data: updatedUpload, error: updErr } = await supabase
      .from('menu_uploads')
      .update({
        status: 'confirmed',
        confirmed_at: nowIso,
      })
      .eq('id', uploadId)
      .select(
        'id, user_id, campus_id, source_name, file_path, mime_type, status, confirmed_at, retention_expires_at, created_at'
      )
      .single();

    if (updErr || !updatedUpload) {
      throw new ApiRouteError(
        500,
        'ERR_VALIDATION',
        'Failed to mark menu upload as confirmed.'
      );
    }

    const payload: ConfirmMenuResponse = {
      upload: updatedUpload as MenuUploadDTO,
      items: insertedItems as CampusMenuItemDTO[],
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
