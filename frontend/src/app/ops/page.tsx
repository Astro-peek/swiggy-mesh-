"use client";
import { useState } from "react";
import Image from "next/image";
import { useRead, useApp, useTask } from "@/lib/context";
import { api } from "@/lib/api";
import { stamp, trustedPreview } from "@/lib/time";
import type { OpsConfigDTO, PatchOpsConfigRequest } from "@/types/api";
import { Shell, State, Modal, Empty } from "@/components/ui";
import { Decision } from "@/components/Decision";
const switches = [
  "earning_enabled",
  "redemption_enabled",
  "offers_enabled",
  "auto_refund_enabled",
] as const;
const numbers = [
  ["daily_game_coin_cap", 0, 100],
  ["holdout_percentage", 5, 20],
  ["refund_max_per_claim_inr", 0, 5000],
  ["refund_max_30d_count", 0, 50],
  ["refund_max_30d_inr", 0, 10000],
  ["daily_offer_budget_inr", 0, 1000000],
] as const;
function Controls({
  config: c,
  refresh,
}: {
  config: OpsConfigDTO;
  refresh: () => void;
}) {
  const { t } = useApp(),
    task = useTask(),
    [patch, set] = useState<PatchOpsConfigRequest>();
  return (
    <section className="card">
      <h2>{t("Controls")}</h2>
      <small>{t("Changes may take one minute.")}</small>
      {switches.map((k) => (
        <label className="check toggle" key={k}>
          <input
            type="checkbox"
            checked={c[k]}
            disabled={task.busy}
            onChange={() => set({ [k]: !c[k] })}
          />
          {t(k)}
        </label>
      ))}
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          set(
            Object.fromEntries(
              numbers
                .filter(([k]) => +String(fd.get(k)) !== c[k])
                .map(([k]) => [k, Number(fd.get(k))]),
            ),
          );
        }}
      >
        {numbers.map(([k, min, max]) => (
          <label key={k}>
            {t(k)}
            <input
              name={k}
              required
              type="number"
              min={min}
              max={max}
              defaultValue={c[k]}
            />
          </label>
        ))}
        <button disabled={task.busy}>{t("Review changes")}</button>
      </form>
      {patch && (
        <Modal title={t("Review changes")} close={() => set(undefined)}>
          {!Object.keys(patch).length ? (
            <Empty />
          ) : (
            Object.entries(patch).map(([k, v]) => (
              <p key={k}>
                {t(k)} → {t(String(v))}
              </p>
            ))
          )}
          <State {...task} />
          <button
            disabled={task.busy || !Object.keys(patch).length}
            onClick={() =>
              task.run(async () => {
                await api("update", patch);
                set(undefined);
                refresh();
              })
            }
          >
            {t("Apply changes")}
          </button>
        </Modal>
      )}
    </section>
  );
}
export default function Ops() {
  const { t } = useApp(),
    config = useRead("config"),
    [query, filter] = useState("limit=50"),
    logs = useRead("logs", query),
    data = config.data,
    items = logs.data;
  return (
    <Shell dashboard>
      <h1 className="dashHeading ops">{t("Campus operations")}</h1>
      <State {...config} />
      {data && (
        <div className="grid2 md:grid-cols-3">
          {Object.entries({
            ...data.kpi_summary,
            ...data.kpi_summary.holdout_vs_treatment_lift,
          }).map(([k, v]) =>
            typeof v === "number" ? (
              <article className="card" key={k}>
                {t(k)}
                <b className="metric">
                  {k.endsWith("inr") ? "₹" : ""}
                  {v}
                  {k.endsWith("pct") ? "%" : ""}
                </b>
              </article>
            ) : null,
          )}
        </div>
      )}
      <div className="columns">
        {data && (
          <Controls
            key={data.config.updated_at}
            config={data.config}
            refresh={() => {
              config.retry();
              logs.retry();
            }}
          />
        )}
        <section className="card">
          <h2>{t("Escalations")}</h2>
          <button className="soft" onClick={logs.retry}>
            {t("Refresh")}
          </button>
          {items && !items.escalated_tickets.length && <Empty />}
          {items?.escalated_tickets.map((x) => (
            <details className="card" key={x.ticket.id}>
              <summary>
                {x.student?.full_name} · {t(x.ticket.issue_category)} ·{" "}
                {x.ticket.priority}
              </summary>
              <div className="stack">
                <p>
                  {t(x.ticket.status)} · {stamp(x.ticket.grievance_sla_due_at)}
                </p>
                {x.order_snapshot && (
                  <p>
                    {x.order_snapshot.restaurant_name} ·{" "}
                    {t(x.order_snapshot.status)} · ₹
                    {x.order_snapshot.total_payable_inr} ·{" "}
                    {x.order_snapshot.items_json
                      .map((i) => i.qty + " × " + i.dish_name)
                      .join(", ")}
                  </p>
                )}
                {x.messages.map((m) => (
                  <p className="bubble" key={m.id}>
                    {t(m.sender)} · {m.content}
                  </p>
                ))}
                {x.evidence_photos.map((p) => (
                  <div key={p.id}>
                    {p.signed_url && trustedPreview(p.signed_url) && (
                      <Image
                        src={trustedPreview(p.signed_url)}
                        unoptimized
                        width={180}
                        height={150}
                        alt={t("Photos")}
                      />
                    )}
                    {p.is_duplicate_hash && t("Duplicate evidence")}
                  </div>
                ))}
                {x.refund_decisions.map((d) => (
                  <Decision
                    key={d.id}
                    d={d}
                    due={x.ticket.grievance_sla_due_at}
                    internal
                  />
                ))}
              </div>
            </details>
          ))}
        </section>
      </div>
      <section className="card">
        <h2>{t("Audit log")}</h2>
        <form
          className="row wrap"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            filter(
              new URLSearchParams({
                entity_type: String(f.get("type")),
                limit: String(f.get("limit")),
              }).toString(),
            );
            logs.retry();
          }}
        >
          <label>
            {t("Entity type")}
            <input name="type" />
          </label>
          <label>
            {t("Limit")}
            <input
              type="number"
              min={1}
              max={200}
              required
              defaultValue={50}
              name="limit"
            />
          </label>
          <button>{t("Filter")}</button>
        </form>
        <State {...logs} />
        {items && !items.audit_logs.length ? (
          <Empty />
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-label={t("Audit log")}
            style={{ overflowX: "auto" }}
          >
            <table className="table-fixed min-w-[480px]">
              <thead>
                <tr>
                  {["Date", "Actor", "Action"].map((x) => (
                    <th key={x}>{t(x)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items?.audit_logs.map((l) => (
                  <tr key={l.id}>
                    <td>{stamp(l.created_at)}</td>
                    <td>
                      {t(l.actor_type)} · {l.actor_user_id?.slice(0, 8)}
                    </td>
                    <td>
                      {l.action} · {l.entity_type}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </Shell>
  );
}
