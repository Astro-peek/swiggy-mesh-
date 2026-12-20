-- =============================================================================
-- 004_seed.sql — Pilot Seed Data (Campuses, Plans, Ops Config, Catalogue, Games)
-- =============================================================================

-- 1. Ops Config Singleton (id = 1)
INSERT INTO public.ops_config (
  id, earning_enabled, redemption_enabled, offers_enabled, auto_refund_enabled,
  daily_game_coin_cap, holdout_percentage, refund_max_per_claim_inr,
  refund_max_30d_count, refund_max_30d_inr, daily_offer_budget_inr
)
VALUES (1, true, true, true, true, 10, 10, 150, 3, 300, 5000)
ON CONFLICT (id) DO NOTHING;

-- 2. Subscription Plans (SRS M3.1)
INSERT INTO public.subscription_plans (
  code, display_name, meals_count, validity_days, price_inr, min_group_size, max_pauses, is_active
)
VALUES
  ('flex', 'Flex 10', 10, 30, 900, 1, 7, true),
  ('student_20', 'Student 20', 20, 30, 1700, 1, 7, true),
  ('group_20', 'Group 20 (5+ Students)', 20, 30, 1600, 5, 7, true)
ON CONFLICT (code) DO UPDATE
  SET display_name = EXCLUDED.display_name,
      meals_count = EXCLUDED.meals_count,
      validity_days = EXCLUDED.validity_days,
      price_inr = EXCLUDED.price_inr,
      min_group_size = EXCLUDED.min_group_size,
      max_pauses = EXCLUDED.max_pauses,
      is_active = EXCLUDED.is_active;

-- 3. Reward Catalogue (SRS M5.3)
INSERT INTO public.reward_catalogue (code, title, reward_type, coin_cost, inr_value, min_order_inr, is_active)
VALUES
  ('DISC_20', 'Rs. 20 Off Order', 'order_discount', 100, 20, 149, true),
  ('DISC_50', 'Rs. 50 Off Order', 'order_discount', 250, 50, 250, true),
  ('DELIVERY_WAIVER_30', 'Delivery Fee Waiver (up to Rs. 30)', 'delivery_waiver', 150, 30, 149, true)
ON CONFLICT (code) DO UPDATE
  SET title = EXCLUDED.title,
      reward_type = EXCLUDED.reward_type,
      coin_cost = EXCLUDED.coin_cost,
      inr_value = EXCLUDED.inr_value,
      min_order_inr = EXCLUDED.min_order_inr,
      is_active = EXCLUDED.is_active;

-- 4. Pilot Campus, Drop Points, Partner Kitchen & Confirmed Campus Menu Items
DO $$
DECLARE
  v_campus_id uuid := '11111111-1111-4111-8111-111111111101';
  v_dp_main uuid := '22222222-2222-4222-8222-222222222201';
  v_dp_hostel uuid := '22222222-2222-4222-8222-222222222202';
  v_kitchen_id uuid := '33333333-3333-4333-8333-333333333301';
