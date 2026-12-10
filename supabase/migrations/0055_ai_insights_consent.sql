-- 0055_ai_insights_consent.sql — AI Insights step I5 (docs/AI_INSIGHTS.md §7):
-- the trainer's opt-in for LLM phrasing of insights.
--
-- profiles.ai_insights_consent_at: null = no consent (the default, and the
-- state of every existing trainer). The trainer sets it to now() from the
-- "תובנות AI" switch in Settings (app/(tabs)/profile.tsx), after a sheet that
-- says what is sent to Anthropic, and clears it by turning the switch off.
-- Both go through profiles_update_own (0001) — no policy change.
--
-- Unlike accepted_terms_at, this stamp MAY be cleared: it is a live on/off
-- switch, not an audit record, so 0013's guard trigger does not cover it.
--
-- compute-insights reads it with the service role and calls the model only
-- for trainers whose stamp is set; everyone else keeps the locale templates.
--
-- Re-runnable.

alter table public.profiles
  add column if not exists ai_insights_consent_at timestamptz;

comment on column public.profiles.ai_insights_consent_at is
  'AI Insights: when the trainer opted in to LLM phrasing (null = off). Cleared when they opt out.';
