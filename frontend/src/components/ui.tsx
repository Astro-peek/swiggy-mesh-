"use client";
import { type CSSProperties, useEffect, useRef, type ReactNode } from "react";
import Link from "next/link";
import { Brand } from "./Brand";
import { useEntrance } from "@/lib/motion";
export { Brand, Food } from "./Brand";
import {
  CircleHelp,
  X,
  UserRound,
  House,
  ScanLine,
  CalendarDays,
  Gamepad2,
  Wallet,
  MapPin,
} from "lucide-react";
import { useApp, useMe, useClock } from "@/lib/context";
import { campusName } from "@/lib/time";
import type { Failure } from "@/lib/api";
export function Language() {
  const { lang, language } = useApp();
  return (
    <button
      className="plain"
      onClick={language}
      lang={lang === "en" ? "hi" : "en"}
    >
      {lang === "en" ? "हिंदी" : "EN"}
    </button>
  );
}
export function Help() {
  const { t } = useApp();
  return (
    <Link className="row" href="/support">
      <CircleHelp size={18} />
      {t("Help")}
    </Link>
  );
}
const tabs = [
  ["/discover", "Home", House],
  ["/scan", "Scan", ScanLine],
  ["/subscriptions", "Plans", CalendarDays],
  ["/games", "Games", Gamepad2],
  ["/wallet", "Wallet", Wallet],
] as const;
import { usePathname } from "next/navigation";
export function Shell({
  children,
  dashboard = false,
}: {
  children: ReactNode;
  dashboard?: boolean;
}) {
  const { logout, t } = useApp(),
    { profile } = useMe(),
    path = usePathname();
  const entrance = useEntrance<HTMLElement>(path);
  return (
    <div className={dashboard ? "dash" : "shell"}>
      <header className="top">
        <div className="row between">
          <Brand />
          <Language />
          {dashboard ? (
            <button className="plain" onClick={logout}>
              {t("Sign out")}
            </button>
          ) : (
            <>
              <Help />
              <Link className="icon" href="/profile" aria-label={t("Profile")}>
                <UserRound size={21} />
              </Link>
            </>
          )}
        </div>
        <small className="row">
          <MapPin size={14} />
          {profile.campus_id ? campusName : t("Campus")} · {t(profile.role)}
        </small>
      </header>
      <main ref={dashboard ? undefined : entrance} className="stack">
        {children}
      </main>
      {!dashboard && (
        <nav
          className="tabs"
          style={
            {
              "--tab": 4 + 20 * tabs.findIndex(([href]) => href === path) + "%",
            } as CSSProperties
          }
        >
          {tabs.map(([href, label, I]) => (
            <Link
              href={href}
              key={href}
              aria-current={path === href ? "page" : undefined}
            >
              <I size={21} />
              {t(label)}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const entrance = useEntrance<HTMLDivElement>(title, "modal");
  const ref = useRef<HTMLDialogElement>(null),
    { t } = useApp();
  useEffect(() => {
    const d = ref.current!;
    const old = document.activeElement;
    d.showModal();
    return () => {
      d.close();
      if (old instanceof HTMLElement) old.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div ref={entrance} className="stack">
        <div className="row between">
          <h2>{title}</h2>
          <button
            type="button"
            className="plain"
            aria-label={t("Close")}
            onClick={close}
          >
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function Rate({ until }: { until: number }) {
  const now = useClock();
  return <span>{Math.max(0, Math.ceil((until - now) / 1000))}s</span>;
}
export function State({
  error,
  busy,
  retry,
}: {
  error?: Failure;
  busy?: boolean;
  retry?: () => void;
}) {
  const { t } = useApp();
  return error ? (
    <div role="alert" className="notice danger">
      {t(error.code)} {error.fields.map((f) => t(f)).join(", ")}{" "}
      {error.retryAt > 0 && <Rate until={error.retryAt} />}{" "}
      {error.id && <small>#{error.id.slice(0, 8)}</small>}
      {retry && (
        <button onClick={retry} type="button">
          {t("Retry")}
        </button>
      )}
    </div>
  ) : busy ? (
    <div role="status" className="loading shimmer">
      {t("Loading…")}
    </div>
  ) : null;
}
export function Options({ items }: { items: readonly string[] }) {
  const { t } = useApp();
  return items.map((s) => (
    <option key={s} value={s}>
      {t(s)}
    </option>
  ));
}
export function Empty() {
  const { t } = useApp();
  return <p className="muted">{t("Nothing to show yet")}</p>;
}
