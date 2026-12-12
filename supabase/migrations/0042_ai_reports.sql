-- 0042_ai_reports.sql — R8: "דיווח על התפריט" on an AI meal plan.
--
-- Apple 5.1.2(i) and Google Play's AI-generated content policy want a way to
-- flag AI output from inside the app. A trainer (on a fresh suggestion or a
-- saved plan) or an app client (on the plan they were sent) picks a reason
-- (components/nutrition/AiPlanNote.tsx) and the row lands here. Nobody in the
-- app can read reports back; they're reviewed in the Supabase dashboard.
--
-- plan_text is the AI text as the reporter saw it, so a report stands on its
-- own: a fresh suggestion has no plan row yet, and a plan row goes when its
-- client or trainer is deleted (plan_id is then set null). A plan never holds
-- the client's name (nutrition-suggest is never sent it).
--
-- One report per person per saved plan: a second press hits the unique index
-- and the app counts it as sent.
--
-- The app roles may insert only plan_id, plan_text and reason; reporter_id is
-- always the caller (default + policy), and plan_id must be a plan the caller
-- can already read (the policy's subquery runs under their own RLS).
--
-- Numbered 0042 on purpose: docs/release/STATUS.md reserved it for R8.
-- Re-runnable.

create table if not exists public.ai_reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  plan_id     uuid references public.nutrition_plans (id) on delete set null,
  plan_text   text not null check (char_length(plan_text) between 1 and 20000),
  reason      text not null check (reason in ('wrong', 'unsafe', 'other')),
  created_at  timestamptz not null default now()
);

create unique index if not exists ai_reports_one_per_plan
  on public.ai_reports (reporter_id, plan_id) where plan_id is not null;

alter table public.ai_reports enable row level security;
revoke all on public.ai_reports from anon, authenticated;
grant insert (plan_id, plan_text, reason) on public.ai_reports to authenticated;

drop policy if exists "ai_reports_insert_own" on public.ai_reports;
create policy "ai_reports_insert_own" on public.ai_reports
  for insert to authenticated
  with check (
    reporter_id = (select auth.uid())
    and (plan_id is null or exists (select 1 from public.nutrition_plans p where p.id = plan_id))
  );
