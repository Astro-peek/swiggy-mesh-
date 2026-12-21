"use client";
import { selectionFeedback } from "@/lib/motion";
import { foodFor } from "@/components/Brand";
import { type CSSProperties, useState, useEffect } from "react";
import Link from "next/link";
import { Search, Star, MapPin, Clock, Sparkles, ShieldCheck } from "lucide-react";
import { useApp, useRead, useMe, useTask, useTransaction } from "@/lib/context";
import { api } from "@/lib/api";
import { periods, stamp } from "@/lib/time";
import { Empty, State, Modal, Food, Help } from "@/components/ui";
import { PromoCarousel } from "@/components/PromoCarousel";
import { SkeletonCards } from "@/components/Polish";
import type {
  ScoredDishDTO,
  OrderCheckoutResponse,
  DiscoveryNudgeDTO,
  OrderCheckoutRequest,
  DineoutSpotDTO,
} from "@/types/api";
type Dish = ScoredDishDTO;
function Fees({ d }: { d: Dish }) {
  const { t } = useApp(),
    f = d.fee_breakdown;
  return (
    <details>
      <summary>
        {t("Total")} ₹{f.total_inr}
      </summary>
      {Object.entries(f).map(([key, value]) => (
        <div className="row between" key={key}>
          {t(key)}
          <b>₹{value}</b>
        </div>
      ))}
    </details>
  );
}
function Checkout({
  dish: d,
  live,
  offer,
  finish,
  lock,
}: {
  dish: Dish;
  live: boolean;
  offer?: string;
  finish: (o: OrderCheckoutResponse) => void;
  lock: (busy: boolean) => void;
}) {
  const { t, refresh } = useApp(),
    wallet = useRead("wallet"),
    task = useTask(),
    key = useTransaction();
  useEffect(() => {
    lock(task.busy);
  }, [task.busy, lock]);
  const [reward, set] = useState(""),
    [apply, toggle] = useState(!!offer),
    [qty, quantity] = useState(1);
  return (
    <>
      <h3>{d.dish_name}</h3>
      <label>
        {t("Quantity")}
        <input
          required
          type="number"
          min={1}
          max={50}
          value={qty}
          onChange={(e) => quantity(Number(e.target.value))}
        />
      </label>
      {qty === 1 ? (
        <Fees d={d} />
      ) : (
        <p>
          {t("Estimated subtotal")} ₹{qty * d.price_inr} ·{" "}
          {t("Fees confirmed on order")}
        </p>
      )}
      <State {...wallet} />
      <label>
        {t("Use reward")}
        <select value={reward} onChange={(e) => set(e.target.value)}>
          <option value="">—</option>
          {wallet.data?.catalogue.map((c) => (
            <option value={c.code} key={c.code}>
              {c.title} · {c.coin_cost}
            </option>
          ))}
        </select>
      </label>
      {offer && (
        <label className="check">
          <input
            type="checkbox"
            checked={apply}
            onChange={() => toggle(!apply)}
          />
          {t("Apply offer")}
        </label>
      )}
      <small>{t("Final discounts are confirmed at checkout.")}</small>
      <State {...task} />
      <button
        disabled={
          !Number.isInteger(qty) ||
          qty < 1 ||
          qty > 50 ||
          task.busy ||
          task.error?.code === "ERR_IDEMPOTENCY_CONFLICT"
        }
        onClick={() =>
          task.run(async () => {
            const payload: Omit<OrderCheckoutRequest, "idempotency_key"> = {
              source: live ? "swiggy_mcp" : "campus_menu",
              restaurant_name: d.source_name,
              items: [
                {
                  dish_name: d.dish_name,
                  qty,
                  unit_price_inr: d.price_inr,
                  ...(!live ? { campus_menu_item_id: d.id } : {}),
                },
              ],
              reward_code: reward || undefined,
              offer_id: apply ? offer : undefined,
            };
            finish(
              await api("order", { ...payload, idempotency_key: key(payload) }),
            );
            await refresh();
          })
        }
      >
        {t("Confirm order")}
      </button>
    </>
  );
}
export default function Discover() {
  const { t } = useApp(),
    { taste_profile: f, profile } = useMe();
  const [published, publish] = useState(false),
    [setup, complete] = useState(false),
    [diet, pickDiet] = useState(""),
    [sourceTab, pickSource] = useState<"all" | "campus" | "swiggy" | "dineout">("all"),
    [selectedSpot, setSelectedSpot] = useState<string>(""),
    [spotDetails, setSpotDetails] = useState<
      Record<string, { summary: string; slots: string[] }>
    >({}),
    slotTask = useTask();
  const [locked, lock] = useState(false);
  const [q, search] = useState(""),
    [meal, choose] = useState(""),
    [token, session] = useState(""),
    [category, filter] = useState(""),
    [dish, set] = useState<Dish>(),
    [nudge, show] = useState<DiscoveryNudgeDTO>(),
    [offer, apply] = useState<string>(),
    [order, result] = useState<OrderCheckoutResponse>();
  useEffect(() => {
    if (sessionStorage.getItem("mess.published")) {
      publish(true);
      sessionStorage.removeItem("mess.published");
    }
    if (sessionStorage.getItem("mess.setup")) {
      complete(true);
      sessionStorage.removeItem("mess.setup");
    }
    const id = sessionStorage.getItem("mess.discovery") || crypto.randomUUID();
    sessionStorage.setItem("mess.discovery", id);
    session(id);
    search(new URLSearchParams(location.search).get("q") ?? "");
  }, []);
  const feed = useRead(
      "feed",
      "session_token=" + token + "&meal_period=" + meal,
      "",
      !!token,
    ),
    dineout = useRead(
      "dineout",
      "q=" + encodeURIComponent(q.trim() || meal || "dinner"),
      "",
      sourceTab === "dineout",
    ),
    plans = useRead("plans"),
    data = feed.data,
    live = data?.source === "swiggy_mcp";
  useEffect(() => {
    if (data?.nudge && !sessionStorage.getItem("mess.nudged")) {
      sessionStorage.setItem("mess.nudged", "1");
      show(data.nudge);
    }
  }, [data]);
  const items = data?.items.filter((x) => {
    const origin =
      x.source_origin ?? (live ? "swiggy_food" : "campus_menu");
    const matchesSource =
      sourceTab === "all" ||
      (sourceTab === "campus" && origin === "campus_menu") ||
      (sourceTab === "swiggy" && origin === "swiggy_food");
    return (
      matchesSource &&
      (!diet || x.diet_type === diet) &&
      (!category || x.category === category) &&
      [x.dish_name, x.source_name, ...x.tags]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase().trim())
    );
  });

  function loadSpotSlots(spot: DineoutSpotDTO) {
    setSelectedSpot(spot.id);
    if (spotDetails[spot.id]) return;
    slotTask.run(async () => {
      const res = await api("dineout", undefined, {
        query:
          "q=" +
          encodeURIComponent(q.trim() || "dinner") +
          "&restaurant_id=" +
          encodeURIComponent(spot.id),
      });
      if (res.selected_spot_details) {
        setSpotDetails((prev) => ({
          ...prev,
          [spot.id]: {
            summary: res.selected_spot_details!.summary,
            slots: res.selected_spot_details!.slots,
          },
        }));
      }
    });
  }
  return (
    <>
      {published && (
        <p className="notice success" role="status">
          {t("Menu published to campus.")}
        </p>
      )}
      {setup && (
        <div className="notice success row between" role="status">
          {t("Your meal preferences are saved.")}
          <button className="plain" onClick={() => complete(false)}>
            {t("Close")}
          </button>
        </div>
      )}
      <PromoCarousel />
      <div className="row" style={{ position: "relative" }}>
        <Search
          size={18}
          aria-hidden
          style={{
            position: "absolute",
            left: "13px",
            color: "var(--muted)",
            pointerEvents: "none",
          }}
        />
        <input
          type="search"
          aria-label={t("Search")}
          placeholder={t("Search for a dish")}
          style={{ paddingLeft: "38px" }}
          value={q}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <div className="row between">
        <Link href="/profile">
          {t(f?.diet_pattern || "")} · ₹{f?.budget_per_meal_inr} · {t("Edit")}
        </Link>
        <select
          className="w-auto max-w-[50%]"
          aria-label={t("Meal")}
          value={meal}
          onChange={(e) => {
            choose(e.target.value);
            filter("");
            pickDiet("");
          }}
        >
          <option value="">{t("Right now")}</option>
          {periods.map((x) => (
            <option key={x} value={x}>
              {t(x)}
            </option>
          ))}
        </select>
      </div>
      {!!f?.declared_allergens.length && (
        <small>
          {t("Declared allergies")} · {f.declared_allergens.join(", ")}.{" "}
          {t("Check ingredients with the kitchen.")}
        </small>
      )}
      {plans.data?.recommend_subscription && (
        <Link href="/subscriptions">{t("Compare monthly savings")} →</Link>
      )}
      <div className="row wrap" role="group" aria-label={t("Discover")}>
        {(
          [
            ["all", "All sources"],
            ["campus", "Campus verified"],
            ["swiggy", "Swiggy live"],
            ["dineout", "Dineout spots"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className="chip"
            aria-pressed={sourceTab === key}
            onClick={(e) => {
              selectionFeedback(e.currentTarget);
              pickSource(key);
            }}
          >
            {key === "swiggy" && <Sparkles size={14} />}
            {key === "campus" && <ShieldCheck size={14} />}
            {t(label)}
          </button>
        ))}
      </div>
      {data?.allergen_fallback_applied && sourceTab !== "dineout" && (
        <p className="notice" role="status">
          {t("Allergen safety active")}
        </p>
      )}
      {sourceTab === "dineout" ? (
        <>
          {dineout.busy && !dineout.data ? (
            <SkeletonCards variant="dishes" count={3} />
          ) : (
            <State {...dineout} />
          )}
          {dineout.data && !dineout.busy && !dineout.error && (
            <>
              <div className="row between">
                <h2>{t("Weekend campus dineout")}</h2>
                <span
                  className={
                    dineout.data.source === "swiggy_dineout"
                      ? "sourceBadge live"
                      : "sourceBadge verified"
                  }
                >
                  {dineout.data.source === "swiggy_dineout"
                    ? t("Live Swiggy Dineout")
                    : t("Campus hangout picks")}
                </span>
              </div>
              {!dineout.data.spots.length && <Empty />}
              {dineout.data.spots.map((spot, idx) => {
                const detail = spotDetails[spot.id];
                const isOpen = selectedSpot === spot.id;
                const slots = detail?.slots?.length ? detail.slots : spot.slots;
                return (
                  <article
                    key={spot.id}
                    className="card dineoutCard staggerItem"
                    style={{ "--i": idx } as CSSProperties}
                  >
                    <div className="row between">
                      <div>
                        <small className="row">
                          <MapPin size={13} />
                          {spot.locality}
                        </small>
                        <h3>{spot.name}</h3>
                      </div>
                      {spot.rating != null && (
                        <span className="ratingPill">
                          <Star size={12} fill="currentColor" />
                          {spot.rating.toFixed(1)}
                        </span>
                      )}
                    </div>
                    <p>
                      {spot.cuisines.join(" · ")}
                      {spot.cost_for_two_inr
                        ? ` · ₹${spot.cost_for_two_inr} ${t("for two")}`
                        : ""}
                    </p>
                    {spot.offer_text && (
                      <span className="badge">{spot.offer_text}</span>
                    )}
                    <button
                      type="button"
                      className="soft"
                      disabled={slotTask.busy && isOpen}
                      onClick={() => loadSpotSlots(spot)}
                    >
                      <Clock size={16} />
                      {t("Check table slots")}
                    </button>
                    {isOpen && (
                      <div className="stack" style={{ gap: 8 }}>
                        {slotTask.busy && !detail && <State busy />}
                        {detail?.summary && <small>{detail.summary}</small>}
                        <small>{t("Available slots today")}</small>
                        {slots.length ? (
                          <div className="row wrap">
                            {slots.map((s) => (
                              <span key={s} className="slotPill">
                                {s}
                              </span>
                            ))}
                          </div>
                        ) : (
                          !slotTask.busy && (
                            <small>{t("No live slots found")}</small>
                          )
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </>
          )}
        </>
      ) : (
        <>
          {feed.busy && !data ? (
            <SkeletonCards variant="dishes" count={3} />
          ) : (
            <State {...feed} />
          )}
          {data && !feed.busy && !feed.error && (
            <>
              <small>
                {live
                  ? t("Live restaurant menu")
                  : t("Campus menu · updated") +
                    " " +
                    stamp(data.last_confirmed_at)}
              </small>
              <div className="row wrap">
                {Array.from(new Set(data.items.map((d) => d.category))).map((x) => (
                  <button
                    key={x}
                    className="chip"
                    aria-pressed={category === x}
                    onClick={(e) => {
                      selectionFeedback(e.currentTarget);
                      filter(category === x ? "" : x);
                    }}
                  >
                    {t(x)}
                  </button>
                ))}
              </div>
              {(diet || new Set(data.items.map((d) => d.diet_type)).size > 1) && (
                <div className="row wrap">
                  {Array.from(new Set(data.items.map((d) => d.diet_type))).map(
                    (d) => (
                      <button
                        className="chip"
                        key={d}
                        aria-pressed={diet === d}
                        onClick={(e) => {
                          selectionFeedback(e.currentTarget);
                          pickDiet(diet === d ? "" : d);
                        }}
                      >
                        {t(d)}
                      </button>
                    ),
                  )}
                </div>
              )}
              {!items?.length && (
                <>
                  <Empty />
                  <button
                    className="soft"
                    onClick={() => {
                      search("");
                      filter("");
                      pickDiet("");
                      choose("");
                      pickSource("all");
                    }}
                  >
                    {t("Clear filters")}
                  </button>
                </>
              )}
              {items?.map((d, idx) => {
                const pic = foodFor(d.dish_name);
                const isSwiggyDish =
                  d.source_origin === "swiggy_food" ||
                  (d.source_origin === undefined && live);
                return (
                  <article
                    key={d.id}
                    className="card dishCard staggerItem"
                    style={{ "--i": idx } as CSSProperties}
                  >
                    <div className="row between">
                      <div>
                        <div className="row wrap" style={{ gap: 6 }}>
                          <small>{d.source_name}</small>
                          <span
                            className={
                              isSwiggyDish
                                ? "sourceBadge live"
                                : "sourceBadge verified"
                            }
                          >
                            {isSwiggyDish
                              ? t("Swiggy live")
                              : t("Campus verified")}
                          </span>
                          {d.rating != null && (
                            <span className="ratingPill">
                              <Star size={11} fill="currentColor" />
                              {d.rating.toFixed(1)}
                            </span>
                          )}
                        </div>
                        <h2>{d.dish_name}</h2>
                        <p>
                          ₹{d.price_inr} ·{" "}
                          <span
                            className={
                              ["non_veg", "eggetarian"].includes(d.diet_type)
                                ? "text-danger"
                                : "text-success"
                            }
                          >
                            ● {t(d.diet_type)}
                          </span>
                        </p>
                      </div>
                      {pic && (
                        <div className="w-24 shrink-0">
                          <Food name={pic} />
                        </div>
                      )}
                    </div>
                    <div>
                      <span className="badge">
                        {d.score}/100 {t("match")}
                      </span>{" "}
                      {d.match_reasons.slice(0, 2).join(" · ")}
                    </div>
                    <small>
                      {d.allergen_data_verified
                        ? t("Listed allergens") +
                          " · " +
                          (d.declared_allergens.join(", ") || "—")
                        : t("Allergen details unverified")}
                    </small>
                    <Fees d={d} />
                    <button
                      onClick={(e) => {
                        selectionFeedback(e.currentTarget);
                        set(d);
                      }}
                    >
                      {t("Order now")}
                    </button>
                  </article>
                );
              })}
            </>
          )}
        </>
      )}
      {nudge && (
        <Modal title={nudge.reason} close={() => show(undefined)}>
          {nudge.alternatives.slice(0, 3).map((x) => (
            <button
              className="soft"
              key={x.id}
              onClick={() => {
                show(undefined);
                set(x);
              }}
            >
              {x.dish_name} · ₹{x.price_inr}
            </button>
          ))}
          {nudge.offer && profile.is_adult_verified && (
            <button
              onClick={() => {
                apply(nudge.offer?.id);
                show(undefined);
              }}
            >
              {t("Apply offer")} ₹{nudge.offer.discount_inr}
            </button>
          )}
        </Modal>
      )}
      {dish && (
        <Modal
          title={t("Checkout")}
          close={() => {
            if (!locked) set(undefined);
          }}
        >
          <Checkout
            lock={lock}
            dish={dish}
            live={live}
            offer={offer}
            finish={(o) => {
              lock(false);
              result(o);
              set(undefined);
              apply(undefined);
              feed.retry();
            }}
          />
        </Modal>
      )}
      {order && (
        <Modal title={t(order.order.status)} close={() => result(undefined)}>
          <p>
            {order.order.restaurant_name} · {stamp(order.order.created_at)}
          </p>
          {order.order.items_json.map((item, i) => (
            <p key={i}>
              {item.qty} × {item.dish_name} · ₹{item.unit_price_inr}
            </p>
          ))}
          {(
            [
              "subtotal_inr",
              "packaging_fee_inr",
              "delivery_fee_inr",
              "platform_fee_inr",
            ] as const
          ).map((k) => (
            <p key={k}>
              {t(k)} · ₹{order.order[k]}
            </p>
          ))}
          <p>
            {t("Discount")} ₹{order.order.coin_discount_inr} + ₹
            {order.order.offer_discount_inr}
          </p>
          <h2>
            {t("Total")} ₹{order.order.total_payable_inr}
          </h2>
          <p>
            {t("Coins")} +{order.coins_earned} / −{order.coins_spent}
          </p>
          <Help />
        </Modal>
      )}
    </>
  );
}
