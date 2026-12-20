# Mess+ Campus Platform — Backend & Database → Frontend Team Handoff (Frozen v1.0)

> **Status:** Backend (34/34 REST endpoints) + Database (26 tables, 6 atomic RPCs, RLS, private storage buckets, seed data, and `backend/src/types/database.ts`) are **complete, strictly typed, and verified** against each other.

---

## 1. Quick Start & Connection Details

| Setting | Value |
|---|---|
| **Backend Directory** | `backend/` (Next.js 15 App Router + TypeScript) |
| **Local Backend URL** | `http://localhost:3001` |
| **API Base Path** | `http://localhost:3001/api/v1` (or `/api/v1` when merged/proxied) |
| **CORS** | Pre-configured in `backend/src/middleware.ts` for `/api/v1/*` (`ALLOWED_ORIGIN`, default mirrors request origin) |
| **Frozen Shared Types** | `backend/src/types/api.ts` — copy/import directly into `frontend/src/types/api.ts` |
| **Start Backend Locally** | `cd backend && npm install && npm run dev` (requires `backend/.env.local`) |

### Frontend Environment Variables Required (`frontend/.env.local`)
```env
NEXT_PUBLIC_SUPABASE_URL=<same Supabase project URL as backend>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<same Supabase anon key as backend>
NEXT_PUBLIC_API_BASE_URL=http://localhost:3001/api/v1
```

> **CRITICAL RULE:** Use the Supabase browser SDK (`@supabase/supabase-js` with anon key) **ONLY** for Phone/OTP sign-in and retrieving `session.access_token`. **NEVER** write business logic, grade games, compute coin balances, filter allergens locally, or mutate tables directly from the client. Every read/write goes through `/api/v1/*`.

---

## 2. Typed Auth-Aware API Client (`frontend/src/hooks/useApi.ts`)

Copy `backend/src/types/api.ts` to `frontend/src/types/api.ts`, then use this single typed client everywhere:

```ts
import { supabaseBrowser } from '@/lib/supabase-browser';
import type { ApiResponse } from '@/types/api';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? '/api/v1';

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {}
): Promise<ApiResponse<T>> {
  const {
    data: { session },
  } = await supabaseBrowser.auth.getSession();

  const headers = new Headers(init.headers);
  if (session?.access_token) {
    headers.set('Authorization', `Bearer ${session.access_token}`);
  }
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });

  return res.json() as Promise<ApiResponse<T>>;
}

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}
```

### Auth & Role Matrix
- Backend extracts JWT from `Authorization: Bearer <token>` (or Supabase `sb-*-auth-token` cookie).
- Soft-deleted DPDP accounts (`deleted_at IS NOT NULL`) are rejected with `401 ERR_UNAUTHORIZED`.
- **Roles:**
  - `student` routes accept `['student', 'ops']`
  - `partner` routes accept `['partner', 'ops']`
  - `ops` routes accept `['ops']` only
  - `/me` and `/me/profile` accept any authenticated role

---

## 3. Unified Response Envelope & Error Code UI Mapping

Every endpoint returns:
```ts
interface ApiResponse<T> {
  ok: boolean;
  data: T | null;
  error: {
    code: ApiErrorCode;
    message: string;   // Safe human-readable message (fraud-neutral)
    details?: unknown; // Optional Zod validation error details
  } | null;
  meta: {
    request_id: string;
    timestamp_ist: string;  // ISO 8601 explicitly in +05:30
    fallback_used?: boolean;
  };
}
```

### Canonical `ApiErrorCode` Handling Table (21 Codes)

