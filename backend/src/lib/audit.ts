// =============================================================================
// src/lib/audit.ts — Strictly Append-Only Audit Log Writer
// =============================================================================

import type { AuditActorType } from '@/types/api';
import type { Json } from '@/types/database';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function writeAuditLog(params: {
  actorUserId?: string | null;
  actorType: AuditActorType;
  action: string;
  entityType: string;
  entityId: string;
  ruleVersion?: string | null;
  payload?: Record<string, unknown>;
}): Promise<void> {
  const supabase = getSupabaseAdmin();
  const { error } = await supabase.from('audit_logs').insert({
    actor_user_id: params.actorUserId ?? null,
    actor_type: params.actorType,
    action: params.action,
    entity_type: params.entityType,
    entity_id: params.entityId,
    rule_version: params.ruleVersion ?? null,
    payload: (params.payload ?? {}) as NonNullable<Json>,
  });

  if (error) {
    console.error('[AuditLog] Failed to insert audit log:', error);
  }
}
