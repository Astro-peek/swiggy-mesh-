import { createHash, randomUUID } from 'node:crypto';
import type { NextRequest } from 'next/server';
import type { UploadEvidenceResponse } from '@/types/api';
import type { SupportTicketRow } from '@/lib/db-types';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

const MAX_PHOTOS_PER_TICKET = 3;
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ ticketId: string }> }
) {
  try {
    const { userId, profile } = await requireRole(req, ['student', 'ops']);
    const { ticketId } = await context.params;
    const supabase = getSupabaseAdmin();

    // 1. Verify ticket ownership
    const { data: ticketData, error: ticketErr } = await supabase
      .from('support_tickets')
      .select('*')
      .eq('id', ticketId)
      .maybeSingle();

    if (ticketErr || !ticketData) {
      throw new ApiRouteError(
        404,
        'ERR_NOT_FOUND',
        'Support ticket not found.'
      );
    }

    const ticket = ticketData as SupportTicketRow;
    if (ticket.user_id !== userId && profile.role !== 'ops') {
      throw new ApiRouteError(
        403,
        'ERR_FORBIDDEN',
        'You do not have access to this support ticket.'
      );
    }

    // 2. Enforce max 3 evidence photos per ticket
    const { count: existingCount } = await supabase
      .from('evidence_photos')
      .select('id', { count: 'exact', head: true })
      .eq('ticket_id', ticketId);

    if ((existingCount ?? 0) >= MAX_PHOTOS_PER_TICKET) {
      throw new ApiRouteError(
        400,
        'ERR_EVIDENCE_LIMIT',
        'Maximum of 3 evidence photos allowed per support ticket.'
      );
    }

    // 3. Validate multipart file (JPG/PNG <= 10MB)
    const formData = await req.formData();
    const photo = formData.get('photo');

    if (!(photo instanceof File)) {
      throw new ApiRouteError(
        400,
        'ERR_VALIDATION',
        'Evidence photo file is required.'
      );
    }

    const mimeType = photo.type as 'image/jpeg' | 'image/png';
    const ext = ALLOWED_MIME_EXT[mimeType];
    if (!ext) {
      throw new ApiRouteError(
        400,
        'ERR_VALIDATION',
        'Only JPG and PNG evidence photos are accepted.'
      );
    }

    if (photo.size <= 0 || photo.size > MAX_FILE_BYTES) {
      throw new ApiRouteError(
        413,
        'ERR_FILE_TOO_LARGE',
        'Evidence photo must be at most 10 MB.'
      );
    }

    // 4. Compute SHA-256 buffer hash server-side and check global duplicates (cross-ticket & cross-user)
    const buffer = Buffer.from(await photo.arrayBuffer());
    const sha256Hash = createHash('sha256').update(buffer).digest('hex');

    const { count: duplicateCount } = await supabase
      .from('evidence_photos')
      .select('id', { count: 'exact', head: true })
      .eq('sha256_hash', sha256Hash);

    const isDuplicateHash = (duplicateCount ?? 0) > 0;

    // 5. Upload to private refund-evidence bucket at {user_id}/{ticket_id}/{photo_id}.{ext}
    const photoId = randomUUID();
    const filePath = `${userId}/${ticketId}/${photoId}.${ext}`;

    const { error: uploadErr } = await supabase.storage
      .from('refund-evidence')
      .upload(filePath, buffer, {
        contentType: mimeType,
        upsert: false,
      });

    if (uploadErr) {
      throw new ApiRouteError(
        500,
        'ERR_VALIDATION',
        `Failed to upload evidence photo: ${uploadErr.message}`
      );
    }

    const retentionExpiresAt = new Date(
      Date.now() + 90 * 24 * 60 * 60 * 1000
    ).toISOString();

    const { error: insertErr } = await supabase.from('evidence_photos').insert({
      id: photoId,
      ticket_id: ticketId,
      user_id: userId,
      file_path: filePath,
      mime_type: mimeType,
      file_size_bytes: photo.size,
      sha256_hash: sha256Hash,
      is_duplicate_hash: isDuplicateHash,
      retention_expires_at: retentionExpiresAt,
    });

    if (insertErr) {
      throw new ApiRouteError(
        500,
        'ERR_VALIDATION',
        `Failed to record evidence photo: ${insertErr.message}`
      );
    }

    const { data: signed } = await supabase.storage
      .from('refund-evidence')
      .createSignedUrl(filePath, 900);

    // FRAUD NEUTRALITY INVARIANT: NEVER expose is_duplicate_hash or fraud flag to student!
    const payload: UploadEvidenceResponse = {
      photo_id: photoId,
      signed_url: signed?.signedUrl ?? '',
    };

    return apiSuccess(payload, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
