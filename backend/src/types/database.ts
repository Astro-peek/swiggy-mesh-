export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      audit_logs: {
        Row: {
          action: string
          actor_type: string
          actor_user_id: string | null
          created_at: string
          entity_id: string
          entity_type: string
          id: string
          payload: NonNullable<Json>
          rule_version: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_type: string
          actor_user_id?: string | null
          created_at?: string
          entity_id: string
          entity_type: string
          id?: string
          payload?: NonNullable<Json>
          rule_version?: string | null
        }
        Update: {
          action?: string
          actor_type?: string
          actor_user_id?: string | null
          created_at?: string
          entity_id?: string
          entity_type?: string
          id?: string
          payload?: NonNullable<Json>
          rule_version?: string | null
        }
        Relationships: []
      }
      campus_menu_items: {
        Row: {
          allergen_data_verified: boolean
          campus_id: string | null
          category: string
          created_at: string
          declared_allergens: string[]
          diet_type: string
          dish_name: string
          id: string
          is_confirmed: boolean
          last_confirmed_at: string | null
          meal_period: string
          price_inr: number
          source_name: string
          tags: string[]
          upload_id: string | null
        }
        ComputedFields: never
        Insert: {
          allergen_data_verified?: boolean
          campus_id?: string | null
          category?: string
          created_at?: string
          declared_allergens?: string[]
          diet_type: string
          dish_name: string
          id?: string
          is_confirmed?: boolean
          last_confirmed_at?: string | null
          meal_period: string
          price_inr: number
          source_name: string
          tags?: string[]
          upload_id?: string | null
        }
        Update: {
          allergen_data_verified?: boolean
          campus_id?: string | null
          category?: string
          created_at?: string
          declared_allergens?: string[]
          diet_type?: string
          dish_name?: string
          id?: string
          is_confirmed?: boolean
          last_confirmed_at?: string | null
          meal_period?: string
          price_inr?: number
          source_name?: string
          tags?: string[]
          upload_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "campus_menu_items_campus_id_fkey"
            columns: ["campus_id"]
            isOneToOne: false
            referencedRelation: "campuses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campus_menu_items_upload_id_fkey"
            columns: ["upload_id"]
            isOneToOne: false
            referencedRelation: "menu_uploads"
            referencedColumns: ["id"]
          },
        ]
      }
      campuses: {
        Row: {
          city: string
          created_at: string
          id: string
          lat: number
          lng: number
          name: string
        }
        ComputedFields: never
        Insert: {
          city: string
          created_at?: string
          id?: string
          lat: number
          lng: number
          name: string
        }
        Update: {
          city?: string
          created_at?: string
          id?: string
          lat?: number
          lng?: number
          name?: string
        }
        Relationships: []
      }
      coin_ledger: {
        Row: {
          created_at: string
          delta: number
          entry_type: string
          expires_at: string | null
          id: string
          idempotency_key: string
          metadata: NonNullable<Json>
          ref_id: string | null
          ref_type: string | null
          seq: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delta: number
          entry_type: string
          expires_at?: string | null
          id?: string
          idempotency_key: string
          metadata?: NonNullable<Json>
          ref_id?: string | null
          ref_type?: string | null
          seq?: never
          user_id: string
        }
        Update: {
          created_at?: string
          delta?: number
          entry_type?: string
          expires_at?: string | null
          id?: string
          idempotency_key?: string
          metadata?: NonNullable<Json>
          ref_id?: string | null
          ref_type?: string | null
          seq?: never
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coin_ledger_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      drop_points: {
        Row: {
          campus_id: string
          created_at: string
          id: string
          is_active: boolean
          landmark: string | null
          name: string
        }
        ComputedFields: never
        Insert: {
          campus_id: string
          created_at?: string
          id?: string
          is_active?: boolean
          landmark?: string | null
          name: string
        }
        Update: {
          campus_id?: string
          created_at?: string
          id?: string
          is_active?: boolean
          landmark?: string | null
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "drop_points_campus_id_fkey"
            columns: ["campus_id"]
            isOneToOne: false
            referencedRelation: "campuses"
            referencedColumns: ["id"]
          },
        ]
      }
      evidence_photos: {
        Row: {
          created_at: string
          file_path: string
          file_size_bytes: number
          id: string
          is_duplicate_hash: boolean
          mime_type: string
          retention_expires_at: string
          sha256_hash: string
          ticket_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          file_path: string
          file_size_bytes: number
          id?: string
          is_duplicate_hash?: boolean
          mime_type: string
          retention_expires_at?: string
          sha256_hash: string
          ticket_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          file_path?: string
          file_size_bytes?: number
          id?: string
          is_duplicate_hash?: boolean
          mime_type?: string
          retention_expires_at?: string
          sha256_hash?: string
          ticket_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "evidence_photos_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evidence_photos_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      game_questions_bank: {
        Row: {
          game_type: string
          id: string
          is_active: boolean
          payload: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          game_type: string
          id?: string
          is_active?: boolean
          payload: NonNullable<Json>
        }
        Update: {
          game_type?: string
          id?: string
          is_active?: boolean
          payload?: NonNullable<Json>
        }
        Relationships: []
      }
      game_sessions: {
        Row: {
          answers_json: Json | null
          coins_awarded: number
          game_type: string
          id: string
          is_practice: boolean
          play_date_ist: string
          question_ids: string[]
          score: number
          started_at: string
          submitted_at: string | null
          taste_suggestion_confirmed: boolean
          taste_suggestion_tag: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answers_json?: Json | null
          coins_awarded?: number
          game_type: string
          id?: string
          is_practice?: boolean
          play_date_ist: string
          question_ids?: string[]
          score?: number
          started_at?: string
          submitted_at?: string | null
          taste_suggestion_confirmed?: boolean
          taste_suggestion_tag?: string | null
          user_id: string
        }
        Update: {
          answers_json?: Json | null
          coins_awarded?: number
          game_type?: string
          id?: string
          is_practice?: boolean
          play_date_ist?: string
          question_ids?: string[]
          score?: number
          started_at?: string
          submitted_at?: string | null
          taste_suggestion_confirmed?: boolean
          taste_suggestion_tag?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "game_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      meal_redemptions: {
        Row: {
          created_at: string
          drop_point_id: string
          id: string
          meal_slot_id: string
          partner_kitchen_id: string
          qr_expires_at: string
          qr_token_hash: string
          redeemed_at: string | null
          scanned_by_user_id: string | null
          status: string
          subscription_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          drop_point_id: string
          id?: string
          meal_slot_id: string
          partner_kitchen_id: string
          qr_expires_at: string
          qr_token_hash: string
          redeemed_at?: string | null
          scanned_by_user_id?: string | null
          status?: string
          subscription_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          drop_point_id?: string
          id?: string
          meal_slot_id?: string
          partner_kitchen_id?: string
          qr_expires_at?: string
          qr_token_hash?: string
          redeemed_at?: string | null
          scanned_by_user_id?: string | null
          status?: string
          subscription_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "meal_redemptions_drop_point_id_fkey"
            columns: ["drop_point_id"]
            isOneToOne: false
            referencedRelation: "drop_points"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meal_redemptions_partner_kitchen_id_fkey"
            columns: ["partner_kitchen_id"]
            isOneToOne: false
            referencedRelation: "partner_kitchens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meal_redemptions_scanned_by_user_id_fkey"
            columns: ["scanned_by_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meal_redemptions_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "user_subscriptions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meal_redemptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      menu_uploads: {
        Row: {
          campus_id: string | null
          confirmed_at: string | null
          created_at: string
          file_path: string | null
          id: string
          mime_type: string | null
          ocr_raw_json: Json | null
          retention_expires_at: string
          source_name: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          campus_id?: string | null
          confirmed_at?: string | null
          created_at?: string
          file_path?: string | null
          id?: string
          mime_type?: string | null
          ocr_raw_json?: Json | null
          retention_expires_at?: string
          source_name: string
          status?: string
          user_id: string
        }
        Update: {
          campus_id?: string | null
          confirmed_at?: string | null
          created_at?: string
          file_path?: string | null
          id?: string
          mime_type?: string | null
          ocr_raw_json?: Json | null
          retention_expires_at?: string
          source_name?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "menu_uploads_campus_id_fkey"
            columns: ["campus_id"]
            isOneToOne: false
            referencedRelation: "campuses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "menu_uploads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nudge_sessions: {
        Row: {
          created_at: string
          id: string
          nudge_triggered: boolean
          offer_id: string | null
          session_token: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          nudge_triggered?: boolean
          offer_id?: string | null
          session_token: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          nudge_triggered?: boolean
          offer_id?: string | null
          session_token?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nudge_sessions_offer_id_fkey"
            columns: ["offer_id"]
            isOneToOne: false
            referencedRelation: "targeted_offers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nudge_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ops_config: {
        Row: {
          auto_refund_enabled: boolean
          daily_game_coin_cap: number
          daily_offer_budget_inr: number
          earning_enabled: boolean
          holdout_percentage: number
          id: number
          offers_enabled: boolean
          redemption_enabled: boolean
          refund_max_30d_count: number
          refund_max_30d_inr: number
          refund_max_per_claim_inr: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          auto_refund_enabled?: boolean
          daily_game_coin_cap?: number
          daily_offer_budget_inr?: number
          earning_enabled?: boolean
          holdout_percentage?: number
          id?: number
          offers_enabled?: boolean
          redemption_enabled?: boolean
          refund_max_30d_count?: number
          refund_max_30d_inr?: number
          refund_max_per_claim_inr?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          auto_refund_enabled?: boolean
          daily_game_coin_cap?: number
          daily_offer_budget_inr?: number
          earning_enabled?: boolean
          holdout_percentage?: number
          id?: number
          offers_enabled?: boolean
          redemption_enabled?: boolean
          refund_max_30d_count?: number
          refund_max_30d_inr?: number
          refund_max_per_claim_inr?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ops_config_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          actual_delivery_at: string | null
          campus_id: string | null
          coin_discount_inr: number
          created_at: string
          delivery_fee_inr: number
          id: string
          idempotency_key: string
          items_json: NonNullable<Json>
          late_goodwill_issued: boolean
          offer_discount_inr: number
          packaging_fee_inr: number
          platform_fee_inr: number
          promised_delivery_at: string | null
          restaurant_name: string
          source: string
          status: string
          subtotal_inr: number
          total_payable_inr: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actual_delivery_at?: string | null
          campus_id?: string | null
          coin_discount_inr?: number
          created_at?: string
          delivery_fee_inr?: number
          id?: string
          idempotency_key: string
          items_json?: NonNullable<Json>
          late_goodwill_issued?: boolean
          offer_discount_inr?: number
          packaging_fee_inr?: number
          platform_fee_inr?: number
          promised_delivery_at?: string | null
          restaurant_name: string
          source: string
          status?: string
          subtotal_inr: number
          total_payable_inr: number
          user_id: string
        }
        Update: {
          actual_delivery_at?: string | null
          campus_id?: string | null
          coin_discount_inr?: number
          created_at?: string
          delivery_fee_inr?: number
          id?: string
          idempotency_key?: string
          items_json?: NonNullable<Json>
          late_goodwill_issued?: boolean
          offer_discount_inr?: number
          packaging_fee_inr?: number
          platform_fee_inr?: number
          promised_delivery_at?: string | null
          restaurant_name?: string
          source?: string
          status?: string
          subtotal_inr?: number
          total_payable_inr?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "orders_campus_id_fkey"
            columns: ["campus_id"]
            isOneToOne: false
            referencedRelation: "campuses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      partner_kitchens: {
        Row: {
          campus_id: string
          created_at: string
          id: string
          is_active: boolean
          kitchen_cutoff_hour_ist: number
          name: string
          owner_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          campus_id: string
          created_at?: string
          id?: string
          is_active?: boolean
          kitchen_cutoff_hour_ist?: number
          name: string
          owner_user_id?: string | null
        }
        Update: {
          campus_id?: string
          created_at?: string
          id?: string
          is_active?: boolean
          kitchen_cutoff_hour_ist?: number
          name?: string
          owner_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "partner_kitchens_campus_id_fkey"
            columns: ["campus_id"]
            isOneToOne: false
            referencedRelation: "campuses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "partner_kitchens_owner_user_id_fkey"
            columns: ["owner_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          campus_id: string | null
          created_at: string
          date_of_birth: string | null
          default_drop_point_id: string | null
          deleted_at: string | null
          full_name: string | null
          holdout_group: boolean
          id: string
          is_adult_verified: boolean
          phone: string | null
          preferred_lang: string
          risk_flag: boolean
          role: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          campus_id?: string | null
          created_at?: string
          date_of_birth?: string | null
          default_drop_point_id?: string | null
          deleted_at?: string | null
          full_name?: string | null
          holdout_group?: boolean
          id: string
          is_adult_verified?: boolean
          phone?: string | null
          preferred_lang?: string
          risk_flag?: boolean
          role?: string
          updated_at?: string
        }
        Update: {
          campus_id?: string | null
          created_at?: string
          date_of_birth?: string | null
          default_drop_point_id?: string | null
          deleted_at?: string | null
          full_name?: string | null
          holdout_group?: boolean
          id?: string
          is_adult_verified?: boolean
          phone?: string | null
          preferred_lang?: string
          risk_flag?: boolean
          role?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_campus_id_fkey"
            columns: ["campus_id"]
            isOneToOne: false
            referencedRelation: "campuses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_default_drop_point_id_fkey"
            columns: ["default_drop_point_id"]
            isOneToOne: false
            referencedRelation: "drop_points"
            referencedColumns: ["id"]
          },
        ]
      }
      refund_decisions: {
        Row: {
          approved_amount_inr: number
          claim_amount_inr: number
          decided_at: string
          decision: string
          id: string
          idempotency_key: string
          order_id: string | null
          razorpay_refund_id: string | null
          reason_codes: string[]
          rule_version: string
          ticket_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          approved_amount_inr?: number
          claim_amount_inr?: number
          decided_at?: string
          decision: string
          id?: string
          idempotency_key: string
          order_id?: string | null
          razorpay_refund_id?: string | null
          reason_codes?: string[]
          rule_version?: string
          ticket_id: string
          user_id: string
        }
        Update: {
          approved_amount_inr?: number
          claim_amount_inr?: number
          decided_at?: string
          decision?: string
          id?: string
          idempotency_key?: string
          order_id?: string | null
          razorpay_refund_id?: string | null
          reason_codes?: string[]
          rule_version?: string
          ticket_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "refund_decisions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refund_decisions_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refund_decisions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reward_catalogue: {
        Row: {
          code: string
          coin_cost: number
          id: string
          inr_value: number
          is_active: boolean
          min_order_inr: number
          reward_type: string
          title: string
        }
        ComputedFields: never
        Insert: {
          code: string
          coin_cost: number
          id?: string
          inr_value: number
          is_active?: boolean
          min_order_inr?: number
          reward_type: string
          title: string
        }
        Update: {
          code?: string
          coin_cost?: number
          id?: string
          inr_value?: number
          is_active?: boolean
          min_order_inr?: number
          reward_type?: string
          title?: string
        }
        Relationships: []
      }
      subscription_groups: {
        Row: {
          campus_id: string | null
          created_at: string
          creator_user_id: string
          drop_point_id: string
          id: string
          invite_code: string
          member_count: number
          reprice_deadline_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          campus_id?: string | null
          created_at?: string
          creator_user_id: string
          drop_point_id: string
          id?: string
          invite_code: string
          member_count?: number
          reprice_deadline_at?: string | null
          status?: string
        }
        Update: {
          campus_id?: string | null
          created_at?: string
          creator_user_id?: string
          drop_point_id?: string
          id?: string
          invite_code?: string
          member_count?: number
          reprice_deadline_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscription_groups_campus_id_fkey"
            columns: ["campus_id"]
            isOneToOne: false
            referencedRelation: "campuses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_groups_creator_user_id_fkey"
            columns: ["creator_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_groups_drop_point_id_fkey"
            columns: ["drop_point_id"]
            isOneToOne: false
            referencedRelation: "drop_points"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_pauses: {
        Row: {
          created_at: string
          id: string
          meal_date: string
          subscription_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          meal_date: string
          subscription_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          meal_date?: string
          subscription_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscription_pauses_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "user_subscriptions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_pauses_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_plans: {
        Row: {
          code: string
          display_name: string
          is_active: boolean
          max_pauses: number
          meals_count: number
          min_group_size: number
          price_inr: number
          validity_days: number
        }
        ComputedFields: never
        Insert: {
          code: string
          display_name: string
          is_active?: boolean
          max_pauses?: number
          meals_count: number
          min_group_size?: number
          price_inr: number
          validity_days: number
        }
        Update: {
          code?: string
          display_name?: string
          is_active?: boolean
          max_pauses?: number
          meals_count?: number
          min_group_size?: number
          price_inr?: number
          validity_days?: number
        }
        Relationships: []
      }
      support_messages: {
        Row: {
          content: string
          created_at: string
          id: string
          sender: string
          structured_payload: Json | null
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          sender: string
          structured_payload?: Json | null
          ticket_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          sender?: string
          structured_payload?: Json | null
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_messages_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          created_at: string
          fallback_mode: boolean
          grievance_sla_due_at: string
          id: string
          issue_category: string
          language: string
          order_id: string | null
          priority: string
          retention_expires_at: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          fallback_mode?: boolean
          grievance_sla_due_at?: string
          id?: string
          issue_category?: string
          language?: string
          order_id?: string | null
          priority?: string
          retention_expires_at?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          fallback_mode?: boolean
          grievance_sla_due_at?: string
          id?: string
          issue_category?: string
          language?: string
          order_id?: string | null
          priority?: string
          retention_expires_at?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_tickets_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      targeted_offers: {
        Row: {
          created_at: string
          discount_inr: number
          expires_at: string
          id: string
          min_order_inr: number
          offer_date_ist: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          discount_inr: number
          expires_at: string
          id?: string
          min_order_inr: number
          offer_date_ist: string
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          discount_inr?: number
          expires_at?: string
          id?: string
          min_order_inr?: number
          offer_date_ist?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "targeted_offers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_streaks: {
        Row: {
          current_activity_streak: number
          current_order_streak: number
          freezes_available: number
          last_active_ist_date: string | null
          last_order_ist_date: string | null
          longest_activity_streak: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          current_activity_streak?: number
          current_order_streak?: number
          freezes_available?: number
          last_active_ist_date?: string | null
          last_order_ist_date?: string | null
          longest_activity_streak?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          current_activity_streak?: number
          current_order_streak?: number
          freezes_available?: number
          last_active_ist_date?: string | null
          last_order_ist_date?: string | null
          longest_activity_streak?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_streaks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_subscriptions: {
        Row: {
          amount_paid_inr: number
          cancelled_at: string | null
          created_at: string
          drop_point_id: string
          expires_at: string | null
          group_id: string | null
          id: string
          meals_remaining: number
          meals_total: number
          partner_kitchen_id: string
          pauses_used: number
          plan_code: string
          razorpay_order_id: string | null
          razorpay_payment_id: string | null
          refund_amount_inr: number | null
          starts_at: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_paid_inr: number
          cancelled_at?: string | null
          created_at?: string
          drop_point_id: string
          expires_at?: string | null
          group_id?: string | null
          id?: string
          meals_remaining: number
          meals_total: number
          partner_kitchen_id: string
          pauses_used?: number
          plan_code: string
          razorpay_order_id?: string | null
          razorpay_payment_id?: string | null
          refund_amount_inr?: number | null
          starts_at?: string | null
          status?: string
          user_id: string
        }
        Update: {
          amount_paid_inr?: number
          cancelled_at?: string | null
          created_at?: string
          drop_point_id?: string
          expires_at?: string | null
          group_id?: string | null
          id?: string
          meals_remaining?: number
          meals_total?: number
          partner_kitchen_id?: string
          pauses_used?: number
          plan_code?: string
          razorpay_order_id?: string | null
          razorpay_payment_id?: string | null
          refund_amount_inr?: number | null
          starts_at?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_subscriptions_drop_point_id_fkey"
            columns: ["drop_point_id"]
            isOneToOne: false
            referencedRelation: "drop_points"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_subscriptions_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "subscription_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_subscriptions_partner_kitchen_id_fkey"
            columns: ["partner_kitchen_id"]
            isOneToOne: false
            referencedRelation: "partner_kitchens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_subscriptions_plan_code_fkey"
            columns: ["plan_code"]
            isOneToOne: false
            referencedRelation: "subscription_plans"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "user_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_taste_profiles: {
        Row: {
          budget_per_meal_inr: number
          declared_allergens: string[]
          diet_pattern: string
          disliked_tags: string[]
          liked_tags: string[]
          location_consent: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          budget_per_meal_inr?: number
          declared_allergens?: string[]
          diet_pattern?: string
          disliked_tags?: string[]
          liked_tags?: string[]
          location_consent?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          budget_per_meal_inr?: number
          declared_allergens?: string[]
          diet_pattern?: string
          disliked_tags?: string[]
          liked_tags?: string[]
          location_consent?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_taste_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      delete_user_dpdp_data: {
        Args: { p_user_id: string }
        Returns: {
          deleted_evidence_paths: string[]
          deleted_menu_paths: string[]
        }[]
      }
      get_user_30d_refund_stats: {
        Args: { p_user_id: string }
        Returns: {
          approved_count_30d: number
          approved_total_inr_30d: number
        }[]
      }
      get_user_coin_balance: {
        Args: { p_user_id: string }
        Returns: {
          active_balance: number
          expiring_in_7d: number
        }[]
      }
      pause_subscription_meal: {
        Args: {
          p_meal_date: string
          p_subscription_id: string
          p_user_id: string
        }
        Returns: {
          new_expires_at: string
          pauses_used: number
          subscription_id: string
        }[]
      }
      post_coin_ledger_entry: {
        Args: {
          p_delta: number
          p_entry_type: string
          p_expires_at?: string
          p_idempotency_key: string
          p_metadata?: Json
          p_ref_id?: string
          p_ref_type?: string
          p_user_id: string
        }
        Returns: {
          entry_id: string
          new_balance: number
          was_duplicate: boolean
        }[]
      }
      redeem_meal_qr: {
        Args: { p_partner_user_id: string; p_qr_token_hash: string }
        Returns: {
          meal_slot_id: string
          meals_remaining: number
          redemption_id: string
          student_user_id: string
          subscription_id: string
        }[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const

