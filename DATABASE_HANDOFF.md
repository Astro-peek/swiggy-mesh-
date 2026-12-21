# Mess+ — Database Team Handoff

**Current Status:** Supabase PostgreSQL project (`nggarhfvvanxwbwflqig.supabase.co`) runs migrations `001`–`006` (`26` RLS-protected tables, `6` `SECURITY DEFINER` RPCs restricted to `service_role`, private `menu-uploads` & `refund-evidence` buckets, append-only `coin_ledger` & `audit_logs` triggers). Staging accounts & fixtures are provisioned, **but P0 migration `007_rls_profile_column_guard.sql` is NOT yet applied on remote Supabase.**

---

## 1. Database Artifacts Created / Prepared

| File | Purpose | Applied Remotely? | Verification & Action |
| --- | --- | --- | --- |
| [007_rls_profile_column_guard.sql](backend/supabase/migrations/007_rls_profile_column_guard.sql) | Revokes `SELECT`/`UPDATE` on privileged `public.profiles` columns (`holdout_group`, `risk_flag`, `deleted_at`, `role`, `is_adult_verified`, `phone`) from `authenticated`; adds `app_private.guard_profile_dob_change()` trigger locking `date_of_birth` once set | **UNAPPLIED (P0 Blocker)** | Apply via Supabase SQL Editor (`psql`/`supabase` CLI & DB password unavailable locally); verify with `verify-live.mjs` |
| [provision-staging.mjs](backend/scripts/provision-staging.mjs) | Idempotently provisions 7 disposable `@messplus.invalid` test users, links `partner_kitchens.owner_user_id` for `partner_1` & `partner_2`, seeds `<24 h` safe/allergen/unverified/vegan/jain & `>24 h` stale menus, active `student_20` sub, coins, and late/delivered orders | Executable & Run (`0` errors) | Re-run cleanly anytime to refresh disposable staging fixtures |
| [cleanup-staging.mjs](backend/scripts/cleanup-staging.mjs) | Safely deletes ONLY `@messplus.invalid` staging fixtures without touching reference data or real accounts | Ready | Run before production cutover |
| [verify-live.mjs](backend/scripts/verify-live.mjs) | Runtime RLS, column guard, RBAC, storage isolation, concurrent `[200, 409]` QR redemption, and M1–M6 live test runner | Executed | Currently catches `[FAIL] Runtime RLS (profiles column guard)` until `007` is applied |

---

## 2. Critical Security Requirements & Unresolved Runtime Failure

- **Active Failure in `verify-live.mjs`:**
  `[FAIL] Runtime RLS (profiles column guard) — Migration 007_rls_profile_column_guard.sql not yet applied on remote DB (updateErr=false, selectErr=false)`
  Because `003_rls_and_storage.sql` `profiles_update_own` and `profiles_select_own` allow all columns, an `authenticated` user calling Supabase PostgREST directly can currently query `holdout_group`/`risk_flag`/`deleted_at` and update `role` to `'ops'` or mutate `date_of_birth` to bypass the 18+ gate.
- **Required Fix (Exact Migration Steps):**
  1. Open **Supabase Dashboard (`nggarhfvvanxwbwflqig`) -> SQL Editor** (authorized staging project).
  2. Paste and execute the exact contents of [007_rls_profile_column_guard.sql](backend/supabase/migrations/007_rls_profile_column_guard.sql).
  3. Re-run `VERIFY_API_BASE=http://127.0.0.1:3102/api/v1 node backend/scripts/verify-live.mjs` (must output `[PASS] Runtime RLS + Column Guard (profiles SELECT/UPDATE/DOB)`).
- **Verified Passing RLS/RPC Protections:** Anon queries to `orders` return `0` rows; cross-user `orders` SELECT returns `0` rows; `ops_config` and `audit_logs` return `0` rows to students; direct `authenticated` calls to `get_user_coin_balance` RPC error cleanly; cross-user private `refund-evidence` storage listing returns `0` files.

---

## 3. Staging Auth Accounts & Browser Phone OTP Prerequisites

- **Provisioned Roles (`provision-staging.mjs`):**
  - `staging-student1@messplus.invalid` (`+919999910001`): Adult Student (`peanuts` allergen, `veg`, active `student_20` sub, late & claimable orders).
  - `staging-student2@messplus.invalid` (`+919999910002`): Adult Student (`0` declared allergens — sees unverified dishes flagged).
  - `staging-minor@messplus.invalid` (`+919999910003`): Under-18 Student (`is_adult_verified=false`, locked DOB).
  - `staging-partner1@messplus.invalid` (`+919999910004`): Owns `Campus Annapurna Tiffins` (`33333333-3333-4333-8333-333333333301`).
  - `staging-partner2@messplus.invalid` (`+919999910005`): Owns `Academic Quad Kitchen (Staging)`.
  - `staging-ops@messplus.invalid` (`+919999910006`): Ops Admin (`role = 'ops'`).
  - `staging-dpdp@messplus.invalid` (`+919999910007`): Disposable DPDP deletion test user.
  - Note: `+919999900001` remains intentionally **soft-deleted** (`deleted_at IS NOT NULL`) to preserve deleted-account rejection verification (`401`). Do not restore without authorization.
- **Browser SMS-Free OTP Setup Required (Staging Dashboard):**
  Currently only `+919999900001` is mapped in Supabase Phone Test Numbers; requesting OTP for `+919999910001` fails (`422 sms_send_failed` Twilio error `20003`). Register `919999910001`–`919999910006` in **Supabase Dashboard -> Authentication -> Providers -> Phone -> Test Phone Numbers** (dev/staging only; never in production) for browser OTP testing.

---

## 4. Data Retention & Privacy Status

- `delete_user_dpdp_data(uuid)` (`002_rpc_and_triggers.sql`) and `DELETE /api/v1/me/data` (`backend/src/app/api/v1/me/data/route.ts`) anonymize `profiles`, set `deleted_at`, purge PII rows (`user_taste_profiles`, `menu_uploads`, `evidence_photos`, `support_messages`, `nudge_sessions`, `targeted_offers`), remove storage files, and preserve append-only `coin_ledger`/`audit_logs` (**LIVE VERIFIED**).
- `menu_uploads.retention_expires_at` (`90 days`) column exists in schema (`001_schema.sql`), **while automated scheduled purge job (`pg_cron` or scheduled Edge Function) for expired 90-day media & closed transcripts is pending team implementation.**

## 5. Database Acceptance Checklist

- [ ] Apply `007_rls_profile_column_guard.sql` on remote Supabase (`SQL Editor`)
- [ ] Re-run `verify-live.mjs` -> Confirm direct PostgREST `SELECT holdout_group, risk_flag, deleted_at`, `UPDATE role`, and minor `UPDATE date_of_birth` all fail cleanly while normal `PATCH /me/profile` succeeds
- [ ] Configure staging Test Phone Numbers (`919999910001`–`919999910006`) in Supabase Dashboard for Chrome OTP QA
- [ ] Verify automated 90-day retention purge job (`pg_cron` / backend cron) before production launch
- [ ] Run `node backend/scripts/cleanup-staging.mjs` before pointing database to live campus pilot users
