import { NextResponse } from 'next/server';
import { getServerEnv } from '@/lib/env';
import { getSupabaseAdmin } from '@/lib/supabase';
import { hasConfiguredWebhookSecret } from '@/lib/razorpay';
import { formatIstIso } from '@/lib/ist';

export async function GET() {
  const env = getServerEnv();
  let dbOk = false;

  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase
      .from('campuses')
      .select('id', { count: 'exact', head: true })
      .limit(1);
    dbOk = !error;
  } catch {
    dbOk = false;
  }

  const body = {
    ok: dbOk,
    status: dbOk ? 'ok' : 'degraded',
    timestamp_ist: formatIstIso(),
    checks: {
      db_ok: dbOk,
      gemini_configured: Boolean(env.geminiApiKey),
      mcp_configured: Boolean(env.swiggyMcpEndpointUrl || env.swiggyMcpDineoutUrl),
      mcp_food_configured: Boolean(env.swiggyMcpEndpointUrl),
      mcp_dineout_configured: Boolean(env.swiggyMcpDineoutUrl),
      mcp_authenticated: Boolean(env.swiggyMcpApiKey),
      razorpay_webhook_configured: hasConfiguredWebhookSecret(),
    },
  };

  return NextResponse.json(body, {
    status: dbOk ? 200 : 503,
    headers: { 'Cache-Control': 'no-store' },
  });
}
