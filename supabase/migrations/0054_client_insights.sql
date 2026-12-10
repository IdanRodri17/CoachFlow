-- 0054_client_insights.sql — AI Insights step I2 (docs/AI_INSIGHTS.md §5, §2.3):
-- the table the nightly job writes and the app only reads, plus its schedule.
--
-- client_insights: one row per insight about one subject (an app client or a
-- managed client, the XOR pattern from client_facts / packages). `facts` holds
-- the numbers as computed by supabase/functions/_shared/insights/rules.ts; the
-- UI shows them as the "why". `message` / `model` stay null until I5 (LLM
-- phrasing); until then the UI uses the locale template.
--
-- Trainer-only, like client_facts (0052): no client policy at all, so a client
-- never sees what the AI says about them. The trainer reads their own rows and
-- may change only status / decided_at (column-level grant), to accept or
-- dismiss. Only the job inserts, with the service role.
--
-- Idempotent job: the unique index below makes a second run on the same local
-- day insert nothing new.
--
-- Schedule: compute-insights nightly at 01:00 UTC (03:00 Israel in winter,
-- 04:00 in summer), through invoke_compute_insights(), the same Vault-secret
-- pattern as 0022. The job is created PAUSED, like 0022's: deploy the
-- function first, run it once by hand, then turn it on:
--   select public.invoke_compute_insights();
--   select cron.alter_job((select jobid from cron.job where jobname = 'compute-insights-nightly'), active := true);
--
-- Re-runnable.

create table if not exists public.client_insights (
  id uuid primary key default gen_random_uuid(),
  trainer_id uuid not null references public.profiles (id) on delete cascade,
  client_id uuid references public.profiles (id) on delete cascade,
  managed_client_id uuid references public.managed_clients (id) on delete cascade,
  kind text not null check (kind in ('muscle_gap', 'stall', 'overload_ready', 'drop_off')),
  subject_ref text,
  severity smallint not null default 1,
  facts jsonb not null,
  message text,
  suggested_exercise_id uuid references public.exercises (id) on delete set null,
  model text,
  computed_for date not null,
  status text not null default 'open' check (status in ('open', 'accepted', 'dismissed', 'expired')),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  constraint client_insights_one_client check ((client_id is not null) <> (managed_client_id is not null))
);

create unique index if not exists client_insights_once_per_day_uidx
  on public.client_insights (
    trainer_id,
    coalesce(client_id::text, 'm:' || managed_client_id::text),
    kind,
    coalesce(subject_ref, ''),
    computed_for
  );
create index if not exists client_insights_trainer_open_idx
  on public.client_insights (trainer_id) where status = 'open';
create index if not exists client_insights_client_idx
  on public.client_insights (client_id) where client_id is not null;
create index if not exists client_insights_managed_client_idx
  on public.client_insights (managed_client_id) where managed_client_id is not null;
create index if not exists client_insights_suggested_exercise_idx
  on public.client_insights (suggested_exercise_id) where suggested_exercise_id is not null;

alter table public.client_insights enable row level security;

revoke all on public.client_insights from anon, authenticated;
grant select on public.client_insights to authenticated;
grant update (status, decided_at) on public.client_insights to authenticated;

drop policy if exists client_insights_trainer_read on public.client_insights;
create policy client_insights_trainer_read on public.client_insights
  for select to authenticated
  using (trainer_id = (select auth.uid()));

-- The trainer decides on an open insight: accepted or dismissed, nothing else.
drop policy if exists client_insights_trainer_decide on public.client_insights;
create policy client_insights_trainer_decide on public.client_insights
  for update to authenticated
  using (trainer_id = (select auth.uid()) and status = 'open')
  with check (trainer_id = (select auth.uid()) and status in ('accepted', 'dismissed'));

-- ---------------------------------------------------------------------------
-- Nightly schedule (paused until Idan turns it on)
-- ---------------------------------------------------------------------------

create or replace function public.invoke_compute_insights()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
  v_request_id bigint;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'cron_secret';
  if v_url is null or v_secret is null then
    raise exception 'Vault secrets project_url / cron_secret are missing — see the header of 0022_reminder_cron.sql';
  end if;

  select net.http_post(
    url := v_url || '/functions/v1/compute-insights',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  ) into v_request_id;
  return v_request_id;
end;
$$;

revoke all on function public.invoke_compute_insights() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'compute-insights-nightly';
select cron.schedule('compute-insights-nightly', '0 1 * * *', 'select public.invoke_compute_insights()');
select cron.alter_job(
  (select jobid from cron.job where jobname = 'compute-insights-nightly'),
  active := false
);
