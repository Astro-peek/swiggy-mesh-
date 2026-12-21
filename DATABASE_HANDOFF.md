# Mess+ — Database Team Handoff

**Supabase Project:** `nggarhfvvanxwbwflqig` (`messplus-campus`, `ap-south-1`)  
**Current Status:** Remote database runs migrations `001`–`008` (`26` RLS-protected tables, `6` `SECURITY DEFINER` RPCs restricted to `service_role`, private `menu-uploads` & `refund-evidence` buckets, append-only `coin_ledger` & `audit_logs` triggers, `public.profiles` column-level guards + DOB lock, and `pg_cron` 90-day retention cleanup). Staging accounts & fixtures are provisioned and verified (`15/15` checks passing in `verify-live.mjs`).

---

## 1. Database Artifacts & Status

| File | Purpose | Applied / Status | Notes |
| --- | --- | --- | --- |
| [007_rls_profile_column_guard.sql](backend/supabase/migrations/007_rls_profile_column_guard.sql) | Restricts `authenticated` `SELECT`/`UPDATE` column grants on `public.profiles` (blocks `holdout_group`, `risk_flag`, `deleted_at`, `role`, `is_adult_verified`, `phone`, `id`, `created_at`); adds `app_private.guard_profile_dob_change()` + `trg_profiles_01_guard_dob_change` | **Applied (`20261221102500`)** | Defense-in-depth `403 ERR_FORBIDDEN` check also added in `PATCH /api/v1/me/profile` |
| [008_retention_cleanup_cron.sql](backend/supabase/migrations/008_retention_cleanup_cron.sql) | Enables `pg_cron` (`1.6.4`), indexes `retention_expires_at` columns, and schedules `messplus-90d-retention-cleanup` daily at `30 20 * * *` UTC (02:00 AM IST) via `app_private.run_scheduled_retention_cleanup(500)` | **Applied (`20261221103000`)** | Paired with `/api/v1/cron/retention-cleanup` + `backend/vercel.json` to remove Storage files before DB deletion |
| [provision-staging.mjs](backend/scripts/provision-staging.mjs) | Idempotently provisions 7 disposable `@messplus.invalid` test users, links `partner_kitchens.owner_user_id` for `partner_1` & `partner_2`, seeds `<24 h` & `>24 h` menus, active `student_20` sub, coins, and orders | **Executed (`0` errors)** | Re-run cleanly anytime to refresh disposable staging fixtures |
| [verify-live.mjs](backend/scripts/verify-live.mjs) | Runtime RLS, column guard, DOB lock, discovery safety/freshness, Ops RBAC, retention cron auth, and soft-delete verification | **Passing (`15/15`)** | Run `VERIFY_API_BASE=http://127.0.0.1:3102/api/v1 node backend/scripts/verify-live.mjs` |
| [retention-cleanup.mjs](backend/scripts/retention-cleanup.mjs) | CLI runner for 90-day Storage + DB cleanup | **Verified (dry-run)** | Dry-run by default; pass `--apply` to execute deletions |
| [cleanup-staging.mjs](backend/scripts/cleanup-staging.mjs) | Safely deletes ONLY `@messplus.invalid` staging fixtures, staging menus/kitchens, and staging Storage objects | **Verified (dry-run)** | Pass `--confirm` prior to production cutover |

---

## 2. Security & Runtime Verification Summary

- **Profile Column Guards & DOB Lock (`007_rls_profile_column_guard.sql`):**
  - `REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;` with explicit column-level `GRANT SELECT` and `GRANT UPDATE` to `authenticated`.
  - Direct PostgREST `SELECT holdout_group, risk_flag, deleted_at`, `SELECT *`, and `UPDATE role` return `HTTP 403` (`42501`).
  - Direct PostgREST `UPDATE date_of_birth` after `is_adult_verified = true` is blocked (`HTTP 400`), and `PATCH /api/v1/me/profile` returns `403 ERR_FORBIDDEN`, while DPDP deletion (`NEW.deleted_at IS NOT NULL`) remains permitted.