| Error Code | HTTP | Required Frontend UI Handling |
|---|---|---|
| `ERR_UNAUTHORIZED` | 401 | Clear Supabase session and redirect to `/login?next=<current_path>` |
| `ERR_FORBIDDEN` | 403 | Show role/permission notice (e.g., partner/ops-only screen) |
| `ERR_VALIDATION` | 400 | Display inline form error (`error.message` / `error.details.fieldErrors`) |
| `ERR_RATE_LIMITED` | 429 | Show cooldown toast (respect `Retry-After` header) |
| `ERR_NOT_FOUND` | 404 | Show friendly empty/not-found card |
| `ERR_KILL_SWITCH_ACTIVE` | 403 | Show neutral banner ("Temporarily paused by Campus Ops") & disable action |
| `ERR_UNDERAGE_RESTRICTED` | 403 | Hide/disable taste-learning opt-in & targeted offers ("Available for 18+ verified accounts under DPDP rules") |
| `ERR_ALLERGEN_UNVERIFIED` | 400 | Flag unverified allergen dish warning |
| `ERR_MCP_TIMEOUT_FALLBACK` | 200 | Show "Campus Fallback Menu" freshness badge |
| `ERR_CUTOFF_PASSED` | 400 | Show amber toast explaining 8:00 PM IST prior-day pause cutoff |
| `ERR_PAUSE_LIMIT_REACHED` | 400 | Show amber badge (`7 / 7 pauses used`) & disable pause button |
| `ERR_QR_EXPIRED` | 410 | Partner: show red status card; Student: show "Regenerate QR" button |
| `ERR_QR_ALREADY_USED` | 409 | Partner: show red "ALREADY REDEEMED" card; Student: mark slot redeemed |
| `ERR_DAILY_COIN_CAP` | 200/400 | Show friendly blue badge ("Daily 10-coin cap reached! Keep playing in Practice Mode.") |
| `ERR_PRACTICE_ONLY` | 200/400 | Display Practice Mode indicator (0 coins) |
| `ERR_INSUFFICIENT_COINS` | 400 | Disable selected reward card with "Need X more coins" helper |
| `ERR_REDEMPTION_LIMIT_REACHED` | 400 | Disable redemption with "3/3 weekly redemptions used" helper |
| `ERR_IDEMPOTENCY_CONFLICT` | 409 | Prevent duplicate submit; refresh resource state |
| `ERR_EVIDENCE_LIMIT` | 400 | Disable evidence uploader ("Max 3 photos per ticket") |
| `ERR_FILE_TOO_LARGE` | 413 | Show "File must be <= 10 MB" inline error |
| `ERR_AI_UNAVAILABLE_FALLBACK` | **200** | **Check `error?.code === 'ERR_AI_UNAVAILABLE_FALLBACK' \|\| meta.fallback_used`**: auto-switch `/support` chat into Structured Ticket Form (`fallback_mode: true`), or `/scan` into manual entry — NEVER show a dead error page |

---

## 4. Complete 34-Endpoint API Reference

### 4.1 Auth, Profile & DPDP Privacy (4 Endpoints)

| Method & Path | Role | Request Payload | 200/201 `data` Type (`src/types/api.ts`) |
|---|---|---|---|
| `GET /me` | Any | None | `GetMeResponse`: `{ profile, taste_profile, coin_balance: { active_balance, expiring_in_7d }, streaks, active_subscription }` |
| `PATCH /me/profile` | Any | `{ full_name?, campus_id?, default_drop_point_id?, preferred_lang?: 'en'\|'hi', date_of_birth?: 'YYYY-MM-DD' \| null }` | `PatchProfileResponse`: `{ profile }` (DB trigger auto-updates `is_adult_verified` from `date_of_birth`) |
| `PUT /me/taste-profile` | Student | `{ diet_pattern, declared_allergens[], budget_per_meal_inr (40..1000), liked_tags[], disliked_tags[], location_consent }` | `PutTasteProfileResponse`: `{ taste_profile }` |
| `DELETE /me/data` | Student | `{ confirm: true }` | `DeleteMyDataResponse`: `{ deleted, deleted_menu_files, deleted_evidence_files }` (after success, sign out locally) |

---

### 4.2 Feature 1 — Smart Menu Scanner & Personalized Discovery (5 Endpoints)

