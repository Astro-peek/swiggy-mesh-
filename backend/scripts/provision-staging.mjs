// Idempotent staging test account & M1-M6 fixture provisioner.
// Reads backend/.env.local; never prints secrets or modifies production seeds.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createClient } = require('../node_modules/@supabase/supabase-js');

const root = path.resolve(import.meta.dirname, '..');
const envPath = path.join(root, '.env.local');
const env = Object.fromEntries(
  fs
    .readFileSync(envPath, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l && !l.trim().startsWith('#') && l.includes('='))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    })
);

const sb = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } }
);

const CAMPUS_ID = '11111111-1111-4111-8111-111111111101';
const DP_MAIN = '22222222-2222-4222-8222-222222222201';
const DP_QUAD = '22222222-2222-4222-8222-222222222202';
const KITCHEN_1 = '33333333-3333-4333-8333-333333333301';
const KITCHEN_2 = '33333333-3333-4333-8333-333333333302';

const ACCOUNTS = [
  {
    key: 'student_adult',
    phone: '+919999910001',
    email: 'staging-student1@messplus.invalid',
    full_name: 'Aarav Staging Student',
    role: 'student',
    dob: '2001-04-12',
    dropPoint: DP_MAIN,
  },
  {
    key: 'student_2',
    phone: '+919999910002',
    email: 'staging-student2@messplus.invalid',
    full_name: 'Meera Staging Student',
    role: 'student',
    dob: '2002-08-20',
    dropPoint: DP_MAIN,
  },
  {
    key: 'student_minor',
    phone: '+919999910003',
    email: 'staging-minor@messplus.invalid',
    full_name: 'Rohan Minor Student',
    role: 'student',
    dob: '2011-05-15',
    dropPoint: DP_QUAD,
  },
  {
    key: 'partner_1',
    phone: '+919999910004',
    email: 'staging-partner1@messplus.invalid',
    full_name: 'Annapurna Kitchen Partner',
    role: 'partner',
    dob: '1990-02-10',
    dropPoint: DP_MAIN,
  },
  {
    key: 'partner_2',
    phone: '+919999910005',
    email: 'staging-partner2@messplus.invalid',
    full_name: 'Quad Kitchen Partner',
    role: 'partner',
    dob: '1989-07-19',
    dropPoint: DP_QUAD,
  },
  {
    key: 'ops_admin',
    phone: '+919999910006',
    email: 'staging-ops@messplus.invalid',
    full_name: 'Campus Ops Admin',
    role: 'ops',
    dob: '1988-11-04',
    dropPoint: DP_MAIN,
  },
  {
    key: 'dpdp_delete',
    phone: '+919999910007',
    email: 'staging-dpdp@messplus.invalid',
    full_name: 'Disposable DPDP Student',
    role: 'student',
    dob: '2000-01-10',
    dropPoint: DP_MAIN,
  },
];

