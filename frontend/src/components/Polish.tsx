"use client";
import {
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { Sparkles } from "lucide-react";
import { useApp } from "@/lib/context";
import type { SpinThaliResponse } from "@/types/api";

function reducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Smooth ease-out number tick-up for savings, wallet balance, and KPI metrics.
 */
export function CountUp({
  value,
  prefix = "",
  suffix = "",
  duration = 520,
}: {
  value: number;
  prefix?: string;
  suffix?: string;
  duration?: number;
}) {
  const [display, setDisplay] = useState(value);
  const prev = useRef(value);

  useEffect(() => {
    const from = prev.current;
    prev.current = value;
    if (from === value || reducedMotion()) {
      setDisplay(value);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(Math.round(from + (value - from) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);

  return (
    <>
      {prefix}
      {display}
      {suffix}
    </>
  );
}

/**
 * Layout-matched shimmer skeletons for dishes, wallet, plans, games, and partner.
 */
export function SkeletonCards({
  variant,
  count = 3,
}: {
  variant: "dishes" | "wallet" | "plans" | "games" | "partner";
  count?: number;
}) {
  if (variant === "wallet") {
    return (
      <div className="stack" aria-busy="true" aria-label="Loading">
        <div className="card skeletonCard">
          <div className="skelLine w40" />
          <div className="skelLine hLg w55" />
          <div className="skelLine w75" />
        </div>
        {[0, 1].map((i) => (
          <div className="card skeletonCard" key={i}>
            <div className="skelLine w60" />
            <div className="skelLine w35" />
            <div className="skelLine hBtn w100" />
          </div>
        ))}
      </div>
    );
  }
  if (variant === "partner") {
    return (
      <div className="stack" aria-busy="true" aria-label="Loading">
        <div className="grid grid-cols-3 gap-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeletonCard p-3">
              <div className="skelLine w70" />
              <div className="skelLine hLg w50" />
            </div>
          ))}
        </div>
        <div className="skelLine hBtn w100" />
        <div className="skelLine w80" />
      </div>
    );
  }
  return (
    <div className="stack" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }).map((_, i) => (
        <div className="card skeletonCard" key={i}>
          <div className="row between">
            <div className="stack flex-1" style={{ gap: 8 }}>
              <div className="skelLine w40" />
              <div className="skelLine hMd w75" />
              <div className="skelLine w50" />
            </div>
            {variant === "dishes" && <div className="skelThumb" />}
          </div>
          <div className="skelLine hBtn w100" />
        </div>
      ))}
    </div>
  );
}

/**
 * Celebratory coin & confetti burst on game win or Spin-the-Thali reward.
 */
const PARTICLES = [
  { dx: "-68px", dy: "-74px", rot: "-35deg", color: "#ff5200", delay: "0ms" },
  { dx: "-34px", dy: "-92px", rot: "22deg", color: "#1ba672", delay: "30ms" },
  { dx: "6px", dy: "-98px", rot: "-18deg", color: "#f59e0b", delay: "15ms" },
  { dx: "44px", dy: "-86px", rot: "40deg", color: "#ff5200", delay: "45ms" },
  { dx: "74px", dy: "-64px", rot: "-28deg", color: "#5134b6", delay: "25ms" },
  { dx: "-52px", dy: "-48px", rot: "50deg", color: "#f59e0b", delay: "60ms" },
  { dx: "56px", dy: "-42px", rot: "-45deg", color: "#1ba672", delay: "50ms" },
  { dx: "0px", dy: "-76px", rot: "15deg", color: "#f58b55", delay: "40ms" },
];

