// =============================================================================
// src/lib/response.ts — Canonical ApiResponse<T> Helpers & Error Mapping
// =============================================================================

import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import type { ApiErrorCode, ApiResponse } from '@/types/api';
import { formatIstIso } from '@/lib/ist';

export class ApiRouteError extends Error {
  public readonly status: number;
  public readonly code: ApiErrorCode;
  public readonly details?: unknown;
  public readonly fallbackUsed?: boolean;
  public readonly headers?: Record<string, string>;

  constructor(
    status: number,
    code: ApiErrorCode,
    message: string,
    options?: {
      details?: unknown;
      fallbackUsed?: boolean;
      headers?: Record<string, string>;
    }
  ) {
    super(message);
    this.name = 'ApiRouteError';
    this.status = status;
    this.code = code;
    this.details = options?.details;
    this.fallbackUsed = options?.fallbackUsed;
    this.headers = options?.headers;
  }
}

export function apiSuccess<T>(
  data: T,
  options?: {
    status?: number;
    fallbackUsed?: boolean;
    headers?: Record<string, string>;
  }
): NextResponse<ApiResponse<T>> {
  const meta: ApiResponse<T>['meta'] = {
    request_id: randomUUID(),
    timestamp_ist: formatIstIso(),
  };
  if (options?.fallbackUsed !== undefined) {
    meta.fallback_used = options.fallbackUsed;
  }

  const body: ApiResponse<T> = {
    ok: true,
    data,
    error: null,
    meta,
  };

  return NextResponse.json(body, {
    status: options?.status ?? 200,
    headers: options?.headers,
  });
}

export function apiError<T = null>(
  status: number,
  code: ApiErrorCode,
  message: string,
  options?: {
    details?: unknown;
    data?: T;
    fallbackUsed?: boolean;
    headers?: Record<string, string>;
  }
): NextResponse<ApiResponse<T>> {
  const meta: ApiResponse<T>['meta'] = {
    request_id: randomUUID(),
    timestamp_ist: formatIstIso(),
  };
  if (options?.fallbackUsed !== undefined) {
    meta.fallback_used = options.fallbackUsed;
  }

  const errorObj: NonNullable<ApiResponse<T>['error']> = {
    code,
    message,
  };
  if (options?.details !== undefined) {
    errorObj.details = options.details;
  }

  const body: ApiResponse<T> = {
    ok: false,
    data: (options?.data ?? null) as T | null,
    error: errorObj,
    meta,
  };

  return NextResponse.json(body, {
    status,
    headers: options?.headers,
  });
}

/**
 * Maps PostgreSQL / Supabase RPC exceptions cleanly to canonical ApiRouteError codes.
 */
export function mapPostgresRpcError(pgError: {
  message?: string;
  code?: string;
  details?: string;
}): ApiRouteError {
  const msg = pgError.message ?? 'Database error';

  if (msg.includes('ERR_CUTOFF_PASSED')) {
    return new ApiRouteError(
      400,
      'ERR_CUTOFF_PASSED',
      'Meals must be paused before 8:00 PM IST on the previous day.'
    );
  }
  if (msg.includes('ERR_PAUSE_LIMIT_REACHED')) {
    return new ApiRouteError(
      400,
      'ERR_PAUSE_LIMIT_REACHED',
      'Maximum 7 pauses per subscription plan reached.'
    );
  }
  if (msg.includes('ERR_QR_ALREADY_USED')) {
    return new ApiRouteError(
      409,
      'ERR_QR_ALREADY_USED',
      'This meal QR code has already been redeemed.'
    );
  }
  if (msg.includes('ERR_QR_EXPIRED')) {
    return new ApiRouteError(
      410,
      'ERR_QR_EXPIRED',
      'This meal QR pass has expired. Please generate a fresh pass.'
    );
  }
  if (msg.includes('ERR_INSUFFICIENT_COINS')) {
    return new ApiRouteError(
      400,
      'ERR_INSUFFICIENT_COINS',
      'Insufficient coin balance for this transaction.'
    );
  }
  if (msg.includes('ERR_FORBIDDEN')) {
    return new ApiRouteError(
      403,
      'ERR_FORBIDDEN',
      msg.replace(/^.*ERR_FORBIDDEN:\s*/i, '') ||
        'You do not have permission to perform this action.'
    );
  }
  if (msg.includes('ERR_NOT_FOUND')) {
    return new ApiRouteError(404, 'ERR_NOT_FOUND', 'Requested resource was not found.');
  }
  if (msg.includes('ERR_VALIDATION')) {
    return new ApiRouteError(
      400,
      'ERR_VALIDATION',
      msg.replace(/^.*ERR_VALIDATION:\s*/i, '') || 'Validation failed.'
    );
  }
  if (pgError.code === '23505') {
    return new ApiRouteError(
      409,
      'ERR_IDEMPOTENCY_CONFLICT',
      'This action has already been recorded.'
    );
  }

  return new ApiRouteError(500, 'ERR_VALIDATION', 'Unexpected server error occurred.');
}

export function handleRouteError(err: unknown): NextResponse<ApiResponse<null>> {
  if (err instanceof ApiRouteError) {
    return apiError(err.status, err.code, err.message, {
      details: err.details,
      fallbackUsed: err.fallbackUsed,
      headers: err.headers,
    });
  }

  if (err instanceof ZodError) {
    return apiError(400, 'ERR_VALIDATION', 'Invalid request payload.', {
      details: err.flatten(),
    });
  }

  if (err instanceof SyntaxError) {
    return apiError(400, 'ERR_VALIDATION', 'Malformed JSON body.');
  }

  const pgLike = err as { message?: string; code?: string };
  if (pgLike && typeof pgLike.message === 'string' && pgLike.message.includes('ERR_')) {
    const mapped = mapPostgresRpcError(pgLike);
    return apiError(mapped.status, mapped.code, mapped.message);
  }

  console.error('[API Route Error]', err);
  return apiError(500, 'ERR_VALIDATION', 'An unexpected internal error occurred.');
}