BEGIN
  INSERT INTO public.campuses (id, name, city, lat, lng)
  VALUES (v_campus_id, 'IIT Campus Pilot Zone', 'Bengaluru', 12.9716, 77.5946)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.drop_points (id, campus_id, name, landmark, is_active)
  VALUES
    (v_dp_main, v_campus_id, 'Hostel Block A Gate', 'Near Main Mess Reception', true),
    (v_dp_hostel, v_campus_id, 'Academic Quad Drop Point', 'Opposite Central Library', true)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.partner_kitchens (id, campus_id, owner_user_id, name, kitchen_cutoff_hour_ist, is_active)
  VALUES (v_kitchen_id, v_campus_id, NULL, 'Campus Annapurna Tiffins', 20, true)
  ON CONFLICT (id) DO NOTHING;

  IF NOT EXISTS (SELECT 1 FROM public.campus_menu_items WHERE campus_id = v_campus_id) THEN
    INSERT INTO public.campus_menu_items (
      campus_id, source_name, dish_name, price_inr, category, diet_type, meal_period,
      declared_allergens, allergen_data_verified, tags, is_confirmed, last_confirmed_at
    )
    VALUES
      (v_campus_id, 'Hostel Block A Canteen', 'Masala Dosa + Sambar', 65, 'snacks', 'veg', 'breakfast', ARRAY['mustard'], true, ARRAY['south_indian', 'crispy', 'budget'], true, now()),
      (v_campus_id, 'Hostel Block A Canteen', 'Rajma Chawal Bowl', 95, 'rice', 'veg', 'lunch', ARRAY[]::text[], true, ARRAY['north_indian', 'comfort', 'filling'], true, now()),
      (v_campus_id, 'Hostel Block A Canteen', 'Paneer Butter Masala Thali', 120, 'thali', 'veg', 'lunch', ARRAY['dairy'], true, ARRAY['north_indian', 'paneer', 'rich'], true, now()),
      (v_campus_id, 'Campus Night Canteen', 'Egg Bhurji + 3 Rotis', 105, 'main', 'eggetarian', 'dinner', ARRAY['egg', 'gluten'], true, ARRAY['high_protein', 'spicy'], true, now()),
      (v_campus_id, 'Campus Night Canteen', 'Dal Tadka + Jeera Rice', 90, 'rice', 'jain', 'dinner', ARRAY[]::text[], true, ARRAY['jain', 'mild', 'comfort'], true, now()),
      (v_campus_id, 'Campus Night Canteen', 'Chicken Biryani Half', 140, 'rice', 'non_veg', 'dinner', ARRAY['dairy'], true, ARRAY['spicy', 'biryani', 'filling'], true, now());
  END IF;
END $$;

