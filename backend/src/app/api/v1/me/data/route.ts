import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type { DeleteMyDataResponse } from '@/types/api';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin, rpcDeleteUserDpdpData } from '@/lib/supabase';
import { apiSuccess, handleRouteError } from '@/lib/response';

const deleteDataSchema = z
  .object({
    confirm: z.literal(true),
  })
  .strict();

export async function DELETE(req: NextRequest) {
  try {
    const { userId } = await requireRole(req, ['student', 'ops']);
    deleteDataSchema.parse(await req.json());

    // Calls atomic DPDP Act 2023 RPC (deletes PII/menus/evidence/messages, anonymizes profile, preserves coin_ledger & writes audit_logs)
    const { deleted_menu_paths, deleted_evidence_paths } =
      await rpcDeleteUserDpdpData(userId);

    const supabase = getSupabaseAdmin();

    // Remove returned private storage files from both private buckets
    if (deleted_menu_paths.length > 0) {
      const { error } = await supabase.storage
        .from('menu-uploads')
        .remove(deleted_menu_paths);
      if (error) {
        console.error('[DPDP] Failed to remove menu-uploads files:', error);
      }
    }

    if (deleted_evidence_paths.length > 0) {
      const { error } = await supabase.storage
        .from('refund-evidence')
        .remove(deleted_evidence_paths);
      if (error) {
        console.error('[DPDP] Failed to remove refund-evidence files:', error);
      }
    }

    const payload: DeleteMyDataResponse = {
      deleted: true,
      deleted_menu_files: deleted_menu_paths.length,
      deleted_evidence_files: deleted_evidence_paths.length,
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
