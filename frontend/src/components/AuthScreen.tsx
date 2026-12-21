"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Smartphone,
  CircleHelp,
  ShieldCheck,
  LoaderCircle,
  UserPlus,
} from "lucide-react";
import { useApp, useTask, useClock } from "@/lib/context";
import { useEntrance } from "@/lib/motion";
import { normalizePhone, masked, digits, authCode } from "@/lib/phone";
import { auth, Failure } from "@/lib/api";
import { Brand, Food, Language, State, Modal, Options } from "@/components/ui";
import "@/app/login/login.css";

export default function AuthScreen({
  mode = "signin",
}: {
  mode?: "signin" | "signup";
}) {
  const { t } = useApp(),
    task = useTask(),
    now = useClock();
  const [phone, set] = useState(""),
    [sent, send] = useState(false),
    [otp, update] = useState(""),
    [until, wait] = useState(0),
    [demo, enable] = useState(false),
    [role, pick] = useState(""),
    [consent, agree] = useState(false),
    [help, open] = useState(false),
    [privacy, explain] = useState(false),
    [expired, expire] = useState<"" | "1" | "deleted">(""),
    [nextQuery, setNextQuery] = useState("");
  const art = useRef<HTMLElement>(null);
  const isSignup = mode === "signup";
  const number = normalizePhone(phone),
    seconds = Math.min(60, Math.max(0, Math.ceil((until - now) / 1000))),
    form = useEntrance<HTMLDivElement>(`${mode}-${Number(sent)}`);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (art.current)
        art.current.dataset.visible = String(entry.isIntersecting);
    });
    if (art.current) observer.observe(art.current);
    enable(
      process.env.NODE_ENV === "development" &&
        location.hostname === "localhost" &&
        new URLSearchParams(location.search).get("demo") === "1",
    );
    const nextVal = new URLSearchParams(location.search).get("next");
    if (nextVal) setNextQuery("?next=" + encodeURIComponent(nextVal));
    const expVal = sessionStorage.getItem("mess.expired");
    expire(expVal === "deleted" ? "deleted" : expVal === "1" ? "1" : "");
    sessionStorage.removeItem("mess.expired");
    wait(Number(sessionStorage.getItem("mess.resend")) || 0);
    const onExpired = (e: Event) => {
      const deleted = Boolean(
        (e as CustomEvent<{ deleted?: boolean }>).detail?.deleted,
      );
      send(false);
      update("");
      expire(deleted ? "deleted" : "1");
      sessionStorage.removeItem("mess.expired");
    };
    window.addEventListener("expired", onExpired);
    return () => {
      observer.disconnect();
      window.removeEventListener("expired", onExpired);
    };
  }, []);

  function cooldown() {
    const end = Date.now() + 60000;
    wait(end);
    sessionStorage.setItem("mess.resend", String(end));
  }

  function request() {
    if (task.busy || !number || seconds || Date.now() < until) return;
    if (isSignup && !consent) return;
    task.run(async () => {
      if (!navigator.onLine) throw new Failure("offline");
      const { error } = await auth().signInWithOtp({
        phone: number,
        options: { shouldCreateUser: isSignup && consent },
      });
      if (error) {
        const code = authCode(error);
        if (code === "ERR_RATE_LIMITED") cooldown();
        throw new Failure(code);
      }
      send(true);
      update("");
      cooldown();
      expire("");
    });
  }

  function editNumber() {
    send(false);
    update("");
    task.clear();
  }

  const alternateHref = (isSignup ? "/login" : "/signup") + nextQuery;

  return (
    <main className="authPage">
      <section ref={art} className="authArt">
        <Brand />
        <div className="authPitch">
          <h2>
            {t("Your campus.")}
            <br />
            {t("Your kind of food.")}
          </h2>
          <p>{t("Meal plan introduction")}</p>
        </div>
        <Food name="feast" priority />
      </section>
      <section className="authBody">
        <header className="row between">
          <Link href="/" className="row">
            <ArrowLeft size={18} />
            {t("Home")}
          </Link>
          <div className="row">
            <Language />
            <button type="button" className="plain" onClick={() => open(true)}>
              <CircleHelp size={18} />
              {t("Help")}
            </button>
          </div>
        </header>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!sent) return request();
            if (otp.length !== 6) return;
            task.run(async () => {
              if (!navigator.onLine) throw new Failure("offline");
              const { data, error } = await auth().verifyOtp({
                phone: number,
                token: otp,
                type: "sms",
              });
              if (error) {
                if (authCode(error, true) === "ERR_RATE_LIMITED") cooldown();
                throw new Failure(authCode(error, true));
              }
              if (!data.session) throw new Failure("otp");
              sessionStorage.removeItem("mess.resend");
            });
          }}
        >
          <div className="stack" ref={form}>
            <span className="authIcon">
              {sent ? (
                <ShieldCheck size={24} />
              ) : isSignup ? (
                <UserPlus size={24} />
              ) : (
                <Smartphone size={24} />
              )}
            </span>
            <h1>
              {sent
                ? t("Verify your number")
                : isSignup
                  ? t("Create your account")
                  : t("Welcome back")}
            </h1>
            {expired && (
              <div role="alert" className="notice">
                {t(
                  expired === "deleted"
                    ? "Account deleted"
                    : "ERR_UNAUTHORIZED",
                )}
              </div>
            )}
            {sent ? (
              <>
                <p>
                  {t("Enter the six-digit code sent to")}{" "}
                  <b dir="ltr">{masked(number)}</b>
                </p>
                <label>
                  {t("Verification code")}
                  <input
                    className="otp"
                    autoFocus
                    required
                    disabled={task.busy}
                    name="otp"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={otp}
                    pattern="[0-9]{6}"
                    onPaste={(e) => {
                      e.preventDefault();
                      task.clear();
                      update(digits(e.clipboardData.getData("text")));
                    }}
                    onChange={(e) => {
                      task.clear();
                      update(digits(e.target.value));
                    }}
                  />
                </label>
              </>
            ) : (
              <>
                <p>
                  {isSignup ? t("Sign up guidance") : t("Sign in guidance")}
                </p>
                {demo && !isSignup && (
                  <label>
                    {t("Demo account")}
                    <select
                      value={role}
                      onChange={(e) => {
                        pick(e.target.value);
                        set("");
                      }}
                    >
                      <option value="">—</option>
                      <Options
                        items={["Adult student", "Under 18", "partner", "ops"]}
                      />
                    </select>
                    {role &&
                      t(
                        "Enter the verified test number for this role. Access follows your account.",
                      )}
                  </label>
                )}
                <label>
                  {t("Mobile number")}
                  <span className="number">
                    {!phone.startsWith("+") && (
                      <span aria-label={t("Country code")}>+91</span>
                    )}
                    <input
                      disabled={task.busy}
                      type="tel"
                      autoComplete="tel"
                      inputMode="tel"
                      required
                      maxLength={22}
                      placeholder={t("Mobile number")}
                      aria-invalid={!!phone && !number}
                      value={phone}
                      onChange={(e) => {
                        task.clear();
                        set(e.target.value);
                      }}
                    />
                  </span>
                </label>
                {phone && !number && (
                  <small role="alert" className="text-danger">
                    {t("phone")}
                  </small>
                )}
                {isSignup && (
                  <label className="check authConsent">
                    <input
                      type="checkbox"
                      disabled={task.busy}
                      required
                      checked={consent}
                      onChange={(e) => agree(e.target.checked)}
                    />
                    <span>{t("Account consent")}</span>
                  </label>
                )}
              </>
            )}
            {task.error && <State error={task.error} />}
            <button
              className="authSubmit"
              disabled={
                task.busy ||
                (sent
                  ? otp.length !== 6
                  : !number || seconds > 0 || (isSignup && !consent))
              }
            >
              {task.busy ? (
                <>
                  <LoaderCircle className="animate-spin" size={18} />
                  {t("Loading…")}
                </>
              ) : (
                <>
                  {sent ? t("Verify OTP") : t("Send OTP")}
                  <ArrowRight size={18} />
                </>
              )}
            </button>
            {sent ? (
              <div className="row between">
                <button
                  type="button"
                  className="plain"
                  disabled={task.busy || !!seconds}
                  onClick={request}
                >
                  {t("Resend")} {seconds ? seconds + "s" : ""}
                </button>
                <button
                  type="button"
                  className="plain"
                  disabled={task.busy}
                  onClick={editNumber}
                >
                  {t("Edit number")}
                </button>
              </div>
            ) : (
              <>
                {!!seconds && (
                  <small>
                    {t("Resend")} · {seconds}s
                  </small>
                )}
                <div className="authSwitch">
                  <span>
                    {isSignup
                      ? t("Already have an account?")
                      : t("New to Swiggy Mess+?")}
                  </span>
                  <Link href={alternateHref}>
                    {isSignup ? t("Sign in") : t("Create account")}
                  </Link>
                </div>
              </>
            )}
            <small className="row">
              <ShieldCheck size={16} />
              {sent ? t("OTP warning") : t("OTP privacy")}
            </small>
          </div>
        </form>
        <aside>
          <button className="plain privacyLink" onClick={() => explain(true)}>
            {t("How we use your details")}
          </button>
          {!sent && <p>{t("OTP warning")}</p>}
        </aside>
      </section>
      {privacy && (
        <Modal title={t("Account privacy")} close={() => explain(false)}>
          <p>
            {t(
              "Your number identifies your Mess+ account. We send a one-time code to verify it.",
            )}
          </p>
          <p>
            {t(
              "Your campus and pickup point help us show nearby meals. Date of birth determines age eligibility. Sharing your location is optional.",
            )}
          </p>
          <p>
            {t(
              "Students can change food preferences or request account deletion in Profile.",
            )}
          </p>
        </Modal>
      )}
      {help && (
        <Modal close={() => open(false)} title={t("Sign-in help")}>
          <p>
            {t(
              "Check your number and country code. If the code expires, wait for the timer and request a new one.",
            )}
          </p>
          <p>{t("OTP warning")}</p>
        </Modal>
      )}
    </main>
  );
}
