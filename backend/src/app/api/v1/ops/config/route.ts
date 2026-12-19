import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type {
  GetOpsConfigResponse,
  OpsConfigDTO,
  OpsKpiSummaryDTO,
  PatchOpsConfigResponse,
} from '@/types/api';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { getOpsConfig, invalidateOpsConfigCache } from '@/lib/ops-config';
import { getIstToday } from '@/lib/ist';
import { writeAuditLog } from '@/lib/audit';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

const patchOpsConfigSchema = z
  .object({
    earning_enabled: z.boolean().optional(),
    redemption_enabled: z.boolean().optional(),
    offers_enabled: z.boolean().optional(),
    auto_refund_enabled: z.boolean().optional(),
    daily_game_coin_cap: z.number().int().min(0).max(100).optional(),
    holdout_percentage: z.number().int().min(5).max(20).optional(),
    refund_max_per_claim_inr: z.number().int().min(0).max(5000).optional(),
    refund_max_30d_count: z.number().int().min(0).max(50).optional(),
    refund_max_30d_inr: z.number().int().min(0).max(10_000).optional(),
    daily_offer_budget_inr: z.number().int().min(0).max(1_000_000).optional(),
  })
  .strict();

export async function GET(req: NextRequest) {
  try {
    await requireRole(req, ['ops']);
    const supabase = getSupabaseAdmin();
    const todayIst = getIstToday();

    const [
      config,
      refundDecisionsRes,
      escalatedTicketsRes,
      activeSubsRes,
      todayOffersRes,
      profilesRes,
      ordersRes,
    ] = await Promise.all([
      getOpsConfig(true),
      supabase.from('refund_decisions').select('decision'),
      supabase
        .from('support_tickets')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'escalated'),
      supabase
        .from('user_subscriptions')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'active'),
      supabase
        .from('targeted_offers')
        .select('discount_inr')
        .eq('offer_date_ist', todayIst),
      supabase
        .from('profiles')
        .select('id, holdout_group')
        .eq('role', 'student')
        .is('deleted_at', null),
      supabase.from('orders').select('user_id').neq('status', 'cancelled'),
    ]);

    const decisions = refundDecisionsRes.data ?? [];
    const totalRefundDecisions = decisions.length;
    const autoApprovedCount = decisions.filter(
      (d) => d.decision === 'APPROVE'
    ).length;
    const autoResolutionPct =
      totalRefundDecisions > 0
        ? Math.round((autoApprovedCount / totalRefundDecisions) * 1000) / 10
        : 0;

    const todayOffersSpendInr = (todayOffersRes.data ?? []).reduce(
      (sum, o) => sum + Number(o.discount_inr ?? 0),
      0
    );

    // Compute Holdout vs Treatment order lift
    const studentProfiles = profilesRes.data ?? [];
    const orderCountsByUser = new Map<string, number>();
    for (const o of ordersRes.data ?? []) {
      const uid = String(o.user_id);
      orderCountsByUser.set(uid, (orderCountsByUser.get(uid) ?? 0) + 1);
    }

    let treatmentUsers = 0;
    let treatmentOrders = 0;
    let holdoutUsers = 0;
    let holdoutOrders = 0;

    for (const p of studentProfiles) {
      const count = orderCountsByUser.get(String(p.id)) ?? 0;
      if (p.holdout_group) {
        holdoutUsers += 1;
        holdoutOrders += count;
      } else {
        treatmentUsers += 1;
        treatmentOrders += count;
      }
    }

    const treatmentAvg =
      treatmentUsers > 0
        ? Math.round((treatmentOrders / treatmentUsers) * 100) / 100
        : 0;
    const holdoutAvg =
      holdoutUsers > 0
        ? Math.round((holdoutOrders / holdoutUsers) * 100) / 100
        : 0;
    const liftPct =
      holdoutAvg > 0
        ? Math.round(((treatmentAvg - holdoutAvg) / holdoutAvg) * 1000) / 10
        : 0;

    const kpiSummary: OpsKpiSummaryDTO = {
      auto_resolution_pct: autoResolutionPct,
      total_refund_decisions: totalRefundDecisions,
      auto_approved_count: autoApprovedCount,
      escalated_tickets_count: escalatedTicketsRes.count ?? 0,
      active_subscriptions_count: activeSubsRes.count ?? 0,
      today_offers_spend_inr: todayOffersSpendInr,
      holdout_vs_treatment_lift: {
        treatment_avg_orders: treatmentAvg,
        holdout_avg_orders: holdoutAvg,
        lift_pct: liftPct,
      },
    };

    const payload: GetOpsConfigResponse = {
      config: config as OpsConfigDTO,
      kpi_summary: kpiSummary,
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { userId } = await requireRole(req, ['ops']);
    const body = patchOpsConfigSchema.parse(await req.json());

    if (Object.keys(body).length === 0) {
      throw new ApiRouteError(
        400,
        'ERR_VALIDATION',
        'At least one ops_config field must be provided.'
      );
    }

    const beforeConfig = await getOpsConfig(true);
    const supabase = getSupabaseAdmin();

    const { data: updated, error } = await supabase
      .from('ops_config')
      .update({
        ...body,
        updated_by: userId,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1)
      .select('*')
      .single();

    if (error || !updated) {
      throw new ApiRouteError(
        400,
        'ERR_VALIDATION',
        error?.message ?? 'Failed to update ops_config.'
      );
    }

    // Immediately bust the 60s server cache (<= 1-minute kill-switch SLA)
    invalidateOpsConfigCache();

    await writeAuditLog({
      actorUserId: userId,
      actorType: 'ops_admin',
      action: 'OPS_CONFIG_UPDATED',
      entityType: 'ops_config',
      entityId: '1',
      payload: {
        before: beforeConfig,
        after: updated,
        changes: body,
      },
    });

    const payload: PatchOpsConfigResponse = {
      config: updated as OpsConfigDTO,
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
