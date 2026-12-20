-- =============================================================================
-- 006_fix_ledger_ordering.sql — Monotonic seq ordering on coin_ledger for FIFO
-- =============================================================================

ALTER TABLE public.coin_ledger
  ADD COLUMN IF NOT EXISTS seq bigint GENERATED ALWAYS AS IDENTITY;

CREATE INDEX IF NOT EXISTS idx_coin_ledger_user_seq
  ON public.coin_ledger(user_id, created_at ASC, seq ASC);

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
     ORDER BY created_at ASC, seq ASC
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
