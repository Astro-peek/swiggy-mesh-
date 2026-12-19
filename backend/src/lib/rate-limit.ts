// =============================================================================
// src/lib/rate-limit.ts — Sliding-Window Per-IP / Per-User Rate Limiter
// Spec limits: /menus/upload (5/min), /games/submit (20/min), /support/*/messages (15/min)
// =============================================================================

import type { NextRequest } from 'next/server';
import { ApiRouteError } from '@/lib/response';

interface RateLimitBucket {
  timestamps: number[];
}

const buckets = new Map<string, RateLimitBucket>();
const MAX_BUCKETS = 10_000;

export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  return realIp || 'unknown';
}

export function enforceRateLimit(options: {
  key: string;
  limit: number;
  windowMs?: number;
}): void {
  const windowMs = options.windowMs ?? 60_000;
  const now = Date.now();
  const cutoff = now - windowMs;

  // Bounded memory cleanup to prevent unbounded growth in long-lived instances
  if (buckets.size > MAX_BUCKETS) {
    for (const [k, v] of buckets.entries()) {
      if (v.timestamps.length === 0 || v.timestamps[v.timestamps.length - 1] < cutoff) {
        buckets.delete(k);
      }
    }
  }

  const bucket = buckets.get(options.key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

  if (bucket.timestamps.length >= options.limit) {
    const oldest = bucket.timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    buckets.set(options.key, bucket);
    throw new ApiRouteError(
      429,
      'ERR_RATE_LIMITED',
      'Too many requests. Please try again shortly.',
      {
        headers: {
          'Retry-After': String(retryAfterSec),
        },
      }
    );
  }

  bucket.timestamps.push(now);
  buckets.set(options.key, bucket);
}
