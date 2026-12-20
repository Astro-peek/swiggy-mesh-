-- =============================================================================
-- 001_schema.sql — Mess+ Campus Platform PostgreSQL Schema (26 Tables)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Campuses & Drop Points
CREATE TABLE IF NOT EXISTS public.campuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  city text NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.drop_points (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campus_id uuid NOT NULL REFERENCES public.campuses(id) ON DELETE CASCADE,
  name text NOT NULL,
  landmark text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_drop_points_campus ON public.drop_points(campus_id) WHERE is_active = true;

-- 2. Profiles (1-to-1 with auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  phone text,
  full_name text,
  role text NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'partner', 'ops')),
  campus_id uuid REFERENCES public.campuses(id) ON DELETE SET NULL,
  default_drop_point_id uuid REFERENCES public.drop_points(id) ON DELETE SET NULL,
  preferred_lang text NOT NULL DEFAULT 'en' CHECK (preferred_lang IN ('en', 'hi')),
  date_of_birth date,
  is_adult_verified boolean NOT NULL DEFAULT false,
  holdout_group boolean NOT NULL DEFAULT false,
  risk_flag boolean NOT NULL DEFAULT false,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_profiles_campus ON public.profiles(campus_id);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role) WHERE deleted_at IS NULL;

-- 3. Partner Kitchens
CREATE TABLE IF NOT EXISTS public.partner_kitchens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campus_id uuid NOT NULL REFERENCES public.campuses(id) ON DELETE CASCADE,
  owner_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  name text NOT NULL,
  kitchen_cutoff_hour_ist integer NOT NULL DEFAULT 20 CHECK (kitchen_cutoff_hour_ist BETWEEN 0 AND 23),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_partner_kitchens_campus ON public.partner_kitchens(campus_id) WHERE is_active = true;
CREATE INDEX IF NOT EXISTS idx_partner_kitchens_owner ON public.partner_kitchens(owner_user_id);

-- 4. M1: Menu Uploads & Confirmed Campus Menu Items
CREATE TABLE IF NOT EXISTS public.menu_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  campus_id uuid REFERENCES public.campuses(id) ON DELETE SET NULL,
  source_name text NOT NULL,
  file_path text,
  mime_type text CHECK (mime_type IN ('image/jpeg', 'image/png', 'application/pdf', 'manual')),
  status text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'draft', 'confirmed', 'failed')),
  ocr_raw_json jsonb,
  confirmed_at timestamptz,
  retention_expires_at timestamptz NOT NULL DEFAULT (now() + interval '90 days'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_menu_uploads_user ON public.menu_uploads(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.campus_menu_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  upload_id uuid REFERENCES public.menu_uploads(id) ON DELETE CASCADE,
  campus_id uuid REFERENCES public.campuses(id) ON DELETE SET NULL,
  source_name text NOT NULL,
  dish_name text NOT NULL,
  price_inr numeric(10, 2) NOT NULL CHECK (price_inr >= 0),
  category text NOT NULL DEFAULT 'main',
  diet_type text NOT NULL CHECK (diet_type IN ('veg', 'vegan', 'jain', 'eggetarian', 'non_veg')),
  meal_period text NOT NULL CHECK (meal_period IN ('breakfast', 'lunch', 'snacks', 'dinner', 'all_day')),
  declared_allergens text[] NOT NULL DEFAULT '{}',
  allergen_data_verified boolean NOT NULL DEFAULT false,
  tags text[] NOT NULL DEFAULT '{}',
  is_confirmed boolean NOT NULL DEFAULT false,
  last_confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_campus_menu_items_discovery
  ON public.campus_menu_items(campus_id, last_confirmed_at DESC)
  WHERE is_confirmed = true;
CREATE INDEX IF NOT EXISTS idx_campus_menu_items_upload ON public.campus_menu_items(upload_id);

-- 5. M1/M2: Taste Profiles & Nudge Sessions
CREATE TABLE IF NOT EXISTS public.user_taste_profiles (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  diet_pattern text NOT NULL DEFAULT 'veg' CHECK (diet_pattern IN ('veg', 'vegan', 'jain', 'eggetarian', 'non_veg')),
  declared_allergens text[] NOT NULL DEFAULT '{}',
  budget_per_meal_inr integer NOT NULL DEFAULT 120 CHECK (budget_per_meal_inr >= 40),
  liked_tags text[] NOT NULL DEFAULT '{}',
  disliked_tags text[] NOT NULL DEFAULT '{}',
  location_consent boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 6. M5: Targeted Offers (declared before nudge_sessions FK)
CREATE TABLE IF NOT EXISTS public.targeted_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  offer_date_ist date NOT NULL,
  discount_inr integer NOT NULL CHECK (discount_inr > 0),
  min_order_inr integer NOT NULL CHECK (min_order_inr >= 0),
  status text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'redeemed', 'expired')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, offer_date_ist)
);
CREATE INDEX IF NOT EXISTS idx_targeted_offers_date ON public.targeted_offers(offer_date_ist);

