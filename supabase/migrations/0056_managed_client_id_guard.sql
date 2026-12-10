-- 0056_managed_client_id_guard.sql — an offline client's id is always made by
-- the database (security fix, found in the pre-launch review 2026-12-10).
--
-- managed_clients.id has a default, but the API let the caller choose it, and
-- the only check was trainer_id = auth.uid(). The progress-photos policy
-- progress_photos_trainer_managed_all (0032) treats "<managed_clients.id>/…" as
-- a folder the trainer owns, and delete-account removes those folders with the
-- service role. So a signed-in user who knew an app client's user id (any
-- current or former trainer of theirs does) could insert a managed client with
-- that same id, then read, overwrite or delete that client's own progress
-- photos, and wipe them by deleting their own account.
--
-- Fix: on insert the id is always gen_random_uuid(), whatever the caller sent;
-- on update the id can't change. The app never sends an id (it reads the new
-- one back with .select("id")), so nothing in the app changes.
-- Checked on the live DB before writing this: no managed_clients.id equals a
-- profiles.id (count 0), so no existing row needs cleaning.
--
-- Re-runnable.

create or replace function public.managed_clients_own_id()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.id := gen_random_uuid();
  elsif new.id is distinct from old.id then
    raise exception 'managed_client_id_immutable' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.managed_clients_own_id() from public, anon, authenticated;

drop trigger if exists trg_managed_clients_own_id on public.managed_clients;
create trigger trg_managed_clients_own_id
  before insert or update of id on public.managed_clients
  for each row execute function public.managed_clients_own_id();
