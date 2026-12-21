"use client";
import { useEntrance } from "@/lib/motion";
import { useRef, useState, useEffect, useCallback } from "react";
import { useRead, useTask, useApp } from "@/lib/context";
import { api, Failure } from "@/lib/api";
import { day, stamp } from "@/lib/time";
import { CheckCircle2 } from "lucide-react";
import { State, Shell, Empty, Options } from "@/components/ui";
import { CountUp, SkeletonCards } from "@/components/Polish";
import type { RedeemQrResponse } from "@/types/api";
import type { Html5Qrcode, CameraDevice } from "html5-qrcode";
function Camera({ scan }: { scan: (s: string) => void }) {
  const { t } = useApp(),
    [devices, list] = useState<CameraDevice[]>([]),
    [id, select] = useState(""),
    [on, start] = useState(false),
    [ready, set] = useState(false),
    [bad, fail] = useState(false);
  const scanner = useRef<Html5Qrcode | null>(null);
  useEffect(() => {
    if (!on) return;
    let active = true,
      read = false;
    async function open() {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
        throw Error();
      const { Html5Qrcode } = await import("html5-qrcode");
      if (!active) return;
      const reader = new Html5Qrcode("reader", false);
      scanner.current = reader;
      await reader.start(
        id || { facingMode: "environment" },
        { fps: 8 },
        (value) => {
          if (!read && active) {
            read = true;
            start(false);
            scan(value);
          }
        },
        () => {},
      );
      if (!active) {
        if (reader.isScanning) await reader.stop();
        return;
      }
      set(true);
      const cameras = await navigator.mediaDevices.enumerateDevices();
      if (active)
        list(
          cameras
            .filter((c) => c.kind === "videoinput")
            .map((c) => ({ id: c.deviceId, label: c.label })),
        );
    }
    open().catch(() => {
      if (active) {
        fail(true);
        start(false);
      }
    });
    return () => {
      active = false;
      const reader = scanner.current;
      scanner.current = null;
      if (reader?.isScanning) void reader.stop().catch(() => {});
    };
  }, [on, id, scan]);
  return (
    <>
      <div id="reader" className={on && ready ? "scanning" : ""} />
      {bad && (
        <p className="notice" role="alert">
          {t("Camera unavailable. Use HTTPS, grant access or enter a token.")}
        </p>
      )}
      {!!devices.length && (
        <label>
          {t("Camera")}
          <select
            disabled={on}
            value={id}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">{t("Rear preferred")}</option>
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {on && !ready && <State busy />}
      <button
        type="button"
        onClick={() => {
          fail(false);
          set(false);
          start(!on);
        }}
      >
        {on ? t("Stop camera") : t("Scan QR")}
      </button>
    </>
  );
}
export default function Partner() {
  const { t } = useApp(),
    [date, pick] = useState(day()),
    [slot, filter] = useState(""),
    [result, set] = useState<RedeemQrResponse>(),
    summary = useRead("kitchen", "date=" + date),
    task = useTask();
  const { retry } = summary,
    { run } = task;
  const redeem = useCallback(
    (qr_payload: string) => {
      run(async () => {
        set(undefined);
        try {
          const response = await api("redeem", { qr_payload });
          if (
            !response.redemption_id ||
            !response.subscription_id ||
            !Number.isInteger(response.meals_remaining) ||
            !response.meal_slot_id ||
            !Number.isFinite(Date.parse(response.redeemed_at))
          )
            throw new Failure("invalid");
          set(response);
        } finally {
          retry();
        }
      });
    },
    [run, retry],
  );
  const success = useEntrance<HTMLDivElement>(
    result?.redemption_id ?? "waiting",
    "success",
  );
  const rows = summary.data?.summary.filter((r) =>
    r.meal_slot_id.endsWith(slot),
  );
  return (
    <Shell dashboard>
      <h1 className="dashHeading kitchen">{t("Partner kitchen")}</h1>
      <div className="columns">
        <section className="card">
          <h2>{t("Meal pickup")}</h2>
          {!task.busy && <Camera scan={redeem} />}
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              redeem(String(new FormData(form).get("token")));
              form.reset();
            }}
          >
            <label>
              {t("Manual token")}
              <input
                autoComplete="off"
                type="password"
                name="token"
                required
                minLength={10}
                maxLength={2048}
              />
            </label>
            <button className="soft" disabled={task.busy}>
              {t("Redeem meal")}
            </button>
          </form>
          <State {...task} />
          {task.error &&
            ["offline", "network", "timeout", "invalid", "server"].includes(
              task.error.code,
            ) && (
              <p className="notice">
                {t("Result unknown. Check counts before scanning again.")}
              </p>
            )}
          {result && (
            <div
              ref={success}
              className="notice success redeemed"
              role="status"
            >
              <b className="row">
                <CheckCircle2 size={18} color="var(--success)" />
                {t("MEAL REDEEMED")}
              </b>
              <p>
                {result.student_name} · {result.meal_slot_id}
              </p>
              {stamp(result.redeemed_at)} · {t("Remaining")}{" "}
              {result.meals_remaining}
            </div>
          )}
        </section>
        <section className="card">
          <div className="row between">
            <h2>{t("Kitchen summary")}</h2>
            <button className="plain" disabled={summary.busy} onClick={retry}>
              {t("Refresh")}
            </button>
          </div>
          <label>
            {t("Date")}
            <input
              type="date"
              value={date}
              onChange={(e) => pick(e.target.value || day())}
            />
          </label>
          {summary.busy && !summary.data ? (
            <SkeletonCards variant="partner" />
          ) : (
            <State {...summary} />
          )}
          {summary.data && (
            <>
              <p>{summary.data.kitchens.map((k) => k.name).join(", ")}</p>
              <div className="grid grid-cols-3 gap-2">
                {Object.entries(summary.data.totals).map(([k, v]) => (
                  <div key={k}>
                    {t(k)}
                    <p className="metric">
                      <CountUp value={v} />
                    </p>
                  </div>
                ))}
              </div>
              <label>
                {t("Meal")}
                <select value={slot} onChange={(e) => filter(e.target.value)}>
                  <option value="">{t("All")}</option>
                  <Options items={["lunch", "dinner"]} />
                </select>
              </label>
              {!rows?.length && <Empty />}
              {rows?.map((r) => (
                <div key={r.drop_point_id + r.meal_slot_id}>
                  <strong>
                    {r.drop_point_name} · {r.meal_slot_id}
                  </strong>
                  <p>
                    {t("redeemed_count")} {r.redeemed_count}/{r.committed_count}{" "}
                    · {t("pending_count")} {r.pending_count}
                  </p>
                  <progress
                    value={r.redeemed_count}
                    max={r.committed_count || 1}
                    aria-label={r.drop_point_name}
                  />
                </div>
              ))}
            </>
          )}
        </section>
      </div>
    </Shell>
  );
}
