-- =============================================================================
-- 008_retention_cleanup_cron.sql — Automated 90-Day DPDP Retention Cleanup (pg_cron)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

GRANT USAGE ON SCHEMA cron TO postgres;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA cron TO postgres;

-- 1. Indexes for efficient 90-day expiry batch scans
CREATE INDEX IF NOT EXISTS idx_menu_uploads_retention
  ON public.menu_uploads(retention_expires_at);

CREATE INDEX IF NOT EXISTS idx_support_tickets_retention
  ON public.support_tickets(retention_expires_at);

CREATE INDEX IF NOT EXISTS idx_evidence_photos_retention
  ON public.evidence_photos(retention_expires_at);

-- 2. Database-side scheduled cleanup (safe against orphaning Storage objects)
-- Storage-backed rows (file_path IS NOT NULL) are purged via the backend job
-- (/api/v1/cron/retention-cleanup) which removes S3 objects via Storage API first.
CREATE OR REPLACE FUNCTION app_private.run_scheduled_retention_cleanup(
  p_batch_limit integer DEFAULT 500
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_batch_limit, 500), 5000));
  v_expired_offers integer := 0;
  v_expired_qr integer := 0;
  v_deleted_evidence integer := 0;
  v_deleted_tickets integer := 0;
  v_deleted_menus integer := 0;
  v_summary jsonb;
BEGIN
  -- Expire stale issued targeted offers
  UPDATE public.targeted_offers
     SET status = 'expired'
   WHERE status = 'issued'
     AND expires_at < now();
  GET DIAGNOSTICS v_expired_offers = ROW_COUNT;

  -- Expire stale issued QR passes
  UPDATE public.meal_redemptions
     SET status = 'expired'
   WHERE status = 'issued'
     AND qr_expires_at < now();
  GET DIAGNOSTICS v_expired_qr = ROW_COUNT;

  -- Delete expired DB-only evidence rows (no storage file_path)
  WITH doomed_evidence AS (
    SELECT id
      FROM public.evidence_photos
     WHERE retention_expires_at < now()
       AND file_path IS NULL
     ORDER BY retention_expires_at ASC
     LIMIT v_limit
  )
  DELETE FROM public.evidence_photos ep
   USING doomed_evidence d
   WHERE ep.id = d.id;
  GET DIAGNOSTICS v_deleted_evidence = ROW_COUNT;

  -- Delete expired support tickets only once all attached evidence_photos are gone
  -- (cascades support_messages & refund_decisions; audit_logs stays append-only)
  WITH doomed_tickets AS (
    SELECT st.id
      FROM public.support_tickets st
     WHERE st.retention_expires_at < now()
       AND NOT EXISTS (
         SELECT 1
           FROM public.evidence_photos ep
          WHERE ep.ticket_id = st.id
       )
     ORDER BY st.retention_expires_at ASC
     LIMIT v_limit
  )
  DELETE FROM public.support_tickets st
   USING doomed_tickets d
   WHERE st.id = d.id;
  GET DIAGNOSTICS v_deleted_tickets = ROW_COUNT;

  -- Delete expired manual menu uploads (file_path IS NULL; cascades campus_menu_items)
  WITH doomed_menus AS (
    SELECT id
      FROM public.menu_uploads
     WHERE retention_expires_at < now()
       AND file_path IS NULL
     ORDER BY retention_expires_at ASC
     LIMIT v_limit
  )
  DELETE FROM public.menu_uploads mu
   USING doomed_menus d
   WHERE mu.id = d.id;
  GET DIAGNOSTICS v_deleted_menus = ROW_COUNT;

  v_summary := jsonb_build_object(
    'expired_offers', v_expired_offers,
    'expired_qr_passes', v_expired_qr,
    'deleted_evidence_rows', v_deleted_evidence,
    'deleted_support_tickets', v_deleted_tickets,
    'deleted_manual_menu_uploads', v_deleted_menus,
    'ran_at', now()
  );

  IF (v_expired_offers + v_expired_qr + v_deleted_evidence + v_deleted_tickets + v_deleted_menus) > 0 THEN
    INSERT INTO public.audit_logs (
      actor_user_id,
      actor_type,
      action,
      entity_type,
      entity_id,
      payload
    )
    VALUES (
      NULL,
      'system',
      'RETENTION_DB_CLEANUP_EXECUTED',
      'retention_job',
      to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD'),
      v_summary
    );
  END IF;

  RETURN v_summary;
END;
$$;

REVOKE ALL ON FUNCTION app_private.run_scheduled_retention_cleanup(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_private.run_scheduled_retention_cleanup(integer) TO service_role;

-- 3. Schedule daily pg_cron job at 20:30 UTC (02:00 AM IST)
DO $$
DECLARE
  v_job_id bigint;
BEGIN
  SELECT jobid
    INTO v_job_id
    FROM cron.job
   WHERE jobname = 'messplus-90d-retention-cleanup'
   LIMIT 1;

  IF v_job_id IS NOT NULL THEN
    PERFORM cron.unschedule(v_job_id);
  END IF;

  PERFORM cron.schedule(
    'messplus-90d-retention-cleanup',
    '30 20 * * *',
    $cron$SELECT app_private.run_scheduled_retention_cleanup(500);$cron$
  );
END $$;