export function CoinBurst({ trigger }: { trigger: string | number }) {
  if (!trigger) return null;
  return (
    <div className="coinBurst" key={trigger} aria-hidden="true">
      {PARTICLES.map((p, idx) => (
        <span
          key={idx}
          className="coinParticle"
          style={
            {
              "--dx": p.dx,
              "--dy": p.dy,
              "--rot": p.rot,
              "--pcolor": p.color,
              animationDelay: p.delay,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

/**
 * Apple-Wallet-style 3D tilt + holographic shimmer wrapper for Meal QR Pass.
 */
export function TiltPassCard({ children }: { children: ReactNode }) {
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, sx: 50, sy: 50 });

  function onMove(e: MouseEvent<HTMLDivElement>) {
    if (reducedMotion()) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: (0.5 - y) * 9,
      ry: (x - 0.5) * 9,
      sx: Math.round(x * 100),
      sy: Math.round(y * 100),
    });
  }

  function onLeave() {
    setTilt({ rx: 0, ry: 0, sx: 50, sy: 50 });
  }

  return (
    <div
      className="tiltCard pass stack"
      onMouseMove={onMove}
      onMouseLeave={onLeave}
      style={
        {
          "--rx": `${tilt.rx.toFixed(2)}deg`,
          "--ry": `${tilt.ry.toFixed(2)}deg`,
          "--sx": `${tilt.sx}%`,
          "--sy": `${tilt.sy}%`,
        } as CSSProperties
      }
    >
      <div className="tiltSheen" aria-hidden="true" />
      {children}
    </div>
  );
}

/**
 * Live circular SVG countdown ring for Meal QR validity.
 */
export function CountdownRing({
  remainingMs,
  totalMs = 600_000,
  label,
}: {
  remainingMs: number;
  totalMs?: number;
  label: string;
}) {
  const pct = Math.max(0, Math.min(1, remainingMs / totalMs));
  const r = 24;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - pct);
  const tone =
    remainingMs <= 30_000
      ? "var(--danger)"
      : remainingMs <= 90_000
        ? "var(--warning)"
        : "var(--offer)";

  return (
    <div className="ringWrap row">
      <svg
        width="58"
        height="58"
        viewBox="0 0 58 58"
        className="countdownRing"
        aria-hidden="true"
      >
        <circle
          cx="29"
          cy="29"
          r={r}
          fill="none"
          stroke="var(--section)"
          strokeWidth="5"
        />
        <circle
          cx="29"
          cy="29"
          r={r}
          fill="none"
          stroke={tone}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          transform="rotate(-90 29 29)"
        />
      </svg>
      <div>
        <strong>{label}</strong>
      </div>
    </div>
  );
}

/**
 * Server-authoritative Daily Spin-the-Thali wheel (6 segments, physics ease-out).
 */
const WHEEL_SLICES = [
  { short: "Dal +2", color: "#ffede3" },
  { short: "Chai +1", color: "#fdf5ee" },
  { short: "Paneer +5", color: "#c8f9e5" },
  { short: "Biryani +3", color: "#f9d2bb" },
  { short: "Samosa +2", color: "#f0f0f5" },
  { short: "Thali +4", color: "#ffede3" },
];

export function SpinWheel({
  onSpin,
  busy,
  result,
  alreadySpun,
  practiceOnly,
  streakCount,
}: {
  onSpin: () => Promise<SpinThaliResponse | undefined>;
  busy: boolean;
  result?: SpinThaliResponse;
  alreadySpun: boolean;
  practiceOnly: boolean;
  streakCount: number;
}) {
  const { t } = useApp();
  const [angle, setAngle] = useState(0);
  const [animating, setAnimating] = useState(false);
  const [revealed, setRevealed] = useState<SpinThaliResponse | undefined>(
    result,
  );
  const [burstKey, setBurstKey] = useState(0);

  async function handleSpin() {
    if (busy || animating) return;
    setRevealed(undefined);
    const res = await onSpin();
    if (!res) return;

    const sliceDeg = 360 / WHEEL_SLICES.length;
    const targetCenter = res.segment_index * sliceDeg + sliceDeg / 2;
    const jitter = (res.segment_index % 2 === 0 ? 1 : -1) * 6;
    const currentMod = ((angle % 360) + 360) % 360;
    const needed = (360 - targetCenter + jitter - currentMod + 360) % 360;
    const spins = reducedMotion() ? 0 : 4 * 360;
    const nextAngle = angle + spins + needed;

    setAnimating(true);
    setAngle(nextAngle);
    const waitMs = reducedMotion() ? 60 : 2850;
    setTimeout(() => {
      setAnimating(false);
      setRevealed(res);
      if (res.coins_awarded > 0) setBurstKey((k) => k + 1);
    }, waitMs);
  }

  return (
    <section className="card spinCard">
      <div className="row between">
        <div>
          <h2 className="row">
            <Sparkles size={19} color="var(--brand)" />
            {t("Spin the Thali")}
          </h2>
          <small>
            {alreadySpun || practiceOnly
              ? t("Spun today · practice mode")
              : t("Daily bonus wheel")}
          </small>
        </div>
        {streakCount >= 7 && (
          <span className="badge">{t("Streak multiplier")} 1.5×</span>
        )}
      </div>

      <div className="spinWheelStage">
        <CoinBurst trigger={burstKey} />
        <div className="spinPointer" aria-hidden="true" />
        <div
          className="spinWheel"
          role="img"
          aria-label={t("Spin the Thali")}
          style={{
            transform: `rotate(${angle}deg)`,
            transition: animating
              ? "transform 2.8s cubic-bezier(0.14, 0.85, 0.18, 1)"
              : "none",
          }}
        >
          {WHEEL_SLICES.map((s, idx) => (
            <span
              key={s.short}
              className="spinLabel"
              style={
                {
                  "--seg": idx,
                } as CSSProperties
              }
            >
              {s.short}
            </span>
          ))}
          <span className="spinHub" aria-hidden="true">
            M+
          </span>
        </div>
      </div>

      {revealed && !animating && (
        <div
          className={
            revealed.coins_awarded > 0 ? "notice success" : "notice"
          }
          role="status"
        >
          <strong>{revealed.segment_label}</strong> ·{" "}
          {revealed.coins_awarded > 0
            ? `+${revealed.coins_awarded} ${t("Coins")} (${t("Balance")} ${revealed.new_balance})`
            : revealed.cap_reached
              ? t("ERR_DAILY_COIN_CAP")
              : t("practice")}
        </div>
      )}

      <button
        type="button"
        disabled={busy || animating}
        onClick={handleSpin}
      >
        {animating || busy
          ? t("Spinning…")
          : alreadySpun || practiceOnly
            ? t("Spin again (practice)")
            : t("Spin now")}
      </button>
    </section>
  );
}
