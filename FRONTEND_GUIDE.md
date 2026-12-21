# Swiggy Mess+ — Complete Frontend Retention & Maintenance Guide

## 1. Project Overview

- **Purpose & Scope:** Consumer-grade Next.js 15 App Router frontend covering all 15 SRS functional requirements across M1 (Campus Menu OCR & Safe Discovery), M2 (Subscriptions, Razorpay & Digital QR Passes), M3 (Daily Games, Streaks & Coin Wallet), M4 (Grounded En/Hi/Hinglish AI Support & Refund/Safety Triage), plus Partner QR Scanner (`/partner`) and Operations Console (`/ops`).
- **Tech Stack:** Next.js `15.5.31` App Router, React `19`, strict TypeScript, Tailwind CSS + semantic CSS variables (`Swiggy_UI_Color_System.pdf`), `@supabase/supabase-js` Phone OTP Auth, native `fetch` (`src/lib/api.ts`), `lucide-react`, `qrcode`, `html5-qrcode`, `gsap` + `@gsap/react` (lazy on `/`), `motion/mini` (`src/lib/motion.ts`), Playwright + `axe-core`.

## 2. Local Setup & Commands (Zero Secrets)

- **Node Version:** `24.22.1` (`npm`).
- **Environment (`frontend/.env.local` from `frontend/.env.example`):**
  - `NEXT_PUBLIC_SUPABASE_URL`: Public Supabase project URL.
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Public anon/publishable key.
  - `NEXT_PUBLIC_API_BASE_URL`: Backend API origin + `/api/v1` (local `http://localhost:3001/api/v1`).
  - **Rule:** Never place `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, or `QR_HMAC_SECRET` in `frontend/`.
- **Commands (`cd frontend`):**
  - `npm ci` -> install dependencies.
  - `npm run dev` -> local dev server on `http://localhost:3000` (uses `.next-dev`).
  - `npm run build` / `npm run start` -> production build (`17/17` static routes) and production server.
  - `npm run typecheck` / `npm run lint` / `npm test` (`28/28` unit + resilience + contract parity tests) / `npm run qa` (Playwright Chrome E2E across 33 mocked ops + responsive + Hindi + axe-core) / `npm audit --omit=dev`.

## 3. Repository & Frontend Folder Structure

```text
frontend/
├── public/
│   ├── brand/              # Authorized Swiggy logo PNG & icon
│   └── images/             # Precompressed WebP food assets + small/ (<250 KB) game sprites
├── src/
│   ├── app/
│   │   ├── page.tsx        # Public landing page (/) + landing.css
│   │   ├── login/          # Dedicated Sign In (/login) + login.css
│   │   ├── signup/         # Dedicated Sign Up (/signup) with consent gate
│   │   ├── onboarding/     # 3-step student onboarding (Campus -> DOB -> Taste)
│   │   ├── (student)/      # Student shell routes:
│   │   │   ├── discover/   # Personalized safe discovery, PromoCarousel, nudge & order checkout
│   │   │   ├── scan/       # Gemini OCR menu uploader, manual editor & campus confirm
│   │   │   ├── subscriptions/ # Savings calculator, checkout, pause/cancel, 640px QR pass
│   │   │   ├── games/      # Trivia, This or That, Memory Match + 18+ taste prompt
│   │   │   ├── wallet/     # FIFO coin expiry ledger, rewards preview & targeted offers
│   │   │   ├── support/    # Grounded multilingual chat, 3-photo evidence, refunds, P1 112 safety
│   │   │   └── profile/    # Editable food preferences, locked DOB, DPDP account deletion
│   │   ├── partner/        # Kitchen summary & html5-qrcode pass scanner (/partner)
│   │   └── ops/            # Feature kill switches, limits & internal audit modal (/ops)
│   ├── components/         # AuthScreen, Brand, Decision, LandingMotion, Profile, PromoCarousel, ui
│   ├── i18n/               # Strictly paired en.json & hi.json dictionaries (441 keys)
│   ├── lib/                # api.ts, context.tsx, motion.ts, payment.ts, phone.ts, time.ts
│   └── types/api.ts        # Byte-identical mirror of backend/src/types/api.ts
└── tests/                  # core.test.mjs, resilience.test.mjs, browser.mjs, mock.ts
```

## 4. Design System & Accessibility

