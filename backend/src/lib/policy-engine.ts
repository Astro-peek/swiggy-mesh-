// =============================================================================
// src/lib/policy-engine.ts — P1 Food Safety Pre-Check & Deterministic Refund Engine v1.0
// ZERO AUTO-DENIALS IN PILOT (Only APPROVE or ESCALATE)
// NEVER let Gemini decide, promise, or deny a refund.
// =============================================================================

import type { RefundDecisionType, SafetyAlertDTO } from '@/types/api';
import type { OpsConfigRow } from '@/lib/db-types';

const FOOD_SAFETY_REGEX =
  /\b(poison|vomit|vomiting|diarrhea|hospital|allergy|allergic|swelling|rash|glass|plastic|insect|cockroach|worm|blood|bleeding|chok|sick|pet kharab|ulti|keeda|kanch)\b/i;

export function detectFoodSafetyEmergency(text: string): boolean {
  return FOOD_SAFETY_REGEX.test(text);
}

export function buildP1SafetyAlert(): SafetyAlertDTO {
  return {
    severity: 'P1_CRITICAL',
    emergency_number: '112',
    message:
      'STOP EATING IMMEDIATELY. Please seek medical help if you feel unwell. Dial 112 in an emergency. Our safety specialist has been alerted immediately (Priority 1).',
    escalate_priority: 'P1_SAFETY',
  };
}

export interface RefundEvaluationContext {
  opsConfig: OpsConfigRow;
  isFoodSafety: boolean;
  user: {
    risk_flag: boolean;
  };
  hasDuplicatePhotoHash: boolean;
  order: {
    status: string;
    actual_delivery_at: string | null;
  };
  claimAmountInr: number;
  stats30d: {
    approved_count_30d: number;
    approved_total_inr_30d: number;
  };
}

export interface PolicyResult {
  decision: RefundDecisionType;
  approved_amount_inr: number;
  rule_version: 'v1.0';
  reason_codes: string[];
}

export const NEUTRAL_ESCALATION_MESSAGE =
  'We have forwarded your request with full details to a specialist for review within 48 hours.';

export function buildSafeDecisionMessage(result: PolicyResult): string {
  if (result.decision === 'APPROVE') {
    return `Your instant refund of ₹${Math.round(result.approved_amount_inr)} has been approved and initiated.`;
  }
  // Fraud neutrality invariant: NEVER expose duplicate hash, risk_flag, or accuse student of fraud
  return NEUTRAL_ESCALATION_MESSAGE;
}

/**
 * Strips internal fraud/risk-specific reason codes before sending to student UI,
 * while keeping full reason_codes in database & Ops audit logs.
 */
export function sanitizeReasonCodesForStudent(reasonCodes: string[]): string[] {
  return reasonCodes.map((code) => {
    if (code === 'ACCOUNT_RISK_REVIEW' || code === 'EVIDENCE_REVIEW_REQUIRED') {
      return 'SPECIALIST_REVIEW_REQUIRED';
    }
    return code;
  });
}

// DETERMINISTIC POLICY ENGINE (FR-4.2) — ZERO AUTO-DENIALS IN PILOT (Only APPROVE or ESCALATE)
export async function evaluateRefundPolicy(
  ctx: RefundEvaluationContext
): Promise<PolicyResult> {
  const reasons: string[] = [];

  if (!ctx.opsConfig.auto_refund_enabled) {
    reasons.push('KILL_SWITCH_AUTO_REFUND_OFF');
  }
  if (ctx.isFoodSafety) {
    reasons.push('P1_FOOD_SAFETY_MANDATORY_ESCALATION');
  }
  if (ctx.user.risk_flag) {
    reasons.push('ACCOUNT_RISK_REVIEW');
  }
  if (ctx.hasDuplicatePhotoHash) {
    reasons.push('EVIDENCE_REVIEW_REQUIRED'); // Neutral copy!
  }
  if (ctx.order.status !== 'delivered') {
    reasons.push('ORDER_NOT_VERIFIED_DELIVERED');
  }

  if (!ctx.order.actual_delivery_at) {
    reasons.push('CLAIM_WINDOW_EXCEEDED_24H');
  } else {
    const hoursSinceDelivery =
      (Date.now() - new Date(ctx.order.actual_delivery_at).getTime()) / 36e5;
    if (hoursSinceDelivery > 24) {
      reasons.push('CLAIM_WINDOW_EXCEEDED_24H');
    }
  }

  if (ctx.claimAmountInr <= 0) {
    reasons.push('CLAIM_AMOUNT_UNSPECIFIED');
  }

  if (ctx.claimAmountInr > ctx.opsConfig.refund_max_per_claim_inr) {
    reasons.push('EXCEEDS_PER_CLAIM_LIMIT_150');
  }

  // Rolling 30-day limits via RPC get_user_30d_refund_stats()
  if (ctx.stats30d.approved_count_30d >= ctx.opsConfig.refund_max_30d_count) {
    reasons.push('EXCEEDS_30D_COUNT_LIMIT_3');
  }
  if (
    ctx.stats30d.approved_total_inr_30d + ctx.claimAmountInr >
    ctx.opsConfig.refund_max_30d_inr
  ) {
    reasons.push('EXCEEDS_30D_AMOUNT_LIMIT_300');
  }

  if (reasons.length === 0) {
    return {
      decision: 'APPROVE',
      approved_amount_inr: Math.round(ctx.claimAmountInr * 100) / 100,
      rule_version: 'v1.0',
      reason_codes: ['POLICY_AUTO_APPROVED'],
    };
  }

  return {
    decision: 'ESCALATE',
    approved_amount_inr: 0,
    rule_version: 'v1.0',
    reason_codes: reasons,
  };
}
