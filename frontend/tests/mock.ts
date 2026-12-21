import type { Page } from "playwright";
import type { Op, Output } from "../src/lib/api";
import type {
  UserRole,
  GameType,
  PlanCode,
  OrderStatus,
  TicketStatus,
  TicketPriority,
  PreferredLang,
  IssueCategory,
  DietPattern,
  MealPeriod,
  RefundDecisionType,
} from "../src/types/api";
type Sample<T> =
  T extends Array<infer V>
    ? Sample<V>[]
    : T extends object
      ? { [P in keyof T]?: Sample<T[P]> }
      : T;
type FixtureMap = {
  "GET /me": Sample<Output<"me">>;
  "PATCH /me/profile": Sample<Output<"profile">>;
  "PUT /me/taste-profile": Sample<Output<"taste">>;
  "DELETE /me/data": Sample<Output<"erase">>;
  "POST /menus/upload": Sample<Output<"upload">>;
  "GET /menus/:id": Sample<Output<"draft">>;
  "POST /menus/:id/confirm": Sample<Output<"confirm">>;
  "POST /menus/manual": Sample<Output<"manual">>;
  "GET /discovery/recommendations": Sample<Output<"feed">>;
  "GET /discovery/dineout": Sample<Output<"dineout">>;
  "POST /orders/checkout": Sample<Output<"order">>;
  "GET /subscriptions/plans": Sample<Output<"plans">>;
  "POST /subscriptions/calculate-savings": Sample<Output<"savings">>;
  "POST /subscriptions/checkout": Sample<Output<"checkout">>;
  "GET /subscriptions/active": Sample<Output<"active">>;
  "POST /subscriptions/:id/pause": Sample<Output<"pause">>;
  "POST /subscriptions/:id/cancel": Sample<Output<"cancel">>;
  "POST /subscriptions/:id/qr-token": Sample<Output<"pass">>;
  "GET /partner/kitchen-summary": Sample<Output<"kitchen">>;
  "POST /partner/redeem-qr": Sample<Output<"redeem">>;
  "GET /games/hub": Sample<Output<"hub">>;
  "POST /games/start": Sample<Output<"start">>;
  "POST /games/submit": Sample<Output<"submit">>;
  "POST /games/spin": Sample<Output<"spin">>;
  "POST /games/taste-suggestion/confirm": Sample<Output<"suggest">>;
  "GET /coins/wallet": Sample<Output<"wallet">>;
  "POST /coins/redeem-preview": Sample<Output<"preview">>;
  "GET /support/tickets": Sample<Output<"tickets">>;
  "POST /support/tickets": Sample<Output<"ticket">>;
  "POST /support/tickets/:id/messages": Sample<Output<"message">>;
  "POST /support/tickets/:id/evidence": Sample<Output<"evidence">>;
  "POST /support/orders/:id/late-goodwill": Sample<Output<"goodwill">>;
  "GET /ops/config": Sample<Output<"config">>;
  "PATCH /ops/config": Sample<Output<"update">>;
  "GET /ops/audit-logs": Sample<Output<"logs">>;
};
// Isolated network fixture. Never imported by the app.
export const base = "http://127.0.0.1:3100";
export const calls = new Set();
export async function setup(page: Page, role: UserRole = "student") {
  const now = new Date().toISOString(),
    campus_id = "11111111-1111-4111-8111-111111111101",
    id = crypto.randomUUID();
  const point = { id: crypto.randomUUID(), name: "Hostel Block A", campus_id },
    kitchen = { id: crypto.randomUUID(), name: "Campus Kitchen", campus_id };
  const profile = {
    id,
    role,
    campus_id,
    full_name: "Test Student",
    preferred_lang: "en" as PreferredLang,
    date_of_birth: "2003-01-01",
    is_adult_verified: true,
    default_drop_point_id: point.id,
  };
  const dish = {
    id: crypto.randomUUID(),
    source_name: "Campus Kitchen",
    dish_name: "Paneer Thali",
    category: "thali",
    meal_period: "lunch" as MealPeriod,
    diet_type: "veg" as DietPattern,
    price_inr: 120,
    tags: [],
    declared_allergens: ["milk"],
    allergen_data_verified: true,
    score: 94,
    match_reasons: ["Within budget", "Matches paneer"],
    fee_breakdown: {
      subtotal_inr: 120,
      delivery_fee_inr: 10,
      packaging_fee_inr: 5,
      platform_fee_inr: 5,
      total_inr: 140,
    },
  };
  const order = {
    id,
    subtotal_inr: 120,
    packaging_fee_inr: 5,
    delivery_fee_inr: 10,
    platform_fee_inr: 5,
    restaurant_name: kitchen.name,
    total_payable_inr: 140,
    created_at: now,
    late_goodwill_eligible: true,
    status: "delivered" as OrderStatus,
    items_json: [{ qty: 1, dish_name: "Paneer Thali", unit_price_inr: 120 }],
    coin_discount_inr: 0,
    offer_discount_inr: 0,
  };
  const ticket = {
    id,
    status: "open" as TicketStatus,
    issue_category: "general" as IssueCategory,
    language: "en" as PreferredLang,
    priority: "NORMAL" as TicketPriority,
    created_at: now,
    grievance_sla_due_at: now,
  };
  const plans = ["Flex", "Student 20", "Group 20"].map((display_name, i) => ({
    display_name,
    code: ["flex", "student_20", "group_20"][i] as PlanCode,
    price_inr: [900, 1700, 1600][i],
    meals_count: i ? 20 : 10,
    validity_days: 30,
    min_group_size: i === 2 ? 5 : 1,
  }));
  const sub = {
    id,
    meals_total: 20,
    status: "active" as "active",
    expires_at: now,
  };
  const config = {
    earning_enabled: true,
    redemption_enabled: true,
    offers_enabled: true,
    auto_refund_enabled: true,
    daily_game_coin_cap: 10,
    holdout_percentage: 10,
    refund_max_per_claim_inr: 150,
    refund_max_30d_count: 3,
    refund_max_30d_inr: 300,
    daily_offer_budget_inr: 500,
    updated_at: now,
  };
  const streaks = {
    current_activity_streak: 5,
    freezes_available: 1,
    current_order_streak: 2,
  };
  const types: GameType[] = ["food_trivia", "this_or_that", "memory_match"];
  const control = {
    active: true,
    lang: "en" as PreferredLang,
    profile,
    code: "",
    fallback: false,
    expired: false,
    used: false,
    token: "isolated-test-pass-only",
    credits: 14,
    practice: false,
    source: "campus_fallback" as "campus_fallback" | "swiggy_mcp",
    empty: false,
    nudge: false,
    decision: "APPROVE" as RefundDecisionType,
    attempts: [] as string[],
    bodies: {} as Record<string, unknown>,
    reason: "",
    late: false,
    limit: false,
    payment: "dismiss",
    checkoutAttempts: 0,
    authIssue: "",
    registrationFlags: [] as boolean[],
    slowUpload: false,
    rejectUpload: false,
    interruptActive: false,
    firstLogin: false,
  };
  await page.addInitScript(() => {
    window.addEventListener("load", () => {
      const flag = document.createElement("strong");
      flag.textContent = "MOCK QA";
      flag.style.cssText =
        "position:fixed;bottom:0;right:0;background:#111;color:#fff;font-size:10px;padding:1px 4px;z-index:1000;pointer-events:none";
      document.body.append(flag);
    });
  });
  await page.route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname.replace("/api/v1", ""),
      method = req.method();
    if (url.origin === base) return route.continue();
    const headers = {
      "Access-Control-Allow-Origin": base,
      "Access-Control-Allow-Headers": "*",
      "Access-Control-Allow-Methods": "POST,GET,PUT,DELETE,PATCH,OPTIONS",
    };
    const send = (json: unknown, status = 200) =>
      route.fulfill({ json, status, headers });
    if (method === "OPTIONS") return route.fulfill({ headers, status: 204 });
    const body: Record<string, string> = req
      .headers()
      ["content-type"]?.includes("application/json")
      ? req.postDataJSON()
      : {};
    if (
      url.hostname === "checkout.razorpay.com" &&
      control.payment === "script"
    )
      return route.abort();
    if (url.hostname === "checkout.razorpay.com")
      return route.fulfill({
        contentType: "application/javascript",
        body: "window.Razorpay=class{constructor(o){this.o=o}on(_,fn){this.fail=fn}close(){}open(){if(document.querySelector('dialog[open]'))throw Error();if(window.failPayment)this.fail();else if(window.dismissed)this.o.handler();else{window.dismissed=true;this.o.modal.ondismiss()}}}",
      });
    if (path.startsWith("/auth/v1/")) {
      if (path.endsWith("/otp"))
        control.registrationFlags.push(req.postDataJSON().create_user);
      if (path.endsWith("/otp") && control.authIssue === "reject")
        return send({ message: "denied" }, 400);
      if (path.endsWith("/otp") && control.authIssue === "rate")
        return send({ message: "slow down" }, 429);
      if (path.endsWith("/verify") && body.token === "222222")
        return send(
          {
            error_code: "otp_expired",
            code: "otp_expired",
            message: "expired",
          },
          403,
        );
      if (path.endsWith("/verify") && body.token === "000000")
        return send({ message: "invalid" }, 400);
      if (path.endsWith("/verify"))
        return send({
          user: { id, role: "authenticated", aud: "authenticated" },
          access_token: "fixture.session.value",
          refresh_token: "fixture",
          token_type: "bearer",
          expires_in: 3600,
        });
      return send({});
    }
    if (url.hostname !== "localhost" || !url.pathname.startsWith("/api/v1/"))
      return route.abort();
    if (req.headers().authorization !== "Bearer fixture.session.value")
      return send({}, 403);
    const op = method + " " + path.replace(id, ":id");
    calls.add(op);
    control.bodies[op] = body;
    const meta: {
      request_id: string;
      timestamp_ist: string;
      fallback_used?: boolean;
    } = { request_id: id, timestamp_ist: now };
    const bad = (code: string, status = 400) =>
      send({ ok: false, data: null, error: { code }, meta }, status);
    if (op === "POST /menus/upload" && control.slowUpload)
      await new Promise((r) => setTimeout(r, 1500));
    if (op === "POST /menus/upload" && control.rejectUpload)
      return bad("ERR_FILE_TOO_LARGE", 413);
    if (op === "POST /subscriptions/checkout") control.checkoutAttempts++;
    if (op === "GET /subscriptions/active" && control.interruptActive)
      return route.abort();
    if (op === "PUT /me/taste-profile") control.firstLogin = false;
    if (op === "POST /orders/checkout")
      control.attempts.push(body.idempotency_key);
    if (control.code) {
      const code = control.code;
      control.code = "";
      return bad(code, code === "ERR_UNAUTHORIZED" ? 401 : 400);
    }
    if (op === "PATCH /me/profile") Object.assign(profile, body);
    if (op === "PATCH /ops/config") Object.assign(config, body);
    if (op === "POST /subscriptions/:id/cancel") control.active = false;
    if (op === "POST /partner/redeem-qr") {
      if (body.qr_payload === "expired-test") return bad("ERR_QR_EXPIRED", 410);
      if (body.qr_payload !== control.token) return bad("ERR_NOT_FOUND", 404);
      if (control.used) return bad("ERR_QR_ALREADY_USED", 409);
      control.used = true;
    }
    if (
      control.fallback &&
      ["POST /menus/upload", "POST /support/tickets/:id/messages"].includes(op)
    ) {
      meta.fallback_used = true;
      return bad("ERR_AI_UNAVAILABLE_FALLBACK", 200);
    }
    const questions =
      body.game_type === types[0]
        ? Array.from({ length: 5 }, (_, i) => ({
            id: String(i),
            q: "Which dish?",
            options: ["Dosa", "Chai", "Dal", "Rice"],
          }))
        : body.game_type === types[1]
          ? Array.from({ length: 10 }, (_, i) => ({
              id: String(i),
              a: "Dosa",
              b: "Rice",
            }))
          : [
              {
                id,
                pairs: ["Dosa", "Rice", "Dal", "Chai", "Paneer", "Jamun"].map(
                  (pair_id) => ({ pair_id, label: pair_id }),
                ),
              },
            ];
    const fixtures: FixtureMap = {
      "GET /me": {
        profile,
        taste_profile: control.firstLogin
          ? null
          : {
              diet_pattern: "veg" as DietPattern,
              declared_allergens: ["peanuts"],
              budget_per_meal_inr: 150,
              liked_tags: ["paneer"],
              disliked_tags: [],
              location_consent: false,
            },
        streaks,
      },
      "PATCH /me/profile": { profile },
      "PUT /me/taste-profile": { taste_profile: body },
      "DELETE /me/data": { deleted: true },
      "GET /discovery/recommendations": {
        source: control.source,
        items: control.empty ? [] : [dish],
        last_confirmed_at: now,
        nudge: control.nudge
          ? {
              reason: "Within budget",
              alternatives: [dish],
              offer: { id, discount_inr: 20 },
            }
          : undefined,
      },
      "GET /discovery/dineout": {
        source: "campus_curated",
        spots: [
          {
            id: "curated-1",
            name: "Campus Courtyard Cafe",
            locality: "North Gate Plaza",
            rating: 4.5,
            cost_for_two_inr: 450,
            cuisines: ["North Indian", "Cafe"],
            offer_text: "Flat 15% off with Student ID",
            slots: ["13:00", "19:30", "20:30"],
            source: "campus_curated",
          },
        ],
      },
      "POST /orders/checkout": { order, coins_earned: 10, coins_spent: 0 },
      "POST /menus/manual": { upload_id: id, items: [dish] },
      "POST /menus/upload": { upload_id: id, draft_items: [dish] },
      "GET /menus/:id": {
        upload: { source_name: "Test mess", mime_type: "image/png" },
        items: [dish],
        signed_preview_url: "/brand/swiggy-logo.png",
      },
      "POST /menus/:id/confirm": { items: [dish] },
      "GET /subscriptions/plans": {
        plans,
        drop_points: [point],
        partner_kitchens: [kitchen],
        recommend_subscription: true,
      },
      "POST /subscriptions/calculate-savings": {
        current_monthly_spend_inr: 2400,
        comparisons: plans.map((p) => ({
          ...p,
          plan_code: p.code,
          effective_per_meal_inr: p.price_inr / p.meals_count,
          savings_inr: 250,
        })),
      },
      "GET /subscriptions/active": {
        subscription: control.active ? sub : null,
        plan: plans[1],
        drop_point: point,
        partner_kitchen: kitchen,
        meals_remaining: control.credits,
        pauses_used: 1,
        max_pauses: control.limit ? 1 : 7,
        next_cutoff_ist: control.late
          ? now
          : new Date(Date.now() + 600000).toISOString(),
        paused_dates: [],
      },
      "POST /subscriptions/checkout": {
        subscription_id: id,
        razorpay_order_id:
          control.payment === "invalid" ? "order_sbx_none" : "order_test",
        razorpay_key_id: "rzp_test_fixture",
        amount_paise: 160000,
        group: { invite_code: "DEMO-GROUP" },
      },
      "POST /subscriptions/:id/pause": { meal_date: body.meal_date },
      "POST /subscriptions/:id/cancel": {
        status: "cancelled",
        refund_amount_inr: 0,
      },
      "POST /subscriptions/:id/qr-token": {
        subscription_id: id,
        qr_payload: control.token,
        expires_at: new Date(
          Date.now() + (control.expired ? -10000 : 600000),
        ).toISOString(),
        meal_slot_id: body.meal_slot_id,
      },
      "GET /partner/kitchen-summary": {
        kitchens: [kitchen],
        totals: {
          committed_count: 10,
          redeemed_count: control.used ? 4 : 3,
          pending_count: control.used ? 6 : 7,
        },
        summary: [
          {
            drop_point_id: id,
            drop_point_name: point.name,
            meal_slot_id: "2026-12-21:lunch",
            committed_count: 10,
            redeemed_count: 3,
            pending_count: 7,
          },
        ],
      },
      "POST /partner/redeem-qr": {
        redemption_id: id,
        subscription_id: id,
        student_name: "Test Student",
        meal_slot_id: "lunch" as MealPeriod,
        meals_remaining: 13,
        redeemed_at: now,
      },
      "GET /games/hub": {
        streaks,
        earned_today: control.practice ? 10 : 2,
        daily_cap: 10,
        kill_switches: { earning_enabled: !control.practice },
        games: types.map((game_type, i) => ({
          game_type,
          max_coins: [5, 2, 3][i],
        })),
      },
      "POST /games/start": {
        questions_sanitized: questions,
        game_type: body.game_type as GameType,
        session_id: id,
        is_practice: control.practice,
      },
      "POST /games/submit": {
        session_id: id,
        score: 5,
        max_score: 5,
        coins_awarded: control.practice ? 0 : 2,
        streak: streaks,
        new_balance: 52,
        is_practice: control.practice,
        taste_suggestion: { prompt: "Add paneer?", tag: "paneer" },
      },
      "POST /games/spin": {
        segment_index: 2,
        segment_label: "Paneer Jackpot +5",
        coins_awarded: control.practice ? 0 : 5,
        is_practice: control.practice,
        already_spun_today: false,
        cap_reached: control.practice,
        new_balance: 55,
        streak_multiplier: 1,
      },
      "POST /games/taste-suggestion/confirm": {
        accepted: Boolean(body.accept),
      },
      "GET /coins/wallet": {
        active_balance: 150,
        expiring_in_7d: 10,
        weekly_redemptions_used: 1,
        max_weekly_redemptions: 3,
        catalogue: [
          {
            code: "DISC_20",
            title: "₹20 off",
            coin_cost: 100,
            min_order_inr: 149,
          },
        ],
        ledger_history: [
          { id, entry_type: "game_earn", delta: 2, created_at: now },
        ],
      },
      "POST /coins/redeem-preview": {
        eligible: !control.reason,
        discount_inr: 20,
        reason: control.reason,
      },
      "GET /support/tickets": { tickets: [ticket], recent_orders: [order] },
      "POST /support/tickets": {
        ticket: {
          ...ticket,
          ...body,
          status: body.fallback_mode ? "escalated" : ("open" as TicketStatus),
        },
      },
      "POST /support/tickets/:id/messages":
        body.content === "safety"
          ? { safety_alert: {}, ticket_status: "escalated" }
          : {
              assistant_message: { content: "Request reviewed" },
              refund_decision: {
                decision: control.decision,
                approved_amount_inr: 120,
              },
              ticket_status: "open" as TicketStatus,
            },
      "POST /support/tickets/:id/evidence": { photo_id: id },
      "POST /support/orders/:id/late-goodwill": { coins_awarded: 100 },
      "GET /ops/config": {
        config,
        kpi_summary: {
          auto_resolution_pct: 65,
          total_refund_decisions: 20,
          auto_approved_count: 13,
          escalated_tickets_count: 1,
          active_subscriptions_count: 23,
          today_offers_spend_inr: 120,
          holdout_vs_treatment_lift: {
            lift_pct: 6,
            treatment_avg_orders: 5,
            holdout_avg_orders: 4.7,
          },
        },
      },
      "PATCH /ops/config": { config },
      "GET /ops/audit-logs": {
        audit_logs: [
          {
            id,
            action: "OPS_CONFIG_UPDATED",
            actor_type: "ops_admin",
            created_at: now,
            entity_type: "ops_config",
          },
        ],
        escalated_tickets: [
          {
            ticket,
            student: profile,
            order_snapshot: order,
            messages: [{ id, sender: "user", content: "Missing item" }],
            evidence_photos: [],
            refund_decisions: [],
          },
        ],
      },
    };
    const data = fixtures[op as keyof FixtureMap];
    if (!data) {
      console.error("Missing fixture", op);
      return bad("ERR_NOT_FOUND", 404);
    }
    return send({ ok: true, data, error: null, meta });
  });
  return control;
}