CREATE TABLE IF NOT EXISTS public.nudge_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  session_token text NOT NULL,
  nudge_triggered boolean NOT NULL DEFAULT false,
  offer_id uuid REFERENCES public.targeted_offers(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, session_token)
);

-- 7. M3: Subscriptions, Groups, Pauses & Meal Redemptions
CREATE TABLE IF NOT EXISTS public.subscription_plans (
  code text PRIMARY KEY CHECK (code IN ('flex', 'student_20', 'group_20')),
  display_name text NOT NULL,
  meals_count integer NOT NULL CHECK (meals_count > 0),
  validity_days integer NOT NULL CHECK (validity_days > 0),
  price_inr integer NOT NULL CHECK (price_inr > 0),
  min_group_size integer NOT NULL DEFAULT 1 CHECK (min_group_size >= 1),
  max_pauses integer NOT NULL DEFAULT 7 CHECK (max_pauses >= 0),
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS public.subscription_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campus_id uuid REFERENCES public.campuses(id) ON DELETE SET NULL,
  drop_point_id uuid NOT NULL REFERENCES public.drop_points(id) ON DELETE RESTRICT,
  invite_code text NOT NULL UNIQUE,
  creator_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  member_count integer NOT NULL DEFAULT 1 CHECK (member_count >= 0),
  status text NOT NULL DEFAULT 'forming' CHECK (status IN ('forming', 'active', 'under_minimum_notice', 'repriced')),
  reprice_deadline_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  plan_code text NOT NULL REFERENCES public.subscription_plans(code) ON DELETE RESTRICT,
  drop_point_id uuid NOT NULL REFERENCES public.drop_points(id) ON DELETE RESTRICT,
  partner_kitchen_id uuid NOT NULL REFERENCES public.partner_kitchens(id) ON DELETE RESTRICT,
  group_id uuid REFERENCES public.subscription_groups(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending_payment' CHECK (status IN ('pending_payment', 'active', 'cancelled', 'expired')),
  meals_total integer NOT NULL CHECK (meals_total > 0),
  meals_remaining integer NOT NULL CHECK (meals_remaining >= 0),
  pauses_used integer NOT NULL DEFAULT 0 CHECK (pauses_used >= 0),
  amount_paid_inr integer NOT NULL CHECK (amount_paid_inr >= 0),
  razorpay_order_id text UNIQUE,
  razorpay_payment_id text UNIQUE,
  starts_at timestamptz,
  expires_at timestamptz,
  cancelled_at timestamptz,
  refund_amount_inr integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_subscriptions_user_status ON public.user_subscriptions(user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_subscriptions_kitchen ON public.user_subscriptions(partner_kitchen_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_user_subscriptions_group ON public.user_subscriptions(group_id) WHERE group_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.subscription_pauses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES public.user_subscriptions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  meal_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (subscription_id, meal_date)
);
CREATE INDEX IF NOT EXISTS idx_subscription_pauses_date ON public.subscription_pauses(meal_date);

CREATE TABLE IF NOT EXISTS public.meal_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES public.user_subscriptions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  partner_kitchen_id uuid NOT NULL REFERENCES public.partner_kitchens(id) ON DELETE RESTRICT,
  drop_point_id uuid NOT NULL REFERENCES public.drop_points(id) ON DELETE RESTRICT,
  meal_slot_id text NOT NULL,
  qr_token_hash text NOT NULL UNIQUE,
  qr_expires_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'redeemed', 'expired')),
  redeemed_at timestamptz,
  scanned_by_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (subscription_id, meal_slot_id)
);
CREATE INDEX IF NOT EXISTS idx_meal_redemptions_kitchen_slot ON public.meal_redemptions(partner_kitchen_id, meal_slot_id);

