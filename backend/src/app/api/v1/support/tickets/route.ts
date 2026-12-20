import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type {
  CreateSupportTicketResponse,
  GetSupportTicketsResponse,
  OrderDTO,
  RefundDecisionDTO,
  SupportEligibleOrderDTO,
  SupportTicketDTO,
} from '@/types/api';
import type {
  OrderRow,
  RefundDecisionRow,
  SupportTicketRow,
} from '@/lib/db-types';
import type { Json } from '@/types/database';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import {
  buildP1SafetyAlert,
  buildSafeDecisionMessage,
  detectFoodSafetyEmergency,
  sanitizeReasonCodesForStudent,
} from '@/lib/policy-engine';
import { writeAuditLog } from '@/lib/audit';
import { ApiRouteError, apiSuccess, handleRouteError } from '@/lib/response';

const createTicketSchema = z
  .object({
    order_id: z.string().uuid().nullable().optional(),
    language: z.enum(['en', 'hi', 'hinglish']).default('en'),
    issue_category: z
      .enum([
        'missing_item',
        'wrong_item',
        'spilled_damaged',
        'late_delivery',
        'food_safety',
        'coin_query',
        'subscription_query',
        'general',
      ])
      .default('general'),
    description: z.string().trim().max(2000).optional(),
    fallback_mode: z.boolean().optional().default(false),
  })
  .strict();

function toStudentRefundDecisionDto(row: RefundDecisionRow): RefundDecisionDTO {
  return {
    id: row.id,
    ticket_id: row.ticket_id,
    order_id: row.order_id,
    rule_version: row.rule_version,
    decision: row.decision,
    claim_amount_inr: Number(row.claim_amount_inr),
    approved_amount_inr: Number(row.approved_amount_inr),
    reason_codes: sanitizeReasonCodesForStudent(row.reason_codes ?? []),
    razorpay_refund_id: row.razorpay_refund_id,
    decided_at: row.decided_at,
    message: buildSafeDecisionMessage({
      decision: row.decision,
      approved_amount_inr: Number(row.approved_amount_inr),
      rule_version: 'v1.0',
      reason_codes: row.reason_codes ?? [],
    }),
  };
}

