"use client";
import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowLeft,
  ChevronDown,
  MapPin,
  Menu,
  Search,
  ScanLine,
  QrCode,
  Gamepad2,
  Headset,
  CalendarDays,
  Utensils,
  Check,
  Coins,
  Flame,
  ChevronRight,
  ChefHat,
  ShieldCheck,
  GraduationCap,
} from "lucide-react";
import { Brand, Lockup, Food, foodTypes } from "@/components/Brand";
import { Language, Modal } from "@/components/ui";
import { useApp } from "@/lib/context";
import { campusName } from "@/lib/time";
import "./landing.css";

const Motion = dynamic(() => import("@/components/LandingMotion"), {
  ssr: false,
});

const enter = (path: string) => "/login?next=" + encodeURIComponent("/" + path);

export default function Landing() {
  const { t } = useApp(),
    router = useRouter(),
    root = useRef<HTMLDivElement>(null),
    carousel = useRef<HTMLDivElement>(null);
  const [panel, set] = useState(""),
    [dish, rename] = useState<string>(),
    [price, edit] = useState("95"),
    [confirmed, confirm] = useState(false);

  const links = [
    ["#discover", t("Discover")],
    ["#plans", t("Meal plans")],
    ["#how", t("How it works")],
    ["#rewards", t("Rewards")],
    ["#help", t("Help")],
  ];

  const services = [
    [
      "discover",
      t("Discover food"),
      t("Meals for your taste"),
      Utensils,
      "dosa",
    ],
    [
      "subscriptions",
      t("Meal plans"),
      t("10 or 20 meals"),
      CalendarDays,
      "thali",
    ],
    ["games", t("Play & earn"), t("Daily games & coins"), Gamepad2, "samosa"],
    ["support", t("Get help"), t("Order support"), Headset, "chai"],
  ] as const;

  const nav = links.map(([url, name]) => (
    <a key={url} href={url} onClick={() => set("")}>
      {name}
    </a>
  ));

  const start = (
    <Link className="btn black" href="/signup">
      {t("Sign up")}
      <ArrowRight size={17} />
    </Link>
  );

  return (
    <div className="landing" ref={root}>
      <Motion root={root} />
      <header className="siteHead">
        <div className="bound row between">
          <Brand />
          <nav className="row">{nav}</nav>
          <div className="row actions">
            <Language />
            <Link href="/login" className="signin">
              {t("Sign in")}
            </Link>
            {start}
            <button
              className="plain mobileMenu"
              aria-label={t("Menu")}
              onClick={() => set("menu")}
            >
              <Menu />
            </button>
          </div>
        </div>
      </header>
      <main>
        <div className="mast">
          <div className="bound stage">
            <div className="intro">
              <p className="campStamp">
                <Utensils size={15} />
                {t("Campus dining")}
              </p>
              <h1>
                <span>{t("Good food.")}</span>
                <span>{t("Smarter meals.")}</span>
                <span>{t("Better campus days.")}</span>
              </h1>
              <p className="introSub">{t("Meal plan introduction")}</p>
              <form
                className="quickfind"
                onSubmit={(e) => {
                  e.preventDefault();
                  router.push(
                    enter(
                      "discover?q=" +
                        encodeURIComponent(
                          String(new FormData(e.currentTarget).get("q") || ""),
                        ),
                    ),
                  );
                }}
              >
                <button
                  className="plain"
                  type="button"
                  onClick={() => set("campus")}
                >
                  <MapPin size={18} />
                  {campusName}
                  <ChevronDown size={15} />
                </button>
                <label>
                  <input
                    name="q"
                    type="search"
                    placeholder={t("Search for a dish")}
                    aria-label={t("Search for a dish")}
                  />
                </label>
                <button className="plain" aria-label={t("Search")}>
                  <Search size={20} />
                </button>
              </form>
              <div className="row heroActions">
                <Link className="btn black" href={enter("discover")}>
                  {t("Explore meals")}
                  <ArrowRight size={17} />
                </Link>
                <a href="#plans" className="heroLink">
                  {t("View meal plans")} <ChevronRight size={17} />
                </a>
              </div>
            </div>
            <div className="platter">
              <div className="foodFloat">
                <Food name="feast" priority />
              </div>
            </div>
          </div>
        </div>

        <div className="bound services" data-reveal>
          {services.map(([path, label, detail, Icon, image]) => (
            <Link key={path} href={enter(path)}>
              <Icon size={22} />
              <h2>{label}</h2>
              <p>{detail}</p>
              <span>
                <ArrowRight size={18} />
              </span>
              <Food name={image} small />
            </Link>
          ))}
        </div>

        <section id="discover" className="bound foodrail">
          <div className="row between">
            <h2>{t("What’s on your mind?")}</h2>
            <div className="row">
              {[-1, 1].map((direction) => (
                <button
                  key={direction}
                  aria-label={
                    direction === 1 ? t("Next dishes") : t("Previous dishes")
                  }
                  onClick={() =>
                    carousel.current?.scrollBy({
                      left: direction * 300,
                      behavior: matchMedia("(prefers-reduced-motion: reduce)")
                        .matches
                        ? "instant"
                        : "smooth",
                    })
                  }
                >
                  {direction === 1 ? (
                    <ArrowRight size={18} />
                  ) : (
                    <ArrowLeft size={18} />
                  )}
                </button>
              ))}
            </div>
          </div>
          <div ref={carousel} className="rail">
            {foodTypes.map((x) => (
              <Link href={enter("discover?q=" + x)} key={x}>
                <Food name={x} small />
                {t(x)}
              </Link>
            ))}
          </div>
        </section>

        <section id="how" className="bound journey">
          <h2>{t("How it works")}</h2>
          <ol data-reveal>
            {[
              [ScanLine, t("Scan or discover")],
              [Utensils, t("Choose your food")],
              [CalendarDays, t("Order or subscribe")],
              [QrCode, t("Collect your meal")],
              [Coins, t("Earn rewards")],
            ].map(([Icon, label], i) => (
              <li key={i}>
                <Icon size={22} />
                <span>{label as string}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="band">
          <div className="bound pair" data-reveal>
            <div>
              <div className="row kicker">
                <ScanLine size={18} />
                {t("Smart menu scanner")}
              </div>
              <h2>{t("From the mess board to your shortlist.")}</h2>
              <p>
                {t(
                  "Upload a photo, review the dishes and confirm. See how each meal fits your budget and preferences.",
                )}
              </p>
              <Link href={enter("scan")} className="btn black">
                {t("Scan menu")} <ArrowRight size={17} />
              </Link>
            </div>
            <div className="example">
              <small>{t("Interactive example · no order")}</small>
              <div className="row">
                <div className="miniPhoto">
                  <Food name="rajma" small />
                </div>
                <div>
                  <h3>{dish || t("Rajma chawal")}</h3>
                  <p className="text-success">● {t("veg")}</p>
                </div>
              </div>
              {confirmed ? (
                <>
                  <p>
                    <strong>92/100</strong> ·{" "}
                    {t("Matches rice and lunch preferences")}
                  </p>
                  <p>
                    ₹{price} + ₹20 {t("Sample fees")} = ₹{Number(price) + 20}
                  </p>
                  <button className="soft" onClick={() => confirm(false)}>
                    {t("Edit")}
                  </button>
                </>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    confirm(true);
                  }}
                >
                  <label>
                    {t("Sample dish")}
                    <input
                      value={dish ?? t("Rajma chawal")}
                      maxLength={60}
                      required
                      pattern=".*\S.*"
                      onChange={(e) => rename(e.target.value)}
                    />
                  </label>
                  <label>
                    {t("Edit sample price (₹)")}
                    <input
                      type="number"
                      min="0"
                      max="5000"
                      required
                      value={price}
                      onChange={(e) => edit(e.target.value)}
                    />
                  </label>
                  <button className="soft">{t("Preview")}</button>
                </form>
              )}
            </div>
          </div>
        </section>

        <section className="bound planShow" id="plans">
          <div className="row between wrap">
            <h2>{t("Plan your month of meals")}</h2>
            <Link href={enter("subscriptions")}>
              {t("Compare monthly savings")} →
            </Link>
          </div>
          <p>
            {t("Example savings compared with ₹120 per meal, before fees.")}
          </p>
          <div className="offers" data-reveal>
            {[
              ["Flex", 10, 900, 90],
              ["Student 20", 20, 1700, 85],
              ["Group 20", 20, 1600, 80],
            ].map(([title, n, total, per]) => (
              <Link key={title} href={enter("subscriptions")}>
                <h3>{title}</h3>
                <div>
                  {n} {t("Meals")} · 30 {t("days")}
                </div>
                <strong>₹{Number(total).toLocaleString("en-IN")}</strong> · ₹
                {per}/{t("Meal")}
                <p>
                  {title === "Group 20"
                    ? "5+ " + t("students at one drop point")
                    : t("Single student")}
                </p>
                <small>
                  {t("Savings")} · ₹
                  <span data-saving={120 * Number(n) - Number(total)}>
                    {120 * Number(n) - Number(total)}
                  </span>
                </small>
              </Link>
            ))}
          </div>
          <div className="pickup row">
            <QrCode size={48} />
            <div>
              <b>{t("Sample pass · Lunch · Hostel Gate")}</b>
              <p>
                {t(
                  "At pickup, your kitchen scans a single-use QR. This illustration cannot be redeemed.",
                )}
              </p>
            </div>
          </div>
        </section>

        <section className="bound">
          <h2>{t("Campus roles")}</h2>
          <div className="ecosystemGrid" data-reveal>
            <article className="ecosystemCard">
              <GraduationCap size={24} />
              <h3>{t("For students")}</h3>
              <p>{t("Student benefits")}</p>
            </article>
            <article className="ecosystemCard">
              <ChefHat size={24} />
              <h3>{t("For kitchen partners")}</h3>
              <p>{t("Kitchen benefits")}</p>
            </article>
            <article className="ecosystemCard">
              <ShieldCheck size={24} />
              <h3>{t("For operations")}</h3>
              <p>{t("Operations benefits")}</p>
            </article>
          </div>
        </section>

        <section className="bound duo" data-reveal>
          <article id="rewards">
            <Flame size={24} />
            <h2>{t("Play & earn")}</h2>
            <p>
              {t("food_trivia")} · {t("this_or_that")} · {t("memory_match")}
            </p>
            <p>
              {t("Build a streak and use wallet coins on eligible orders.")}
            </p>
            <div>
              <span className="badge">
                {t("Example")} · {t("Streak")} 3 · 20 {t("Coins")}
              </span>
            </div>
            <Link href={enter("games")}>{t("Games")} →</Link>{" "}
            <Link href={enter("wallet")}>{t("Wallet")} →</Link>
          </article>
          <article id="help">
            <Headset size={24} />
            <h2>{t("Help in your language")}</h2>
            <p>English · हिंदी · Hinglish</p>
            <p>
              {t(
                "Ask about an order, request a refund or flag food safety issues for a specialist.",
              )}
            </p>
            <Link href={enter("support")}>{t("Get help")} →</Link>
          </article>
        </section>

        <section className="join">
          <h2>{t("Better meals between classes.")}</h2>
          {start}
        </section>
      </main>
      <footer>
        <div className="bound">
          <Lockup />
          <div className="row wrap">
            {nav}
            <Link href="/login">{t("Sign in")}</Link>
            <Link href="/signup">{t("Create account")}</Link>
            <Link href={enter("profile")}>{t("Privacy & data")}</Link>
            <Link href="/login">{t("Partner & operations sign in")}</Link>
          </div>
          <p>{t("Independence disclosure")}</p>
        </div>
      </footer>
      {panel && (
        <Modal
          title={panel === "menu" ? t("Menu") : t("Choose campus")}
          close={() => set("")}
        >
          {panel === "menu" ? (
            <nav className="stack drawer">
              {nav}
              <Link className="soft" href="/login" onClick={() => set("")}>
                {t("Sign in")}
              </Link>
              {start}
            </nav>
          ) : (
            <>
              <button className="soft" onClick={() => set("")}>
                <Check />
                {campusName} · Bengaluru
              </button>
              <p>{t("Select your drop point after sign-in.")}</p>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