| Method & Path | Role | Request Payload / Query | 200/201 `data` Type & Notes |
|---|---|---|---|
| `POST /menus/upload` | Student | `multipart/form-data`: `file` (JPG/PNG/PDF `<=10MB`), `source_name`, `campus_id?` (UUID; defaults to profile campus) | **Rate limit: 5/min.** Returns `MenuUploadResponse`: `{ upload_id, signed_preview_url, draft_items[] }`. Items are unconfirmed (`is_confirmed=false`) until confirm step. On AI outage returns HTTP 200 + `ERR_AI_UNAVAILABLE_FALLBACK` with `upload_id` & `signed_preview_url`. |
| `GET /menus/:uploadId` | Student | None | `GetMenuUploadResponse`: `{ upload, signed_preview_url, items[] }` (15-min signed preview URL for side-by-side edit screen) |
| `POST /menus/:uploadId/confirm` | Student | `{ items: [{ id?, dish_name, price_inr, category, diet_type, meal_period, declared_allergens[], allergen_data_verified, tags? }] }` | `ConfirmMenuResponse`: `{ upload, items[] }`. Sets `is_confirmed=true`, `last_confirmed_at=NOW()` — items become searchable ONLY after this call. |
| `POST /menus/manual` | Student | `{ campus_id, source_name, items: [...] }` | `ManualMenuResponse`: `{ upload_id, items[] }` (zero-image manual entry path, saved directly as confirmed) |
| `GET /discovery/recommendations` | Student | Query: `?meal_period=lunch&session_token=<uuid>&lat=&lng=` (`meal_period` defaults to IST time-of-day if omitted) | `DiscoveryRecommendationsResponse`: `{ source: 'swiggy_mcp'\|'campus_fallback', last_confirmed_at?, items: ScoredDishDTO[], nudge?: { reason, alternatives (<=3), offer? } }`. Check `data.source === 'campus_fallback'` to display freshness badge (`last_confirmed_at`). Hard diet + fail-closed allergen filter runs server-side before scoring. Max 1 nudge per `session_token`; `nudge.offer` only attached for `18+` non-holdout users. |

---

### 4.3 Feature 2 — Campus Meal Subscriptions & Partner QR (10 Endpoints)

| Method & Path | Role | Request Payload / Query | 200/201 `data` Type & Notes |
|---|---|---|---|
| `GET /subscriptions/plans` | Student | None | `SubscriptionPlansResponse`: `{ plans[], drop_points[], partner_kitchens[], recommend_subscription }` (`true` if `>=4` orders in last 7 days) |
| `POST /subscriptions/calculate-savings` | Student | `{ meals_per_week (1..28), avg_order_spend_inr (30..2000) }` | `CalculateSavingsResponse`: `{ current_monthly_spend_inr, comparisons: [{ plan_code, display_name, meals_count, price_inr, monthly_cost_inr, savings_inr, effective_per_meal_inr }] }` |
| `POST /subscriptions/checkout` | Student | `{ plan_code: 'flex'\|'student_20'\|'group_20', drop_point_id, partner_kitchen_id, group_invite_code?, idempotency_key }` | `SubscriptionCheckoutResponse`: `{ subscription_id, razorpay_order_id, amount_paise, razorpay_key_id, group? }`. Pass `razorpay_order_id` + `razorpay_key_id` to Razorpay Checkout modal (`checkout.razorpay.com/v1/checkout.js`), then poll `GET /subscriptions/active`. |
| `POST /webhooks/razorpay` | Webhook | Razorpay signed JSON + `x-razorpay-signature` header | Server-to-server webhook (activates subscription, reconciles Group 20 cohort, syncs cancel/refund coin ledger). Not called by frontend directly. |
| `GET /subscriptions/active` | Student | None | `ActiveSubscriptionResponse`: `{ subscription, plan, drop_point, partner_kitchen, meals_remaining, pauses_used, max_pauses, paused_dates[], next_cutoff_ist, group_status }` (`group_status` includes `reprice_deadline_at` & `needs_members_count` when `<5` members) |
| `POST /subscriptions/:subId/pause` | Student | `{ meal_date: 'YYYY-MM-DD' }` | `PauseSubscriptionResponse`: `{ subscription_id, meal_date, pauses_used, new_expires_at }`. Enforces 8:00 PM IST prior-day cutoff (`ERR_CUTOFF_PASSED`) & max 7 pauses (`ERR_PAUSE_LIMIT_REACHED`). |
| `POST /subscriptions/:subId/cancel` | Student | `{ reason: string }` | `CancelSubscriptionResponse`: `{ subscription_id, status: 'cancelled', refund_amount_inr, razorpay_refund_id, meals_remaining, meals_total }` (100% if unused, else `floor((remaining/total) * paid)`). |
| `POST /subscriptions/:subId/qr-token` | Student | `{ meal_slot_id: 'YYYY-MM-DD:lunch' \| 'YYYY-MM-DD:dinner' }` | `GenerateQrTokenResponse`: `{ qr_payload, expires_at, meal_slot_id, subscription_id }`. Render `qr_payload` via `qrcode` with live 10-min countdown ring. |
| `GET /partner/kitchen-summary` | Partner | Query: `?date=YYYY-MM-DD` (defaults to IST today) | `PartnerKitchenSummaryResponse`: `{ date, kitchens[], summary: [{ drop_point_id, drop_point_name, meal_slot_id, committed_count, redeemed_count, pending_count }], totals }` |
| `POST /partner/redeem-qr` | Partner | `{ qr_payload: string }` | `RedeemQrResponse`: `{ redemption_id, subscription_id, student_name, meal_slot_id, meals_remaining, redeemed_at }`. Idempotent single-use lock; re-scan returns `409 ERR_QR_ALREADY_USED`. |

