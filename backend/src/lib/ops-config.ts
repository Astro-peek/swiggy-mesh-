// =============================================================================
// src/lib/ops-config.ts — 60-Second TTL Ops Config Cache (<= 1-Min Kill Switches)
// =============================================================================

import type { OpsConfigRow } from '@/lib/db-types';
import { getSupabaseAdmin } from '@/lib/supabase';

const CACHE_TTL_MS = 60_000;

const DEFAULT_OPS_CONFIG: OpsConfigRow = {
  id: 1,
  earning_enabled: true,
  redemption_enabled: true,
  offers_enabled: true,
  auto_refund_enabled: true,
  daily_game_coin_cap: 10,
  holdout_percentage: 10,
  refund_max_per_claim_inr: 150,
  refund_max_30d_count: 3,
  refund_max_30d_inr: 300,
  daily_offer_budget_inr: 5000,
  updated_by: null,
  updated_at: new Date().toISOString(),
};

let cachedConfig: OpsConfigRow | null = null;
let cacheExpiresAt = 0;

export async function getOpsConfig(forceRefresh = false): Promise<OpsConfigRow> {
  const now = Date.now();
  if (!forceRefresh && cachedConfig && now < cacheExpiresAt) {
    return cachedConfig;
  }

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from('ops_config')
    .select('*')
    .eq('id', 1)
    .maybeSingle();

  if (error || !data) {
    return cachedConfig ?? DEFAULT_OPS_CONFIG;
  }

  cachedConfig = data as OpsConfigRow;
  cacheExpiresAt = now + CACHE_TTL_MS;
  return cachedConfig;
}

/**
 * Immediately clears the in-memory ops_config cache (called on PATCH /api/v1/ops/config).
 */
export function invalidateOpsConfigCache(): void {
  cachedConfig = null;
  cacheExpiresAt = 0;
}
