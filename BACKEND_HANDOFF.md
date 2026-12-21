# Mess+ — Backend Team Handoff

**Current Status:** `backend` (`Next.js 15.5.31`, `32` `/api/v1/*` API handlers + `/api/health`) compiles with `0` TypeScript errors, builds cleanly, has **`0` production dependency vulnerabilities** (`npm audit --omit=dev`), and passes **13/15 live checks** in `backend/scripts/verify-live.mjs` (`1` blocked on missing `RAZORPAY_WEBHOOK_SECRET`, `1` failed on remote DB missing migration `007`).

---

## 1. Backend Changes Already Completed (Review Before Merging)

| File | Previous Behavior | New Behavior | Verification Evidence |
| --- | --- | --- | --- |
| [auth.ts](backend/src/lib/auth.ts), [me/route.ts](backend/src/app/api/v1/me/route.ts), [me/profile/route.ts](backend/src/app/api/v1/me/profile/route.ts) | Returned raw DB row including `holdout_group`, `risk_flag` (`ProfileDTO`) and allowed authenticated minors/students to overwrite `date_of_birth` | Added explicit allowlist `toPublicProfileDto()` stripping `holdout_group` & `risk_flag`; `PATCH /me/profile` rejects DOB change with `403 ERR_FORBIDDEN` once set (unless `role === 'ops'`) | `verify-live.mjs` (`PASS` `AUTH + DTO_EXPOSURE` & `minorDobBypass` `403`) + Chrome (`0` leaked fields) |
| [types/api.ts](backend/src/types/api.ts), [tickets/route.ts](backend/src/app/api/v1/support/tickets/route.ts), [messages/route.ts](backend/src/app/api/v1/support/tickets/[ticketId]/messages/route.ts), [ops/audit-logs/route.ts](backend/src/app/api/v1/ops/audit-logs/route.ts) | Exposed `rule_version` inside student-facing `RefundDecisionDTO` | Removed `rule_version` from `RefundDecisionDTO`; created `OpsRefundDecisionDTO` scoped exclusively to `GET /ops/audit-logs` | `frontend/tests/core.test.mjs` + `verify-live.mjs` (`PASS`) |
| [gemini.ts](backend/src/lib/gemini.ts), [env.ts](backend/src/lib/env.ts) | Hardcoded retired `gemini-2.5-flash` (`404 NOT_FOUND`); `extractMenuItemsWithGemini` lacked `try/catch` (`500` on AI error) | Configurable `GEMINI_MODEL` (default `gemini-3.5-flash-lite`); wrapped OCR generation in `GeminiUnavailableError` (`200` `ERR_AI_UNAVAILABLE_FALLBACK`) | Live OCR `201` (`2010–2435 ms`, `fallback=false`); live Hindi/English AI chat `2238 ms` |
| [mcp.ts](backend/src/lib/mcp.ts), [backend/.env.example](backend/.env.example) | REST GET failed against `mcp.swiggy.com/food`; introduced unused `SWIGGY_MCP_DINEOUT_URL` | Streamable HTTP MCP JSON-RPC (`initialize` -> `notifications/initialized` -> `tools/list` -> `tools/call` -> `DELETE` cleanup), strict `8 s` timeout, HTTPS validation, `<24 h` `campus_fallback`, removed `SWIGGY_MCP_DINEOUT_URL` | Live `<24 h` `campus_fallback` (`418–623 ms`, `10–12` safe dishes) |
| [razorpay.ts](backend/src/lib/razorpay.ts), [webhooks/razorpay/route.ts](backend/src/app/api/v1/webhooks/razorpay/route.ts), [cancel/route.ts](backend/src/app/api/v1/subscriptions/[subId]/cancel/route.ts) | Accepted weak amount/currency/status checks; stale activation risk; no sub refund webhook sync; placeholder webhook check incomplete; cancel mutated DB before live refund failure | Added `hasConfiguredWebhookSecret()`, malformed JSON `400`, `captured`/`paid` status check, plan amount & `INR` validation, out-of-order guard, subscription refund webhook reconciliation, atomic cancel rollback | Live sandbox order `order_UEbG...`, unsigned webhook `401`, live pause (`200`), cancel (`799`) & dup-cancel rejection |
| [package.json](backend/package.json), [next.config.ts](backend/next.config.ts), [middleware.ts](backend/src/middleware.ts), [api/health/route.ts](backend/src/app/api/health/route.ts) | `npm audit` had 3 vulns (`zod`, `postcss`/`next`); dev server wrote into `.next`; no `/api/health` or HSTS | Upgraded `zod@^4.6.7` + `postcss@^8.5.35` override (`0` vulns); isolated `.next-dev`; disabled prod browser source maps; added `/api/health` & prod HSTS/security headers | `npm audit --omit=dev` -> `0 vulnerabilities`; `tsc` & `next build` -> `0` errors; `/api/health` -> `200` |