-- 8. Orders
CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  campus_id uuid REFERENCES public.campuses(id) ON DELETE SET NULL,
  source text NOT NULL CHECK (source IN ('swiggy_mcp', 'campus_menu', 'subscription')),
  restaurant_name text NOT NULL,
  items_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  subtotal_inr numeric(10, 2) NOT NULL CHECK (subtotal_inr >= 0),
  packaging_fee_inr numeric(10, 2) NOT NULL DEFAULT 0,
  delivery_fee_inr numeric(10, 2) NOT NULL DEFAULT 0,
  platform_fee_inr numeric(10, 2) NOT NULL DEFAULT 0,
  coin_discount_inr numeric(10, 2) NOT NULL DEFAULT 0,
  offer_discount_inr numeric(10, 2) NOT NULL DEFAULT 0,
  total_payable_inr numeric(10, 2) NOT NULL CHECK (total_payable_inr >= 0),
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'preparing', 'out_for_delivery', 'delivered', 'cancelled', 'refunded')),
  promised_delivery_at timestamptz,
  actual_delivery_at timestamptz,
  late_goodwill_issued boolean NOT NULL DEFAULT false,
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_orders_user_created ON public.orders(user_id, created_at DESC);

-- 9. M4: Games, Streaks, Append-Only Coin Ledger & Reward Catalogue
CREATE TABLE IF NOT EXISTS public.game_questions_bank (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_type text NOT NULL CHECK (game_type IN ('food_trivia', 'this_or_that', 'memory_match')),
  payload jsonb NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);
CREATE INDEX IF NOT EXISTS idx_game_questions_type ON public.game_questions_bank(game_type) WHERE is_active = true;

CREATE TABLE IF NOT EXISTS public.game_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  game_type text NOT NULL CHECK (game_type IN ('food_trivia', 'this_or_that', 'memory_match')),
  play_date_ist date NOT NULL,
  is_practice boolean NOT NULL DEFAULT false,
  question_ids uuid[] NOT NULL DEFAULT '{}',
  started_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  answers_json jsonb,
  score integer NOT NULL DEFAULT 0,
  coins_awarded integer NOT NULL DEFAULT 0,
  taste_suggestion_tag text,
  taste_suggestion_confirmed boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_game_sessions_daily_reward
  ON public.game_sessions(user_id, game_type, play_date_ist)
  WHERE is_practice = false;
CREATE INDEX IF NOT EXISTS idx_game_sessions_user_date ON public.game_sessions(user_id, play_date_ist);

