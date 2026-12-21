"use client";
import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  ScanLine,
  CalendarDays,
  Gamepad2,
  Headset,
} from "lucide-react";
import { Food } from "@/components/Brand";
import { useApp } from "@/lib/context";

const SLIDES = [
  {
    href: "/scan",
    cta: "Scan menu",
    desc: "From photo to dishes",
    food: "thali",
    Icon: ScanLine,
  },
  {
    href: "/subscriptions",
    cta: "Meal plans",
    desc: "Compare monthly savings",
    food: "dosa",
    Icon: CalendarDays,
  },
  {
    href: "/games",
    cta: "Play & earn",
    desc: "Daily games & coins",
    food: "samosa",
    Icon: Gamepad2,
  },
  {
    href: "/support",
    cta: "Get help",
    desc: "Order support",
    food: "chai",
    Icon: Headset,
  },
] as const;

export function PromoCarousel() {
  const { t } = useApp();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [reduced, setReduced] = useState(false);
  const touchStart = useRef<number | null>(null);

  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onMotion = () => setReduced(mq.matches);
    mq.addEventListener("change", onMotion);
    const onVis = () => setHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVis);
    return () => {
      mq.removeEventListener("change", onMotion);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  useEffect(() => {
    if (paused || hovered || focused || hidden || reduced) return;
    const timer = setInterval(() => {
      setIndex((i) => (i + 1) % SLIDES.length);
    }, 4500);
    return () => clearInterval(timer);
  }, [paused, hovered, focused, hidden, reduced]);

  const slide = SLIDES[index];
  const Icon = slide.Icon;

  return (
    <section
      className="banner promoCarousel"
      aria-roledescription="carousel"
      aria-label={t("What’s on your mind?")}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
      }}
      onTouchStart={(e) => {
        touchStart.current = e.touches[0].clientX;
      }}
      onTouchEnd={(e) => {
        if (touchStart.current === null) return;
        const dx = e.changedTouches[0].clientX - touchStart.current;
        touchStart.current = null;
        if (Math.abs(dx) > 48)
          setIndex(
            (i) => (i + (dx < 0 ? 1 : SLIDES.length - 1)) % SLIDES.length,
          );
      }}
    >
      <div className="promoContent">
        <h1>{t("What’s on your mind?")}</h1>
        <p className="promoDesc">{t(slide.desc)}</p>
        <Link className="row promoCta" href={slide.href}>
          <Icon size={18} />
          {t(slide.cta)}
        </Link>
        <div className="row promoControls">
          <button
            type="button"
            className="plain promoBtn"
            aria-label={t("Previous dishes")}
            onClick={() =>
              setIndex((i) => (i + SLIDES.length - 1) % SLIDES.length)
            }
          >
            <ChevronLeft size={16} />
          </button>
          <div className="row promoDots">
            {SLIDES.map((s, i) => (
              <button
                key={s.href}
                type="button"
                className="promoDot"
                aria-label={`${i + 1} / ${SLIDES.length}: ${t(s.cta)}`}
                aria-current={i === index ? "true" : undefined}
                onClick={() => setIndex(i)}
              >
                <span aria-hidden />
              </button>
            ))}
          </div>
          <button
            type="button"
            className="plain promoBtn"
            aria-label={t("Next dishes")}
            onClick={() => setIndex((i) => (i + 1) % SLIDES.length)}
          >
            <ChevronRight size={16} />
          </button>
          <button
            type="button"
            className="plain promoBtn"
            aria-pressed={paused}
            aria-label={paused ? "Resume carousel" : "Pause carousel"}
            onClick={() => setPaused((p) => !p)}
          >
            {paused ? <Play size={14} /> : <Pause size={14} />}
          </button>
        </div>
      </div>
      <Food name={slide.food} />
    </section>
  );
}
