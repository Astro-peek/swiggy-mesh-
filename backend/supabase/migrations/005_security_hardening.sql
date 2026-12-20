-- =============================================================================
-- 005_security_hardening.sql — Move internal SECURITY DEFINER helpers out of public
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA app_private TO authenticated, service_role;

-- Move trigger function handle_new_auth_user out of exposed public schema
CREATE OR REPLACE FUNCTION app_private.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_holdout_pct integer := 10;
  v_is_holdout boolean := false;
BEGIN
  SELECT COALESCE(holdout_percentage, 10)
    INTO v_holdout_pct
    FROM public.ops_config
   WHERE id = 1;

  v_is_holdout := (floor(random() * 100)::integer < COALESCE(v_holdout_pct, 10));

  INSERT INTO public.profiles (
    id,
    phone,
    full_name,
    role,
    holdout_group
  )
  VALUES (
    NEW.id,
    NEW.phone,
    NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'full_name', '')), ''),
    'student',
    v_is_holdout
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_streaks (user_id, freezes_available)
  VALUES (NEW.id, 1)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION app_private.handle_new_auth_user();

DROP FUNCTION IF EXISTS public.handle_new_auth_user();

-- Move current_user_role helper out of exposed public schema & update RLS policies
CREATE OR REPLACE FUNCTION app_private.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT role FROM public.profiles WHERE id = (select auth.uid()) AND deleted_at IS NULL;
$$;

REVOKE ALL ON FUNCTION app_private.current_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.current_user_role() TO authenticated, service_role;

DROP POLICY IF EXISTS "ops_config_ops_all" ON public.ops_config;
CREATE POLICY "ops_config_ops_all" ON public.ops_config FOR ALL TO authenticated
  USING (app_private.current_user_role() = 'ops')
  WITH CHECK (app_private.current_user_role() = 'ops');

DROP POLICY IF EXISTS "audit_logs_ops_select" ON public.audit_logs;
CREATE POLICY "audit_logs_ops_select" ON public.audit_logs FOR SELECT TO authenticated
  USING (app_private.current_user_role() = 'ops');

DROP POLICY IF EXISTS "game_questions_bank_ops_select" ON public.game_questions_bank;
CREATE POLICY "game_questions_bank_ops_select" ON public.game_questions_bank FOR SELECT TO authenticated
  USING (app_private.current_user_role() = 'ops');

DROP POLICY IF EXISTS "refund_evidence_bucket_own_read" ON storage.objects;
CREATE POLICY "refund_evidence_bucket_own_read" ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'refund-evidence'
    AND (
      (storage.foldername(name))[1] = (select auth.uid())::text
      OR app_private.current_user_role() = 'ops'
    )
  );

DROP FUNCTION IF EXISTS public.current_user_role();