- **Verified Passing RLS/RPC Protections:**
  - `anon` queries to `orders` return `0` rows; cross-user `orders` `SELECT` returns `0` rows; `ops_config` and `audit_logs` return `0` rows to students; direct `authenticated` calls to `get_user_coin_balance` error cleanly; cross-user private `refund-evidence` storage listing returns `0` files.
  - Supabase Security Advisors (`get_advisors`): `0` database lints (`auth_leaked_password_protection` remains an Auth dashboard setting).

---

## 3. Staging Auth Accounts & Browser Phone OTP Prerequisites

- **Provisioned Roles (`@messplus.invalid`):**
  - `staging-student1@messplus.invalid` (`+919999910001`): Adult Student (`peanuts` allergen, `veg`, active `student_20` sub, late & claimable orders).
  - `staging-student2@messplus.invalid` (`+919999910002`): Adult Student (`0` declared allergens — sees unverified dishes flagged).
  - `staging-minor@messplus.invalid` (`+919999910003`): Under-18 Student (`is_adult_verified=false`).
  - `staging-partner1@messplus.invalid` (`+919999910004`): Owns `Campus Annapurna Tiffins` (`33333333-3333-4333-8333-333333333301`).
  - `staging-partner2@messplus.invalid` (`+919999910005`): Owns `Academic Quad Kitchen (Staging)`.
  - `staging-ops@messplus.invalid` (`+919999910006`): Ops Admin (`role = 'ops'`).
  - `staging-dpdp@messplus.invalid` (`+919999910007`): Disposable DPDP deletion test user.
  - Note: `+919999900001` remains intentionally **soft-deleted** (`deleted_at IS NOT NULL`) to preserve deleted-account rejection verification (`401`). Do not restore without authorization.
- **Browser SMS-Free OTP Setup Required (Manual Dashboard Step):**
  Register `919999910001`–`919999910006` under **Supabase Dashboard (`nggarhfvvanxwbwflqig`) -> Authentication -> Providers -> Phone -> Test Phone Numbers** (dev/staging only; remove before production) so Chrome browser OTP testing bypasses Twilio error `20003`.

---

## 4. Data Retention & Privacy Status

- `delete_user_dpdp_data(uuid)` (`002_rpc_and_triggers.sql`) and `DELETE /api/v1/me/data` (`backend/src/app/api/v1/me/data/route.ts`) anonymize `profiles`, set `deleted_at`, purge PII rows (`user_taste_profiles`, `menu_uploads`, `evidence_photos`, `support_messages`, `nudge_sessions`, `targeted_offers`), remove storage files, and preserve append-only `coin_ledger`/`audit_logs` (**LIVE VERIFIED**).
- **Automated 90-Day Retention Cleanup:**
  - **Database (`pg_cron`):** `messplus-90d-retention-cleanup` runs daily at `30 20 * * *` UTC (02:00 AM IST), expiring stale `targeted_offers`/`meal_redemptions`, purging DB-only expired rows (`menu_uploads` with `file_path IS NULL`, `support_tickets` with no remaining `evidence_photos`), and logging `RETENTION_DB_CLEANUP_EXECUTED` to `audit_logs`.
  - **Storage + DB (`backend/src/lib/retention.ts`, `/api/v1/cron/retention-cleanup`, `backend/vercel.json`):** Protected by `CRON_SECRET` Bearer token or `ops` JWT; deletes private bucket files (`menu-uploads`, `refund-evidence`) via the Supabase Storage API **before** deleting DB rows so no S3 objects are orphaned.

---

## 5. Database Acceptance Checklist

- [x] Apply `007_rls_profile_column_guard.sql` on remote Supabase
- [x] Re-run `verify-live.mjs` -> Confirm `[PASS] Runtime RLS + Column Guard` (`15/15` checks passed)
- [x] Implement automated 90-day retention purge job (`008_retention_cleanup_cron.sql` `pg_cron` + `/api/v1/cron/retention-cleanup` + `backend/vercel.json`)
- [ ] Register staging Test Phone Numbers (`919999910001`–`919999910006`) in Supabase Dashboard for Chrome OTP QA
- [ ] Set `CRON_SECRET` in Vercel environment variables (`backend/.env.example`) for production cron execution
- [ ] Run `node backend/scripts/cleanup-staging.mjs --confirm` before pointing database to live campus pilot users