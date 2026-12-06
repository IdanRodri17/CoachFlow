-- 0052_client_facts.sql — "חשוב לזכור": short standing facts a trainer keeps
-- about each client (2026-12-05, Idan: a trainer with ten clients forgets
-- which one has an injury, which one loves legs, which workouts they like).
--
-- One row per line: kind 'limit' (an injury or limitation, shown first),
-- 'like' (what the client enjoys) or 'note' (anything else), and a short body.
-- Unlike client_notes (0008b: app clients only, a dated log), this covers BOTH
-- client kinds with the XOR pattern used since 0010 (packages_one_client):
-- exactly one of client_id / managed_client_id.
--
-- Trainer-only, like client_notes: there is no client policy at all, so a
-- client can never read what their trainer wrote about them. A trainer reads
-- and deletes only their own rows, and may write only about their own clients:
-- an app client linked in trainer_clients, or a managed client they own.
--
-- Re-runnable.

create table if not exists public.client_facts (
  id uuid primary key default gen_random_uuid(),
  trainer_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id uuid references public.profiles (id) on delete cascade,
  managed_client_id uuid references public.managed_clients (id) on delete cascade,
  kind text not null default 'note' check (kind in ('limit', 'like', 'note')),
  body text not null check (char_length(btrim(body)) between 1 and 120),
  created_at timestamptz not null default now(),
  constraint client_facts_one_client check ((client_id is not null) <> (managed_client_id is not null))
);

create index if not exists client_facts_trainer_idx on public.client_facts (trainer_id);
create index if not exists client_facts_client_idx
  on public.client_facts (client_id) where client_id is not null;
create index if not exists client_facts_managed_client_idx
  on public.client_facts (managed_client_id) where managed_client_id is not null;

alter table public.client_facts enable row level security;

-- Supabase grants every new public table to anon and authenticated; only the
-- signed-in app needs it, and RLS decides which rows.
revoke all on public.client_facts from anon, authenticated;
grant select, insert, update, delete on public.client_facts to authenticated;

drop policy if exists client_facts_trainer_all on public.client_facts;
create policy client_facts_trainer_all on public.client_facts
  for all to authenticated
  using (trainer_id = (select auth.uid()))
  with check (
    trainer_id = (select auth.uid())
    and (
      exists (
        select 1 from public.trainer_clients tc
        where tc.trainer_id = (select auth.uid()) and tc.client_id = client_facts.client_id
      )
      or exists (
        select 1 from public.managed_clients mc
        where mc.trainer_id = (select auth.uid()) and mc.id = client_facts.managed_client_id
      )
    )
  );
