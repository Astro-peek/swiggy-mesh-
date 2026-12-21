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
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const API_BASE = (
  process.env.VERIFY_API_BASE || 'http://127.0.0.1:3102/api/v1'
).replace(/\/+$/, '');

if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error(
    '[FAIL] Missing NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, or SUPABASE_SERVICE_ROLE_KEY.'
  );
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const results = [];
function record(pass, label, detail = '') {
  results.push({ pass, label, detail });
  const tag = pass ? '[PASS]' : '[FAIL]';
  console.log(`${tag} ${label}${detail ? ` — ${detail}` : ''}`);
}

async function mintJwtForEmail(email) {
  const { data: linkData, error: linkErr } =
    await admin.auth.admin.generateLink({
      type: 'magiclink',
      email,
    });
  if (linkErr || !linkData?.properties?.hashed_token) {
    throw new Error(
      `Failed to generate magiclink for ${email}: ${linkErr?.message ?? 'missing token'}`
    );
  }

  const anonClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: otpData, error: otpErr } = await anonClient.auth.verifyOtp({
    token_hash: linkData.properties.hashed_token,
    type: 'magiclink',
  });
  if (otpErr || !otpData?.session?.access_token || !otpData?.user?.id) {
    throw new Error(
      `Failed to exchange token for ${email}: ${otpErr?.message ?? 'no session'}`
    );
  }

  return {
    userId: otpData.user.id,
    jwt: otpData.session.access_token,
  };
}

async function fetchWithRetry(url, init, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fetch(url, init);
    } catch (err) {
      lastErr = err;
      if (i < attempts - 1) {
        await new Promise((r) => setTimeout(r, 300 * (i + 1)));
      }
    }
  }
  throw lastErr;
}

