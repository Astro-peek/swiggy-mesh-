# Swiggy Mess+ Database Security & Verification Handoff

**Supabase Project:** `nggarhfvvanxwbwflqig` (`messplus-campus`, `ap-south-1`)

## Completed Actions

### (P0) Migration 007 — Profile Column Guards & DOB Lock
- **File:** `backend/supabase/migrations/007_rls_profile_column_guard.sql`
- **Applied on remote:** Yes (`20261221102500_007_rls_profile_column_guard`)
- **What it enforces:**
  - Revokes table-wide privileges on `public.profiles` from `PUBLIC`, `anon`, and `authenticated`.
  - Restricts `authenticated` `SELECT` grants to safe user columns (`id, phone, full_name, role, campus_id, default_drop_point_id, preferred_lang, date_of_birth, is_adult_verified, created_at, updated_at`) — blocking direct PostgREST reads of `holdout_group`, `risk_flag`, and `deleted_at`.
  - Restricts `authenticated` `UPDATE` grants to user-editable columns (`full_name, campus_id, default_drop_point_id, preferred_lang, date_of_birth, updated_at`) — blocking direct PostgREST edits to `role`, `is_adult_verified`, `holdout_group`, `risk_flag`, `deleted_at`, `id`, `phone`, `created_at`.
  - Adds `app_private.guard_profile_dob_change()` + trigger `trg_profiles_01_guard_dob_change` to block `date_of_birth` edits after `is_adult_verified = true` (while still permitting DPDP anonymization when `NEW.deleted_at IS NOT NULL`).
  - Defense-in-depth check added in `PATCH /api/v1/me/profile` (`backend/src/app/api/v1/me/profile/route.ts`) returning `403 ERR_FORBIDDEN`.

### (P1) Automated 90-Day DPDP Retention Cleanup
- **Database Migration:** `backend/supabase/migrations/008_retention_cleanup_cron.sql` (applied on remote as `20261221103000_008_retention_cleanup_cron`)
  - Enables `pg_cron` (`1.6.4`) and schedules daily job `messplus-90d-retention-cleanup` at `30 20 * * *` UTC (02:00 AM IST) calling `app_private.run_scheduled_retention_cleanup(500)`.
  - Expires overdue `targeted_offers` and `meal_redemptions`, deletes expired DB-only records (`menu_uploads` with `file_path IS NULL`, `support_tickets` with no remaining `evidence_photos`), and logs `RETENTION_DB_CLEANUP_EXECUTED` to `audit_logs`.
- **Backend Storage + DB Cleanup Job:**
  - `backend/src/lib/retention.ts` (`runRetentionCleanup`)
  - `backend/src/app/api/v1/cron/retention-cleanup/route.ts` (`GET` / `POST` protected by `CRON_SECRET` Bearer token or `ops` JWT; supports `?dry_run=true`)
  - `backend/vercel.json` daily Vercel Cron schedule (`30 20 * * *`)
  - `backend/scripts/retention-cleanup.mjs` CLI helper (`--apply` to execute, dry-run by default)
  - Removes Storage objects in private buckets (`menu-uploads`, `refund-evidence`) via the Storage API **before** deleting DB rows so no S3 objects are orphaned.

### Verification & Pre-Production Scripts
- `backend/scripts/verify-live.mjs`: Run `VERIFY_API_BASE=http://127.0.0.1:3102/api/v1 node backend/scripts/verify-live.mjs` to validate column-level RLS, DOB edit lock, soft-delete enforcement, discovery allergen/24h filters, Ops RBAC, and retention cron auth.
- `backend/scripts/cleanup-staging.mjs`: Dry-run by default; pass `--confirm` prior to production cutover to purge `@messplus.invalid` disposable users, staging storage files, staging menus, and staging partner kitchens.

## Remaining Manual Dashboard Action (P1)
- **Register Staging Test Phone Numbers (Dev/Staging Only):**
  - Open Supabase Dashboard (`nggarhfvvanxwbwflqig`) -> **Authentication** -> **Providers** -> **Phone** -> **Test Phone Numbers**.
  - Register `919999910001`–`919999910006` with deterministic 6-digit OTPs (e.g., `919999910001=123456`, ..., `919999910006=123456`) so Chrome browser OTP testing bypasses Twilio error `20003`.
  - Remove test phone numbers prior to production launch.
- **Set `CRON_SECRET` in Production/Vercel:**
  - Configure a random `CRON_SECRET` env var in Vercel (`backend/.env.example`) so Vercel Cron can invoke `/api/v1/cron/retention-cleanup` to purge Storage-backed expired files alongside `pg_cron`.