- **Colors (`globals.css`):** Strictly follows `doc/Swiggy_UI_Color_System.pdf`: Swiggy Orange (`#FF5200`), Accessible CTA (`#C43D00` white contrast `5.23:1`), White (`#FFFFFF`), Section Surface (`#F0F0F5`), Warm Cream (`#FDF5EE`), Salt (`#FFEDE3`), Base Ink (`#02060C`), Offer Green (`#1BA672`), Offer Mint (`#C8F9E5`), Bank Purple (`#5134B6`), plus semantic success/warning/danger states.
- **Typography:** Locally bundled `@fontsource-variable/plus-jakarta-sans` (`400–700`) + `@fontsource-variable/noto-sans-devanagari` via `next/font/local` (zero remote font requests).
- **Motion:** GSAP ScrollTrigger runs only on `/`; `motion/mini` lazy-loads via `useEntrance` (`220–260 ms`) when `prefers-reduced-motion` is off. Never add decorative bounce to `/partner`, `/ops`, or `role="alert"` safety banners.
- **Accessibility:** Semantic `<header>`, `<nav>`, `<main>`, native `<dialog>` (`showModal()` + Escape restore), `role="alert"` error banners, keyboard-focusable horizontal audit region (`tabIndex={0}`), pauseable `PromoCarousel`. Zero axe-core violations verified across desktop/mobile widths.

## 5. Authentication, Session Lifecycle & RBAC

- **Phone OTP (`/login`, `/signup`):** Dedicated `AuthScreen.tsx` using Supabase Phone OTP (`+91` normalization in `phone.ts`), 60s `sessionStorage` resend cooldown, `?next=` open-redirect sanitization (`destination()`), and dev-only `?demo=1` (`NODE_ENV === "development" && hostname === "localhost"`).
- **Session State (`context.tsx`):** Subscribes to `auth().onAuthStateChange`; triggers **single** `GET /me` profile fetch per authenticated user (`INITIAL_SESSION` deduplicated) and invalidates in-flight queries (`resetSession()`) on account switch or `SIGNED_OUT`.
- **Deleted Account Handling (`api.ts` + `context.tsx`):** When `GET /me` returns `401` for a DPDP-deleted account, `api.ts` flags `detail: { deleted: true }`, clears the Supabase session, and displays `"This account has been deleted and cannot sign in."` (preserving `401` reset for expired tokens).
- **Client Role Guards (UX routing only — enforced server-side by backend & DB RLS):**
  - Incomplete Student (`!campus_id || !default_drop_point_id || !date_of_birth || !taste_profile`) -> `/onboarding`.
  - Ready Student -> `/discover`, `/scan`, `/subscriptions`, `/games`, `/wallet`, `/support`, `/profile`, `/onboarding` (`/partner`, `/ops` redirect to `/discover`).
  - Partner -> `/partner` only; Ops -> `/ops` only.

## 6. API Integration & Network Optimization

- **Client Architecture (`src/lib/api.ts`):** Native `fetch` with `45 s` `AbortController` timeout, `cache: "no-store"`, `redirect: "error"`, Bearer header from Supabase session, `Retry-After` `429` tracking, and generation counter preventing stale cross-account updates.
- **Deduplication & Caching:**
  - Concurrent identical `GET` requests share a single in-flight promise (`inflightGets`, abort-safe).
  - Reference data (`op === "plans"` returning campuses, drop points, and plans) is cached in memory (`plansCache`, `60 s` TTL), immediately cleared on `resetSession()`, `checkout`, `pause`, or `cancel`.
  - Volatile endpoints (`me`, `feed`, `wallet`, `active`, `tickets`, `kitchen`, `logs`, `config`) are NEVER cached across navigations.
- **Contract Parity Rule:** `src/types/api.ts` must stay byte-identical to `../backend/src/types/api.ts` (enforced automatically by `tests/core.test.mjs`).

## 7. Security & Privacy Boundaries

- **Student DTO Sanitization:** Confidential backend attributes (`holdout_group`, `risk_flag`, `rule_version`, `sha256_hash`, `is_duplicate_hash`) are stripped on the server; `Decision.tsx` renders `rule_version` only when `/ops` passes `internal`.
- **DOB Immutability:** After onboarding records `date_of_birth`, `Profile.tsx` renders the input `readOnly`, omits it from `PATCH /profile`, and backend rejects unauthorized changes with `403`.
- **File & URL Safety:** `fileError()` validates magic bytes (`JPEG`, `PNG`, `PDF`), restricts support evidence to JPG/PNG `<= 10 MB`, and `trustedPreview()` validates preview origins.
- **Security Headers (`next.config.mjs`):** Strict CSP (Supabase + API + Razorpay only), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(self), microphone=()`, `productionBrowserSourceMaps: false`, and production `Strict-Transport-Security`.

## 8. Troubleshooting & Feature Maintenance Checklist

- **Adding a feature/field:** Update `backend/src/types/api.ts`, copy identically to `frontend/src/types/api.ts`, add keys to both `en.json` and `hi.json`, add/update `tests/mock.ts`, and run `npm run typecheck && npm run lint && npm test && npm run build && npm run qa`.
- **Blocked external items:** Live Chrome SMS OTP requires Supabase Dashboard Test Phone Numbers; physical mobile QR scan requires HTTPS deployment; live Swiggy MCP requires trusted TLS CA + OAuth token (UI degrades seamlessly to `<24 h` confirmed campus menus).
