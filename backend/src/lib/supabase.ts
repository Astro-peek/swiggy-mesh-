// =============================================================================
// src/lib/supabase.ts — Service-Role Supabase Admin Client & 6 Atomic RPCs
// =============================================================================

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { CoinLedgerEntryType } from '@/types/api';
import type { Database, Json } from '@/types/database';
import type {
  RpcCoinBalanceResult,
  RpcDeleteDpdpResult,
  RpcPauseSubscriptionResult,
  RpcPostCoinLedgerResult,
  RpcRedeemMealQrResult,
  RpcRefund30dStatsResult,
} from '@/lib/db-types';
import { getServerEnv } from '@/lib/env';
import { mapPostgresRpcError } from '@/lib/response';

let adminClient: SupabaseClient<Database> | null = null;

export function getSupabaseAdmin(): SupabaseClient<Database> {
  if (adminClient) return adminClient;

  const env = getServerEnv();
  const url = env.supabaseUrl || 'https://placeholder.supabase.co';
  const key = env.supabaseServiceRoleKey || 'placeholder-service-role-key';

  adminClient = createClient<Database>(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  return adminClient;
}

// =============================================================================
// 6 Atomic PostgreSQL RPC Wrappers (Matching Database Spec 002_rpc_functions.sql)
// =============================================================================

/**
 * RPC 1: Get Derived Non-Expired Coin Balance (FIFO 60-day aware)
 */
export async function rpcGetUserCoinBalance(
  userId: string
): Promise<RpcCoinBalanceResult> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.rpc('get_user_coin_balance', {
    p_user_id: userId,
  });

  if (error) throw mapPostgresRpcError(error);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    active_balance: Number(row?.active_balance ?? 0),
    expiring_in_7d: Number(row?.expiring_in_7d ?? 0),
  };
}

/**
 * RPC 2: Atomic Append-Only Coin Ledger Writer (Advisory Lock + Idempotency + Non-Negative)
 */
export async function rpcPostCoinLedgerEntry(params: {
  userId: string;
  delta: number;
  entryType: CoinLedgerEntryType;
  idempotencyKey: string;
  refType?: string | null;
  refId?: string | null;
  expiresAt?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<RpcPostCoinLedgerResult> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.rpc('post_coin_ledger_entry', {
    p_user_id: params.userId,
    p_delta: params.delta,
    p_entry_type: params.entryType,
    p_idempotency_key: params.idempotencyKey,
    p_ref_type: params.refType ?? undefined,
    p_ref_id: params.refId ?? undefined,
    p_expires_at: params.expiresAt ?? undefined,
    p_metadata: (params.metadata ?? {}) as Json,
  });

  if (error) throw mapPostgresRpcError(error);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    entry_id: String(row?.entry_id ?? ''),
    new_balance: Number(row?.new_balance ?? 0),
    was_duplicate: Boolean(row?.was_duplicate ?? false),
  };
}

/**
 * RPC 3: Atomic Subscription Meal Pause (8:00 PM IST Prior-Day Cutoff + Max 7 Pauses)
 */
export async function rpcPauseSubscriptionMeal(params: {
  subscriptionId: string;
  userId: string;
  mealDate: string;
}): Promise<RpcPauseSubscriptionResult> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.rpc('pause_subscription_meal', {
    p_subscription_id: params.subscriptionId,
    p_user_id: params.userId,
    p_meal_date: params.mealDate,
  });

  if (error) throw mapPostgresRpcError(error);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    subscription_id: String(row?.subscription_id ?? params.subscriptionId),
    pauses_used: Number(row?.pauses_used ?? 0),
    new_expires_at: String(row?.new_expires_at ?? ''),
  };
}

/**
 * RPC 4: Atomic Partner QR Redemption (Single-Use + Time-Boxed + Credit Decrement)
 */
export async function rpcRedeemMealQr(params: {
  qrTokenHash: string;
  partnerUserId: string;
}): Promise<RpcRedeemMealQrResult> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.rpc('redeem_meal_qr', {
    p_qr_token_hash: params.qrTokenHash,
    p_partner_user_id: params.partnerUserId,
  });

  if (error) throw mapPostgresRpcError(error);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    redemption_id: String(row?.redemption_id ?? ''),
    subscription_id: String(row?.subscription_id ?? ''),
    student_user_id: String(row?.student_user_id ?? ''),
    meal_slot_id: String(row?.meal_slot_id ?? ''),
    meals_remaining: Number(row?.meals_remaining ?? 0),
  };
}

/**
 * RPC 5: Rolling 30-Day Refund Stats for Deterministic Policy Engine
 */
export async function rpcGetUser30dRefundStats(
  userId: string
): Promise<RpcRefund30dStatsResult> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.rpc('get_user_30d_refund_stats', {
    p_user_id: userId,
  });

  if (error) throw mapPostgresRpcError(error);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    approved_count_30d: Number(row?.approved_count_30d ?? 0),
    approved_total_inr_30d: Number(row?.approved_total_inr_30d ?? 0),
  };
}

/**
 * RPC 6: India DPDP Act 2023 In-App Data Deletion (Preserves Append-Only Financial Audit)
 */
export async function rpcDeleteUserDpdpData(
  userId: string
): Promise<RpcDeleteDpdpResult> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.rpc('delete_user_dpdp_data', {
    p_user_id: userId,
  });

  if (error) throw mapPostgresRpcError(error);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    deleted_menu_paths: Array.isArray(row?.deleted_menu_paths)
      ? (row.deleted_menu_paths as string[])
      : [],
    deleted_evidence_paths: Array.isArray(row?.deleted_evidence_paths)
      ? (row.deleted_evidence_paths as string[])
      : [],
  };
}
