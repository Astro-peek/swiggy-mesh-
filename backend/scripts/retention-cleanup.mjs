#!/usr/bin/env node
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const backendDir = resolve(__dirname, '..');

function loadEnvLocal() {
  const envPath = resolve(backendDir, '.env.local');
  if (!existsSync(envPath)) return;
  const lines = readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadEnvLocal();

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const apply = process.argv.includes('--apply');

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error(
    '[FAIL] Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.'
  );
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  const nowIso = new Date().toISOString();
  const { data: expiredMenus, error: menuErr } = await admin
    .from('menu_uploads')
    .select('id, file_path')
    .lt('retention_expires_at', nowIso)
    .limit(500);
  if (menuErr) throw new Error(`Failed querying menu_uploads: ${menuErr.message}`);

  const { data: expiredTickets, error: ticketErr } = await admin
    .from('support_tickets')
    .select('id')
    .lt('retention_expires_at', nowIso)
    .limit(500);
  if (ticketErr) throw new Error(`Failed querying support_tickets: ${ticketErr.message}`);

  const { data: expiredEvidence, error: evidenceErr } = await admin
    .from('evidence_photos')
    .select('id, ticket_id, file_path')
    .lt('retention_expires_at', nowIso)
    .limit(500);
  if (evidenceErr) throw new Error(`Failed querying evidence_photos: ${evidenceErr.message}`);

  console.log(
    `[Retention] mode=${apply ? 'APPLY' : 'DRY_RUN'} expired_menus=${expiredMenus?.length ?? 0} expired_tickets=${expiredTickets?.length ?? 0} expired_evidence=${expiredEvidence?.length ?? 0}`
  );

  if (!apply) {
    console.log('Pass --apply to execute deletions, or invoke GET /api/v1/cron/retention-cleanup.');
    return;
  }

  const menuPaths = (expiredMenus ?? [])
    .map((m) => m.file_path)
    .filter(Boolean);
  if (menuPaths.length > 0) {
    const { error } = await admin.storage.from('menu-uploads').remove(menuPaths);
    if (error) throw error;
  }
  if ((expiredMenus?.length ?? 0) > 0) {
    await admin
      .from('menu_uploads')
      .delete()
      .in(
        'id',
        expiredMenus.map((m) => m.id)
      );
  }

  const evidencePaths = (expiredEvidence ?? [])
    .map((e) => e.file_path)
    .filter(Boolean);
  if (evidencePaths.length > 0) {
    const { error } = await admin.storage
      .from('refund-evidence')
      .remove(evidencePaths);
    if (error) throw error;
  }
  if ((expiredEvidence?.length ?? 0) > 0) {
    await admin
      .from('evidence_photos')
      .delete()
      .in(
        'id',
        expiredEvidence.map((e) => e.id)
      );
  }

  if ((expiredTickets?.length ?? 0) > 0) {
    await admin
      .from('support_tickets')
      .delete()
      .in(
        'id',
        expiredTickets.map((t) => t.id)
      );
  }

  const { data: rpcRes, error: rpcErr } = await admin.rpc(
    'run_scheduled_retention_cleanup',
    { p_batch_limit: 500 }
  );
  if (rpcErr && !rpcErr.message?.includes('Could not find the function')) {
    console.warn('[WARN] RPC note:', rpcErr.message);
  } else if (rpcRes) {
    console.log('[Retention] DB cleanup summary:', rpcRes);
  }
}

main().catch((err) => {
  console.error('[FAIL] Retention cleanup error:', err);
  process.exit(1);
});
