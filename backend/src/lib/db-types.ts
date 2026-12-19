// =============================================================================
// src/lib/db-types.ts — Internal 1-to-1 PostgreSQL Row & RPC Types (Frozen v1.0)
// Mirrors Database Team Engineering Specification without touching src/types/database.ts
// =============================================================================

import type {
  AuditActorType,
  CoinLedgerEntryType,
  DietPattern,
  GameType,
  IssueCategory,
  MealPeriod,
  MealRedemptionStatus,
  MenuUploadMimeType,
  MenuUploadStatus,
  OrderSource,
  OrderStatus,
  PlanCode,
  PreferredLang,
  RefundDecisionType,
  RewardType,
  SubscriptionGroupStatus,
  SupportLanguage,
  SupportSender,
  TargetedOfferStatus,
  TicketPriority,
  TicketStatus,
  UserRole,
  UserSubscriptionStatus,
} from '@/types/api';

export interface CampusRow {
  id: string;
  name: string;
  city: string;
  lat: number;
  lng: number;
  created_at: string;
}

export interface DropPointRow {
  id: string;
  campus_id: string;
  name: string;
  landmark: string | null;
  is_active: boolean;
  created_at: string;
}

export interface ProfileRow {
  id: string;
  phone: string | null;
  full_name: string | null;
  role: UserRole;
  campus_id: string | null;
  default_drop_point_id: string | null;
  preferred_lang: PreferredLang;
  date_of_birth: string | null;
  is_adult_verified: boolean;
  holdout_group: boolean;
  risk_flag: boolean;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PartnerKitchenRow {
  id: string;
  campus_id: string;
  owner_user_id: string | null;
  name: string;
  kitchen_cutoff_hour_ist: number;
  is_active: boolean;
  created_at: string;
}

export interface MenuUploadRow {
  id: string;
  user_id: string;
  campus_id: string | null;
  source_name: string;
  file_path: string | null;
  mime_type: MenuUploadMimeType | null;
  status: MenuUploadStatus;
  ocr_raw_json: Record<string, unknown> | null;
  confirmed_at: string | null;
  retention_expires_at: string;
  created_at: string;
}

export interface CampusMenuItemRow {
  id: string;
  upload_id: string | null;
  campus_id: string | null;
  source_name: string;
  dish_name: string;
  price_inr: number;
  category: string;
  diet_type: DietPattern;
  meal_period: MealPeriod;
  declared_allergens: string[];
  allergen_data_verified: boolean;
  tags: string[];
  is_confirmed: boolean;
  last_confirmed_at: string | null;
  created_at: string;
}

export interface UserTasteProfileRow {
  user_id: string;
  diet_pattern: DietPattern;
  declared_allergens: string[];
  budget_per_meal_inr: number;
  liked_tags: string[];
  disliked_tags: string[];
  location_consent: boolean;
  updated_at: string;
}

export interface NudgeSessionRow {
  id: string;
  user_id: string;
  session_token: string;
  nudge_triggered: boolean;
  offer_id: string | null;
  created_at: string;
}

export interface SubscriptionPlanRow {
  code: PlanCode;
  display_name: string;
  meals_count: number;
  validity_days: number;
  price_inr: number;
  min_group_size: number;
  max_pauses: number;
  is_active: boolean;
}

export interface SubscriptionGroupRow {
  id: string;
  campus_id: string | null;
  drop_point_id: string;
  invite_code: string;
  creator_user_id: string;
  member_count: number;
  status: SubscriptionGroupStatus;
  reprice_deadline_at: string | null;
  created_at: string;
}

export interface UserSubscriptionRow {
  id: string;
  user_id: string;
  plan_code: PlanCode;
  drop_point_id: string;
  partner_kitchen_id: string;
  group_id: string | null;
  status: UserSubscriptionStatus;
  meals_total: number;
  meals_remaining: number;
  pauses_used: number;
  amount_paid_inr: number;
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
  starts_at: string | null;
  expires_at: string | null;
  cancelled_at: string | null;
  refund_amount_inr: number | null;
  created_at: string;
}

export interface SubscriptionPauseRow {
  id: string;
  subscription_id: string;
  user_id: string;
  meal_date: string;
  created_at: string;
}

export interface MealRedemptionRow {
  id: string;
  subscription_id: string;
  user_id: string;
  partner_kitchen_id: string;
  drop_point_id: string;
  meal_slot_id: string;
  qr_token_hash: string;
  qr_expires_at: string;
  status: MealRedemptionStatus;
  redeemed_at: string | null;
  scanned_by_user_id: string | null;
  created_at: string;
}

export interface OrderRow {
  id: string;
  user_id: string;
  campus_id: string | null;
  source: OrderSource;
  restaurant_name: string;
  items_json: Array<{ dish_name: string; qty: number; unit_price_inr: number }>;
  subtotal_inr: number;
  packaging_fee_inr: number;
  delivery_fee_inr: number;
  platform_fee_inr: number;
  coin_discount_inr: number;
  offer_discount_inr: number;
  total_payable_inr: number;
  status: OrderStatus;
  promised_delivery_at: string | null;
  actual_delivery_at: string | null;
  late_goodwill_issued: boolean;
  idempotency_key: string;
  created_at: string;
}

export interface GameQuestionBankRow {
  id: string;
  game_type: GameType;
  payload: Record<string, unknown>;
  is_active: boolean;
}

export interface GameSessionRow {
  id: string;
  user_id: string;
  game_type: GameType;
  play_date_ist: string;
  is_practice: boolean;
  question_ids: string[];
  started_at: string;
  submitted_at: string | null;
  answers_json: unknown;
  score: number;
  coins_awarded: number;
  taste_suggestion_tag: string | null;
  taste_suggestion_confirmed: boolean;
}

export interface UserStreakRow {
  user_id: string;
  current_activity_streak: number;
  longest_activity_streak: number;
  last_active_ist_date: string | null;
  freezes_available: number;
  current_order_streak: number;
  last_order_ist_date: string | null;
  updated_at: string;
}

export interface CoinLedgerRow {
  id: string;
  user_id: string;
  delta: number;
  entry_type: CoinLedgerEntryType;
  ref_type: string | null;
  ref_id: string | null;
  idempotency_key: string;
  expires_at: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface RewardCatalogueRow {
  id: string;
  code: string;
  title: string;
  reward_type: RewardType;
  coin_cost: number;
  inr_value: number;
  min_order_inr: number;
  is_active: boolean;
}

export interface TargetedOfferRow {
  id: string;
  user_id: string;
  offer_date_ist: string;
  discount_inr: number;
  min_order_inr: number;
  status: TargetedOfferStatus;
  expires_at: string;
  created_at: string;
}

export interface SupportTicketRow {
  id: string;
  user_id: string;
  order_id: string | null;
  language: SupportLanguage;
  issue_category: IssueCategory;
  priority: TicketPriority;
  status: TicketStatus;
  fallback_mode: boolean;
  grievance_sla_due_at: string;
  retention_expires_at: string;
  created_at: string;
  updated_at: string;
}

export interface SupportMessageRow {
  id: string;
  ticket_id: string;
  sender: SupportSender;
  content: string;
  structured_payload: Record<string, unknown> | null;
  created_at: string;
}

export interface EvidencePhotoRow {
  id: string;
  ticket_id: string;
  user_id: string;
  file_path: string;
  mime_type: 'image/jpeg' | 'image/png';
  file_size_bytes: number;
  sha256_hash: string;
  is_duplicate_hash: boolean;
  retention_expires_at: string;
  created_at: string;
}

export interface RefundDecisionRow {
  id: string;
  ticket_id: string;
  order_id: string | null;
  user_id: string;
  rule_version: string;
  decision: RefundDecisionType;
  claim_amount_inr: number;
  approved_amount_inr: number;
  reason_codes: string[];
  razorpay_refund_id: string | null;
  idempotency_key: string;
  decided_at: string;
}

export interface OpsConfigRow {
  id: number;
  earning_enabled: boolean;
  redemption_enabled: boolean;
  offers_enabled: boolean;
  auto_refund_enabled: boolean;
  daily_game_coin_cap: number;
  holdout_percentage: number;
  refund_max_per_claim_inr: number;
  refund_max_30d_count: number;
  refund_max_30d_inr: number;
  daily_offer_budget_inr: number;
  updated_by: string | null;
  updated_at: string;
}

export interface AuditLogRow {
  id: string;
  actor_user_id: string | null;
  actor_type: AuditActorType;
  action: string;
  entity_type: string;
  entity_id: string;
  rule_version: string | null;
  payload: Record<string, unknown>;
  created_at: string;
}

// =============================================================================
// RPC Result Shapes
// =============================================================================

export interface RpcCoinBalanceResult {
  active_balance: number;
  expiring_in_7d: number;
}

export interface RpcPostCoinLedgerResult {
  entry_id: string;
  new_balance: number;
  was_duplicate: boolean;
}

export interface RpcPauseSubscriptionResult {
  subscription_id: string;
  pauses_used: number;
  new_expires_at: string;
}

export interface RpcRedeemMealQrResult {
  redemption_id: string;
  subscription_id: string;
  student_user_id: string;
  meal_slot_id: string;
  meals_remaining: number;
}

export interface RpcRefund30dStatsResult {
  approved_count_30d: number;
  approved_total_inr_30d: number;
}

export interface RpcDeleteDpdpResult {
  deleted_menu_paths: string[];
  deleted_evidence_paths: string[];
}
