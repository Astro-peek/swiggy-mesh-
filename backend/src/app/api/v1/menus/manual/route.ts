import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type { CampusMenuItemDTO, ManualMenuResponse } from '@/types/api';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

const manualItemSchema = z.object({
  dish_name: z.string().trim().min(1).max(160),
  price_inr: z.number().min(0).max(5000),
  category: z.string().trim().min(1).max(40).default('main'),
  diet_type: z.enum(['veg', 'vegan', 'jain', 'eggetarian', 'non_veg']),
  meal_period: z.enum(['breakfast', 'lunch', 'snacks', 'dinner', 'all_day']),
  declared_allergens: z.array(z.string().trim().min(1).max(60)).default([]),
  allergen_data_verified: z.boolean(),
  tags: z.array(z.string().trim().min(1).max(60)).optional().default([]),
});

const manualMenuSchema = z
  .object({
    campus_id: z.string().uuid(),
    source_name: z.string().trim().min(1).max(120),
    items: z.array(manualItemSchema).min(1).max(200),
  })
  .strict();

export async function POST(req: NextRequest) {
  try {
    const { userId } = await requireRole(req, ['student', 'ops']);
    const body = manualMenuSchema.parse(await req.json());
    const supabase = getSupabaseAdmin();
    const nowIso = new Date().toISOString();

    const { data: upload, error: uploadErr } = await supabase
      .from('menu_uploads')
      .insert({
        user_id: userId,
        campus_id: body.campus_id,
        source_name: body.source_name,
        file_path: null,
        mime_type: 'manual',
        status: 'confirmed',
        confirmed_at: nowIso,
      })
      .select('id')
      .single();

    if (uploadErr || !upload) {
      throw new ApiRouteError(
        400,
        'ERR_VALIDATION',
        uploadErr?.message ?? 'Failed to create manual menu entry.'
      );
    }

    const rowsToInsert = body.items.map((item) => ({
      upload_id: upload.id as string,
      campus_id: body.campus_id,
      source_name: body.source_name,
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

    const { data: insertedItems, error: itemsErr } = await supabase
      .from('campus_menu_items')
      .insert(rowsToInsert)
      .select('*');

    if (itemsErr || !insertedItems) {
      throw new ApiRouteError(
        500,
        'ERR_VALIDATION',
        itemsErr?.message ?? 'Failed to save manual menu items.'
      );
    }

    const payload: ManualMenuResponse = {
      upload_id: upload.id as string,
      items: insertedItems as CampusMenuItemDTO[],
    };

    return apiSuccess(payload, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
