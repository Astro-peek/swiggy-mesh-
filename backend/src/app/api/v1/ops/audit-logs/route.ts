import type { NextRequest } from 'next/server';
import type {
  AuditLogDTO,
  EscalatedTicketHandoffDTO,
  GetOpsAuditLogsResponse,
  OpsRefundDecisionDTO,
  OrderDTO,
  SupportMessageDTO,
} from '@/types/api';
import type {
  EvidencePhotoRow,
  OrderRow,
  ProfileRow,
  RefundDecisionRow,
  SupportMessageRow,
  SupportTicketRow,
} from '@/lib/db-types';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { buildSafeDecisionMessage } from '@/lib/policy-engine';
import { apiSuccess, handleRouteError } from '@/lib/response';

export async function GET(req: NextRequest) {
  try {
    await requireRole(req, ['ops']);
    const supabase = getSupabaseAdmin();

    const searchParams = req.nextUrl.searchParams;
    const rawLimit = Number(searchParams.get('limit') ?? 50);
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(200, Math.floor(rawLimit)))
      : 50;
    const entityType = (searchParams.get('entity_type') ?? '').trim();

    let auditQuery = supabase
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (entityType) {
      auditQuery = auditQuery.eq('entity_type', entityType);
    }

    const [auditRes, escalatedRes] = await Promise.all([
      auditQuery,
      supabase
        .from('support_tickets')
        .select('*')
        .eq('status', 'escalated')
        .order('priority', { ascending: true }) // P1_SAFETY sorts before NORMAL alphabetically (N < P? Actually N < P, so sort explicitly below)
        .order('created_at', { ascending: false })
        .limit(50),
    ]);

    const escalatedRows = (
      (escalatedRes.data as SupportTicketRow[] | null) ?? []
    ).sort((a, b) => {
      if (a.priority !== b.priority) {
        return a.priority === 'P1_SAFETY' ? -1 : 1;
      }
      return (
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    });

    const ticketIds = escalatedRows.map((t) => t.id);
    const orderIds = Array.from(
      new Set(
        escalatedRows
          .map((t) => t.order_id)
          .filter((id): id is string => Boolean(id))
      )
    );
    const studentIds = Array.from(new Set(escalatedRows.map((t) => t.user_id)));

    const [msgsRes, photosRes, decisionsRes, ordersRes, studentsRes] =
      ticketIds.length > 0
        ? await Promise.all([
            supabase
              .from('support_messages')
              .select('*')
              .in('ticket_id', ticketIds)
              .order('created_at', { ascending: true }),
            supabase
              .from('evidence_photos')
              .select('*')
              .in('ticket_id', ticketIds)
              .order('created_at', { ascending: true }),
            supabase
              .from('refund_decisions')
              .select('*')
              .in('ticket_id', ticketIds)
              .order('decided_at', { ascending: false }),
            orderIds.length > 0
              ? supabase.from('orders').select('*').in('id', orderIds)
              : Promise.resolve({ data: [] }),
            studentIds.length > 0
              ? supabase
                  .from('profiles')
                  .select('id, full_name, phone, risk_flag')
                  .in('id', studentIds)
              : Promise.resolve({ data: [] }),
          ])
        : [
            { data: [] },
            { data: [] },
            { data: [] },
            { data: [] },
            { data: [] },
          ];

    const msgsByTicket = new Map<string, SupportMessageDTO[]>();
    for (const m of (msgsRes.data as SupportMessageRow[] | null) ?? []) {
      const list = msgsByTicket.get(m.ticket_id) ?? [];
      list.push(m as SupportMessageDTO);
      msgsByTicket.set(m.ticket_id, list);
    }

    const decisionsByTicket = new Map<string, OpsRefundDecisionDTO[]>();
    for (const d of (decisionsRes.data as RefundDecisionRow[] | null) ?? []) {
      const list = decisionsByTicket.get(d.ticket_id) ?? [];
      list.push({
        id: d.id,
        ticket_id: d.ticket_id,
        order_id: d.order_id,
        rule_version: d.rule_version,
        decision: d.decision,
        claim_amount_inr: Number(d.claim_amount_inr),
        approved_amount_inr: Number(d.approved_amount_inr),
        // Ops sees FULL internal reason_codes for specialist handoff
        reason_codes: d.reason_codes ?? [],
        razorpay_refund_id: d.razorpay_refund_id,
        decided_at: d.decided_at,
        message: buildSafeDecisionMessage({
          decision: d.decision,
          approved_amount_inr: Number(d.approved_amount_inr),
          rule_version: 'v1.0',
          reason_codes: d.reason_codes ?? [],
        }),
      });
      decisionsByTicket.set(d.ticket_id, list);
    }

    const ordersMap = new Map<string, OrderDTO>();
    for (const o of (ordersRes.data as OrderRow[] | null) ?? []) {
      ordersMap.set(o.id, o as OrderDTO);
    }

    const studentsMap = new Map<
      string,
      Pick<ProfileRow, 'id' | 'full_name' | 'phone' | 'risk_flag'>
    >();
    for (const s of (studentsRes.data as Array<
      Pick<ProfileRow, 'id' | 'full_name' | 'phone' | 'risk_flag'>
    > | null) ?? []) {
      studentsMap.set(s.id, s);
    }

    // Hydrate signed URLs for evidence photos (Ops sees is_duplicate_hash flag!)
    const rawPhotos = (photosRes.data as EvidencePhotoRow[] | null) ?? [];
    const photosByTicket = new Map<
      string,
      EscalatedTicketHandoffDTO['evidence_photos']
    >();

    await Promise.all(
      rawPhotos.map(async (photo) => {
        const { data: signed } = await supabase.storage
          .from('refund-evidence')
          .createSignedUrl(photo.file_path, 900);

        const list = photosByTicket.get(photo.ticket_id) ?? [];
        list.push({
          id: photo.id,
          signed_url: signed?.signedUrl ?? null,
          is_duplicate_hash: photo.is_duplicate_hash,
          created_at: photo.created_at,
        });
        photosByTicket.set(photo.ticket_id, list);
      })
    );

    const escalatedTickets: EscalatedTicketHandoffDTO[] = escalatedRows.map(
      (t) => ({
        ticket: {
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
          latest_refund_decision:
            (decisionsByTicket.get(t.id) ?? [])[0] ?? null,
        },
        student: studentsMap.get(t.user_id) ?? null,
        order_snapshot: t.order_id ? (ordersMap.get(t.order_id) ?? null) : null,
        messages: msgsByTicket.get(t.id) ?? [],
        evidence_photos: photosByTicket.get(t.id) ?? [],
        refund_decisions: decisionsByTicket.get(t.id) ?? [],
      })
    );

    const payload: GetOpsAuditLogsResponse = {
      audit_logs: (auditRes.data as AuditLogDTO[] | null) ?? [],
      escalated_tickets: escalatedTickets,
    };

    return apiSuccess(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
