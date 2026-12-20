import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type {
  PostSupportMessageResponse,
  RefundDecisionDTO,
  SupportMessageDTO,
  TicketStatus,
} from '@/types/api';
import type {
  CoinLedgerRow,
  OrderRow,
  RefundDecisionRow,
  SupportMessageRow,
  SupportTicketRow,
} from '@/lib/db-types';
import type { Json } from '@/types/database';
import { requireRole } from '@/lib/auth';
import { enforceRateLimit } from '@/lib/rate-limit';
import {
  getSupabaseAdmin,
  rpcGetUser30dRefundStats,
  rpcPostCoinLedgerEntry,
} from '@/lib/supabase';
import { getOpsConfig } from '@/lib/ops-config';
import {
  buildP1SafetyAlert,
  buildSafeDecisionMessage,
  detectFoodSafetyEmergency,
  evaluateRefundPolicy,
  sanitizeReasonCodesForStudent,
} from '@/lib/policy-engine';
import {
  GeminiUnavailableError,
  generateGroundedSupportReply,
} from '@/lib/gemini';
import { issueRazorpayRefund } from '@/lib/razorpay';
import { writeAuditLog } from '@/lib/audit';
import {
  ApiRouteError,
  apiError,
  apiSuccess,
  handleRouteError,
} from '@/lib/response';

const postMessageSchema = z
  .object({
    content: z.string().trim().min(1).max(2000),
    claimed_item_names: z.array(z.string().trim().min(1).max(160)).optional(),
    claim_amount_inr: z.number().min(0).max(10_000).optional(),
  })
  .strict();