export async function GET(req: NextRequest) {
  try {
    const { userId } = await requireRole(req, ['student', 'ops']);
    const supabase = getSupabaseAdmin();

    const [ticketsRes, ordersRes] = await Promise.all([
      supabase
        .from('support_tickets')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(30),
      supabase
        .from('orders')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(10),
    ]);

    const tickets = (ticketsRes.data as SupportTicketRow[] | null) ?? [];
    const ticketIds = tickets.map((t) => t.id);

    const latestDecisionByTicket = new Map<string, RefundDecisionDTO>();
    if (ticketIds.length > 0) {
      const { data: decisions } = await supabase
        .from('refund_decisions')
        .select('*')
        .in('ticket_id', ticketIds)
        .order('decided_at', { ascending: false });

      for (const dec of (decisions as RefundDecisionRow[] | null) ?? []) {
        if (!latestDecisionByTicket.has(dec.ticket_id)) {
          latestDecisionByTicket.set(
            dec.ticket_id,
            toStudentRefundDecisionDto(dec)
          );
        }
      }
    }

    const hydratedTickets: SupportTicketDTO[] = tickets.map((t) => ({
      id: t.id,
      user_id: t.user_id,
      order_id: t.order_id,
      language: t.language,
      issue_category: t.issue_category,
      priority: t.priority,
      status: t.status,
      fallback_mode: t.fallback_mode,
      grievance_sla_due_at: t.grievance_sla_due_at,
      created_at: t.created_at,
      updated_at: t.updated_at,
      latest_refund_decision: latestDecisionByTicket.get(t.id) ?? null,
    }));

    const recentOrders: SupportEligibleOrderDTO[] = (
      (ordersRes.data as OrderRow[] | null) ?? []
    ).map((order) => {
      let delayMinutes = 0;
      if (order.actual_delivery_at && order.promised_delivery_at) {
        delayMinutes = Math.max(
          0,
          Math.floor(
            (new Date(order.actual_delivery_at).getTime() -
              new Date(order.promised_delivery_at).getTime()) /
              60_000
          )
        );
      }
      return {
        ...(order as OrderDTO),
        delay_minutes: delayMinutes,
        late_goodwill_eligible:
          delayMinutes >= 20 && !order.late_goodwill_issued,
      };
    });

    const payload: GetSupportTicketsResponse = {
      tickets: hydratedTickets,
      recent_orders: recentOrders,
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { userId } = await requireRole(req, ['student', 'ops']);
    const body = createTicketSchema.parse(await req.json());
    const supabase = getSupabaseAdmin();

    if (body.order_id) {
      const { data: order } = await supabase
        .from('orders')
        .select('id, user_id')
        .eq('id', body.order_id)
        .maybeSingle();

      if (!order || order.user_id !== userId) {
        throw new ApiRouteError(
          404,
          'ERR_NOT_FOUND',
          'Selected order was not found.'
        );
      }
    }

    const isP1Safety =
      body.issue_category === 'food_safety' ||
      (body.description ? detectFoodSafetyEmergency(body.description) : false);

    const now = new Date();
    const slaDueAt = new Date(now.getTime() + 48 * 60 * 60 * 1000).toISOString();
    const retentionExpiresAt = new Date(
      now.getTime() + 90 * 24 * 60 * 60 * 1000
    ).toISOString();

    const initialStatus =
      isP1Safety || body.fallback_mode ? 'escalated' : 'open';
    const initialCategory = isP1Safety ? 'food_safety' : body.issue_category;

    const { data: createdTicket, error: ticketErr } = await supabase
      .from('support_tickets')
      .insert({
        user_id: userId,
        order_id: body.order_id ?? null,
        language: body.language,
        issue_category: initialCategory,
        priority: isP1Safety ? 'P1_SAFETY' : 'NORMAL',
        status: initialStatus,
        fallback_mode: body.fallback_mode,
        grievance_sla_due_at: slaDueAt,
        retention_expires_at: retentionExpiresAt,
      })
      .select('*')
      .single();

    if (ticketErr || !createdTicket) {
      throw new ApiRouteError(
        500,
        'ERR_VALIDATION',
        ticketErr?.message ?? 'Failed to create support ticket.'
      );
    }

    const ticket = createdTicket as SupportTicketRow;

    if (body.description) {
      await supabase.from('support_messages').insert({
        ticket_id: ticket.id,
        sender: 'user',
        content: body.description,
        structured_payload: {
          fallback_mode: body.fallback_mode,
          initial_submission: true,
        },
      });
    }

    let safetyAlert;
    if (isP1Safety) {
      safetyAlert = buildP1SafetyAlert();
      await supabase.from('support_messages').insert({
        ticket_id: ticket.id,
        sender: 'system',
        content: safetyAlert.message,
        structured_payload: { safety_alert: { ...safetyAlert } } as Json,
      });

      await writeAuditLog({
        actorUserId: userId,
        actorType: 'policy_engine',
        action: 'P1_FOOD_SAFETY_INTERCEPT',
        entityType: 'support_ticket',
        entityId: ticket.id,
        ruleVersion: 'v1.0',
        payload: { source: 'ticket_creation' },
      });
    }

    const payload: CreateSupportTicketResponse = {
      ticket: {
        id: ticket.id,
        user_id: ticket.user_id,
        order_id: ticket.order_id,
        language: ticket.language,
        issue_category: ticket.issue_category,
        priority: ticket.priority,
        status: ticket.status,
        fallback_mode: ticket.fallback_mode,
        grievance_sla_due_at: ticket.grievance_sla_due_at,
        created_at: ticket.created_at,
        updated_at: ticket.updated_at,
        latest_refund_decision: null,
      },
      ...(safetyAlert ? { safety_alert: safetyAlert } : {}),
    };

    return apiSuccess(payload, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