-- 5. Game Question Bank (Food Trivia, This or That, Memory Match)
INSERT INTO public.game_questions_bank (id, game_type, payload, is_active)
VALUES
  ('44444444-4444-4444-8444-444444440001', 'food_trivia', '{"q":"Which lentil is traditionally used as the base for crispy South Indian Medu Vada?","options":["Urad dal (Black gram)","Toor dal","Moong dal","Masoor dal"],"correct_idx":0,"difficulty":"easy","explanation":"Soaked and ground urad dal gives medu vada its fluffy interior and crisp crust."}'::jsonb, true),
  ('44444444-4444-4444-8444-444444440002', 'food_trivia', '{"q":"What gives authentic Kashmiri Rogan Josh its signature deep red hue?","options":["Beetroot puree","Kashmiri red chillies (Deghi Mirch)","Tomato paste","Saffron strands"],"correct_idx":1,"difficulty":"medium","explanation":"Kashmiri red chillies add vibrant red colour with mild heat."}'::jsonb, true),
  ('44444444-4444-4444-8444-444444440003', 'food_trivia', '{"q":"In Indian cooking, what is \"tadka\" (or baghaar)?","options":["Slow steaming in banana leaves","Tempering whole spices in hot ghee or oil","Fermenting batter overnight","Dry-roasting wheat flour"],"correct_idx":1,"difficulty":"easy","explanation":"Tempering releases fat-soluble essential oils from spices into hot oil or ghee."}'::jsonb, true),
  ('44444444-4444-4444-8444-444444440004', 'food_trivia', '{"q":"Which state is the traditional home of Poha-Jalebi as a classic morning breakfast pairing?","options":["Madhya Pradesh","Kerala","Assam","Punjab"],"correct_idx":0,"difficulty":"medium","explanation":"Indore and Bhopal in Madhya Pradesh are famous for spiced poha topped with sev alongside hot jalebi."}'::jsonb, true),
  ('44444444-4444-4444-8444-444444440005', 'food_trivia', '{"q":"Which natural leavening process makes idli and dosa batter light and airy?","options":["Baking soda reaction","Overnight lactic acid bacterial & yeast fermentation","Whipped egg whites","Steam pressure injection"],"correct_idx":1,"difficulty":"easy","explanation":"Wild lactic acid bacteria and yeasts naturally ferment the rice-lentil batter."}'::jsonb, true),
  ('44444444-4444-4444-8444-444444440006', 'food_trivia', '{"q":"What is the main leafy green in traditional Punjabi Sarson da Saag?","options":["Spinach only","Mustard greens","Fenugreek leaves","Coriander"],"correct_idx":1,"difficulty":"medium","explanation":"Sarson refers to mustard greens, often simmered with a little bathua or spinach."}'::jsonb, true),
  ('44444444-4444-4444-8444-444444440007', 'food_trivia', '{"q":"Which spice is known as the \"Queen of Spices\" and is native to South India?","options":["Star anise","Green cardamom","Clove","Nutmeg"],"correct_idx":1,"difficulty":"hard","explanation":"Green cardamom (Elaichi) from the Western Ghats is widely called the Queen of Spices."}'::jsonb, true),

  ('55555555-5555-4555-8555-555555550001', 'this_or_that', '{"a":"Fiery Kolhapuri Curry","b":"Creamy Mild Dal Makhani","tag_a":"spicy","tag_b":"mild"}'::jsonb, true),
  ('55555555-5555-4555-8555-555555550002', 'this_or_that', '{"a":"Masala Dosa & Filter Coffee","b":"Aloo Paratha & Curd","tag_a":"south_indian","tag_b":"north_indian"}'::jsonb, true),
  ('55555555-5555-4555-8555-555555550003', 'this_or_that', '{"a":"Steamed Jeera Rice Bowl","b":"Tandoori Butter Roti","tag_a":"rice","tag_b":"bread"}'::jsonb, true),
  ('55555555-5555-4555-8555-555555550004', 'this_or_that', '{"a":"Grilled Paneer Tikka","b":"Crispy Samosa Chaat","tag_a":"grilled","tag_b":"fried"}'::jsonb, true),
  ('55555555-5555-4555-8555-555555550005', 'this_or_that', '{"a":"Gulab Jamun","b":"Pani Puri","tag_a":"sweet","tag_b":"savory"}'::jsonb, true),
  ('55555555-5555-4555-8555-555555550006', 'this_or_that', '{"a":"Hakka Noodles","b":"Chole Bhature","tag_a":"indo_chinese","tag_b":"north_indian"}'::jsonb, true),
  ('55555555-5555-4555-8555-555555550007', 'this_or_that', '{"a":"Hyderabadi Biryani","b":"Curd Rice & Pickle","tag_a":"spicy","tag_b":"comfort"}'::jsonb, true),
  ('55555555-5555-4555-8555-555555550008', 'this_or_that', '{"a":"Idli Sambar","b":"Poha with Sev","tag_a":"south_indian","tag_b":"light_breakfast"}'::jsonb, true),
  ('55555555-5555-4555-8555-555555550009', 'this_or_that', '{"a":"Tandoori Momos","b":"Steamed Veg Momos","tag_a":"spicy","tag_b":"steamed"}'::jsonb, true),
  ('55555555-5555-4555-8555-555555550010', 'this_or_that', '{"a":"Rajma Chawal","b":"Pav Bhaji","tag_a":"comfort","tag_b":"street_food"}'::jsonb, true),
  ('55555555-5555-4555-8555-555555550011', 'this_or_that', '{"a":"Cold Coffee","b":"Hot Masala Chai","tag_a":"cold_beverage","tag_b":"chai"}'::jsonb, true),
  ('55555555-5555-4555-8555-555555550012', 'this_or_that', '{"a":"Paneer Roll","b":"Mini Thali","tag_a":"quick_wrap","tag_b":"thali"}'::jsonb, true),

  ('66666666-6666-4666-8666-666666660001', 'memory_match', '{"pairs":[{"pair_id":"dosa","label":"Masala Dosa","icon":"🥞"},{"pair_id":"biryani","label":"Veg Biryani","icon":"🍚"},{"pair_id":"samosa","label":"Crispy Samosa","icon":"🥟"},{"pair_id":"chai","label":"Masala Chai","icon":"☕"},{"pair_id":"paneer","label":"Paneer Tikka","icon":"🧀"},{"pair_id":"jamun","label":"Gulab Jamun","icon":"🍮"}]}'::jsonb, true)
ON CONFLICT (id) DO NOTHING;
