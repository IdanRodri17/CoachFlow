// lib/database.types.ts — typed shape of the database, used by lib/supabase.ts
// so queries are type-checked. Mirrors what `npm run db:types` would generate;
// maintained by hand, one table per migration.

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      // --- V1: 0001_profiles.sql ---
      profiles: {
        Row: {
          id: string;
          role: "trainer" | "client";
          display_name: string;
          locale: string;
          avatar_url: string | null;
          accepted_terms_at: string | null;
          accepted_health_disclaimer_at: string | null;
          // V12b (0012): intake questionnaire; null = not filled in yet.
          intake: Json | null;
          // V17 (0019): trainer opt-out for the morning daily digest.
          daily_digest_enabled: boolean;
          created_at: string;
          // B3 (0025): trainer's business defaults; null = not set.
          default_price_per_session: number | null;
          business_name: string | null;
          // B4 (0028): client opt-out for SMS reminders; default on.
          sms_reminders_enabled: boolean;
          // I5 (0055): trainer opt-in for AI phrasing of insights; null = off.
          ai_insights_consent_at: string | null;
        };
        Insert: {
          id: string;
          role: "trainer" | "client";
          display_name: string;
          locale?: string;
          avatar_url?: string | null;
          accepted_terms_at?: string | null;
          accepted_health_disclaimer_at?: string | null;
          intake?: Json | null;
          daily_digest_enabled?: boolean;
          created_at?: string;
          default_price_per_session?: number | null;
          business_name?: string | null;
          sms_reminders_enabled?: boolean;
          ai_insights_consent_at?: string | null;
        };
        Update: {
          id?: string;
          role?: "trainer" | "client";
          display_name?: string;
          locale?: string;
          avatar_url?: string | null;
          accepted_terms_at?: string | null;
          accepted_health_disclaimer_at?: string | null;
          intake?: Json | null;
          daily_digest_enabled?: boolean;
          created_at?: string;
          default_price_per_session?: number | null;
          business_name?: string | null;
          sms_reminders_enabled?: boolean;
          ai_insights_consent_at?: string | null;
        };
        Relationships: [];
      };
      // --- V2: 0002_exercises.sql ---
      exercises: {
        Row: {
          id: string;
          trainer_id: string;
          name: string;
          description: string | null;
          muscle_group: string | null;
          video_url: string | null;
          thumbnail_url: string | null;
          default_sets: number | null;
          default_reps: number | null;
          created_at: string;
          // 0051: the standard exercise this copy came from (null: the trainer's own).
          catalog_slug: string | null;
          // 0053 (I0): the muscle group's chip key (legs, glutes, back, chest,
          // shoulders, arms, core, other); null when unknown.
          muscle_key: string | null;
        };
        Insert: {
          id?: string;
          trainer_id: string;
          name: string;
          description?: string | null;
          muscle_group?: string | null;
          video_url?: string | null;
          thumbnail_url?: string | null;
          default_sets?: number | null;
          default_reps?: number | null;
          created_at?: string;
          catalog_slug?: string | null;
          muscle_key?: string | null;
        };
        Update: {
          id?: string;
          trainer_id?: string;
          name?: string;
          description?: string | null;
          muscle_group?: string | null;
          video_url?: string | null;
          thumbnail_url?: string | null;
          default_sets?: number | null;
          default_reps?: number | null;
          created_at?: string;
          catalog_slug?: string | null;
          muscle_key?: string | null;
        };
        Relationships: [];
      };
      // --- 0051_exercise_catalog.sql: the standard library (read-only in the app) ---
      exercise_catalog: {
        Row: {
          slug: string;
          position: number;
          /** A chip key: legs, glutes, back, chest, shoulders, arms, core, other. */
          muscle_group: string;
          name_he: string;
          name_en: string;
          cues_he: string | null;
          cues_en: string | null;
          default_sets: number | null;
          default_reps: number | null;
          video_url: string | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      // --- V3: 0003_templates.sql ---
      workout_templates: {
        Row: {
          id: string;
          trainer_id: string;
          name: string;
          description: string | null;
          notes: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          trainer_id: string;
          name: string;
          description?: string | null;
          notes?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          trainer_id?: string;
          name?: string;
          description?: string | null;
          notes?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      template_exercises: {
        Row: {
          id: string;
          template_id: string;
          exercise_id: string;
          position: number;
          target_sets: number | null;
          target_reps: number | null;
          target_weight: number | null;
          rest_seconds: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          template_id: string;
          exercise_id: string;
          position?: number;
          target_sets?: number | null;
          target_reps?: number | null;
          target_weight?: number | null;
          rest_seconds?: number | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          template_id?: string;
          exercise_id?: string;
          position?: number;
          target_sets?: number | null;
          target_reps?: number | null;
          target_weight?: number | null;
          rest_seconds?: number | null;
          created_at?: string;
        };
        Relationships: [];
      };
      // --- V4: 0004_scheduling.sql ---
      trainer_clients: {
        Row: {
          id: string;
          trainer_id: string;
          client_id: string;
          status: "active" | "paused";
          created_at: string;
          // --- V11: 0011_reminders.sql ---
          contact_phone: string | null;
          // U5 (0048): set while the trainer has the client archived.
          archived_at: string | null;
        };
        Insert: {
          id?: string;
          trainer_id: string;
          client_id: string;
          status?: "active" | "paused";
          created_at?: string;
          contact_phone?: string | null;
          archived_at?: string | null;
        };
        Update: {
          id?: string;
          trainer_id?: string;
          client_id?: string;
          status?: "active" | "paused";
          created_at?: string;
          contact_phone?: string | null;
          archived_at?: string | null;
        };
        Relationships: [];
      };
      // --- V18b: 0020_client_invites.sql ---
      // Rows are created by create_invite() and stamped by accept_invite();
      // the app only reads its own and deletes pending ones.
      client_invites: {
        Row: {
          id: string;
          trainer_id: string;
          code: string;
          created_at: string;
          expires_at: string;
          used_at: string | null;
          used_by: string | null;
          // 0021: who the invite is for (display only).
          label: string | null;
          // B5 (0027): the package the client gets on accepting (price needs a package).
          price_per_session: number | null;
          package_sessions: number | null;
        };
        Insert: {
          id?: string;
          trainer_id: string;
          code: string;
          created_at?: string;
          expires_at?: string;
          used_at?: string | null;
          used_by?: string | null;
          label?: string | null;
          price_per_session?: number | null;
          package_sessions?: number | null;
        };
        Update: {
          id?: string;
          trainer_id?: string;
          code?: string;
          created_at?: string;
          expires_at?: string;
          used_at?: string | null;
          used_by?: string | null;
          label?: string | null;
          price_per_session?: number | null;
          package_sessions?: number | null;
        };
        Relationships: [];
      };
      scheduled_workouts: {
        Row: {
          id: string;
          trainer_id: string;
          // Exactly one of client_id (app client) / managed_client_id (offline).
          client_id: string | null;
          managed_client_id: string | null;
          template_id: string | null;
          scheduled_date: string;
          scheduled_time: string | null;
          status: "scheduled" | "completed";
          with_trainer: boolean;
          notes: string | null;
          created_at: string;
          // --- V10: 0010_checkins_packages.sql ---
          paid: boolean;
          // --- V11: 0011_reminders.sql ---
          reminded_at: string | null;
          sms_reminded_at: string | null;
          // V17 (0019): morning-of sends, tracked separately from the day-before ones.
          morning_reminded_at: string | null;
          morning_sms_reminded_at: string | null;
          // V23 (0031): shared by the rows of one repeat insert; null = a one-off.
          series_id: string | null;
          // V23 (0035): shared by the attendees of one group slot; null = solo.
          session_group_id: string | null;
          // U8 (0049): the price it was done at, fixed by a trigger on completion; null while open.
          price: number | null;
        };
        Insert: {
          id?: string;
          trainer_id: string;
          client_id?: string | null;
          managed_client_id?: string | null;
          template_id?: string | null;
          scheduled_date: string;
          scheduled_time?: string | null;
          status?: "scheduled" | "completed";
          with_trainer?: boolean;
          notes?: string | null;
          created_at?: string;
          paid?: boolean;
          reminded_at?: string | null;
          sms_reminded_at?: string | null;
          morning_reminded_at?: string | null;
          morning_sms_reminded_at?: string | null;
          series_id?: string | null;
          session_group_id?: string | null;
          price?: number | null;
        };
        Update: {
          id?: string;
          trainer_id?: string;
          client_id?: string | null;
          managed_client_id?: string | null;
          template_id?: string | null;
          scheduled_date?: string;
          scheduled_time?: string | null;
          status?: "scheduled" | "completed";
          with_trainer?: boolean;
          notes?: string | null;
          created_at?: string;
          paid?: boolean;
          reminded_at?: string | null;
          sms_reminded_at?: string | null;
          morning_reminded_at?: string | null;
          morning_sms_reminded_at?: string | null;
          series_id?: string | null;
          session_group_id?: string | null;
          price?: number | null;
        };
        Relationships: [];
      };
      // --- V4b: 0004b_managed_clients.sql ---
      managed_clients: {
        Row: {
          id: string;
          trainer_id: string;
          name: string;
          note: string | null;
          created_at: string;
          // --- V11: 0011_reminders.sql ---
          phone: string | null;
          // U5 (0048): set while the trainer has the client archived.
          archived_at: string | null;
        };
        Insert: {
          id?: string;
          trainer_id: string;
          name: string;
          note?: string | null;
          created_at?: string;
          phone?: string | null;
          archived_at?: string | null;
        };
        Update: {
          id?: string;
          trainer_id?: string;
          name?: string;
          note?: string | null;
          created_at?: string;
          phone?: string | null;
          archived_at?: string | null;
        };
        Relationships: [];
      };
      // --- V5: 0005_logging.sql ---
      workout_logs: {
        Row: {
          id: string;
          // 0047: null = the client's own workout (no scheduled session behind it).
          scheduled_workout_id: string | null;
          // V17 (0032): exactly one of client_id (app) / managed_client_id (offline).
          client_id: string | null;
          managed_client_id: string | null;
          completed_at: string;
          effort_rating: number | null;
          client_note: string | null;
          duration_seconds: number | null;
          created_at: string;
          // V17 (0032): who entered it — the client, or the trainer for an offline client.
          logged_by: string | null;
        };
        Insert: {
          id?: string;
          scheduled_workout_id?: string | null;
          client_id?: string | null;
          managed_client_id?: string | null;
          completed_at?: string;
          effort_rating?: number | null;
          client_note?: string | null;
          duration_seconds?: number | null;
          created_at?: string;
          // Defaults to the caller (auth.uid()).
          logged_by?: string | null;
        };
        Update: {
          id?: string;
          scheduled_workout_id?: string | null;
          client_id?: string | null;
          managed_client_id?: string | null;
          completed_at?: string;
          effort_rating?: number | null;
          client_note?: string | null;
          duration_seconds?: number | null;
          created_at?: string;
          logged_by?: string | null;
        };
        Relationships: [];
      };
      set_logs: {
        Row: {
          id: string;
          workout_log_id: string;
          exercise_id: string;
          set_index: number;
          reps: number | null;
          weight: number | null;
          is_pr: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          workout_log_id: string;
          exercise_id: string;
          set_index: number;
          reps?: number | null;
          weight?: number | null;
          is_pr?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          workout_log_id?: string;
          exercise_id?: string;
          set_index?: number;
          reps?: number | null;
          weight?: number | null;
          is_pr?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      // --- V5b: 0005b_exercise_adjustments.sql ---
      exercise_adjustments: {
        Row: {
          id: string;
          workout_log_id: string;
          exercise_id: string;
          action: "skipped" | "swapped";
          swapped_for_exercise_id: string | null;
          reason: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          workout_log_id: string;
          exercise_id: string;
          action: "skipped" | "swapped";
          swapped_for_exercise_id?: string | null;
          reason?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          workout_log_id?: string;
          exercise_id?: string;
          action?: "skipped" | "swapped";
          swapped_for_exercise_id?: string | null;
          reason?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      // --- V7: 0007_progress.sql ---
      progress_entries: {
        Row: {
          id: string;
          // V17 (0032): exactly one of client_id (app) / managed_client_id (offline).
          client_id: string | null;
          managed_client_id: string | null;
          date: string;
          weight: number | null;
          measurements: Json | null;
          photo_url: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          client_id?: string | null;
          managed_client_id?: string | null;
          date: string;
          weight?: number | null;
          measurements?: Json | null;
          photo_url?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          client_id?: string | null;
          managed_client_id?: string | null;
          date?: string;
          weight?: number | null;
          measurements?: Json | null;
          photo_url?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      // --- V8b: 0008b_client_notes.sql ---
      client_notes: {
        Row: {
          id: string;
          trainer_id: string;
          client_id: string;
          body: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          trainer_id: string;
          client_id: string;
          body: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          trainer_id?: string;
          client_id?: string;
          body?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      // --- "חשוב לזכור": 0052_client_facts.sql (trainer-only, both client kinds) ---
      client_facts: {
        Row: {
          id: string;
          trainer_id: string;
          client_id: string | null;
          managed_client_id: string | null;
          kind: "limit" | "like" | "note";
          body: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          trainer_id?: string;
          client_id?: string | null;
          managed_client_id?: string | null;
          kind?: "limit" | "like" | "note";
          body: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          trainer_id?: string;
          client_id?: string | null;
          managed_client_id?: string | null;
          kind?: "limit" | "like" | "note";
          body?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      // --- 0054 (I2): AI insights. Trainer-only; the app updates status / decided_at only. ---
      client_insights: {
        Row: {
          id: string;
          trainer_id: string;
          client_id: string | null;
          managed_client_id: string | null;
          kind: "muscle_gap" | "stall" | "overload_ready" | "drop_off";
          /** muscle_key, "push_pull", exercise id or risk reason: what it's about. */
          subject_ref: string | null;
          severity: number;
          /** The computed numbers (supabase/functions/_shared/insights/rules.ts). */
          facts: Json;
          /** LLM text (I5); null → the locale template. */
          message: string | null;
          suggested_exercise_id: string | null;
          model: string | null;
          computed_for: string;
          status: "open" | "accepted" | "dismissed" | "expired";
          decided_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          trainer_id: string;
          client_id?: string | null;
          managed_client_id?: string | null;
          kind: "muscle_gap" | "stall" | "overload_ready" | "drop_off";
          subject_ref?: string | null;
          severity?: number;
          facts: Json;
          message?: string | null;
          suggested_exercise_id?: string | null;
          model?: string | null;
          computed_for: string;
          status?: "open" | "accepted" | "dismissed" | "expired";
          decided_at?: string | null;
          created_at?: string;
        };
        Update: {
          status?: "open" | "accepted" | "dismissed" | "expired";
          decided_at?: string | null;
        };
        Relationships: [];
      };
      // --- V9: 0009_badges.sql ---
      badges: {
        Row: {
          id: string;
          client_id: string;
          type: "first_workout" | "streak_10" | "first_month";
          earned_at: string;
        };
        Insert: {
          id?: string;
          client_id: string;
          type: "first_workout" | "streak_10" | "first_month";
          earned_at?: string;
        };
        Update: {
          id?: string;
          client_id?: string;
          type?: "first_workout" | "streak_10" | "first_month";
          earned_at?: string;
        };
        Relationships: [];
      };
      // --- V10: 0010_checkins_packages.sql ---
      check_ins: {
        Row: {
          id: string;
          // V17 (0032): exactly one of client_id (app) / managed_client_id (offline).
          client_id: string | null;
          managed_client_id: string | null;
          week_start: string;
          sleep: number;
          energy: number;
          soreness: number;
          adherence: number;
          note: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          client_id?: string | null;
          managed_client_id?: string | null;
          week_start: string;
          sleep: number;
          energy: number;
          soreness: number;
          adherence: number;
          note?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          client_id?: string | null;
          managed_client_id?: string | null;
          week_start?: string;
          sleep?: number;
          energy?: number;
          soreness?: number;
          adherence?: number;
          note?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      packages: {
        Row: {
          id: string;
          trainer_id: string;
          client_id: string | null;
          managed_client_id: string | null;
          total_sessions: number;
          used_sessions: number;
          // V13 (0014): what the trainer charges per session; null = not set yet.
          price_per_session: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          trainer_id: string;
          client_id?: string | null;
          managed_client_id?: string | null;
          total_sessions?: number;
          used_sessions?: number;
          price_per_session?: number | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          trainer_id?: string;
          client_id?: string | null;
          managed_client_id?: string | null;
          total_sessions?: number;
          used_sessions?: number;
          price_per_session?: number | null;
          created_at?: string;
        };
        Relationships: [];
      };
      // --- V15: 0015_nutrition.sql ---
      nutrition_plans: {
        Row: {
          id: string;
          trainer_id: string;
          client_id: string | null;
          managed_client_id: string | null;
          targets: Json;
          plan_markdown: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          trainer_id: string;
          client_id?: string | null;
          managed_client_id?: string | null;
          targets: Json;
          plan_markdown: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          trainer_id?: string;
          client_id?: string | null;
          managed_client_id?: string | null;
          targets?: Json;
          plan_markdown?: string;
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      // --- V8: 0008_dashboard_views.sql ---
      client_streaks: {
        Row: {
          trainer_id: string;
          client_id: string | null;
          managed_client_id: string | null;
          subject_key: string;
          current_streak: number;
        };
        Relationships: [];
      };
      client_workout_status: {
        Row: {
          trainer_id: string;
          client_id: string | null;
          managed_client_id: string | null;
          completed_today: boolean;
          has_workout_today: boolean;
          is_overdue: boolean;
          overdue_count: number;
          actionable_id: string | null;
          actionable_date: string | null;
          next_scheduled_id: string | null;
          next_scheduled_date: string | null;
          next_scheduled_time: string | null;
        };
        Relationships: [];
      };
      // --- V13: 0014_money.sql ---
      trainer_monthly_money: {
        Row: {
          trainer_id: string;
          month: string;
          sessions_completed: number;
          earned: number;
          paid_amount: number;
          unpaid: number;
          projected: number;
          clients_without_price: number;
        };
        Relationships: [];
      };
      // --- V16: 0016_client_risk.sql ---
      client_risk: {
        Row: {
          trainer_id: string;
          client_id: string | null;
          managed_client_id: string | null;
          subject_key: string;
          reason: string;
        };
        Relationships: [];
      };
      // --- B2 / V25: 0029_trainer_attention.sql ---
      // The trainer Home feed, one row per item, only the caller's own items.
      // Which fields are set depends on `kind`:
      //   risk             detail = 'missed_streak' | 'gone_quiet'
      //   package_low      sessions_left (≤ 2)
      //   package_used_up  sessions_left (≤ 0, with a workout still scheduled)
      //   adjustment       detail = reason, action, exercise_name, happened_at
      //   pr               detail = "<exercise> <weight>", exercise_name, weight,
      //                    item_count (PRs in that workout), happened_at
      trainer_attention: {
        Row: {
          trainer_id: string;
          kind: "risk" | "package_low" | "package_used_up" | "adjustment" | "pr";
          client_id: string | null;
          managed_client_id: string | null;
          subject_key: string;
          detail: string | null;
          action: "skipped" | "swapped" | null;
          exercise_name: string | null;
          weight: number | null;
          item_count: number | null;
          sessions_left: number | null;
          happened_at: string | null;
        };
        Relationships: [];
      };
      // --- V17: 0019_reminder_scheduling.sql ---
      // Read only by the send-trainer-digest edge function (service role), not
      // by the app — typed here so the function's .returns<> stays honest.
      trainer_daily_digest: {
        Row: {
          trainer_id: string;
          scheduled_workout_id: string;
          client_id: string | null;
          managed_client_id: string | null;
          template_id: string | null;
          scheduled_date: string;
          scheduled_time: string | null;
          status: string;
        };
        Relationships: [];
      };
      // R9 (0040): per-trainer daily AI call counter; service role only.
      ai_usage: {
        Row: {
          trainer_id: string;
          day: string;
          calls: number;
        };
        Insert: {
          trainer_id: string;
          day: string;
          calls?: number;
        };
        Update: {
          trainer_id?: string;
          day?: string;
          calls?: number;
        };
        Relationships: [];
      };
      // R8 (0042): "דיווח על התפריט". App roles may only insert plan_id,
      // plan_text and reason (reporter_id defaults to the caller); nobody in
      // the app can read reports back.
      ai_reports: {
        Row: {
          id: string;
          reporter_id: string;
          plan_id: string | null;
          plan_text: string;
          reason: "wrong" | "unsafe" | "other";
          created_at: string;
        };
        Insert: {
          id?: string;
          reporter_id?: string;
          plan_id?: string | null;
          plan_text: string;
          reason: "wrong" | "unsafe" | "other";
          created_at?: string;
        };
        Update: {
          id?: string;
          reporter_id?: string;
          plan_id?: string | null;
          plan_text?: string;
          reason?: "wrong" | "unsafe" | "other";
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Functions: {
      // 0045: the trainer reopens a completed session whose log holds no sets or
      // skips/swaps (an empty log is removed). Raises workout_has_sets / workout_not_found.
      reopen_workout: {
        Args: { p_scheduled_workout_id: string };
        Returns: undefined;
      };
      // R9 (0040): counts one AI call for the trainer today; false = cap reached. Service role only.
      consume_ai_call: {
        Args: { p_trainer: string; p_cap: number };
        Returns: boolean;
      };
      // V4: add a client to the caller-trainer's roster by email.
      // V18b (0020): revoked from every app role — kept only for history.
      add_client_by_email: {
        Args: { p_email: string };
        Returns: undefined;
      };
      // V18b: the calling trainer gets a fresh single-use invite code.
      create_invite: {
        Args: { p_label?: string | null; p_price_per_session?: number | null; p_package_sessions?: number | null };
        Returns: Database["public"]["Tables"]["client_invites"]["Row"];
      };
      // V18b: links the calling client to the code's trainer; returns the trainer id.
      accept_invite: {
        Args: { p_code: string };
        Returns: string;
      };
      // F3 (0037): saves a workout in one transaction; a second save of the
      // same workout returns the first log's id and writes nothing.
      complete_workout: {
        Args: {
          p_scheduled_workout_id: string;
          p_duration_seconds: number | null;
          p_effort_rating: number | null;
          p_client_note: string | null;
          p_sets: Json;
          p_adjustments: Json;
        };
        Returns: string;
      };
      // 0046: replaces a finished workout log's sets, effort and note (the
      // caller's own RLS); p_pr_updates = [{ id, is_pr }] for other sets whose
      // PR flag the edit changed. Raises workout_not_found.
      edit_workout_log: {
        Args: {
          p_log_id: string;
          p_effort_rating: number | null;
          p_client_note: string | null;
          p_sets: Json;
          p_pr_updates: Json;
        };
        Returns: string;
      };
      // 0051: copies the standard library (all, or these slugs) into the calling
      // trainer's exercises, skipping ones they already have. Returns how many.
      add_catalog_exercises: {
        Args: { p_slugs?: string[] | null };
        Returns: number;
      };
      // U5 (0048): archive (or restore) one of the calling trainer's clients;
      // archiving also deletes their upcoming sessions. Returns how many.
      set_client_archived: {
        Args: { p_kind: string; p_ref_id: string; p_archived: boolean };
        Returns: number;
      };
      // 0047: saves the calling client's own workout (no scheduled session)
      // under the id the app made at its start; a retry writes nothing.
      log_own_workout: {
        Args: {
          p_log_id: string;
          p_duration_seconds: number | null;
          p_effort_rating: number | null;
          p_client_note: string | null;
          p_sets: Json;
          p_adjustments: Json;
        };
        Returns: string;
      };
      // B1 (0026): the calling client's active trainer — zero rows for a
      // trainer or an unlinked client. phone is local 05X… (or null).
      my_trainer: {
        Args: Record<PropertyKey, never>;
        Returns: {
          id: string;
          display_name: string;
          business_name: string | null;
          phone: string | null;
          linked_since: string;
        }[];
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
