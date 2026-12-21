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
const confirm = process.argv.includes('--confirm');

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error(
    '[FAIL] Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.'
  );
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function listAllStagingUsers() {
  const users = [];
  let page = 1;
  while (true) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (error) throw error;
    const batch = data?.users ?? [];
    for (const u of batch) {
      if (u.email && u.email.endsWith('@messplus.invalid')) {
        users.push(u);
      }
    }
    if (batch.length < 200) break;
    page += 1;
  }
  return users;
}

async function removeUserStorageFolder(bucket, userId) {
  const { data: items } = await admin.storage.from(bucket).list(userId, {
    limit: 1000,
  });
  if (!items || items.length === 0) return 0;

  const paths = [];
  for (const entry of items) {
    if (entry.id === null) {
      // Nested folder (e.g. refund-evidence/{userId}/{ticketId}/file)
      const { data: nested } = await admin.storage
        .from(bucket)
        .list(`${userId}/${entry.name}`, { limit: 1000 });
      for (const n of nested ?? []) {
        paths.push(`${userId}/${entry.name}/${n.name}`);
      }
    } else {
      paths.push(`${userId}/${entry.name}`);
    }
  }

  if (paths.length === 0) return 0;
  const { error } = await admin.storage.from(bucket).remove(paths);
  if (error) {
    throw new Error(`Storage cleanup failed in ${bucket}: ${error.message}`);
  }
  return paths.length;
}

async function main() {
  console.log(
    `=== Swiggy Mess+ Staging Cleanup (${confirm ? 'EXECUTE' : 'DRY RUN — pass --confirm to delete'}) ===`
  );

  const stagingUsers = await listAllStagingUsers();
  const stagingUserIds = stagingUsers.map((u) => u.id);

  const { data: stagingMenus, error: menusErr } = await admin
    .from('campus_menu_items')
    .select('id, source_name, dish_name')
    .ilike('source_name', 'Staging%');
  if (menusErr) throw new Error(`Failed querying campus_menu_items: ${menusErr.message}`);

  const { data: stagingKitchens, error: kitchensErr } = await admin
    .from('partner_kitchens')
    .select('id, name')
    .ilike('name', '%(Staging)%');
  if (kitchensErr) throw new Error(`Failed querying partner_kitchens: ${kitchensErr.message}`);

  console.log(`Found ${stagingUsers.length} @messplus.invalid auth users:`);
  for (const u of stagingUsers) {
    console.log(`  - ${u.email} (${u.id})`);
  }
  console.log(`Found ${stagingMenus?.length ?? 0} staging campus_menu_items.`);
  console.log(`Found ${stagingKitchens?.length ?? 0} staging partner_kitchens.`);

  if (!confirm) {
    console.log(
      '\nDry run complete. Re-run with `node backend/scripts/cleanup-staging.mjs --confirm` prior to production cutover.'
    );
    return;
  }

  // 1. Delete staging menu items & staging partner kitchens
  if ((stagingMenus?.length ?? 0) > 0) {
    await admin
      .from('campus_menu_items')
      .delete()
      .ilike('source_name', 'Staging%');
  }

  // Unlink partner_kitchens.owner_user_id for staging users and delete staging kitchens
  if (stagingUserIds.length > 0) {
    await admin
      .from('partner_kitchens')
      .update({ owner_user_id: null })
      .in('owner_user_id', stagingUserIds);
  }
  if ((stagingKitchens?.length ?? 0) > 0) {
    await admin
      .from('partner_kitchens')
      .delete()
      .ilike('name', '%(Staging)%');
  }

  // 2. Remove private storage objects and delete staging users
  for (const u of stagingUsers) {
    const removedMenuFiles = await removeUserStorageFolder('menu-uploads', u.id);
    const removedEvidenceFiles = await removeUserStorageFolder(
      'refund-evidence',
      u.id
    );
    const { error: delErr } = await admin.auth.admin.deleteUser(u.id);
    if (delErr) {
      console.error(`[WARN] Failed to delete auth user ${u.email}: ${delErr.message}`);
    } else {
      console.log(
        `[CLEANED] ${u.email} (menuFiles=${removedMenuFiles}, evidenceFiles=${removedEvidenceFiles})`
      );
    }
  }

  console.log('\nStaging cleanup completed.');
}

main().catch((err) => {
  console.error('[FAIL] Cleanup failed:', err);
  process.exit(1);
});