---

### 4.4 Feature 3 — Daily Food Games, Streaks, Coins & Demo Checkout (7 Endpoints)

| Method & Path | Role | Request Payload | 200/201 `data` Type & Notes |
|---|---|---|---|
| `GET /games/hub` | Student | None | `GamesHubResponse`: `{ ist_date, earned_today, daily_cap, played_today, games[], streaks, kill_switches: { earning_enabled, redemption_enabled, offers_enabled } }` |
| `POST /games/start` | Student | `{ game_type: 'food_trivia' \| 'this_or_that' \| 'memory_match' }` | `StartGameResponse`: `{ session_id, game_type, is_practice, earning_enabled, questions_sanitized[] }`. **Never** contains `correct_idx`. If `is_practice === true`, display Practice Mode banner. |
| `POST /games/submit` | Student | `{ session_id, answers, client_elapsed_ms }` | **Rate limit: 20/min.** `SubmitGameResponse`: `{ session_id, score, max_score, coins_awarded, is_practice, cap_reached, new_balance, streak, taste_suggestion? }`. See exact `answers` formats & anti-cheat timers below! |
| `POST /games/taste-suggestion/confirm` | Student | `{ session_id, accept: boolean }` | `ConfirmTasteSuggestionResponse`: `{ accepted, tag, liked_tags[] }`. Returns `403 ERR_UNDERAGE_RESTRICTED` for `<18` users. |
| `GET /coins/wallet` | Student | None | `CoinsWalletResponse`: `{ active_balance, expiring_in_7d, weekly_redemptions_used, max_weekly_redemptions: 3, catalogue[], ledger_history[] }` |
| `POST /coins/redeem-preview` | Student | `{ reward_code: string, subtotal_inr: number }` | `RedeemPreviewResponse`: `{ eligible, discount_inr, coins_required, reason? }` (computes exact `min(value, floor(20% * subtotal), 50)`) |
| `POST /orders/checkout` | Student | `{ source: 'swiggy_mcp'\|'campus_menu'\|'subscription', restaurant_name, items: [{ dish_name, qty, unit_price_inr, campus_menu_item_id? }], reward_code?, offer_id?, idempotency_key }` | `OrderCheckoutResponse`: `{ order, coins_earned, coins_spent, new_balance, streaks, was_duplicate }`. Always attach `crypto.randomUUID()` as `idempotency_key` and pass `campus_menu_item_id` when ordering from campus menu. |

