-- =============================================================================
-- 007_rls_profile_column_guard.sql — Column-Level Grants & DOB Change Guard
-- =============================================================================

-- 1. Restrict public.profiles privileges for anon and authenticated
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.profiles TO service_role;

-- Allow authenticated users to SELECT only non-sensitive profile columns.
-- Excludes internal/audit flags: holdout_group, risk_flag, deleted_at.
GRANT SELECT (
  id,
  phone,
  full_name,
  role,
  campus_id,
  default_drop_point_id,
  preferred_lang,
  date_of_birth,
  is_adult_verified,
  created_at,
  updated_at
) ON TABLE public.profiles TO authenticated;

-- Allow authenticated users to UPDATE only user-editable profile columns.
-- Excludes privilege/safety/audit columns: id, phone, role, is_adult_verified,
-- holdout_group, risk_flag, deleted_at, created_at.
GRANT UPDATE (
  full_name,
  campus_id,
  default_drop_point_id,
  preferred_lang,
  date_of_birth,
  updated_at
) ON TABLE public.profiles TO authenticated;

-- 2. Block date_of_birth edits after 18+ verification (while allowing DPDP deletion)
CREATE OR REPLACE FUNCTION app_private.guard_profile_dob_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF OLD.is_adult_verified = true
     AND NEW.date_of_birth IS DISTINCT FROM OLD.date_of_birth
     AND NEW.deleted_at IS NULL THEN
    RAISE EXCEPTION 'ERR_FORBIDDEN: date_of_birth cannot be modified after 18+ verification.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.guard_profile_dob_change() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.guard_profile_dob_change() TO authenticated, service_role;

-- Named with 01_ prefix so it executes before trg_profiles_adult_verified alphabetically
DROP TRIGGER IF EXISTS trg_profiles_01_guard_dob_change ON public.profiles;
CREATE TRIGGER trg_profiles_01_guard_dob_change
BEFORE UPDATE OF date_of_birth ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION app_private.guard_profile_dob_change();
