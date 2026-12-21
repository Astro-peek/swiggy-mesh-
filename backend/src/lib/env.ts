// =============================================================================
// src/lib/env.ts — Typed Server Environment Access
// =============================================================================

export interface ServerEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
  geminiApiKey: string;
  geminiModel: string;
  swiggyMcpEndpointUrl: string;
  swiggyMcpDineoutUrl: string;
  swiggyMcpApiKey: string;
  swiggyMcpRefreshToken: string;
  swiggyMcpClientId: string;
  razorpayKeyId: string;
  razorpayKeySecret: string;
  razorpayWebhookSecret: string;
  qrHmacSecret: string;
  cronSecret: string;
}

export function getServerEnv(): ServerEnv {
  return {
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
    supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
    supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
    geminiApiKey: process.env.GEMINI_API_KEY ?? '',
    geminiModel: (process.env.GEMINI_MODEL ?? '').trim() || 'gemini-3.5-flash-lite',
    swiggyMcpEndpointUrl: (process.env.SWIGGY_MCP_ENDPOINT_URL ?? '').trim(),
    swiggyMcpDineoutUrl: (process.env.SWIGGY_MCP_DINEOUT_URL ?? '').trim(),
    swiggyMcpApiKey: (process.env.SWIGGY_MCP_API_KEY ?? '').trim(),
    swiggyMcpRefreshToken: (process.env.SWIGGY_MCP_REFRESH_TOKEN ?? '').trim(),
    swiggyMcpClientId: (process.env.SWIGGY_MCP_CLIENT_ID ?? '').trim(),
    razorpayKeyId: process.env.RAZORPAY_KEY_ID ?? 'rzp_test_messplus_sandbox',
    razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET ?? '',
    razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET ?? '',
    qrHmacSecret:
      process.env.QR_HMAC_SECRET ?? 'messplus-dev-qr-hmac-secret-32-bytes-key!',
    cronSecret: (process.env.CRON_SECRET ?? '').trim(),
  };
}