---

## 2. Remaining Backend Team Tasks

1. **`P0` — Razorpay Webhook Secret & Live End-to-End Reconciliation (`FR-2.1`, `FR-2.2`)**
   - **Location:** [webhooks/razorpay/route.ts](backend/src/app/api/v1/webhooks/razorpay/route.ts), `RAZORPAY_WEBHOOK_SECRET` in hosting/dev env.
   - **Current State:** Live sandbox order creation works (`simulated=false`), unsigned webhooks return `401`, **but `RAZORPAY_WEBHOOK_SECRET` is missing/placeholder** so no Razorpay-delivered sandbox `payment.captured` / `refund.processed` webhook has been verified live.
   - **Required Action:** Configure real Razorpay webhook secret in Razorpay Sandbox Dashboard, point webhook to deployed `https://<backend>/api/v1/webhooks/razorpay`, complete a real sandbox checkout payment, verify `pending_payment` -> `active` transition, and test cancellation refund against the real `pay_*` payment ID.
   - **Verification:** `POST /api/v1/webhooks/razorpay` signed event returns `200 { processed: true }`, subscription activates, `/api/health` shows `razorpay_webhook_configured: true`.

2. **`P1` — Swiggy Food MCP Trusted TLS & OAuth Authorization (`FR-1.4`)**
   - **Location:** [mcp.ts](backend/src/lib/mcp.ts), `SWIGGY_MCP_ENDPOINT_URL`, `SWIGGY_MCP_API_KEY`.
   - **Current State:** Local host sits behind a Fortinet TLS inspection proxy (`CN=FG4H0FT922902072` -> `SELF_SIGNED_CERT_IN_CHAIN`) and lacks authorized OAuth token for `https://mcp.swiggy.com/food`.
   - **Required Action:** Run in an environment with a trusted CA chain (never disable TLS verification), implement/configure official Swiggy MCP OAuth token exchange with strict per-user session isolation if required by Swiggy's auth flow, and discover live tool names via `tools/list`.
   - **Verification:** `GET /api/v1/discovery/recommendations?location_consent=true` returns `source: "swiggy_mcp"` under `<= 8 s` with normalized safe dishes and real prices/availability.

3. **`P1` — Production HTTPS API Deployment, Physical QR & Retention Scheduler (`DEPLOY`, `FR-2.3`, DPDP)**
   - Configure Vercel/HTTPS deployment with exact `ALLOWED_ORIGIN` matching the production frontend origin.
   - Verify `/api/health` (`db_ok: true`), CSP compatibility, and physical mobile QR scanning end-to-end.
   - Schedule periodic cleanup for expired 90-day `menu_uploads` / `evidence_photos` storage objects (`retention_expires_at < now()`), as automated background cron execution is not yet provisioned.

---

## 3. Server Environment Variables Required (`backend/.env.local` / Hosting Secrets)

| Variable | Scope | Status in Local Env | Owner |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Public URL/Anon + Server-only Service Role | Configured | Backend / DB |
| `GEMINI_API_KEY`, `GEMINI_MODEL` (`gemini-3.5-flash-lite`) | Server-only AI OCR & Support | Configured & Live Verified | Backend |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Server-only Sandbox Orders/Refunds | Configured & Live Verified (Orders) | Backend |
| `RAZORPAY_WEBHOOK_SECRET` | Server-only Webhook HMAC | **MISSING / PLACEHOLDER** | Backend |
| `SWIGGY_MCP_ENDPOINT_URL` (`https://mcp.swiggy.com/food`), `SWIGGY_MCP_API_KEY` | Server-only Read-only Food MCP | URL Configured; **Auth Token / Trusted CA Missing** | Backend |
| `QR_HMAC_SECRET`, `ALLOWED_ORIGIN` | Server-only QR Signing & CORS | Configured | Backend |

## 4. Backend Acceptance Checklist

- [ ] `cd backend && npm audit --omit=dev` -> `0 vulnerabilities`
- [ ] `cd backend && npm run typecheck && npm run build` -> `0` errors
- [ ] `VERIFY_API_BASE=http://127.0.0.1:3102/api/v1 node backend/scripts/verify-live.mjs` -> All checks `PASS` (including `Runtime RLS` after DB migration `007` and live Razorpay webhook secret check)
- [ ] Live Razorpay sandbox webhook delivery activates a `pending_payment` subscription and refunds a captured `pay_*` payment
- [ ] Live Swiggy Food MCP `tools/list` / `tools/call` verified on trusted TLS network (with OAuth if required)
- [ ] Production `/api/health` over HTTPS returns `200 { ok: true }` with restricted `ALLOWED_ORIGIN` CORS headers
