-- =============================================================================
-- 007_rls_profile_column_guard.sql — Prevent self-elevation, DOB bypass & confidential column reads
-- 1. Restricts authenticated SELECT columns so direct Supabase REST clients
--    cannot read holdout_group, risk_flag, or deleted_at.
-- 2. Restricts authenticated UPDATE columns so users cannot mutate role,
--    is_adult_verified, holdout_group, risk_flag, deleted_at, or phone.
-- 3. Blocks authenticated users from modifying date_of_birth once already set
--    to prevent bypassing the 18+ DPDP verification trigger.
-- =============================================================================

REVOKE SELECT ON public.profiles FROM authenticated;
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
) ON public.profiles TO authenticated;

REVOKE UPDATE ON public.profiles FROM authenticated;
GRANT UPDATE (
  full_name,
  campus_id,
  default_drop_point_id,
  preferred_lang,
  date_of_birth,
  updated_at
) ON public.profiles TO authenticated;

CREATE OR REPLACE FUNCTION app_private.guard_profile_dob_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.date_of_birth IS NOT NULL
     AND NEW.date_of_birth IS DISTINCT FROM OLD.date_of_birth
     AND COALESCE(current_setting('role', true), '') = 'authenticated' THEN
    RAISE EXCEPTION 'ERR_FORBIDDEN: date_of_birth cannot be modified once verified.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_guard_dob ON public.profiles;
CREATE TRIGGER trg_profiles_guard_dob
BEFORE UPDATE OF date_of_birth ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION app_private.guard_profile_dob_change();
