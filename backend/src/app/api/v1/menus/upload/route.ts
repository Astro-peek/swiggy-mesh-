import { randomUUID } from 'node:crypto';
import type { NextRequest } from 'next/server';
import type { CampusMenuItemDTO, MenuUploadResponse } from '@/types/api';
import type { Json } from '@/types/database';
import { requireRole } from '@/lib/auth';
import { enforceRateLimit } from '@/lib/rate-limit';
import { getSupabaseAdmin } from '@/lib/supabase';
import {
  extractMenuItemsWithGemini,
  GeminiUnavailableError,
} from '@/lib/gemini';
import {
  ApiRouteError,
  apiError,
  apiSuccess,
  handleRouteError,
} from '@/lib/response';

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'application/pdf': 'pdf',
};

export async function POST(req: NextRequest) {
  try {
    const { userId, profile } = await requireRole(req, ['student', 'ops']);

    // Spec rate limit: /menus/upload (5/min)
    enforceRateLimit({
      key: `menus:upload:${userId}`,
      limit: 5,
      windowMs: 60_000,
    });

    const formData = await req.formData();
    const file = formData.get('file');
    const sourceNameRaw = formData.get('source_name');
    const campusIdRaw = formData.get('campus_id');

    if (!(file instanceof File)) {
      throw new ApiRouteError(400, 'ERR_VALIDATION', 'Menu file is required.');
    }

    const sourceName = String(sourceNameRaw ?? '').trim();
    if (!sourceName || sourceName.length > 120) {
      throw new ApiRouteError(
        400,
        'ERR_VALIDATION',
        'source_name is required (1-120 characters).'
      );
    }

    const campusId =
      (campusIdRaw ? String(campusIdRaw).trim() : '') || profile.campus_id;
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!campusId || !uuidRegex.test(campusId)) {
      throw new ApiRouteError(
        400,
        'ERR_VALIDATION',
        'A valid UUID campus_id is required (or set campus_id on your profile).'
      );
    }

    const mimeType = file.type as
      | 'image/jpeg'
      | 'image/png'
      | 'application/pdf';
    const ext = ALLOWED_MIME_EXT[mimeType];
    if (!ext) {
      throw new ApiRouteError(
        400,
        'ERR_VALIDATION',
        'Unsupported file type. Allowed: JPG, PNG, PDF.'
      );
    }

    if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
      throw new ApiRouteError(
        413,
        'ERR_FILE_TOO_LARGE',
        'File must be larger than 0 bytes and at most 10 MB.'
      );
    }

    const uploadId = randomUUID();
    const filePath = `${userId}/${uploadId}.${ext}`;
    const fileBuffer = Buffer.from(await file.arrayBuffer());
    const supabase = getSupabaseAdmin();

    // 1. Upload raw file to private menu-uploads bucket
    const { error: storageError } = await supabase.storage
      .from('menu-uploads')
      .upload(filePath, fileBuffer, {
        contentType: mimeType,
        upsert: false,
      });

    if (storageError) {
      throw new ApiRouteError(
        500,
        'ERR_VALIDATION',
        `Failed to store uploaded menu: ${storageError.message}`
      );
    }

    // 2. Insert initial processing menu_uploads row (90-day retention default in DB)
    const { error: insertUploadErr } = await supabase
      .from('menu_uploads')
      .insert({
        id: uploadId,
        user_id: userId,
        campus_id: campusId,
        source_name: sourceName,
        file_path: filePath,
        mime_type: mimeType,
        status: 'processing',
      });

    if (insertUploadErr) {
      throw new ApiRouteError(
        500,
        'ERR_VALIDATION',
        `Failed to record menu upload: ${insertUploadErr.message}`
      );
    }

    // 3. Issue 15-min signed preview URL (900s per DB spec)
    const { data: signedUrlData } = await supabase.storage
      .from('menu-uploads')
      .createSignedUrl(filePath, 900);
    const signedPreviewUrl = signedUrlData?.signedUrl ?? null;

    // 4. Run Gemini 2.5 Flash OCR (<30s)
    let ocrResult;
    try {
      ocrResult = await extractMenuItemsWithGemini({
        fileBuffer,
        mimeType,
        sourceName,
      });
    } catch (err) {
      await supabase
        .from('menu_uploads')
        .update({ status: 'failed' })
        .eq('id', uploadId);

      if (err instanceof GeminiUnavailableError) {
        return apiError(
          200,
          'ERR_AI_UNAVAILABLE_FALLBACK',
          'Menu OCR is temporarily unavailable. You can enter dishes manually.',
          {
            fallbackUsed: true,
            data: {
              upload_id: uploadId,
              signed_preview_url: signedPreviewUrl,
              draft_items: [],
            },
          }
        );
      }
      throw err;
    }

    // 5. Store raw OCR JSON and unconfirmed draft items (NEVER searchable until confirmed!)
    await supabase
      .from('menu_uploads')
      .update({
        status: 'draft',
        ocr_raw_json: ocrResult.raw as Json,
      })
      .eq('id', uploadId);

    let draftItems: CampusMenuItemDTO[] = [];
    if (ocrResult.items.length > 0) {
      const rowsToInsert = ocrResult.items.map((item) => ({
        upload_id: uploadId,
        campus_id: campusId,
        source_name: sourceName,
        dish_name: item.dish_name,
        price_inr: item.price_inr,
        category: item.category,
        diet_type: item.diet_type,
        meal_period: item.meal_period,
        declared_allergens: item.declared_allergens,
        allergen_data_verified: item.allergen_data_verified,
        tags: item.tags,
        is_confirmed: false,
      }));

      const { data: insertedItems, error: itemsErr } = await supabase
        .from('campus_menu_items')
        .insert(rowsToInsert)
        .select('*');

      if (!itemsErr && insertedItems) {
        draftItems = insertedItems as CampusMenuItemDTO[];
      }
    }

    const payload: MenuUploadResponse = {
      upload_id: uploadId,
      signed_preview_url: signedPreviewUrl,
      draft_items: draftItems,
    };

    return apiSuccess(payload, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