#### Exact `POST /games/submit` Payload Formats & Minimum Timers
- **Anti-Cheat Plausibility Timers** (enforced server-side via `started_at` AND `client_elapsed_ms`):
  - `food_trivia` & `this_or_that`: must be `>= 2500ms` (else `400 ERR_VALIDATION`)
  - `memory_match`: must be `>= 4000ms` (else `400 ERR_VALIDATION`)
- **Accepted `answers` shapes:**
  - `food_trivia`: `{ "<question_id>": <option_index_0_to_3> }` (or array of `{ question_id, selected_idx }`) — 1 coin/correct, max 5 coins
  - `this_or_that`: `{ "<question_id>": "a" | "b" }` (or array of `{ question_id, choice }`) — 2 coins on completing all pairs; returns `taste_suggestion` ONLY if `profile.is_adult_verified === true`
  - `memory_match`: `{ matched_pairs: ["dosa", "biryani", "samosa", "chai", "paneer", "jamun"] }` (or `{ matched_pairs: 6 }`) — 3 coins on matching all 6 pairs

---

### 4.5 Feature 4 — 24/7 Multilingual AI Support, Instant Refunds & Ops (8 Endpoints)

| Method & Path | Role | Request Payload / Query | 200/201 `data` Type & Notes |
|---|---|---|---|
| `GET /support/tickets` | Student | None | `GetSupportTicketsResponse`: `{ tickets[], recent_orders[] }` (`recent_orders` includes `delay_minutes` & `late_goodwill_eligible` boolean for one-tap 100-coin button) |
| `POST /support/tickets` | Student | `{ order_id?, language: 'en'\|'hi'\|'hinglish', issue_category, description?, fallback_mode? }` | `CreateSupportTicketResponse`: `{ ticket, safety_alert? }`. Used both for starting chat AND submitting the AI-outage structured fallback form (`fallback_mode: true`). |
| `POST /support/tickets/:ticketId/messages` | Student | `{ content: string, claimed_item_names?: string[], claim_amount_inr?: number }` | **Rate limit: 15/min.** `PostSupportMessageResponse`: `{ assistant_message, safety_alert?, refund_decision?, ticket_status, fallback_mode? }`.<br>• If `safety_alert` is returned: pin full-width red `role="alert"` banner with `tel:112` button immediately (LLM bypassed).<br>• If `error.code === 'ERR_AI_UNAVAILABLE_FALLBACK'` or `meta.fallback_used`: switch chat input to Structured Ticket Form.<br>• If `refund_decision` is returned: render green card for `APPROVE` (`<60s` instant refund) or amber card for `ESCALATE` using `refund_decision.message` (neutral copy; zero auto-denials). |
| `POST /support/tickets/:ticketId/evidence` | Student | `multipart/form-data`: `photo` (JPG/PNG `<=10MB`) | `UploadEvidenceResponse`: `{ photo_id, signed_url }`. Max 3 photos/ticket (`ERR_EVIDENCE_LIMIT`). Duplicate hash flag is **never** exposed to student. |
| `POST /support/orders/:orderId/late-goodwill` | Student | None | `LateGoodwillResponse`: `{ order_id, coins_awarded: 100, delay_minutes, new_balance, already_issued }`. Requires `>=20 min` delivery delay; idempotent. |
| `GET /ops/config` | Ops | None | `GetOpsConfigResponse`: `{ config, kpi_summary: { auto_resolution_pct, total_refund_decisions, auto_approved_count, escalated_tickets_count, active_subscriptions_count, today_offers_spend_inr, holdout_vs_treatment_lift } }` |
| `PATCH /ops/config` | Ops | Partial `{ earning_enabled?, redemption_enabled?, offers_enabled?, auto_refund_enabled?, daily_game_coin_cap?, holdout_percentage (5..20)?, refund_max_per_claim_inr?, refund_max_30d_count?, refund_max_30d_inr?, daily_offer_budget_inr? }` | `PatchOpsConfigResponse`: `{ config }`. Immediately busts 60s cache (`<=1 min` kill-switch SLA) and writes `audit_logs`. |
| `GET /ops/audit-logs` | Ops | Query: `?limit=50&entity_type=` | `GetOpsAuditLogsResponse`: `{ audit_logs[], escalated_tickets: [{ ticket, student, order_snapshot, messages[], evidence_photos[] (includes is_duplicate_hash & signed_url), refund_decisions[] }] }` |

