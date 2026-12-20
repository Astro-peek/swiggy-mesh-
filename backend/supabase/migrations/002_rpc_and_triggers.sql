-- =============================================================================
-- 002_rpc_and_triggers.sql — Triggers, Append-Only Guards & 6 Atomic RPCs
-- =============================================================================

-- 1. Auto-compute profiles.is_adult_verified whenever date_of_birth changes (DPDP 18+ gate)
CREATE OR REPLACE FUNCTION public.compute_profile_adult_verified()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.date_of_birth IS NOT NULL AND age(CURRENT_DATE, NEW.date_of_birth) >= interval '18 years' THEN
    NEW.is_adult_verified := true;
  ELSE
    NEW.is_adult_verified := false;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_adult_verified ON public.profiles;
CREATE TRIGGER trg_profiles_adult_verified
BEFORE INSERT OR UPDATE OF date_of_birth ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.compute_profile_adult_verified();

-- 2. Sync new auth.users signups into public.profiles & public.user_streaks
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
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
EXECUTE FUNCTION public.handle_new_auth_user();

-- 3. Append-Only Enforcement on coin_ledger & audit_logs
CREATE OR REPLACE FUNCTION public.prevent_append_only_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'ERR_VALIDATION: % is strictly append-only; UPDATE and DELETE are forbidden.', TG_TABLE_NAME;
END;
$$;

DROP TRIGGER IF EXISTS trg_coin_ledger_append_only ON public.coin_ledger;
CREATE TRIGGER trg_coin_ledger_append_only
BEFORE UPDATE OR DELETE ON public.coin_ledger
FOR EACH ROW
EXECUTE FUNCTION public.prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_append_only
BEFORE UPDATE OR DELETE ON public.audit_logs
FOR EACH ROW
EXECUTE FUNCTION public.prevent_append_only_mutation();

