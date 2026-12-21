import { timingSafeEqual } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { requireRole } from '@/lib/auth';
import { getServerEnv } from '@/lib/env';
import { runRetentionCleanup } from '@/lib/retention';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

function verifyCronSecret(req: NextRequest): boolean {
  const { cronSecret } = getServerEnv();
  if (!cronSecret) return false;

  const authHeader = req.headers.get('authorization') ?? '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) return false;
  const token = authHeader.slice(7).trim();

  const a = Buffer.from(token, 'utf8');
  const b = Buffer.from(cronSecret, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function authorizeCronOrOps(req: NextRequest): Promise<string | null> {
  if (verifyCronSecret(req)) {
    return null;
  }

  const authHeader = req.headers.get('authorization') ?? '';
  if (!authHeader && req.cookies.getAll().length === 0) {
    throw new ApiRouteError(
      401,
      'ERR_UNAUTHORIZED',
      'Valid CRON_SECRET or ops session is required.'
    );
  }

  const { userId } = await requireRole(req, ['ops']);
  return userId;
}

async function handleRetentionTrigger(req: NextRequest) {
  try {
    const actorUserId = await authorizeCronOrOps(req);
    const searchParams = req.nextUrl.searchParams;
    const dryRun = searchParams.get('dry_run') === 'true';
    const rawLimit = Number(searchParams.get('limit') ?? 500);
    const batchLimit = Number.isFinite(rawLimit) ? rawLimit : 500;

    const result = await runRetentionCleanup({
      dryRun,
      batchLimit,
      actorUserId,
    });

    return apiSuccess(result);
  } catch (err) {
    return handleRouteError(err);
  }
}

// Vercel Cron invokes GET; manual/ops triggers may use POST or GET
export async function GET(req: NextRequest) {
  return handleRetentionTrigger(req);
}

export async function POST(req: NextRequest) {
  return handleRetentionTrigger(req);
}