CREATE TABLE IF NOT EXISTS public.user_streaks (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  current_activity_streak integer NOT NULL DEFAULT 0,
  longest_activity_streak integer NOT NULL DEFAULT 0,
  last_active_ist_date date,
  freezes_available integer NOT NULL DEFAULT 1 CHECK (freezes_available BETWEEN 0 AND 2),
  current_order_streak integer NOT NULL DEFAULT 0,
  last_order_ist_date date,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.coin_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  delta integer NOT NULL CHECK (delta <> 0),
  entry_type text NOT NULL CHECK (entry_type IN (
    'game_earn', 'order_earn', 'streak_bonus', 'goodwill_late',
    'redeem_spend', 'cancel_restore', 'refund_reverse', 'expiry'
  )),
  ref_type text,
  ref_id text,
  idempotency_key text NOT NULL UNIQUE,
  expires_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_coin_ledger_user_created ON public.coin_ledger(user_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_coin_ledger_ref ON public.coin_ledger(ref_type, ref_id) WHERE ref_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.reward_catalogue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  title text NOT NULL,
  reward_type text NOT NULL CHECK (reward_type IN ('order_discount', 'delivery_waiver')),
  coin_cost integer NOT NULL CHECK (coin_cost > 0),
  inr_value integer NOT NULL CHECK (inr_value > 0),
  min_order_inr integer NOT NULL DEFAULT 0 CHECK (min_order_inr >= 0),
  is_active boolean NOT NULL DEFAULT true
);

-- 10. M6: Support Tickets, Messages, Evidence Photos & Refund Decisions
CREATE TABLE IF NOT EXISTS public.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  language text NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'hi', 'hinglish')),
  issue_category text NOT NULL DEFAULT 'general' CHECK (issue_category IN (
    'missing_item', 'wrong_item', 'spilled_damaged', 'late_delivery',
    'food_safety', 'coin_query', 'subscription_query', 'general'
  )),
  priority text NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('P1_SAFETY', 'NORMAL')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'auto_approved', 'escalated', 'resolved')),
  fallback_mode boolean NOT NULL DEFAULT false,
  grievance_sla_due_at timestamptz NOT NULL DEFAULT (now() + interval '48 hours'),
  retention_expires_at timestamptz NOT NULL DEFAULT (now() + interval '90 days'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON public.support_tickets(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_escalated ON public.support_tickets(status, priority, created_at DESC);

CREATE TABLE IF NOT EXISTS public.support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  sender text NOT NULL CHECK (sender IN ('user', 'assistant', 'system', 'agent')),
  content text NOT NULL,
  structured_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_support_messages_ticket ON public.support_messages(ticket_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.evidence_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  file_path text NOT NULL,
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png')),
  file_size_bytes integer NOT NULL CHECK (file_size_bytes > 0),
  sha256_hash text NOT NULL,
  is_duplicate_hash boolean NOT NULL DEFAULT false,
  retention_expires_at timestamptz NOT NULL DEFAULT (now() + interval '90 days'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_evidence_photos_ticket ON public.evidence_photos(ticket_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_evidence_photos_hash ON public.evidence_photos(sha256_hash);

CREATE TABLE IF NOT EXISTS public.refund_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  rule_version text NOT NULL DEFAULT 'v1.0',
  decision text NOT NULL CHECK (decision IN ('APPROVE', 'ESCALATE')),
  claim_amount_inr numeric(10, 2) NOT NULL DEFAULT 0,
  approved_amount_inr numeric(10, 2) NOT NULL DEFAULT 0,
  reason_codes text[] NOT NULL DEFAULT '{}',
  razorpay_refund_id text,
  idempotency_key text NOT NULL UNIQUE,
  decided_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_refund_decisions_user_30d ON public.refund_decisions(user_id, decided_at DESC) WHERE decision = 'APPROVE';
CREATE INDEX IF NOT EXISTS idx_refund_decisions_ticket ON public.refund_decisions(ticket_id, decided_at DESC);

-- 11. Ops Config & Append-Only Audit Logs
CREATE TABLE IF NOT EXISTS public.ops_config (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  earning_enabled boolean NOT NULL DEFAULT true,
  redemption_enabled boolean NOT NULL DEFAULT true,
  offers_enabled boolean NOT NULL DEFAULT true,
  auto_refund_enabled boolean NOT NULL DEFAULT true,
  daily_game_coin_cap integer NOT NULL DEFAULT 10,
  holdout_percentage integer NOT NULL DEFAULT 10 CHECK (holdout_percentage BETWEEN 5 AND 20),
  refund_max_per_claim_inr integer NOT NULL DEFAULT 150,
  refund_max_30d_count integer NOT NULL DEFAULT 3,
  refund_max_30d_inr integer NOT NULL DEFAULT 300,
  daily_offer_budget_inr integer NOT NULL DEFAULT 5000,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid,
  actor_type text NOT NULL CHECK (actor_type IN ('system', 'policy_engine', 'ops_admin', 'partner')),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  rule_version text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs(entity_type, created_at DESC);
