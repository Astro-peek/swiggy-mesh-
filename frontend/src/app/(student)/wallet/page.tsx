"use client";
import { Coins } from "lucide-react";
import { useState } from "react";
import { useRead, useApp, useTask } from "@/lib/context";
import { api } from "@/lib/api";
import { stamp } from "@/lib/time";
import { State, Empty } from "@/components/ui";
import { CountUp, SkeletonCards } from "@/components/Polish";
import { useEntrance } from "@/lib/motion";
import type { RedeemPreviewResponse } from "@/types/api";
export default function Wallet() {
  const { t } = useApp(),
    wallet = useRead("wallet"),
    w = wallet.data,
    task = useTask(),
    [subtotal, set] = useState(250),
    [result, show] = useState<{ code: string; data: RedeemPreviewResponse }>(),
    balanceRef = useEntrance<HTMLDivElement>(
      w?.active_balance ?? "loading",
      "success",
    );
  return (
    <>
      <div className="row between">
        <h1>{t("Wallet")}</h1>
      </div>
      {wallet.busy && !w ? (
        <SkeletonCards variant="wallet" />
      ) : (
        <State {...wallet} />
      )}
      {w && (
        <>
          <div ref={balanceRef} className="card balance">
            <div className="row">
              <Coins />
              {t("Available balance")}
            </div>
            <h2 className="metric">
              <CountUp value={w.active_balance} /> {t("Coins")}
            </h2>
            <small>
              {t("No cash value. Non-transferable. 60-day FIFO expiry.")}
            </small>
            {w.expiring_in_7d > 0 && (
              <p className="notice">
                {w.expiring_in_7d} {t("expire within 7 days")}
              </p>
            )}
            <p>
              {w.weekly_redemptions_used}/{w.max_weekly_redemptions}{" "}
              {t("used this week")}
            </p>
          </div>
          <h2>{t("Rewards")}</h2>
          <label>
            {t("Order subtotal (₹)")}
            <input
              type="number"
              min={0}
              max={50000}
              value={subtotal}
              disabled={task.busy}
              onChange={(e) => {
                set(+e.target.value);
                show(undefined);
              }}
            />
          </label>
          <small>{t("Up to 20% or ₹50. Apply at checkout.")}</small>
          <State {...task} />
          {w.catalogue.map((c) => (
            <article className="card planChoice" key={c.code}>
              <b>
                {c.title} · {c.coin_cost} {t("Coins")}
              </b>
              <small>
                {t("Minimum")} ₹{c.min_order_inr}
              </small>
              <button
                className="soft"
                disabled={task.busy || subtotal < 0 || subtotal > 50000}
                onClick={() =>
                  task.run(async () => {
                    show(undefined);
                    show({
                      code: c.code,
                      data: await api("preview", {
                        reward_code: c.code,
                        subtotal_inr: subtotal,
                      }),
                    });
                  })
                }
              >
                {t("Preview discount")}
              </button>
              {result?.code === c.code && (
                <p role="status">
                  {result.data.eligible
                    ? "₹" + result.data.discount_inr
                    : t(result.data.reason || "Unavailable")}
                </p>
              )}
            </article>
          ))}
          <h2>{t("Coin history")}</h2>
          {!w.ledger_history.length && <Empty />}
          {w.ledger_history.map((x) => (
            <div className="row between" key={x.id}>
              <div>
                {t(x.entry_type)}
                <br />
                <small>{stamp(x.created_at)}</small>
              </div>
              <b>
                {x.delta > 0 ? "+" : ""}
                {x.delta}
              </b>
            </div>
          ))}
        </>
      )}
    </>
  );
}