async function postgrestRequest(path, jwt, init = {}) {
  const res = await fetchWithRetry(`${SUPABASE_URL}/rest/v1${path}`, {
    ...init,
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${jwt}`,
      'Content-Type': 'application/json',
      Connection: 'close',
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, data: json };
}

async function apiRequest(path, jwt, init = {}) {
  const res = await fetchWithRetry(`${API_BASE}${path}`, {
    ...init,
    headers: {
      Connection: 'close',
      ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}),
      ...(init.body && typeof init.body === 'string'
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, data: json };
}

async function verifyRuntimeRlsAndColumnGuard(studentAuth) {
  let allPassed = true;

  // 1. Direct PostgREST SELECT sensitive columns MUST be blocked
  const sensitiveSelect = await postgrestRequest(
    '/profiles?select=holdout_group,risk_flag,deleted_at',
    studentAuth.jwt
  );
  if (sensitiveSelect.status === 401 || sensitiveSelect.status === 403) {
    record(
      true,
      'PostgREST SELECT sensitive profile columns blocked',
      `HTTP ${sensitiveSelect.status}`
    );
  } else {
    allPassed = false;
    record(
      false,
      'PostgREST SELECT sensitive profile columns blocked',
      `Expected 401/403, got HTTP ${sensitiveSelect.status}: ${JSON.stringify(sensitiveSelect.data)}`
    );
  }

  // 2. Direct PostgREST SELECT * MUST be blocked by column privileges
  const wildcardSelect = await postgrestRequest(
    '/profiles?select=*',
    studentAuth.jwt
  );
  if (wildcardSelect.status === 401 || wildcardSelect.status === 403) {
    record(
      true,
      'PostgREST SELECT * on profiles blocked',
      `HTTP ${wildcardSelect.status}`
    );
  } else {
    allPassed = false;
    record(
      false,
      'PostgREST SELECT * on profiles blocked',
      `Expected 401/403, got HTTP ${wildcardSelect.status}`
    );
  }

  // 3. Direct PostgREST SELECT safe columns MUST return only own row
  const safeSelect = await postgrestRequest(
    '/profiles?select=id,phone,full_name,role,campus_id,default_drop_point_id,preferred_lang,date_of_birth,is_adult_verified,created_at,updated_at',
    studentAuth.jwt
  );
  if (
    safeSelect.status === 200 &&
    Array.isArray(safeSelect.data) &&
    safeSelect.data.length === 1 &&
    safeSelect.data[0].id === studentAuth.userId
  ) {
    record(true, 'PostgREST SELECT safe profile columns (own row only)');
  } else {
    allPassed = false;
    record(
      false,
      'PostgREST SELECT safe profile columns (own row only)',
      `HTTP ${safeSelect.status}: ${JSON.stringify(safeSelect.data)}`
    );
  }

  // 4. Direct PostgREST UPDATE role MUST be blocked
  const roleUpdate = await postgrestRequest(
    `/profiles?id=eq.${studentAuth.userId}`,
    studentAuth.jwt,
    {
      method: 'PATCH',
      body: JSON.stringify({ role: 'ops' }),
    }
  );
  if (roleUpdate.status === 401 || roleUpdate.status === 403) {
    record(
      true,
      'PostgREST UPDATE role blocked',
      `HTTP ${roleUpdate.status}`
    );
  } else {
    allPassed = false;
    record(
      false,
      'PostgREST UPDATE role blocked',
      `Expected 401/403, got HTTP ${roleUpdate.status}: ${JSON.stringify(roleUpdate.data)}`
    );
  }

  // 5. Direct PostgREST UPDATE date_of_birth after 18+ verification MUST be blocked by trigger
  const dobUpdate = await postgrestRequest(
    `/profiles?id=eq.${studentAuth.userId}`,
    studentAuth.jwt,
    {
      method: 'PATCH',
      body: JSON.stringify({ date_of_birth: '2011-05-15' }),
    }
  );
  if (dobUpdate.status >= 400) {
    record(
      true,
      'PostgREST UPDATE date_of_birth after verification blocked',
      `HTTP ${dobUpdate.status}`
    );
  } else {
    allPassed = false;
    record(
      false,
      'PostgREST UPDATE date_of_birth after verification blocked',
      `Expected 4xx error, got HTTP ${dobUpdate.status}`
    );
  }

  // 6. Direct PostgREST UPDATE allowed column MUST succeed
  const safeUpdate = await postgrestRequest(
    `/profiles?id=eq.${studentAuth.userId}`,
    studentAuth.jwt,
    {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ preferred_lang: 'en' }),
    }
  );
  if (safeUpdate.status === 200 || safeUpdate.status === 204) {
    record(true, 'PostgREST UPDATE allowed column (preferred_lang)');
  } else {
    allPassed = false;
    record(
      false,
      'PostgREST UPDATE allowed column (preferred_lang)',
      `HTTP ${safeUpdate.status}: ${JSON.stringify(safeUpdate.data)}`
    );
  }

  record(allPassed, 'Runtime RLS + Column Guard');
}

async function verifyBackendApi(studentAuth, opsAuth) {
  // Check API reachability
  try {
    const meRes = await apiRequest('/me', studentAuth.jwt);
    record(
      meRes.status === 200 && meRes.data?.ok === true,
      'API GET /me (student)',
      `HTTP ${meRes.status}`
    );
  } catch (err) {
    record(
      false,
      `API reachable at ${API_BASE}`,
      err instanceof Error ? err.message : String(err)
    );
    return;
  }

  // API DOB guard after 18+ verification
  const dobApi = await apiRequest('/me/profile', studentAuth.jwt, {
    method: 'PATCH',
    body: JSON.stringify({ date_of_birth: '2011-05-15' }),
  });
  record(
    dobApi.status === 403 && dobApi.data?.error?.code === 'ERR_FORBIDDEN',
    'API PATCH /me/profile blocks DOB edit after 18+ verification',
    `HTTP ${dobApi.status} (${dobApi.data?.error?.code})`
  );

  // Discovery allergen/freshness safety
  const discRes = await apiRequest(
    '/discovery/recommendations?meal_period=lunch',
    studentAuth.jwt
  );
  const items = discRes.data?.data?.items ?? [];
  const hasUnverified = items.some((i) => i.allergen_data_verified !== true);
  const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
  const hasStale = items.some(
    (i) => new Date(i.last_confirmed_at).getTime() < cutoffMs
  );
  record(
    discRes.status === 200 && !hasUnverified && !hasStale,
    'API GET /discovery/recommendations safety & 24h freshness',
    `items=${items.length}, unverified=${hasUnverified}, stale=${hasStale}`
  );

  // RBAC on /ops/config
  const opsDenied = await apiRequest('/ops/config', studentAuth.jwt);
  record(
    opsDenied.status === 403,
    'API GET /ops/config rejects student with 403',
    `HTTP ${opsDenied.status}`
  );

  const opsOk = await apiRequest('/ops/config', opsAuth.jwt);
  record(
    opsOk.status === 200 && opsOk.data?.ok === true,
    'API GET /ops/config allows ops',
    `HTTP ${opsOk.status}`
  );

  // Retention cleanup endpoint auth & dry_run
  const cronDenied = await apiRequest('/cron/retention-cleanup?dry_run=true', null);
  record(
    cronDenied.status === 401,
    'API GET /cron/retention-cleanup rejects unauthenticated with 401',
    `HTTP ${cronDenied.status}`
  );

  const cronDryRun = await apiRequest(
    '/cron/retention-cleanup?dry_run=true',
    opsAuth.jwt
  );
  record(
    cronDryRun.status === 200 && cronDryRun.data?.data?.dry_run === true,
    'API GET /cron/retention-cleanup?dry_run=true (ops)',
    `HTTP ${cronDryRun.status}`
  );
}

async function verifySoftDeletedAccount() {
  const { data: users } = await admin
    .from('profiles')
    .select('id, phone, deleted_at')
    .not('deleted_at', 'is', null);

  record(
    Array.isArray(users) && users.length > 0,
    'Soft-deleted DPDP account preserved with deleted_at IS NOT NULL',
    `count=${users?.length ?? 0}`
  );
}

async function main() {
  console.log(`=== Swiggy Mess+ Live Verification ===`);
  console.log(`Supabase: ${SUPABASE_URL}`);
  console.log(`API Base: ${API_BASE}`);

  const studentAuth = await mintJwtForEmail('staging-student1@messplus.invalid');
  const opsAuth = await mintJwtForEmail('staging-ops@messplus.invalid');

  await verifyRuntimeRlsAndColumnGuard(studentAuth);
  await verifyBackendApi(studentAuth, opsAuth);
  await verifySoftDeletedAccount();

  const failed = results.filter((r) => !r.pass);
  console.log(
    `\nSummary: ${results.length - failed.length}/${results.length} checks passed.`
  );
  if (failed.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[FAIL] Unexpected verification error:', err);
  process.exit(1);
});
