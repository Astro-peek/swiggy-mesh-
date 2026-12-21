-- =============================================================================
-- fixtures_frontend.sql — Idempotent Frontend QA & Demo Fixtures
-- Requires auth.users entries for +919999990001..+919999990005
-- =============================================================================

DO $$
DECLARE
  v_campus_id uuid := '11111111-1111-4111-8111-111111111101';
  v_dp_main uuid := '22222222-2222-4222-8222-222222222201';
  v_dp_quad uuid := '22222222-2222-4222-8222-222222222202';
  v_kitchen_id uuid := '33333333-3333-4333-8333-333333333301';

  v_adult_id uuid;
  v_u18_id uuid;
  v_partner_id uuid;
  v_ops_id uuid;
  v_dpdp_id uuid;
BEGIN
  SELECT id INTO v_adult_id   FROM auth.users WHERE phone IN ('919999990001', '+919999990001') LIMIT 1;
  SELECT id INTO v_u18_id     FROM auth.users WHERE phone IN ('919999990002', '+919999990002') LIMIT 1;
  SELECT id INTO v_partner_id FROM auth.users WHERE phone IN ('919999990003', '+919999990003') LIMIT 1;
  SELECT id INTO v_ops_id     FROM auth.users WHERE phone IN ('919999990004', '+919999990004') LIMIT 1;
  SELECT id INTO v_dpdp_id    FROM auth.users WHERE phone IN ('919999990005', '+919999990005') LIMIT 1;

  -- 1. Configure 4-role + disposable DPDP profiles (triggers compute is_adult_verified)
  IF v_adult_id IS NOT NULL THEN
    UPDATE public.profiles
       SET full_name = 'Aarav Sharma (Adult Student)',
           role = 'student',
           date_of_birth = '2003-05-15',
           holdout_group = false,
           campus_id = v_campus_id,
           default_drop_point_id = v_dp_main,
           deleted_at = NULL,
           updated_at = now()
     WHERE id = v_adult_id;

    INSERT INTO public.user_taste_profiles (
      user_id, diet_pattern, declared_allergens, budget_per_meal_inr,
      liked_tags, disliked_tags, location_consent, updated_at
    )
    VALUES (
      v_adult_id, 'veg', ARRAY['peanut'], 120,
      ARRAY['south_indian', 'comfort'], ARRAY['fried'], false, now()
    )
    ON CONFLICT (user_id) DO UPDATE
      SET diet_pattern = EXCLUDED.diet_pattern,
          declared_allergens = EXCLUDED.declared_allergens,
          budget_per_meal_inr = EXCLUDED.budget_per_meal_inr,
          liked_tags = EXCLUDED.liked_tags,
          disliked_tags = EXCLUDED.disliked_tags,
          updated_at = now();
  END IF;

  IF v_u18_id IS NOT NULL THEN
    UPDATE public.profiles
       SET full_name = 'Riya Verma (Under-18 Student)',
           role = 'student',
           date_of_birth = '2010-08-20',
           holdout_group = false,
           campus_id = v_campus_id,
           default_drop_point_id = v_dp_main,
           deleted_at = NULL,
           updated_at = now()
     WHERE id = v_u18_id;
  END IF;

  IF v_partner_id IS NOT NULL THEN
    UPDATE public.profiles
       SET full_name = 'Annapurna Kitchen Partner',
           role = 'partner',
           date_of_birth = '1990-01-10',
           holdout_group = false,
           campus_id = v_campus_id,
           deleted_at = NULL,
           updated_at = now()
     WHERE id = v_partner_id;

    -- 2. Link test Partner user UUID to Campus Annapurna Tiffins
    UPDATE public.partner_kitchens
       SET owner_user_id = v_partner_id
     WHERE id = v_kitchen_id;
  END IF;

  IF v_ops_id IS NOT NULL THEN
    UPDATE public.profiles
       SET full_name = 'MessPlus Ops Admin',
           role = 'ops',
           date_of_birth = '1992-03-22',
           holdout_group = false,
           campus_id = v_campus_id,
           deleted_at = NULL,
           updated_at = now()
     WHERE id = v_ops_id;
  END IF;

  IF v_dpdp_id IS NOT NULL THEN
    UPDATE public.profiles
       SET full_name = 'Disposable DPDP Test Student',
           role = 'student',
           date_of_birth = '2004-02-14',
           holdout_group = false,
           campus_id = v_campus_id,
           default_drop_point_id = v_dp_quad,
           deleted_at = NULL,
           updated_at = now()
     WHERE id = v_dpdp_id;
  END IF;

  -- 3. Refresh seeded menu timestamps (<24h) + insert allergen-conflicting & unverified dishes
  UPDATE public.campus_menu_items
     SET is_confirmed = true,
         last_confirmed_at = now()
   WHERE campus_id = v_campus_id;

  INSERT INTO public.campus_menu_items (
    id, campus_id, source_name, dish_name, price_inr, category, diet_type,
    meal_period, declared_allergens, allergen_data_verified, tags, is_confirmed, last_confirmed_at
  )
  VALUES
    ('77777777-7777-4777-8777-777777777701', v_campus_id, 'Hostel Block A Canteen', 'Peanut Chutney Idli', 70, 'snacks', 'veg', 'breakfast', ARRAY['peanut'], true, ARRAY['south_indian', 'breakfast'], true, now()),
    ('77777777-7777-4777-8777-777777777702', v_campus_id, 'Campus Night Canteen', 'Spicy Peanut Hakka Noodles', 110, 'main', 'veg', 'dinner', ARRAY['peanut', 'gluten', 'soy'], true, ARRAY['indo_chinese', 'spicy'], true, now()),
    ('77777777-7777-4777-8777-777777777703', v_campus_id, 'Hostel Block A Canteen', 'Dairy-Rich Malai Kofta Bowl', 115, 'main', 'veg', 'lunch', ARRAY['dairy', 'cashew'], true, ARRAY['north_indian', 'rich'], true, now()),
    ('77777777-7777-4777-8777-777777777704', v_campus_id, 'Hostel Block A Canteen', 'Hostel Mystery Special Thali (Unverified)', 85, 'thali', 'veg', 'lunch', ARRAY[]::text[], false, ARRAY['budget', 'thali'], true, now()),
    ('77777777-7777-4777-8777-777777777705', v_campus_id, 'Campus Night Canteen', 'Night Canteen Veg Roll (Unverified)', 75, 'snacks', 'veg', 'all_day', ARRAY[]::text[], false, ARRAY['quick_wrap', 'budget'], true, now())
  ON CONFLICT (id) DO UPDATE
    SET declared_allergens = EXCLUDED.declared_allergens,
        allergen_data_verified = EXCLUDED.allergen_data_verified,
        is_confirmed = true,
        last_confirmed_at = now();

  -- 4. Live Transaction Fixtures for Adult Student (+919999990001)
  IF v_adult_id IS NOT NULL THEN
    -- 4a. Active disposable subscription (meal credits > 0)
    INSERT INTO public.user_subscriptions (
      id, user_id, plan_code, drop_point_id, partner_kitchen_id, status,
      meals_total, meals_remaining, pauses_used, amount_paid_inr,
      razorpay_order_id, razorpay_payment_id, starts_at, expires_at
    )
    VALUES (
      '88888888-8888-4888-8888-888888888801',
      v_adult_id, 'flex', v_dp_main, v_kitchen_id, 'active',
      10, 8, 0, 900,
      'order_fixture_sub_001', 'pay_fixture_sub_001',
      now() - interval '2 days', now() + interval '28 days'
    )
    ON CONFLICT (id) DO UPDATE
      SET status = 'active',
          meals_remaining = GREATEST(public.user_subscriptions.meals_remaining, 1),
          expires_at = now() + interval '28 days';

    -- 4b. Delivered order (<24h) for refund policy test (<= Rs. 150)
    INSERT INTO public.orders (
      id, user_id, campus_id, source, restaurant_name, items_json,
      subtotal_inr, packaging_fee_inr, delivery_fee_inr, platform_fee_inr,
      coin_discount_inr, offer_discount_inr, total_payable_inr, status,
      promised_delivery_at, actual_delivery_at, late_goodwill_issued, idempotency_key
    )
    VALUES (
      '99999999-9999-4999-8999-999999999901',
      v_adult_id, v_campus_id, 'campus_menu', 'Hostel Block A Canteen',
      '[{"dish_name":"Rajma Chawal Bowl","qty":1,"price_inr":95}]'::jsonb,
      95, 10, 15, 5, 0, 0, 125, 'delivered',
      now() - interval '2 hours', now() - interval '1 hour 55 minutes',
      false, 'fixture:order:refund-eligible:001'
    )
    ON CONFLICT (id) DO UPDATE
      SET status = 'delivered',
          promised_delivery_at = now() - interval '2 hours',
          actual_delivery_at = now() - interval '1 hour 55 minutes';

    -- 4c. Late-delivery eligible order (>= 20 min delay, goodwill not yet issued)
    INSERT INTO public.orders (
      id, user_id, campus_id, source, restaurant_name, items_json,
      subtotal_inr, packaging_fee_inr, delivery_fee_inr, platform_fee_inr,
      coin_discount_inr, offer_discount_inr, total_payable_inr, status,
      promised_delivery_at, actual_delivery_at, late_goodwill_issued, idempotency_key
    )
    VALUES (
      '99999999-9999-4999-8999-999999999902',
      v_adult_id, v_campus_id, 'campus_menu', 'Campus Night Canteen',
      '[{"dish_name":"Dal Tadka + Jeera Rice","qty":1,"price_inr":90}]'::jsonb,
      90, 10, 15, 5, 0, 0, 120, 'delivered',
      now() - interval '4 hours', now() - interval '3 hours 25 minutes',
      false, 'fixture:order:late-goodwill:001'
    )
    ON CONFLICT (id) DO UPDATE
      SET status = 'delivered',
          promised_delivery_at = now() - interval '4 hours',
          actual_delivery_at = now() - interval '3 hours 25 minutes',
          late_goodwill_issued = false;
  END IF;
END $$;
