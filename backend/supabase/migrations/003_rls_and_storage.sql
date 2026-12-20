-- =============================================================================
-- 003_rls_and_storage.sql — Row-Level Security Policies & Private Storage Buckets
-- =============================================================================

-- Helper function (non-exposed check for current user role in profiles)
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT role FROM public.profiles WHERE id = (select auth.uid()) AND deleted_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated, service_role;

-- Enable RLS on ALL 26 public tables
ALTER TABLE public.campuses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drop_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.partner_kitchens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.menu_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campus_menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_taste_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nudge_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_pauses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_questions_bank ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_streaks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coin_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reward_catalogue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.targeted_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidence_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refund_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Public/Authenticated Reference Catalogue Read Policies
CREATE POLICY "campuses_read_all" ON public.campuses FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "drop_points_read_active" ON public.drop_points FOR SELECT TO anon, authenticated USING (is_active = true);
CREATE POLICY "partner_kitchens_read_active" ON public.partner_kitchens FOR SELECT TO authenticated USING (is_active = true);
CREATE POLICY "subscription_plans_read_active" ON public.subscription_plans FOR SELECT TO anon, authenticated USING (is_active = true);
CREATE POLICY "reward_catalogue_read_active" ON public.reward_catalogue FOR SELECT TO authenticated USING (is_active = true);
CREATE POLICY "campus_menu_items_read_confirmed" ON public.campus_menu_items FOR SELECT TO authenticated USING (is_confirmed = true);

-- Own-row Student Policies
CREATE POLICY "profiles_select_own" ON public.profiles FOR SELECT TO authenticated USING ((select auth.uid()) = id);
CREATE POLICY "profiles_update_own" ON public.profiles FOR UPDATE TO authenticated
  USING ((select auth.uid()) = id AND deleted_at IS NULL)
  WITH CHECK ((select auth.uid()) = id);

CREATE POLICY "taste_profiles_own_all" ON public.user_taste_profiles FOR ALL TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "menu_uploads_own_select" ON public.menu_uploads FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "menu_uploads_own_insert" ON public.menu_uploads FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "nudge_sessions_own_select" ON public.nudge_sessions FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);

CREATE POLICY "subscription_groups_read_auth" ON public.subscription_groups FOR SELECT TO authenticated USING (true);

CREATE POLICY "user_subscriptions_own_select" ON public.user_subscriptions FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "subscription_pauses_own_select" ON public.subscription_pauses FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "meal_redemptions_own_or_partner_select" ON public.meal_redemptions FOR SELECT TO authenticated
  USING (
    (select auth.uid()) = user_id
    OR EXISTS (
      SELECT 1 FROM public.partner_kitchens pk
      WHERE pk.id = meal_redemptions.partner_kitchen_id AND pk.owner_user_id = (select auth.uid())
    )
  );

CREATE POLICY "orders_own_select" ON public.orders FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "game_sessions_own_select" ON public.game_sessions FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "user_streaks_own_select" ON public.user_streaks FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "coin_ledger_own_select" ON public.coin_ledger FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "targeted_offers_own_select" ON public.targeted_offers FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);

CREATE POLICY "support_tickets_own_select" ON public.support_tickets FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "support_messages_own_select" ON public.support_messages FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.support_tickets t
      WHERE t.id = support_messages.ticket_id AND t.user_id = (select auth.uid())
    )
  );
CREATE POLICY "evidence_photos_own_select" ON public.evidence_photos FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "refund_decisions_own_select" ON public.refund_decisions FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);

-- Ops-only visibility on ops_config, audit_logs, and game_questions_bank
CREATE POLICY "ops_config_ops_all" ON public.ops_config FOR ALL TO authenticated
  USING (public.current_user_role() = 'ops')
  WITH CHECK (public.current_user_role() = 'ops');
CREATE POLICY "audit_logs_ops_select" ON public.audit_logs FOR SELECT TO authenticated
  USING (public.current_user_role() = 'ops');
CREATE POLICY "game_questions_bank_ops_select" ON public.game_questions_bank FOR SELECT TO authenticated
  USING (public.current_user_role() = 'ops');

-- =============================================================================
-- Private Storage Buckets: menu-uploads & refund-evidence
-- =============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('menu-uploads', 'menu-uploads', false, 10485760, ARRAY['image/jpeg', 'image/png', 'application/pdf']),
  ('refund-evidence', 'refund-evidence', false, 10485760, ARRAY['image/jpeg', 'image/png'])
ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Storage RLS (paths scoped by {user_id}/...)
DROP POLICY IF EXISTS "menu_uploads_bucket_own_read" ON storage.objects;
CREATE POLICY "menu_uploads_bucket_own_read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'menu-uploads' AND (storage.foldername(name))[1] = (select auth.uid())::text);

DROP POLICY IF EXISTS "menu_uploads_bucket_own_insert" ON storage.objects;
CREATE POLICY "menu_uploads_bucket_own_insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'menu-uploads' AND (storage.foldername(name))[1] = (select auth.uid())::text);

DROP POLICY IF EXISTS "menu_uploads_bucket_own_delete" ON storage.objects;
CREATE POLICY "menu_uploads_bucket_own_delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'menu-uploads' AND (storage.foldername(name))[1] = (select auth.uid())::text);

DROP POLICY IF EXISTS "refund_evidence_bucket_own_read" ON storage.objects;
CREATE POLICY "refund_evidence_bucket_own_read" ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'refund-evidence'
    AND (
      (storage.foldername(name))[1] = (select auth.uid())::text
      OR public.current_user_role() = 'ops'
    )
  );

DROP POLICY IF EXISTS "refund_evidence_bucket_own_insert" ON storage.objects;
CREATE POLICY "refund_evidence_bucket_own_insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'refund-evidence' AND (storage.foldername(name))[1] = (select auth.uid())::text);

DROP POLICY IF EXISTS "refund_evidence_bucket_own_delete" ON storage.objects;
CREATE POLICY "refund_evidence_bucket_own_delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'refund-evidence' AND (storage.foldername(name))[1] = (select auth.uid())::text);
