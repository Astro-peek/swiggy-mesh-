"use client";
import type { OpsRefundDecisionDTO, RefundDecisionDTO } from "@/types/api";
import { stamp } from "@/lib/time";
import { useApp } from "@/lib/context";

export function Decision({
  d,
  due,
  internal = false,
}: {
  d: RefundDecisionDTO | OpsRefundDecisionDTO;
  due?: string;
  internal?: boolean;
}) {
  const { t } = useApp(),
    ok = d.decision === "APPROVE";
  return (
    <div role="alert" className={"notice " + (ok ? "success" : "")}>
      <b>
        {ok
          ? t("Refund approved") + " · ₹" + d.approved_amount_inr
          : t("Sent to a support specialist")}
      </b>
      <p>{d.message}</p>
      <small>
        {internal && "rule_version" in d && d.rule_version
          ? `${d.rule_version} · `
          : ""}
        {ok ? d.razorpay_refund_id || t("Refunded") : stamp(due)}
      </small>
    </div>
  );
}