function computeAuthoritativeClaimAmount(params: {
  order: OrderRow;
  claimedItemNames: string[];
  requestedAmountInr?: number;
}): number {
  const { order, claimedItemNames, requestedAmountInr } = params;
  const maxOrderTotal = Math.max(0, Number(order.total_payable_inr));

  // If specific items are claimed, sum their authoritative prices from order.items_json
  if (claimedItemNames.length > 0 && Array.isArray(order.items_json)) {
    const wanted = claimedItemNames.map((n) => n.toLowerCase());
    let matchedSum = 0;

    for (const item of order.items_json) {
      const dishLower = String(item.dish_name ?? '').toLowerCase();
      if (
        wanted.some((w) => dishLower.includes(w) || w.includes(dishLower))
      ) {
        matchedSum += Number(item.qty ?? 1) * Number(item.unit_price_inr ?? 0);
      }
    }

    if (matchedSum > 0) {
      return Math.min(maxOrderTotal, Math.round(matchedSum * 100) / 100);
    }
  }

  if (requestedAmountInr !== undefined && requestedAmountInr > 0) {
    return Math.min(maxOrderTotal, Math.round(requestedAmountInr * 100) / 100);
  }

  return maxOrderTotal;
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ ticketId: string }> }
) {
  try {
    const { userId, profile } = await requireRole(req, ['student', 'ops']);
    const { ticketId } = await context.params;

    // Spec rate limit: /support/*/messages (15/min)
    enforceRateLimit({
      key: `support:messages:${userId}`,
      limit: 15,
      windowMs: 60_000,
    });

    const body = postMessageSchema.parse(await req.json());
    const supabase = getSupabaseAdmin();

    const { data: ticketData, error: ticketErr } = await supabase
      .from('support_tickets')
      .select('*')
      .eq('id', ticketId)
      .maybeSingle();

    if (ticketErr || !ticketData) {
      throw new ApiRouteError(
        404,
        'ERR_NOT_FOUND',
        'Support ticket not found.'
      );
    }

    const ticket = ticketData as SupportTicketRow;
    if (ticket.user_id !== userId && profile.role !== 'ops') {
      throw new ApiRouteError(
        403,
        'ERR_FORBIDDEN',
        'You do not have access to this support ticket.'
      );
    }

    // Store user message first
    await supabase.from('support_messages').insert({
      ticket_id: ticketId,
      sender: 'user',
      content: body.content,
      structured_payload: {
        claimed_item_names: body.claimed_item_names ?? [],
        claim_amount_inr: body.claim_amount_inr ?? null,
      },
    });

    // =========================================================================
    // STEP 1: Priority-1 Food Safety Keyword Intercept BEFORE LLM (Zero Latency)
    // =========================================================================
    if (detectFoodSafetyEmergency(body.content)) {
      const safetyAlert = buildP1SafetyAlert();
      const nowIso = new Date().toISOString();

      await supabase
        .from('support_tickets')
        .update({
          priority: 'P1_SAFETY',
          status: 'escalated',
          issue_category: 'food_safety',
          updated_at: nowIso,
        })
        .eq('id', ticketId);

      const { data: sysMsg } = await supabase
        .from('support_messages')
        .insert({
          ticket_id: ticketId,
          sender: 'system',
          content: safetyAlert.message,
          structured_payload: { safety_alert: { ...safetyAlert } } as Json,
        })
        .select('*')
        .single();

      await writeAuditLog({
        actorUserId: userId,
        actorType: 'policy_engine',
        action: 'P1_FOOD_SAFETY_INTERCEPT',
        entityType: 'support_ticket',
        entityId: ticketId,
        ruleVersion: 'v1.0',
        payload: {
          escalate_priority: 'P1_SAFETY',
          llm_bypassed: true,
        },
      });

      const p1Payload: PostSupportMessageResponse = {
        assistant_message: (sysMsg as SupportMessageDTO | null) ?? null,
        safety_alert: safetyAlert,
        refund_decision: null,
        ticket_status: 'escalated',
      };

      return apiSuccess(p1Payload);
    }

    // =========================================================================
    // STEP 2: Grounded Gemini 2.5 Flash Call (Read-Only Facts + Prompt Isolation)
    // =========================================================================
    const [orderRes, historyRes, evidenceRes, opsConfig] = await Promise.all([
      ticket.order_id
        ? supabase
            .from('orders')
            .select('*')
            .eq('id', ticket.order_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      supabase
        .from('support_messages')
        .select('*')
        .eq('ticket_id', ticketId)
        .order('created_at', { ascending: true })
        .limit(12),
      supabase
        .from('evidence_photos')
        .select('id, is_duplicate_hash')
        .eq('ticket_id', ticketId),
      getOpsConfig(),
    ]);

    const order = (orderRes.data as OrderRow | null) ?? null;
    const history = (historyRes.data as SupportMessageRow[] | null) ?? [];
    const evidenceRows = evidenceRes.data ?? [];
    const hasDuplicatePhotoHash = evidenceRows.some((e) =>
      Boolean(e.is_duplicate_hash)
    );

    let deliveryDelayMins: number | null = null;
    if (order?.actual_delivery_at && order?.promised_delivery_at) {
      deliveryDelayMins = Math.max(
        0,
        Math.floor(
          (new Date(order.actual_delivery_at).getTime() -
            new Date(order.promised_delivery_at).getTime()) /
            60_000
        )
      );
    }

    let aiReply;
    try {
      aiReply = await generateGroundedSupportReply({
        userMessage: body.content,
        preferredLanguage: ticket.language,
        history: history.map((m) => ({ sender: m.sender, content: m.content })),
        groundingFacts: {
          order_items: order?.items_json ?? [],
          order_status: order?.status ?? null,
          order_total_inr: order ? Number(order.total_payable_inr) : null,
          delivery_delay_mins: deliveryDelayMins,
          evidence_count: evidenceRows.length,
          published_policy_summary:
            'Eligible delivered-order claims within 24 hours are reviewed by our deterministic policy engine (up to Rs 150 per claim, max 3 auto-refunds or Rs 300 in 30 days). Other claims are escalated to a specialist within 48 hours; there are zero automatic denials. Late deliveries >=20 mins qualify for 100 goodwill coins.',
        },
      });
    } catch (err) {
      if (err instanceof GeminiUnavailableError) {
        // AI Outage Fallback: return 200 with meta.fallback_used = true + ERR_AI_UNAVAILABLE_FALLBACK
        return apiError<PostSupportMessageResponse>(
          200,
          'ERR_AI_UNAVAILABLE_FALLBACK',
          'AI support is temporarily unavailable. Please use the structured ticket form to reach a specialist directly.',
          {
            fallbackUsed: true,
            data: {
              assistant_message: null,
              safety_alert: null,
              refund_decision: null,
              ticket_status: ticket.status,
              fallback_mode: true,
            },
          }
        );
      }
      throw err;
    }

    let ticketStatus: TicketStatus = ticket.status;
    let refundDecisionDto: RefundDecisionDTO | null = null;

    // =========================================================================
    // STEP 3: Deterministic Refund Policy Engine (ZERO AI Refund Authority)
    // =========================================================================
    const claimItems =
      body.claimed_item_names && body.claimed_item_names.length > 0
        ? body.claimed_item_names
        : aiReply.extracted_claim_items;

    const isRefundCategory = [
      'missing_item',
      'wrong_item',
      'spilled_damaged',
    ].includes(aiReply.extracted_issue_category);

    const shouldEvaluatePolicy =
      Boolean(order) &&
      (aiReply.ready_for_policy_engine ||
        body.claim_amount_inr !== undefined ||
        (body.claimed_item_names?.length ?? 0) > 0 ||
        (isRefundCategory && claimItems.length > 0));

    if (shouldEvaluatePolicy && order) {
      const idempotencyKey = `refund:${ticketId}`;

      // Check idempotent existing refund decision for this ticket
      const { data: existingDec } = await supabase
        .from('refund_decisions')
        .select('*')
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();

      if (existingDec) {
        const decRow = existingDec as RefundDecisionRow;
        refundDecisionDto = {
          id: decRow.id,
          ticket_id: decRow.ticket_id,
          order_id: decRow.order_id,
          rule_version: decRow.rule_version,
          decision: decRow.decision,
          claim_amount_inr: Number(decRow.claim_amount_inr),
          approved_amount_inr: Number(decRow.approved_amount_inr),
          reason_codes: sanitizeReasonCodesForStudent(
            decRow.reason_codes ?? []
          ),
          razorpay_refund_id: decRow.razorpay_refund_id,
          decided_at: decRow.decided_at,
          message: buildSafeDecisionMessage({
            decision: decRow.decision,
            approved_amount_inr: Number(decRow.approved_amount_inr),
            rule_version: 'v1.0',
            reason_codes: decRow.reason_codes ?? [],
          }),
        };
      } else {
        const claimAmountInr = computeAuthoritativeClaimAmount({
          order,
          claimedItemNames: claimItems,
          requestedAmountInr: body.claim_amount_inr,
        });

        const stats30d = await rpcGetUser30dRefundStats(userId);
        const policyResult = await evaluateRefundPolicy({
          opsConfig,
          isFoodSafety:
            ticket.priority === 'P1_SAFETY' ||
            aiReply.extracted_issue_category === 'food_safety',
          user: { risk_flag: profile.risk_flag },
          hasDuplicatePhotoHash,
          order: {
            status: order.status,
            actual_delivery_at: order.actual_delivery_at,
          },
          claimAmountInr,
          stats30d,
        });

        let razorpayRefundId: string | null = null;
        if (policyResult.decision === 'APPROVE') {
          const rzpRefund = await issueRazorpayRefund({
            amountInr: policyResult.approved_amount_inr,
            idempotencyKey,
            notes: {
              ticket_id: ticketId,
              order_id: order.id,
              user_id: userId,
            },
          });
          razorpayRefundId = rzpRefund.refund_id;
          ticketStatus = 'auto_approved';

          // Update order status & reverse earned coins if any (non-negative safe)
          await supabase
            .from('orders')
            .update({ status: 'refunded' })
            .eq('id', order.id);

          const { data: earnedEntry } = await supabase
            .from('coin_ledger')
            .select('*')
            .eq('ref_type', 'order')
            .eq('ref_id', order.id)
            .eq('entry_type', 'order_earn')
            .maybeSingle();

          if (earnedEntry && (earnedEntry as CoinLedgerRow).delta > 0) {
            try {
              await rpcPostCoinLedgerEntry({
                userId,
                delta: -Math.abs((earnedEntry as CoinLedgerRow).delta),
                entryType: 'refund_reverse',
                refType: 'order',
                refId: order.id,
                idempotencyKey: `refund_reverse:${order.id}`,
                metadata: { ticket_id: ticketId },
              });
            } catch {
              // Preserve non-negative balance invariant if coins already spent
            }
          }
        } else {
          ticketStatus = 'escalated';
        }

        const { data: savedDecision, error: decErr } = await supabase
          .from('refund_decisions')
          .insert({
            ticket_id: ticketId,
            order_id: order.id,
            user_id: userId,
            rule_version: policyResult.rule_version,
            decision: policyResult.decision,
            claim_amount_inr: claimAmountInr,
            approved_amount_inr: policyResult.approved_amount_inr,
            reason_codes: policyResult.reason_codes,
            razorpay_refund_id: razorpayRefundId,
            idempotency_key: idempotencyKey,
          })
          .select('*')
          .single();

        if (!decErr && savedDecision) {
          const decRow = savedDecision as RefundDecisionRow;
          await writeAuditLog({
            actorUserId: userId,
            actorType: 'policy_engine',
            action: 'REFUND_DECISION',
            entityType: 'refund_decision',
            entityId: decRow.id,
            ruleVersion: policyResult.rule_version,
            payload: {
              ticket_id: ticketId,
              order_id: order.id,
              decision: policyResult.decision,
              claim_amount_inr: claimAmountInr,
              approved_amount_inr: policyResult.approved_amount_inr,
              reason_codes: policyResult.reason_codes,
              has_duplicate_photo_hash: hasDuplicatePhotoHash,
              razorpay_refund_id: razorpayRefundId,
            },
          });

          refundDecisionDto = {
            id: decRow.id,
            ticket_id: decRow.ticket_id,
            order_id: decRow.order_id,
            rule_version: decRow.rule_version,
            decision: decRow.decision,
            claim_amount_inr: Number(decRow.claim_amount_inr),
            approved_amount_inr: Number(decRow.approved_amount_inr),
            reason_codes: sanitizeReasonCodesForStudent(
              policyResult.reason_codes
            ),
            razorpay_refund_id: decRow.razorpay_refund_id,
            decided_at: decRow.decided_at,
            message: buildSafeDecisionMessage(policyResult),
          };
        }
      }
    }

    // Update ticket metadata (language, issue category, status)
    await supabase
      .from('support_tickets')
      .update({
        language: aiReply.detected_language,
        issue_category:
          ticket.issue_category === 'general'
            ? aiReply.extracted_issue_category
            : ticket.issue_category,
        status: ticketStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', ticketId);

    // Final assistant copy strictly defers to deterministic decision message when decided
    const finalAssistantContent = refundDecisionDto
      ? `${aiReply.reply_text}\n\n${refundDecisionDto.message}`
      : aiReply.reply_text;

    const { data: savedMsg } = await supabase
      .from('support_messages')
      .insert({
        ticket_id: ticketId,
        sender: 'assistant',
        content: finalAssistantContent,
        structured_payload: {
          detected_language: aiReply.detected_language,
          extracted_issue_category: aiReply.extracted_issue_category,
          extracted_claim_items: aiReply.extracted_claim_items,
          decision: refundDecisionDto?.decision ?? null,
        },
      })
      .select('*')
      .single();

    const payload: PostSupportMessageResponse = {
      assistant_message: (savedMsg as SupportMessageDTO | null) ?? null,
      safety_alert: null,
      refund_decision: refundDecisionDto,
      ticket_status: ticketStatus,
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
