// =============================================================================
// src/lib/auth.ts — JWT Extraction, Soft-Delete Guard & Role-Based Access Control
// =============================================================================

import type { NextRequest } from 'next/server';
import type { ProfileDTO, UserRole } from '@/types/api';
import type { ProfileRow } from '@/lib/db-types';
import { getSupabaseAdmin } from '@/lib/supabase';
import { ApiRouteError } from '@/lib/response';
import { enforceRateLimit, getClientIp } from '@/lib/rate-limit';

export interface AuthContext {
  userId: string;
  token: string;
  profile: ProfileRow;
}

/**
 * Extracts Supabase JWT from Authorization Bearer header or Supabase auth cookies.
 */
function extractAccessToken(req: NextRequest): string | null {
  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  // Fallback: Supabase browser session cookie (e.g., sb-<ref>-auth-token or sb-access-token)
  const directCookie = req.cookies.get('sb-access-token')?.value;
  if (directCookie) return directCookie;

  for (const cookie of req.cookies.getAll()) {
    if (cookie.name.startsWith('sb-') && cookie.name.endsWith('-auth-token')) {
      try {
        const raw = cookie.value.startsWith('base64-')
          ? Buffer.from(cookie.value.slice(7), 'base64').toString('utf8')
          : cookie.value;
        const parsed = JSON.parse(raw) as
          | { access_token?: string }
          | [string, ...unknown[]];
        if (Array.isArray(parsed) && typeof parsed[0] === 'string') {
          return parsed[0];
        }
        if (
          parsed &&
          typeof parsed === 'object' &&
          'access_token' in parsed &&
          typeof parsed.access_token === 'string'
        ) {
          return parsed.access_token;
        }
      } catch {
        // Ignore malformed cookie and continue searching
      }
    }
  }

  return null;
}

/**
 * Verifies JWT via supabaseAdmin.auth.getUser(token), loads profiles row,
 * rejects soft-deleted accounts (deleted_at IS NOT NULL) with 401 ERR_UNAUTHORIZED,
 * and enforces allowed RBAC roles.
 */
export async function requireRole(
  req: NextRequest,
  allowedRoles: UserRole[] = ['student', 'partner', 'ops']
): Promise<AuthContext> {
  // General per-IP auth throttle (120 req/min) to protect auth verification endpoint
  enforceRateLimit({
    key: `auth:ip:${getClientIp(req)}`,
    limit: 120,
    windowMs: 60_000,
  });

  const token = extractAccessToken(req);
  if (!token) {
    throw new ApiRouteError(
      401,
      'ERR_UNAUTHORIZED',
      'Authentication required. Please sign in.'
    );
  }

  const supabase = getSupabaseAdmin();
  let { data: userData, error: authError } = await supabase.auth.getUser(token);

  // Single fast retry on transient network/5xx blips (never retry genuine 401/403 JWT rejections)
  if (
    authError &&
    (!authError.status ||
      authError.status >= 500 ||
      /fetch failed|network|timeout|ECONNRESET/i.test(authError.message ?? ''))
  ) {
    await new Promise((resolve) => setTimeout(resolve, 150));
    const retry = await supabase.auth.getUser(token);
    userData = retry.data;
    authError = retry.error;
  }

  if (authError || !userData?.user) {
    throw new ApiRouteError(
      401,
      'ERR_UNAUTHORIZED',
      'Invalid or expired session. Please sign in again.'
    );
  }

  const userId = userData.user.id;
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (profileError || !profile) {
    throw new ApiRouteError(
      401,
      'ERR_UNAUTHORIZED',
      'User profile not found. Please sign in again.'
    );
  }

  const typedProfile = profile as ProfileRow;

  // Reject soft-deleted DPDP accounts immediately
  if (typedProfile.deleted_at !== null) {
    throw new ApiRouteError(
      401,
      'ERR_UNAUTHORIZED',
      'This account has been deleted.'
    );
  }

  if (!allowedRoles.includes(typedProfile.role)) {
    throw new ApiRouteError(
      403,
      'ERR_FORBIDDEN',
      'You do not have permission to access this resource.'
    );
  }

  return {
    userId,
    token,
    profile: typedProfile,
  };
}

/**
 * Explicit allowlist serializer for user-facing ProfileDTO.
 * NEVER exposes internal holdout_group or risk_flag to browsers.
 */
export function toPublicProfileDto(row: ProfileRow): ProfileDTO {
  return {
    id: row.id,
    phone: row.phone,
    full_name: row.full_name,
    role: row.role,
    campus_id: row.campus_id,
    default_drop_point_id: row.default_drop_point_id,
    preferred_lang: row.preferred_lang,
    date_of_birth: row.date_of_birth,
    is_adult_verified: Boolean(row.is_adult_verified),
    deleted_at: row.deleted_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}