-- =============================================================================
-- RPC 1: get_user_coin_balance (FIFO 60-day expiry aware)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_user_coin_balance(p_user_id uuid)
RETURNS TABLE (active_balance integer, expiring_in_7d integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := now();
  v_lot_amts integer[] := ARRAY[]::integer[];
  v_lot_exps timestamptz[] := ARRAY[]::timestamptz[];
  v_idx integer;
  v_len integer;
  v_spend integer;
  v_take integer;
  v_best_idx integer;
  v_best_exp timestamptz;
  v_active integer := 0;
  v_exp7 integer := 0;
  r RECORD;
BEGIN
  FOR r IN
    SELECT delta, expires_at, created_at
      FROM public.coin_ledger
     WHERE user_id = p_user_id
     ORDER BY created_at ASC, id ASC
  LOOP
    IF r.delta > 0 THEN
      v_lot_amts := array_append(v_lot_amts, r.delta);
      v_lot_exps := array_append(v_lot_exps, r.expires_at);
    ELSE
      v_spend := -r.delta;
      v_len := COALESCE(array_length(v_lot_amts, 1), 0);
      WHILE v_spend > 0 LOOP
        v_best_idx := NULL;
        v_best_exp := NULL;
        FOR v_idx IN 1..v_len LOOP
          IF v_lot_amts[v_idx] > 0
             AND (v_lot_exps[v_idx] IS NULL OR v_lot_exps[v_idx] > r.created_at) THEN
            IF v_best_idx IS NULL
               OR (v_lot_exps[v_idx] IS NOT NULL AND (v_best_exp IS NULL OR v_lot_exps[v_idx] < v_best_exp)) THEN
              v_best_idx := v_idx;
              v_best_exp := v_lot_exps[v_idx];
            END IF;
          END IF;
        END LOOP;
        EXIT WHEN v_best_idx IS NULL;
        v_take := LEAST(v_spend, v_lot_amts[v_best_idx]);
        v_lot_amts[v_best_idx] := v_lot_amts[v_best_idx] - v_take;
        v_spend := v_spend - v_take;
      END LOOP;
    END IF;
  END LOOP;

  v_len := COALESCE(array_length(v_lot_amts, 1), 0);
  IF v_len > 0 THEN
    FOR v_idx IN 1..v_len LOOP
      IF v_lot_amts[v_idx] > 0
         AND (v_lot_exps[v_idx] IS NULL OR v_lot_exps[v_idx] > v_now) THEN
        v_active := v_active + v_lot_amts[v_idx];
        IF v_lot_exps[v_idx] IS NOT NULL
           AND v_lot_exps[v_idx] <= v_now + interval '7 days' THEN
          v_exp7 := v_exp7 + v_lot_amts[v_idx];
        END IF;
      END IF;
    END LOOP;
  END IF;

  active_balance := v_active;
  expiring_in_7d := v_exp7;
  RETURN NEXT;
END;
$$;

-- =============================================================================
-- RPC 2: post_coin_ledger_entry (Advisory Lock + Idempotency + Non-Negative)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.post_coin_ledger_entry(
  p_user_id uuid,
  p_delta integer,
  p_entry_type text,
  p_idempotency_key text,
  p_ref_type text DEFAULT NULL,
  p_ref_id text DEFAULT NULL,
  p_expires_at timestamptz DEFAULT NULL,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS TABLE (entry_id uuid, new_balance integer, was_duplicate boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing_id uuid;
  v_current_bal integer := 0;
  v_new_bal integer := 0;
  v_expires timestamptz;
  v_inserted_id uuid;
BEGIN
  IF p_delta = 0 THEN
    RAISE EXCEPTION 'ERR_VALIDATION: Coin ledger delta must be non-zero.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_user_id::text));

  SELECT id INTO v_existing_id
    FROM public.coin_ledger
   WHERE idempotency_key = p_idempotency_key;

  IF v_existing_id IS NOT NULL THEN
    SELECT b.active_balance INTO v_current_bal
      FROM public.get_user_coin_balance(p_user_id) AS b;
    entry_id := v_existing_id;
    new_balance := COALESCE(v_current_bal, 0);
    was_duplicate := true;
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT b.active_balance INTO v_current_bal
    FROM public.get_user_coin_balance(p_user_id) AS b;
  v_current_bal := COALESCE(v_current_bal, 0);

  IF p_delta < 0 AND (v_current_bal + p_delta) < 0 THEN
    RAISE EXCEPTION 'ERR_INSUFFICIENT_COINS: Insufficient coin balance.';
  END IF;

  IF p_delta > 0 THEN
    IF p_entry_type = 'cancel_restore' THEN
      v_expires := GREATEST(COALESCE(p_expires_at, now() + interval '60 days'), now() + interval '7 days');
    ELSE
      v_expires := COALESCE(p_expires_at, now() + interval '60 days');
    END IF;
  ELSE
    v_expires := NULL;
  END IF;

  INSERT INTO public.coin_ledger (
    user_id, delta, entry_type, ref_type, ref_id, idempotency_key, expires_at, metadata
  )
  VALUES (
    p_user_id, p_delta, p_entry_type, p_ref_type, p_ref_id, p_idempotency_key, v_expires, COALESCE(p_metadata, '{}'::jsonb)
  )
  RETURNING id INTO v_inserted_id;

  SELECT b.active_balance INTO v_new_bal
    FROM public.get_user_coin_balance(p_user_id) AS b;

  entry_id := v_inserted_id;
  new_balance := COALESCE(v_new_bal, 0);
  was_duplicate := false;
  RETURN NEXT;
END;
$$;

-- =============================================================================
-- RPC 3: pause_subscription_meal (8:00 PM IST Prior-Day Cutoff + Max 7 Pauses)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.pause_subscription_meal(
  p_subscription_id uuid,
  p_user_id uuid,
  p_meal_date date
)
RETURNS TABLE (subscription_id uuid, pauses_used integer, new_expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sub RECORD;
  v_max_pauses integer := 7;
  v_caller_role text;
  v_cutoff_utc timestamptz;
  v_new_pauses integer;
  v_new_exp timestamptz;
BEGIN
  SELECT * INTO v_sub
    FROM public.user_subscriptions
   WHERE id = p_subscription_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ERR_NOT_FOUND: Subscription not found.';
  END IF;

  IF v_sub.user_id <> p_user_id THEN
    SELECT role INTO v_caller_role FROM public.profiles WHERE id = p_user_id;
    IF v_caller_role IS DISTINCT FROM 'ops' THEN
      RAISE EXCEPTION 'ERR_FORBIDDEN: You do not own this subscription.';
    END IF;
  END IF;

  IF v_sub.status <> 'active' THEN
    RAISE EXCEPTION 'ERR_VALIDATION: Only active subscriptions can be paused.';
  END IF;

  SELECT COALESCE(max_pauses, 7) INTO v_max_pauses
    FROM public.subscription_plans
   WHERE code = v_sub.plan_code;

  IF v_sub.pauses_used >= v_max_pauses THEN
    RAISE EXCEPTION 'ERR_PAUSE_LIMIT_REACHED: Maximum pauses reached for this plan.';
  END IF;

  -- Cutoff is 8:00 PM IST on (p_meal_date - 1 day)
  v_cutoff_utc := (((p_meal_date - 1)::timestamp + time '20:00:00') AT TIME ZONE 'Asia/Kolkata');
  IF now() > v_cutoff_utc THEN
    RAISE EXCEPTION 'ERR_CUTOFF_PASSED: Meals must be paused before 8:00 PM IST on the previous day.';
  END IF;

  INSERT INTO public.subscription_pauses (subscription_id, user_id, meal_date)
  VALUES (p_subscription_id, v_sub.user_id, p_meal_date);

  v_new_pauses := v_sub.pauses_used + 1;
  v_new_exp := COALESCE(v_sub.expires_at, now()) + interval '1 day';

  UPDATE public.user_subscriptions
     SET pauses_used = v_new_pauses,
         expires_at = v_new_exp
   WHERE id = p_subscription_id;

  subscription_id := p_subscription_id;
  pauses_used := v_new_pauses;
  new_expires_at := v_new_exp;
  RETURN NEXT;
END;
$$;

-- =============================================================================
-- RPC 4: redeem_meal_qr (Single-Use + Time-Boxed + Atomic Credit Decrement)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.redeem_meal_qr(
  p_qr_token_hash text,
  p_partner_user_id uuid
)
RETURNS TABLE (
  redemption_id uuid,
  subscription_id uuid,
  student_user_id uuid,
  meal_slot_id text,
  meals_remaining integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_red RECORD;
  v_sub RECORD;
  v_remaining integer;
BEGIN
  SELECT * INTO v_red
    FROM public.meal_redemptions
   WHERE qr_token_hash = p_qr_token_hash
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ERR_NOT_FOUND: Meal QR pass not found.';
  END IF;

  IF v_red.status = 'redeemed' THEN
    RAISE EXCEPTION 'ERR_QR_ALREADY_USED: This meal QR code has already been redeemed.';
  END IF;

  IF v_red.status = 'expired' OR v_red.qr_expires_at < now() THEN
    UPDATE public.meal_redemptions
       SET status = 'expired'
     WHERE id = v_red.id AND status = 'issued';
    RAISE EXCEPTION 'ERR_QR_EXPIRED: This meal QR pass has expired.';
  END IF;

  SELECT * INTO v_sub
    FROM public.user_subscriptions
   WHERE id = v_red.subscription_id
     FOR UPDATE;

  IF NOT FOUND OR v_sub.status <> 'active' OR v_sub.meals_remaining <= 0 THEN
    RAISE EXCEPTION 'ERR_VALIDATION: Subscription is inactive or has no remaining meal credits.';
  END IF;

  v_remaining := v_sub.meals_remaining - 1;

  UPDATE public.user_subscriptions
     SET meals_remaining = v_remaining,
         status = CASE WHEN v_remaining = 0 THEN 'expired' ELSE status END
   WHERE id = v_sub.id;

  UPDATE public.meal_redemptions
     SET status = 'redeemed',
         redeemed_at = now(),
         scanned_by_user_id = p_partner_user_id
   WHERE id = v_red.id;

  redemption_id := v_red.id;
  subscription_id := v_sub.id;
  student_user_id := v_sub.user_id;
  meal_slot_id := v_red.meal_slot_id;
  meals_remaining := v_remaining;
  RETURN NEXT;
END;
$$;

-- =============================================================================
-- RPC 5: get_user_30d_refund_stats
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_user_30d_refund_stats(p_user_id uuid)
RETURNS TABLE (approved_count_30d integer, approved_total_inr_30d numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    COUNT(*)::integer AS approved_count_30d,
    COALESCE(SUM(approved_amount_inr), 0)::numeric AS approved_total_inr_30d
  FROM public.refund_decisions
  WHERE user_id = p_user_id
    AND decision = 'APPROVE'
    AND decided_at >= now() - interval '30 days';
$$;

-- =============================================================================
-- RPC 6: delete_user_dpdp_data (India DPDP Act 2023)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.delete_user_dpdp_data(p_user_id uuid)
RETURNS TABLE (deleted_menu_paths text[], deleted_evidence_paths text[])
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_menu_paths text[] := ARRAY[]::text[];
  v_evidence_paths text[] := ARRAY[]::text[];
BEGIN
  SELECT COALESCE(array_agg(file_path), ARRAY[]::text[])
    INTO v_menu_paths
    FROM public.menu_uploads
   WHERE user_id = p_user_id
     AND file_path IS NOT NULL;

  SELECT COALESCE(array_agg(file_path), ARRAY[]::text[])
    INTO v_evidence_paths
    FROM public.evidence_photos
   WHERE user_id = p_user_id
     AND file_path IS NOT NULL;

  -- Delete user PII tables & uploaded media records while preserving append-only ledger/audit trails
  DELETE FROM public.user_taste_profiles WHERE user_id = p_user_id;
  DELETE FROM public.nudge_sessions WHERE user_id = p_user_id;
  DELETE FROM public.targeted_offers WHERE user_id = p_user_id;
  DELETE FROM public.evidence_photos WHERE user_id = p_user_id;
  DELETE FROM public.support_messages
   WHERE ticket_id IN (SELECT id FROM public.support_tickets WHERE user_id = p_user_id);
  DELETE FROM public.campus_menu_items
   WHERE upload_id IN (SELECT id FROM public.menu_uploads WHERE user_id = p_user_id);
  DELETE FROM public.menu_uploads WHERE user_id = p_user_id;

  -- Anonymize profile & mark deleted
  UPDATE public.profiles
     SET phone = NULL,
         full_name = 'Deleted User',
         date_of_birth = NULL,
         is_adult_verified = false,
         deleted_at = now(),
         updated_at = now()
   WHERE id = p_user_id;

  INSERT INTO public.audit_logs (
    actor_user_id, actor_type, action, entity_type, entity_id, payload
  )
  VALUES (
    p_user_id,
    'system',
    'DPDP_USER_DATA_DELETED',
    'profile',
    p_user_id::text,
    jsonb_build_object(
      'deleted_menu_files', COALESCE(array_length(v_menu_paths, 1), 0),
      'deleted_evidence_files', COALESCE(array_length(v_evidence_paths, 1), 0)
    )
  );

  deleted_menu_paths := v_menu_paths;
  deleted_evidence_paths := v_evidence_paths;
  RETURN NEXT;
END;
$$;

-- Restrict SECURITY DEFINER RPC execution strictly to service_role (backend admin client)
REVOKE ALL ON FUNCTION public.get_user_coin_balance(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.post_coin_ledger_entry(uuid, integer, text, text, text, text, timestamptz, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pause_subscription_meal(uuid, uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.redeem_meal_qr(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_user_30d_refund_stats(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.delete_user_dpdp_data(uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.get_user_coin_balance(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.post_coin_ledger_entry(uuid, integer, text, text, text, text, timestamptz, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.pause_subscription_meal(uuid, uuid, date) TO service_role;
GRANT EXECUTE ON FUNCTION public.redeem_meal_qr(text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_user_30d_refund_stats(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.delete_user_dpdp_data(uuid) TO service_role;