---

## 5. Seeded Database IDs & Reference Data (`backend/supabase/migrations/004_seed.sql`)

Use these exact seeded records when testing onboarding, discovery, subscriptions, and wallet flows:

- **Campus:**
  - `id`: `11111111-1111-4111-8111-111111111101` — `IIT Campus Pilot Zone` (`Bengaluru`, `lat: 12.9716, lng: 77.5946`)
- **Drop Points:**
  - `22222222-2222-4222-8222-222222222201` — `Hostel Block A Gate` (`Near Main Mess Reception`)
  - `22222222-2222-4222-8222-222222222202` — `Academic Quad Drop Point` (`Opposite Central Library`)
- **Partner Kitchen:**
  - `33333333-3333-4333-8333-333333333301` — `Campus Annapurna Tiffins` (cutoff `20` = 8:00 PM IST)
- **Subscription Plans:**
  - `flex` — Flex 10 (`10` meals, `30` days, `₹900`)
  - `student_20` — Student 20 (`20` meals, `30` days, `₹1,700`)
  - `group_20` — Group 20 (`20` meals, `30` days, `₹1,600`, `min_group_size: 5`)
- **Reward Catalogue Codes:**
  - `DISC_20` — `100` coins → `₹20` off (`min_order_inr: 149`)
  - `DISC_50` — `250` coins → `₹50` off (`min_order_inr: 250`)
  - `DELIVERY_WAIVER_30` — `150` coins → up to `₹30` delivery fee waiver (`min_order_inr: 149`)
- **Pre-seeded Confirmed Campus Menu Items (6 dishes):**
  - Masala Dosa + Sambar (`₹65`, veg, breakfast, allergen: `mustard`)
  - Rajma Chawal Bowl (`₹95`, veg, lunch)
  - Paneer Butter Masala Thali (`₹120`, veg, lunch, allergen: `dairy`)
  - Egg Bhurji + 3 Rotis (`₹105`, eggetarian, dinner, allergens: `egg, gluten`)
  - Dal Tadka + Jeera Rice (`₹90`, jain, dinner)
  - Chicken Biryani Half (`₹140`, non_veg, dinner, allergen: `dairy`)
- **Pre-seeded Game Bank:** `7` Food Trivia Qs, `12` This-or-That pairs, `1` Memory Match 6-pair deck.

---

## 6. Final Pre-Demo Coordination Notes (For Ops / Project Owner)

Before running end-to-end QA with Frontend + Backend + Supabase live:
1. **Populate `backend/.env.local`** from `backend/.env.example` (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `RAZORPAY_*`, `QR_HMAC_SECRET`, `ALLOWED_ORIGIN`).
2. **Create the 4 Demo Accounts in Supabase Auth** (Phone/OTP test numbers `+919999990001`–`0004` → OTP `123456`) and set their `profiles` rows:
   - `+919999990001` → `role = 'student'`, `date_of_birth = '2003-05-15'` (`is_adult_verified = true`), `holdout_group = false`, `campus_id = '11111111-1111-4111-8111-111111111101'`
   - `+919999990002` → `role = 'student'`, `date_of_birth = '2010-05-01'` (`is_adult_verified = false` — tests DPDP `<18` gate)
   - `+919999990003` → `role = 'partner'`, and set `partner_kitchens.owner_user_id = <partner_user_uuid>` on kitchen `33333333-3333-4333-8333-333333333301`
   - `+919999990004` → `role = 'ops'`
3. **Optional Demo Menu Items for Judge Walkthrough:** Add 1 dish with `declared_allergens = ['peanuts']` and 1 dish with `allergen_data_verified = false` (via `POST /api/v1/menus/manual` or SQL) to showcase Test #1 (hard allergen exclusion) live!
