"use client";
import { useEntrance } from "@/lib/motion";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { api, Failure } from "@/lib/api";
import { useApp, useTask, useRead } from "@/lib/context";
import { stamp, fileError } from "@/lib/time";
import { State, Empty, Options } from "@/components/ui";
import type {
  IssueCategory,
  SupportLanguage,
  SupportTicketDTO,
} from "@/types/api";
function Thumbnail({ file }: { file: File }) {
  const [url, set] = useState("");
  useEffect(() => {
    const uri = URL.createObjectURL(file);
    set(uri);
    return () => URL.revokeObjectURL(uri);
  }, [file]);
  return url ? (
    <Image unoptimized width={72} height={72} alt={file.name} src={url} />
  ) : null;
}
import { Decision } from "@/components/Decision";
function Message({ mine, text }: { mine: boolean; text: string }) {
  const ref = useEntrance<HTMLParagraphElement>(text, "step");
  return (
    <p ref={ref} className={"bubble " + (mine ? "mine" : "")}>
      {text}
    </p>
  );
}
export default function Support() {
  const { t, lang, refresh } = useApp(),
    list = useRead("tickets"),
    task = useTask(),
    [ticket, pick] = useState<SupportTicketDTO>(),
    [text, write] = useState(""),
    [affected, setAffected] = useState<string[]>([]),
    [amount, setAmount] = useState(""),
    [history, chat] = useState<{ mine: boolean; text: string }[]>([]),
    [photos, files] = useState<File[]>([]),
    [count, uploaded] = useState(0),
    [fallback, form] = useState(false),
    [alert, warn] = useState(false),
    [language, speak] = useState<SupportLanguage>(lang),
    [order, select] = useState(""),
    [issue, category] = useState<IssueCategory>("general"),
    [note, say] = useState("");
  useEffect(() => {
    if (alert) window.scrollTo(0, 0);
  }, [alert]);
  const upload = useRef<AbortController | null>(null),
    [sending, mark] = useState(false);
  useEffect(() => () => upload.current?.abort(), []);
  const recent = list.data?.recent_orders.find((o) => o.id === order);
  function clearClaim() {
    setAffected([]);
    setAmount("");
  }
  const allowClaim =
    !!recent &&
    !fallback &&
    !alert &&
    issue !== "food_safety" &&
    !ticket?.fallback_mode;
  function open(x?: SupportTicketDTO) {
    clearClaim();
    pick(x);
    write("");
    chat([]);
    files([]);
    uploaded(0);
    speak(x?.language || lang);
    select(x?.order_id || "");
    category(x?.issue_category || "general");
    warn(x?.priority === "P1_SAFETY");
    form(false);
    say("");
    task.clear();
  }
  async function send() {
    let active = ticket;
    if (!active || (fallback && !active.fallback_mode)) {
      const r = await api("ticket", {
        order_id: order || null,
        language,
        issue_category: issue,
        fallback_mode: fallback,
        ...(fallback || issue === "food_safety" ? { description: text } : {}),
      });
      active = r.ticket;
      pick(active);
      list.retry();
      if (r.safety_alert) {
        warn(true);
        say("");
        write("");
        return;
      }
    }
    const id = active.id;
    for (const file of photos) {
      const data = new FormData();
      data.append("photo", file);
      const ctl = new AbortController();
      upload.current = ctl;
      mark(true);
      try {
        await api("evidence", data, { id, signal: ctl.signal });
      } catch (err) {
        if (ctl.signal.aborted) {
          say(t("Upload interrupted. Check the ticket before trying again."));
          return;
        }
        throw err;
      } finally {
        mark(false);
      }
      files((prev) => prev.slice(1));
      uploaded((c) => c + 1);
    }
    if (fallback || active.fallback_mode) {
      say(t("Sent to a support specialist"));
      write("");
      form(false);
      list.retry();
      return;
    }
    try {
      const response = await api(
        "message",
        {
          content: text,
          ...(allowClaim && affected.length
            ? { claimed_item_names: affected }
            : {}),
          ...(allowClaim && amount ? { claim_amount_inr: Number(amount) } : {}),
        },
        { id },
      );
      clearClaim();
      if (response.safety_alert) {
        warn(true);
        say("");
      }
      if (response.fallback_mode)
        throw new Failure("ERR_AI_UNAVAILABLE_FALLBACK");
      chat((prev) => [
        ...prev,
        { mine: true, text },
        ...(response.assistant_message
          ? [{ mine: false, text: response.assistant_message.content }]
          : []),
      ]);
      pick({
        ...active,
        status: response.ticket_status,
        latest_refund_decision: response.refund_decision,
      });
      write("");
      list.retry();
    } catch (e) {
      if (e instanceof Failure && e.code === "ERR_AI_UNAVAILABLE_FALLBACK") {
        form(true);
        pick(undefined);
        if (count || photos.length)
          say(
            t(
              "Photos stayed with the previous ticket. Attach again if needed.",
            ),
          );
        uploaded(0);
        return;
      }
      throw e;
    }
  }
  return (
    <>
      <div className="row between">
        <h1>{t("Help")} · 24/7</h1>
        <button className="soft" disabled={task.busy} onClick={() => open()}>
          {t("New ticket")}
        </button>
      </div>
      {(alert || issue === "food_safety") && (
        <div role="alert" className="alert">
          {t(
            "STOP EATING IMMEDIATELY. Please seek medical help if you feel unwell.",
          )}
          {alert && <p>P1 · {t("escalated")}</p>}
          <a className="btn" href="tel:112">
            {t("Call 112")}
          </a>
        </div>
      )}
      <State {...list} />
      {fallback && <p className="notice">{t("ERR_AI_UNAVAILABLE_FALLBACK")}</p>}
      <fieldset className="card" disabled={!!ticket || task.busy}>
        <label>
          {t("Recent orders")}
          <select
            value={order}
            onChange={(e) => {
              clearClaim();
              select(e.target.value);
            }}
          >
            <option value="">{t("No order")}</option>
            {list.data?.recent_orders.map((o) => (
              <option key={o.id} value={o.id}>
                {o.restaurant_name} · ₹{o.total_payable_inr} ·{" "}
                {stamp(o.created_at)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("Issue")}
          <select
            value={issue}
            onChange={(e) => {
              clearClaim();
              category(e.target.value as IssueCategory);
            }}
          >
            <Options
              items={[
                "general",
                "missing_item",
                "wrong_item",
                "spilled_damaged",
                "late_delivery",
                "food_safety",
                "coin_query",
                "subscription_query",
              ]}
            />
          </select>
        </label>
        <label>
          {t("Chat language")}
          <select
            value={language}
            onChange={(e) => speak(e.target.value as SupportLanguage)}
          >
            <option value="en">English</option>
            <option value="hi">हिंदी</option>
            <option value="hinglish">Hinglish</option>
          </select>
        </label>
      </fieldset>
      {recent?.late_goodwill_eligible && (
        <button
          disabled={task.busy}
          onClick={() =>
            task.run(async () => {
              const r = await api("goodwill", undefined, { id: recent.id });
              say(
                r.already_issued
                  ? t("Already credited")
                  : t("Coins") + " +" + r.coins_awarded,
              );
              list.retry();
              await refresh();
            })
          }
        >
          {t("Claim late delivery coins")}
        </button>
      )}
      {note && (
        <p role="status" className="notice success">
          {note}
        </p>
      )}
      {ticket && (
        <p>
          {t(ticket.status)} · {stamp(ticket.grievance_sla_due_at)}
        </p>
      )}
      {sending ? (
        <button className="soft" onClick={() => upload.current?.abort()}>
          {t("Cancel upload")}
        </button>
      ) : (
        task.busy && (
          <div role="status" className="bubble waiting">
            {t("Working on your request…")}
          </div>
        )
      )}
      <div role="log" className="stack empty:hidden">
        {history.map((m, i) => (
          <Message key={i} {...m} />
        ))}
      </div>
      {ticket?.latest_refund_decision && (
        <Decision
          d={ticket.latest_refund_decision}
          due={ticket.grievance_sla_due_at}
        />
      )}
      {(!ticket || ticket.status === "open" || fallback) && (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            task.run(send);
          }}
        >
          <label>
            {fallback ? t("Notes for specialist") : t("How can we help?")}
            <textarea
              disabled={task.busy}
              required
              maxLength={2000}
              value={text}
              onChange={(e) => write(e.target.value)}
            />
          </label>
          {allowClaim && (
            <details className="claim">
              <summary>{t("Report an item or request a refund")}</summary>
              <fieldset disabled={task.busy}>
                {Array.from(
                  new Set(recent.items_json.map((item) => item.dish_name)),
                ).map((name) => (
                  <label className="check" key={name}>
                    <input
                      type="checkbox"
                      checked={affected.includes(name)}
                      onChange={(e) =>
                        setAffected(
                          e.target.checked
                            ? [...affected, name]
                            : affected.filter((n) => n !== name),
                        )
                      }
                    />
                    {name}
                  </label>
                ))}
                <label>
                  {t("Requested amount in ₹ (optional)")}
                  <input
                    type="number"
                    name="claim_amount"
                    step="0.01"
                    min="0"
                    max="10000"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </label>
                <small>
                  {t("We’ll review your request with the order details.")}
                </small>
              </fieldset>
            </details>
          )}
          <label className="filePick">
            {t("Photos")} · {count + photos.length}/3 · JPG, PNG ≤10 MB
            <input
              type="file"
              accept="image/jpeg,image/png"
              multiple
              disabled={
                task.busy ||
                count + photos.length >= 3 ||
                task.error?.code === "ERR_EVIDENCE_LIMIT"
              }
              onChange={(e) => {
                const add = Array.from(e.target.files || []);
                e.target.value = "";
                task.run(async () => {
                  if (count + photos.length + add.length > 3)
                    throw new Failure("ERR_EVIDENCE_LIMIT");
                  for (const f of add) {
                    const reason = await fileError(f);
                    if (reason) throw new Failure(reason);
                  }
                  files([...photos, ...add]);
                });
              }}
            />
          </label>
          {photos.map((f, i) => (
            <div key={i} className="row">
              <Thumbnail file={f} />
              <button
                className="plain"
                type="button"
                disabled={task.busy}
                onClick={() => files(photos.filter((_, n) => n !== i))}
              >
                {t("Remove")}
              </button>
            </div>
          ))}
          <button disabled={!text.trim() || task.busy}>
            {fallback ? t("Send to specialist") : t("Send")}
          </button>
        </form>
      )}
      <State {...task} />
      <h2>{t("Your tickets")}</h2>
      {list.data && !list.data.tickets.length && <Empty />}
      {list.data?.tickets.map((x) => (
        <button
          className="soft between"
          key={x.id}
          disabled={task.busy}
          onClick={() => {
            open(x);
            window.scrollTo(0, 0);
          }}
        >
          {t(x.issue_category)} · {t(x.status)}{" "}
          <small>{stamp(x.created_at)}</small>
        </button>
      ))}
    </>
  );
}
