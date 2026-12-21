// =============================================================================
// src/lib/retention.ts — 90-Day DPDP Retention Cleanup (Storage + Database)
// =============================================================================

import { getSupabaseAdmin } from '@/lib/supabase';
import { writeAuditLog } from '@/lib/audit';
import { getIstToday } from '@/lib/ist';

export interface RetentionCleanupResult {
  dry_run: boolean;
  ran_at: string;
  expired_offers: number;
  expired_qr_passes: number;
  deleted_menu_uploads: number;
  deleted_menu_files: number;
  deleted_evidence_photos: number;
  deleted_evidence_files: number;
  deleted_support_tickets: number;
  storage_errors: string[];
}

const STORAGE_REMOVE_CHUNK_SIZE = 500;

async function removeStoragePathsInChunks(
  bucket: 'menu-uploads' | 'refund-evidence',
  paths: string[],
  storageErrors: string[]
): Promise<Set<string>> {
  const supabase = getSupabaseAdmin();
  const removed = new Set<string>();

  for (let i = 0; i < paths.length; i += STORAGE_REMOVE_CHUNK_SIZE) {
    const chunk = paths.slice(i, i + STORAGE_REMOVE_CHUNK_SIZE);
    const { error } = await supabase.storage.from(bucket).remove(chunk);
    if (error) {
      storageErrors.push(`${bucket}: ${error.message}`);
    } else {
      for (const p of chunk) removed.add(p);
    }
  }

  return removed;
}

/**
 * Executes 90-day DPDP retention cleanup across private Storage buckets
 * (menu-uploads, refund-evidence) and expired database rows while preserving
 * append-only coin_ledger and audit_logs trails.
 */
