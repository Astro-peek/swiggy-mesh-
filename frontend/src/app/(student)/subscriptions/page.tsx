"use client";
import { selectionFeedback } from "@/lib/motion";
import { useEffect, useRef, useState } from "react";
import { Lockup } from "@/components/Brand";
import { QrCode, ShieldCheck, Sparkles, Clock } from "lucide-react";
import { api, Failure } from "@/lib/api";
import { pay } from "@/lib/payment";
import { day, stamp, countdown } from "@/lib/time";
import {
  useApp,
  useClock,
  useMe,
  useRead,
  useTask,
  useTransaction,
} from "@/lib/context";
import { State, Empty, Modal } from "@/components/ui";
import {
  CountUp,
  CountdownRing,
  SkeletonCards,
  TiltPassCard,
} from "@/components/Polish";
import type {
  ActiveSubscriptionResponse as Active,
  CalculateSavingsResponse,
  GenerateQrTokenResponse,
  PlanCode,
  SubscriptionPlansResponse,
  SubscriptionCheckoutResponse,
} from "@/types/api";
function Invite({ code }: { code: string }) {
  const { t } = useApp(),
    [copied, set] = useState(false);
  return (
    <button
      className="soft"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(code);
          set(true);
        } catch {
          window.prompt(t("Copy code"), code);
        }
      }}
    >
      {code} · {copied ? t("Copied") : t("Copy code")}
    </button>
  );
}
function Calculator() {
  const { t } = useApp(),
    [meals, m] = useState(5),
    [cost, c] = useState(120),
    [result, set] = useState<CalculateSavingsResponse>(),
    [err, fail] = useState<Failure>();
  useEffect(() => {
    const ctl = new AbortController();
    set(undefined);
    fail(undefined);
    const timer = setTimeout(
      () =>
        api(
          "savings",
          { meals_per_week: meals, avg_order_spend_inr: cost },
          { signal: ctl.signal },
        )
          .then((x) => {
            if (!ctl.signal.aborted) set(x);
          })
          .catch((e) => {
            if (!ctl.signal.aborted) fail(e);
          }),
      300,
    );
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [cost, meals]);
  return (
    <section className="card">
      <h2>{t("Monthly savings")}</h2>
      <label>
        {t("Meals per week")} · {meals}
        <input
          type="range"
          min={1}
          max={14}
          value={meals}
          onChange={(e) => m(+e.target.value)}
        />
      </label>
      <label>
        {t("Spend per meal")} · ₹{cost}
        <input
          type="range"
          min={80}
          max={250}
          value={cost}
          onChange={(e) => c(+e.target.value)}
        />
      </label>
      {result?.live_swiggy_benchmark_inr && (
        <div className="benchmarkBar">
          <span className="row" style={{ gap: 6 }}>
            <Sparkles size={15} color="var(--brand)" />
            <span>
              {t("Live Swiggy avg near campus")}:{" "}
              <b>₹{result.live_swiggy_benchmark_inr}</b>
            </span>
          </span>
          {cost !== result.live_swiggy_benchmark_inr && (
            <button
              type="button"
              className="chip"
              onClick={() =>
                c(
                  Math.min(
                    250,
                    Math.max(80, result.live_swiggy_benchmark_inr!),
                  ),
                )
              }
            >
              {t("Use live price")}
            </button>
          )}
        </div>
      )}
      <State busy={!result} error={err} />
      {result && (
        <>
          <b>
            {t("Current spend")}{" "}
            <CountUp prefix="₹" value={result.current_monthly_spend_inr} />
          </b>
          <table className="estimate">
            <thead>
              <tr>
                <th>{t("Plans")}</th>
                <th>{t("Meal")}</th>
                <th>{t("Savings")}</th>
              </tr>
            </thead>
            <tbody>
              {result.comparisons.map((x) => (
                <tr key={x.plan_code}>
                  <td>{x.display_name}</td>
                  <td>₹{x.effective_per_meal_inr}</td>
                  <td>
                    <CountUp prefix="₹" value={x.savings_inr} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
function QR({ pass }: { pass: GenerateQrTokenResponse }) {
  const ref = useRef<HTMLCanvasElement>(null),
    { t } = useApp(),
    [bad, fail] = useState(false);
  useEffect(() => {
    let active = true;
    import("qrcode")
      .then((q) => {
        if (ref.current && active)
          return q.toCanvas(ref.current, pass.qr_payload, {
            margin: 4,
            width: 640,
          });
      })
      .catch(() => fail(true));
    return () => {
      active = false;
    };
  }, [pass]);
  return bad ? (
    <p role="alert">{t("invalid")}</p>
  ) : (
    <canvas ref={ref} role="img" aria-label={t("Meal QR")} />
  );
}
function Plan({
  data: a,
  retry,
  notify,
}: {
  data: Active;
  retry: () => void;
  notify: (s: string) => void;
}) {
  const { t } = useApp(),
    sub = a.subscription!,
    g = a.group_status,
    task = useTask(),
    now = useClock();
  const [slot, select] = useState("lunch"),
    [pass, set] = useState<GenerateQrTokenResponse>(),
    [cancel, ask] = useState(false);
  const tomorrow = day(1, now),
    cut = a.next_cutoff_ist,
    late = day(0, Date.parse(cut)) !== day(0, now) || Date.parse(cut) <= now;
  const expired =
      pass && !(Date.parse(pass.expires_at) > Math.max(now, Date.now())),
    location =
      [a.drop_point?.name, a.partner_kitchen?.name]
        .filter(Boolean)
        .join(" · ") || "—";
  useEffect(() => {
    window.addEventListener("focus", retry);
    return () => window.removeEventListener("focus", retry);
  }, [retry]);
  useEffect(() => {
    if (!pass || expired) return;
    const timer = setInterval(retry, 15000);
    return () => clearInterval(timer);
  }, [pass, expired, retry]);
  useEffect(() => {
    set(undefined);
  }, [a.meals_remaining]);
  function generate() {
    task.run(async () => {
      const p = await api(
        "pass",
        { meal_slot_id: day() + ":" + slot },
        { id: sub.id },
      );
      if (
        p.subscription_id !== sub.id ||
        p.meal_slot_id !== day() + ":" + slot ||
        !p.qr_payload ||
        !Number.isFinite(Date.parse(p.expires_at))
      )
        throw new Failure("invalid");
      set(p);
    });
  }
  return (
    <section className="card mealplan">
      <h2>
        {a.plan?.display_name} · {t("active")}
      </h2>
      <p className="metric">
        {a.meals_remaining} / {sub.meals_total} {t("Meals")}
      </p>
      <progress
        value={a.meals_remaining}
        max={sub.meals_total}
        aria-label={t("Meals")}
      />
      <p>{location}</p>
      <small>
        {t("Expires")} · {stamp(sub.expires_at)}
      </small>
      {g && (
        <>
          <p>
            {g.member_count} / {g.min_group_size} · {t(g.status)}
          </p>
          <Invite code={g.invite_code} />
          {g.needs_members_count > 0 && (
            <p className="notice">
              {t(
                "Invite more students within 7 days to avoid Student 20 repricing.",
              )}{" "}
              {g.needs_members_count} · {stamp(g.reprice_deadline_at)}
            </p>
          )}
        </>
      )}
      <label>
        {t("Today’s pickup")}
        <select value={slot} onChange={(e) => select(e.target.value)}>
          <option value="lunch">{t("lunch")}</option>
          <option value="dinner">{t("dinner")}</option>
        </select>
      </label>
      <button
        disabled={
          task.busy || !a.meals_remaining || a.paused_dates.includes(day())
        }
        onClick={generate}
      >
        <QrCode />
        {t("Show meal QR")}
      </button>
      <p>
        {t("Pauses used")} · {a.pauses_used}/{a.max_pauses}
      </p>
      <div
        className={
          late
            ? "cutoffPill closed"
            : Date.parse(cut) - now < 2 * 3600_000
              ? "cutoffPill urgent"
              : "cutoffPill"
        }
        role="status"
      >
        <span className="row" style={{ gap: 8 }}>
          {!late && <span className="liveDot" aria-hidden="true" />}
          <Clock size={15} />
          <span>
            {late ? t("Pause window closed") : t("Pause window closes in")}
          </span>
        </span>
        {!late && <strong>{countdown(cut, now)}</strong>}
      </div>
      <small>
        {a.paused_dates.length ? a.paused_dates.join(", ") : t("Next cutoff")} ·{" "}
        {stamp(cut)}
      </small>
      {late || a.pauses_used >= a.max_pauses ? (
        <p className="notice">
          {t(late ? "ERR_CUTOFF_PASSED" : "ERR_PAUSE_LIMIT_REACHED")}
        </p>
      ) : null}
      <button
        className="soft"
        disabled={
          task.busy ||
          late ||
          a.pauses_used >= a.max_pauses ||
          a.paused_dates.includes(tomorrow)
        }
        onClick={() =>
          task.run(async () => {
            const x = await api(
              "pause",
              { meal_date: tomorrow },
              { id: sub.id },
            );
            notify(t("Paused for") + " " + x.meal_date);
            retry();
          })
        }
      >
        {t("Pause tomorrow’s meal")}
      </button>
      <button className="plain" onClick={() => ask(true)}>
        {t("Cancel plan")}
      </button>
      <State {...task} />
      {pass && (
        <Modal
          title={t("Meal QR")}
          close={() => {
            set(undefined);
            retry();
          }}
        >
          <TiltPassCard>
            <div className="row between">
              <div className="passLogo">
                <Lockup />
              </div>
              <span className="sourceBadge verified">
                <ShieldCheck size={13} />
                {t("Verified pass")}
              </span>
            </div>
            <h3>
              {a.plan?.display_name} · {pass.meal_slot_id}
            </h3>
            <p>
              {location} · {a.meals_remaining} {t("Meals")}
            </p>
            <small>{t("Show this pass at pickup. Keep it private.")}</small>
            {expired ? (
              <button disabled={task.busy} onClick={generate}>
                {t("Expired · regenerate")}
              </button>
            ) : (
              <>
                <QR pass={pass} />
                <CountdownRing
                  remainingMs={Math.max(
                    0,
                    Date.parse(pass.expires_at) - Math.max(now, Date.now()),
                  )}
                  totalMs={600_000}
                  label={`${t("Valid for")} ${countdown(pass.expires_at, Math.max(now, Date.now()))}`}
                />
              </>
            )}
            <small>{stamp(pass.expires_at)}</small>
            <State {...task} />
          </TiltPassCard>
        </Modal>
      )}
      {cancel && (
        <Modal title={t("Cancel plan")} close={() => ask(false)}>
          <p>
            {t(
              "Unused plans receive a full refund. After use the refund is paid amount × remaining meals / total meals, rounded down.",
            )}
          </p>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const reason = String(
                new FormData(e.currentTarget).get("reason"),
              );
              task.run(async () => {
                const x = await api("cancel", { reason }, { id: sub.id });
                notify(
                  t(x.status) +
                    " · " +
                    t("Refund") +
                    " ₹" +
                    x.refund_amount_inr,
                );
                ask(false);
                retry();
              });
            }}
          >
            <label>
              {t("Reason")}
              <input required minLength={2} maxLength={500} name="reason" />
            </label>
            <State {...task} />
            <button className="destructive" disabled={task.busy}>
              {t("Confirm cancellation")}
            </button>
          </form>
        </Modal>
      )}
    </section>
  );
}
function Purchase({
  data,
  retry,
}: {
  data: SubscriptionPlansResponse;
  retry: () => void;
}) {
  const { t } = useApp(),
    { profile } = useMe(),
    task = useTask(),
    key = useTransaction(),
    ctl = useRef<AbortController | null>(null);
  const checkout = useRef<{
    key: string;
    order: SubscriptionCheckoutResponse;
  } | null>(null);
  const marker = "mess.pending." + profile.id;
  const [plan, choose] = useState<PlanCode>(),
    [pending, wait] = useState(() =>
      sessionStorage.getItem(marker) ? "checkLater" : "",
    ),
    [order, set] = useState<SubscriptionCheckoutResponse>();
  useEffect(() => () => ctl.current?.abort(), []);
  return (
    <>
      {data.recommend_subscription && (
        <div className="notice">
          {t("Four or more orders this week? Compare plans.")}
        </div>
      )}
      {(!data.plans.length ||
        !data.drop_points.length ||
        !data.partner_kitchens.length) && <Empty />}
      {data.plans.map((x) => (
        <article className="card planChoice" key={x.code}>
          <h2>
            {x.display_name} · ₹{x.price_inr}
          </h2>
          <p>
            {x.meals_count} {t("Meals")} · {x.validity_days} {t("days")} · ₹
            {(x.price_inr / x.meals_count).toFixed(0)}/{t("Meal")}
          </p>
          {x.code === "group_20" && (
            <small>
              {x.min_group_size}+ {t("students at one drop point")}
            </small>
          )}
          <button
            className="soft"
            disabled={task.busy || !!pending}
            onClick={(e) => {
              selectionFeedback(e.currentTarget);
              choose(x.code);
            }}
          >
            {t("Choose plan")}
          </button>
        </article>
      ))}
      {order?.group && <Invite code={order.group.invite_code} />}
      {pending && (
        <p className="notice" role="status">
          {t(pending)}
        </p>
      )}
      {plan && (
        <Modal
          title={t("Checkout") + " · Sandbox"}
          close={() => {
            if (!task.busy) {
              choose(undefined);
              task.clear();
            }
          }}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const dialog = e.currentTarget.closest("dialog")!;
              const fd = new FormData(e.currentTarget);
              const payload = {
                plan_code: plan,
                drop_point_id: String(fd.get("point")),
                partner_kitchen_id: String(fd.get("kitchen")),
                group_invite_code:
                  String(fd.get("code") || "").trim() || undefined,
              };
              task.run(async () => {
                const control = new AbortController();
                ctl.current = control;
                const uuid = key(payload);
                const newOrder =
                  checkout.current?.key === uuid
                    ? checkout.current.order
                    : await api(
                        "checkout",
                        { ...payload, idempotency_key: uuid },
                        { signal: control.signal },
                      );
                checkout.current = { key: uuid, order: newOrder };
                set(undefined);
                try {
                  await pay(newOrder, control.signal, () => {
                    sessionStorage.setItem(marker, newOrder.subscription_id);
                    dialog.close();
                  });
                } catch (error) {
                  if (control.signal.aborted) return;
                  sessionStorage.removeItem(marker);
                  if (dialog.isConnected && !dialog.open) dialog.showModal();
                  throw error;
                }
                choose(undefined);
                set(newOrder);
                wait("pending");
                try {
                  for (const delay of [1000, 2000, 4000, 8000, 10000]) {
                    await new Promise<void>((resolve) => {
                      const finish = () => {
                        clearTimeout(timer);
                        control.signal.removeEventListener("abort", finish);
                        resolve();
                      };
                      const timer = setTimeout(finish, delay);
                      control.signal.addEventListener("abort", finish, {
                        once: true,
                      });
                    });
                    if (control.signal.aborted) return;
                    const x = await api("active", undefined, {
                      signal: control.signal,
                    });
                    if (
                      x.subscription?.id === newOrder.subscription_id &&
                      x.subscription.status === "active"
                    ) {
                      sessionStorage.removeItem(marker);
                      retry();
                      return;
                    }
                  }
                } catch (error) {
                  if (!control.signal.aborted) {
                    wait("checkLater");
                    throw error;
                  }
                  return;
                }
                wait("checkLater");
              });
            }}
          >
            <label>
              {t("Drop point")}
              <select
                name="point"
                required
                defaultValue={profile.default_drop_point_id ?? ""}
              >
                {data.drop_points.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("Kitchen")}
              <select name="kitchen" required>
                {data.partner_kitchens.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </select>
            </label>
            {plan === "group_20" && (
              <label>
                {t("Invite code · leave blank to create a group")}
                <input name="code" minLength={4} maxLength={32} />
              </label>
            )}
            <State {...task} />
            <button
              disabled={
                task.busy ||
                !data.drop_points.length ||
                !data.partner_kitchens.length
              }
            >
              {t("Pay in sandbox")}
            </button>
          </form>
        </Modal>
      )}
      {!plan && <State {...task} />}
    </>
  );
}
export default function Subscriptions() {
  const { t } = useApp(),
    plans = useRead("plans"),
    active = useRead("active"),
    [msg, set] = useState("");
  const marker = "mess.pending." + useMe().profile.id;
  const subscription = active.data?.subscription;
  useEffect(() => {
    if (
      subscription &&
      subscription.id === sessionStorage.getItem(marker) &&
      ["active", "cancelled", "expired", "failed"].includes(subscription.status)
    )
      sessionStorage.removeItem(marker);
  }, [marker, subscription]);
  return (
    <>
      <div className="row between">
        <h1>{t("Meal plans")}</h1>
        <button className="plain" onClick={active.retry}>
          {t("Refresh")}
        </button>
      </div>
      {msg && <p role="status">{msg}</p>}
      {active.busy && !active.data ? (
        <SkeletonCards variant="plans" count={1} />
      ) : (
        <State {...active} />
      )}
      {active.data?.subscription?.status === "active" && (
        <Plan data={active.data} retry={active.retry} notify={set} />
      )}
      {subscription && subscription.status !== "active" && (
        <p role="status" className="notice">
          {t(subscription.status)}{" "}
          {subscription.status === "pending_payment" && t("checkLater")}
        </p>
      )}
      <Calculator />
      {plans.busy && !plans.data ? (
        <SkeletonCards variant="plans" count={2} />
      ) : (
        <State {...plans} />
      )}
      {plans.data &&
        active.data &&
        !active.data.subscription &&
        !active.error && <Purchase data={plans.data} retry={active.retry} />}
    </>
  );
}
