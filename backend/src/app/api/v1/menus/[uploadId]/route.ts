import type { NextRequest } from 'next/server';
import type {
  CampusMenuItemDTO,
  GetMenuUploadResponse,
  MenuUploadDTO,
} from '@/types/api';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ uploadId: string }> }
) {
  try {
    const { userId, profile } = await requireRole(req, ['student', 'ops']);
    const { uploadId } = await context.params;
    const supabase = getSupabaseAdmin();

    const { data: upload, error: uploadErr } = await supabase
      .from('menu_uploads')
      .select(
        'id, user_id, campus_id, source_name, file_path, mime_type, status, confirmed_at, retention_expires_at, created_at'
      )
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
        'You do not have access to this menu upload.'
      );
    }

    let signedPreviewUrl: string | null = null;
    if (typedUpload.file_path) {
      const { data: signed } = await supabase.storage
        .from('menu-uploads')
        .createSignedUrl(typedUpload.file_path, 900);
      signedPreviewUrl = signed?.signedUrl ?? null;
    }

    const { data: items } = await supabase
      .from('campus_menu_items')
      .select('*')
      .eq('upload_id', uploadId)
      .order('created_at', { ascending: true });

    const payload: GetMenuUploadResponse = {
      upload: typedUpload,
      signed_preview_url: signedPreviewUrl,
      items: (items as CampusMenuItemDTO[] | null) ?? [],
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