export async function runRetentionCleanup(options?: {
  dryRun?: boolean;
  batchLimit?: number;
  actorUserId?: string | null;
}): Promise<RetentionCleanupResult> {
  const dryRun = Boolean(options?.dryRun);
  const batchLimit = Math.max(1, Math.min(5000, options?.batchLimit ?? 500));
  const nowIso = new Date().toISOString();
  const supabase = getSupabaseAdmin();
  const storageErrors: string[] = [];

  // 1. Fetch expired menu_uploads (retention_expires_at < now)
  const { data: expiredMenus } = await supabase
    .from('menu_uploads')
    .select('id, file_path')
    .lt('retention_expires_at', nowIso)
    .order('retention_expires_at', { ascending: true })
    .limit(batchLimit);

  const menuRows = (expiredMenus ?? []) as Array<{
    id: string;
    file_path: string | null;
  }>;
  const menuPaths = menuRows
    .map((m) => m.file_path)
    .filter((p): p is string => Boolean(p));

  // 2. Fetch expired support_tickets (retention_expires_at < now)
  const { data: expiredTickets } = await supabase
    .from('support_tickets')
    .select('id')
    .lt('retention_expires_at', nowIso)
    .order('retention_expires_at', { ascending: true })
    .limit(batchLimit);

  const expiredTicketIds = ((expiredTickets ?? []) as Array<{ id: string }>).map(
    (t) => t.id
  );

  // 3. Fetch expired evidence_photos (either own retention expired OR parent ticket expired)
  const { data: expiredOwnEvidence } = await supabase
    .from('evidence_photos')
    .select('id, ticket_id, file_path')
    .lt('retention_expires_at', nowIso)
    .order('retention_expires_at', { ascending: true })
    .limit(batchLimit);

  let ticketEvidence: Array<{
    id: string;
    ticket_id: string;
    file_path: string | null;
  }> = [];
  if (expiredTicketIds.length > 0) {
    const { data: attached } = await supabase
      .from('evidence_photos')
      .select('id, ticket_id, file_path')
      .in('ticket_id', expiredTicketIds);
    ticketEvidence = (attached ?? []) as typeof ticketEvidence;
  }

  const evidenceMap = new Map<
    string,
    { id: string; ticket_id: string; file_path: string | null }
  >();
  for (const row of [
    ...((expiredOwnEvidence ?? []) as typeof ticketEvidence),
    ...ticketEvidence,
  ]) {
    evidenceMap.set(row.id, row);
  }
  const evidenceRows = Array.from(evidenceMap.values());
  const evidencePaths = evidenceRows
    .map((e) => e.file_path)
    .filter((p): p is string => Boolean(p));

  // 4. Count stale issued targeted_offers & meal_redemptions
  const [{ count: staleOffersCount }, { count: staleQrCount }] =
    await Promise.all([
      supabase
        .from('targeted_offers')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'issued')
        .lt('expires_at', nowIso),
      supabase
        .from('meal_redemptions')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'issued')
        .lt('qr_expires_at', nowIso),
    ]);

  if (dryRun) {
    return {
      dry_run: true,
      ran_at: nowIso,
      expired_offers: staleOffersCount ?? 0,
      expired_qr_passes: staleQrCount ?? 0,
      deleted_menu_uploads: menuRows.length,
      deleted_menu_files: menuPaths.length,
      deleted_evidence_photos: evidenceRows.length,
      deleted_evidence_files: evidencePaths.length,
      deleted_support_tickets: expiredTicketIds.length,
      storage_errors: [],
    };
  }

  // 5. Remove private Storage files FIRST via Storage API (never leave orphaned S3 files)
  const removedMenuPaths =
    menuPaths.length > 0
      ? await removeStoragePathsInChunks('menu-uploads', menuPaths, storageErrors)
      : new Set<string>();

  const removedEvidencePaths =
    evidencePaths.length > 0
      ? await removeStoragePathsInChunks(
          'refund-evidence',
          evidencePaths,
          storageErrors
        )
      : new Set<string>();

  // 6. Delete DB rows whose storage objects were cleaned (or had no file_path)
  const safeMenuIds = menuRows
    .filter((m) => !m.file_path || removedMenuPaths.has(m.file_path))
    .map((m) => m.id);

  let deletedMenuUploads = 0;
  if (safeMenuIds.length > 0) {
    const { data: deletedMenus } = await supabase
      .from('menu_uploads')
      .delete()
      .in('id', safeMenuIds)
      .select('id');
    deletedMenuUploads = deletedMenus?.length ?? 0;
  }

  const failedEvidenceTickets = new Set<string>();
  const safeEvidenceIds: string[] = [];
  for (const row of evidenceRows) {
    if (!row.file_path || removedEvidencePaths.has(row.file_path)) {
      safeEvidenceIds.push(row.id);
    } else {
      failedEvidenceTickets.add(row.ticket_id);
    }
  }

  let deletedEvidencePhotos = 0;
  if (safeEvidenceIds.length > 0) {
    const { data: deletedEvidence } = await supabase
      .from('evidence_photos')
      .delete()
      .in('id', safeEvidenceIds)
      .select('id');
    deletedEvidencePhotos = deletedEvidence?.length ?? 0;
  }

  const safeTicketIds = expiredTicketIds.filter(
    (id) => !failedEvidenceTickets.has(id)
  );
  let deletedSupportTickets = 0;
  if (safeTicketIds.length > 0) {
    const { data: deletedTickets } = await supabase
      .from('support_tickets')
      .delete()
      .in('id', safeTicketIds)
      .select('id');
    deletedSupportTickets = deletedTickets?.length ?? 0;
  }

  // 7. Expire overdue issued targeted_offers and meal_redemptions
  const [{ data: updatedOffers }, { data: updatedQrs }] = await Promise.all([
    supabase
      .from('targeted_offers')
      .update({ status: 'expired' })
      .eq('status', 'issued')
      .lt('expires_at', nowIso)
      .select('id'),
    supabase
      .from('meal_redemptions')
      .update({ status: 'expired' })
      .eq('status', 'issued')
      .lt('qr_expires_at', nowIso)
      .select('id'),
  ]);

  const result: RetentionCleanupResult = {
    dry_run: false,
    ran_at: nowIso,
    expired_offers: updatedOffers?.length ?? 0,
    expired_qr_passes: updatedQrs?.length ?? 0,
    deleted_menu_uploads: deletedMenuUploads,
    deleted_menu_files: removedMenuPaths.size,
    deleted_evidence_photos: deletedEvidencePhotos,
    deleted_evidence_files: removedEvidencePaths.size,
    deleted_support_tickets: deletedSupportTickets,
    storage_errors: storageErrors,
  };

  const totalAffected =
    result.expired_offers +
    result.expired_qr_passes +
    result.deleted_menu_uploads +
    result.deleted_evidence_photos +
    result.deleted_support_tickets;

  if (totalAffected > 0 || storageErrors.length > 0) {
    await writeAuditLog({
      actorUserId: options?.actorUserId ?? null,
      actorType: options?.actorUserId ? 'ops_admin' : 'system',
      action: 'RETENTION_CLEANUP_EXECUTED',
      entityType: 'retention_job',
      entityId: getIstToday(),
      payload: result as unknown as Record<string, unknown>,
    });
  }

  return result;
}