async function ensureUser(spec) {
  const { data: list } = await sb.auth.admin.listUsers({ perPage: 200 });
  let user = list?.users?.find(
    (u) => u.email === spec.email || u.phone === spec.phone.replace(/^\+/, '')
  );
  if (!user) {
    const { data, error } = await sb.auth.admin.createUser({
      phone: spec.phone,
      email: spec.email,
      phone_confirm: true,
      email_confirm: true,
      user_metadata: { full_name: spec.full_name },
    });
    if (error) throw new Error(`createUser ${spec.key}: ${error.message}`);
    user = data.user;
  }

  const { error: profErr } = await sb
    .from('profiles')
    .update({
      full_name: spec.full_name,
      role: spec.role,
      campus_id: CAMPUS_ID,
      default_drop_point_id: spec.dropPoint,
      date_of_birth: spec.dob,
      holdout_group: false,
      risk_flag: false,
      deleted_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', user.id);
  if (profErr) throw new Error(`profile ${spec.key}: ${profErr.message}`);

  return user.id;
}

async function main() {
  const ids = {};
  for (const acc of ACCOUNTS) {
    ids[acc.key] = await ensureUser(acc);
  }

  // Taste profiles for students
  await sb.from('user_taste_profiles').upsert(
    [
      {
        user_id: ids.student_adult,
        diet_pattern: 'veg',
        declared_allergens: ['peanuts'],
        budget_per_meal_inr: 150,
        liked_tags: ['paneer', 'north_indian', 'comfort'],
        disliked_tags: ['bitter'],
        location_consent: true,
      },
      {
        user_id: ids.student_2,
        diet_pattern: 'non_veg',
        declared_allergens: [],
        budget_per_meal_inr: 160,
        liked_tags: ['biryani', 'spicy'],
        disliked_tags: [],
        location_consent: false,
      },
      {
        user_id: ids.student_minor,
        diet_pattern: 'veg',
        declared_allergens: ['dairy'],
        budget_per_meal_inr: 120,
        liked_tags: ['south_indian'],
        disliked_tags: [],
        location_consent: false,
      },
      {
        user_id: ids.dpdp_delete,
        diet_pattern: 'veg',
        declared_allergens: [],
        budget_per_meal_inr: 120,
        liked_tags: ['rice'],
        disliked_tags: [],
        location_consent: false,
      },
    ],
    { onConflict: 'user_id' }
  );

  // Link Partner 1 to Annapurna Kitchen and provision Partner 2's Kitchen
  await sb
    .from('partner_kitchens')
    .update({ owner_user_id: ids.partner_1, is_active: true })
    .eq('id', KITCHEN_1);

  await sb.from('partner_kitchens').upsert(
    {
      id: KITCHEN_2,
      campus_id: CAMPUS_ID,
      owner_user_id: ids.partner_2,
      name: 'Academic Quad Kitchen (Staging)',
      kitchen_cutoff_hour_ist: 20,
      is_active: true,
    },
    { onConflict: 'id' }
  );

  // Fresh (<24h) + diverse + allergen + unverified + stale (>25h) campus menu fixtures
  const now = Date.now();
  const freshIso = new Date(now - 30 * 60_000).toISOString();
  const staleIso = new Date(now - 26 * 3600_000).toISOString();

  await sb
    .from('campus_menu_items')
    .delete()
    .like('source_name', 'Staging %');

  await sb.from('campus_menu_items').insert([
    {
      campus_id: CAMPUS_ID,
      source_name: 'Staging Mess Hall A',
      dish_name: 'Paneer Tikka Thali',
      price_inr: 120,
      category: 'thali',
      diet_type: 'veg',
      meal_period: 'lunch',
      declared_allergens: ['dairy'],
      allergen_data_verified: true,
      tags: ['paneer', 'north_indian'],
      is_confirmed: true,
      last_confirmed_at: freshIso,
    },
    {
      campus_id: CAMPUS_ID,
      source_name: 'Staging Mess Hall A',
      dish_name: 'Vegan Millet Khichdi',
      price_inr: 85,
      category: 'rice',
      diet_type: 'vegan',
      meal_period: 'lunch',
      declared_allergens: [],
      allergen_data_verified: true,
      tags: ['comfort', 'healthy'],
      is_confirmed: true,
      last_confirmed_at: freshIso,
    },
    {
      campus_id: CAMPUS_ID,
      source_name: 'Staging Mess Hall A',
      dish_name: 'Jain Dal Fry + Rice',
      price_inr: 90,
      category: 'rice',
      diet_type: 'jain',
      meal_period: 'dinner',
      declared_allergens: [],
      allergen_data_verified: true,
      tags: ['jain', 'comfort'],
      is_confirmed: true,
      last_confirmed_at: freshIso,
    },
    {
      campus_id: CAMPUS_ID,
      source_name: 'Staging Mess Hall A',
      dish_name: 'Peanut Poha Bowl',
      price_inr: 55,
      category: 'snacks',
      diet_type: 'veg',
      meal_period: 'breakfast',
      declared_allergens: ['peanuts'],
      allergen_data_verified: true,
      tags: ['breakfast'],
      is_confirmed: true,
      last_confirmed_at: freshIso,
    },
    {
      campus_id: CAMPUS_ID,
      source_name: 'Staging Mess Hall A',
      dish_name: 'Unverified Mystery Curry',
      price_inr: 95,
      category: 'main',
      diet_type: 'veg',
      meal_period: 'lunch',
      declared_allergens: [],
      allergen_data_verified: false,
      tags: ['north_indian'],
      is_confirmed: true,
      last_confirmed_at: freshIso,
    },
    {
      campus_id: CAMPUS_ID,
      source_name: 'Staging Mess Hall A',
      dish_name: 'Hyderabadi Chicken Biryani',
      price_inr: 155,
      category: 'biryani',
      diet_type: 'non_veg',
      meal_period: 'dinner',
      declared_allergens: ['dairy'],
      allergen_data_verified: true,
      tags: ['biryani', 'spicy'],
      is_confirmed: true,
      last_confirmed_at: freshIso,
    },
    {
      campus_id: CAMPUS_ID,
      source_name: 'Staging Mess Hall A',
      dish_name: 'Stale Yesterday Thali',
      price_inr: 100,
      category: 'thali',
      diet_type: 'veg',
      meal_period: 'lunch',
      declared_allergens: [],
      allergen_data_verified: true,
      tags: ['comfort'],
      is_confirmed: true,
      last_confirmed_at: staleIso,
    },
  ]);

  // Seed coin balance + expiring lot for student_adult via atomic RPC
  await sb.rpc('post_coin_ledger_entry', {
    p_user_id: ids.student_adult,
    p_delta: 160,
    p_entry_type: 'order_earn',
    p_idempotency_key: 'staging_seed_coins_student1_main',
    p_ref_type: 'staging',
    p_ref_id: 'seed_1',
    p_expires_at: new Date(now + 4 * 86400_000).toISOString(),
    p_metadata: { staging: true },
  });

  // Seed active disposable subscription for student_adult (if none active)
  const subOrderId = 'order_staging_sub_student1';
  await sb.from('user_subscriptions').upsert(
    {
      user_id: ids.student_adult,
      plan_code: 'student_20',
      drop_point_id: DP_MAIN,
      partner_kitchen_id: KITCHEN_1,
      status: 'active',
      meals_total: 20,
      meals_remaining: 18,
      pauses_used: 1,
      amount_paid_inr: 1700,
      razorpay_order_id: subOrderId,
      razorpay_payment_id: 'pay_staging_sub_student1',
      starts_at: new Date(now - 2 * 86400_000).toISOString(),
      expires_at: new Date(now + 28 * 86400_000).toISOString(),
    },
    { onConflict: 'razorpay_order_id' }
  );

  // Seed delivered (<24h), late-delivery eligible, and expired-window (>30h) orders for student_adult
  await sb.from('orders').upsert(
    [
      {
        user_id: ids.student_adult,
        campus_id: CAMPUS_ID,
        source: 'campus_menu',
        restaurant_name: 'Staging Mess Hall A',
        items_json: [
          { dish_name: 'Paneer Tikka Thali', qty: 1, unit_price_inr: 120 },
        ],
        subtotal_inr: 120,
        packaging_fee_inr: 5,
        delivery_fee_inr: 10,
        platform_fee_inr: 5,
        coin_discount_inr: 0,
        offer_discount_inr: 0,
        total_payable_inr: 140,
        status: 'delivered',
        promised_delivery_at: new Date(now - 3 * 3600_000).toISOString(),
        actual_delivery_at: new Date(now - 2 * 3600_000 - 25 * 60_000).toISOString(),
        late_goodwill_issued: false,
        idempotency_key: 'staging_order_recent_late_student1',
      },
      {
        user_id: ids.student_adult,
        campus_id: CAMPUS_ID,
        source: 'campus_menu',
        restaurant_name: 'Staging Mess Hall A',
        items_json: [
          { dish_name: 'Vegan Millet Khichdi', qty: 1, unit_price_inr: 85 },
        ],
        subtotal_inr: 85,
        packaging_fee_inr: 5,
        delivery_fee_inr: 10,
        platform_fee_inr: 5,
        coin_discount_inr: 0,
        offer_discount_inr: 0,
        total_payable_inr: 105,
        status: 'delivered',
        promised_delivery_at: new Date(now - 36 * 3600_000).toISOString(),
        actual_delivery_at: new Date(now - 36 * 3600_000).toISOString(),
        late_goodwill_issued: false,
        idempotency_key: 'staging_order_old_window_student1',
      },
    ],
    { onConflict: 'idempotency_key' }
  );

  console.log('PROVISIONED_ROLES:', JSON.stringify(ids));
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
