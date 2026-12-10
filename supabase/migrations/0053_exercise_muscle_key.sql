-- 0053_exercise_muscle_key.sql — AI Insights step I0 (docs/AI_INSIGHTS.md §5):
-- a muscle-group KEY on the trainer's exercises, so sets can be counted per
-- muscle.
--
-- WHY: exercises.muscle_group holds the chip LABEL in the trainer's language
-- ("חזה" / "Chest"), as ExerciseForm writes it. Only exercise_catalog has a key.
-- muscle_key is the same 8 chip keys (MUSCLE_KEYS in components/ExerciseForm.tsx).
--
-- HOW:
--   * New nullable column with a check on the 8 keys. Older builds don't know
--     it and keep working; ExerciseForm writes it from now on, next to the label.
--   * Backfill (Idan, 2026-12-10: label first, so what's counted is what the
--     trainer sees on the chip; the spec had the catalog first):
--       1. the label is matched back to a key in either language
--          (exercise_catalog_label(), trimmed, case-insensitive);
--       2. otherwise a catalog copy takes its catalog row's key (catalog_slug),
--          e.g. a catalog exercise whose label the trainer cleared;
--       3. otherwise it stays null (free text that isn't a chip label).
--   * copy_catalog_to_trainer() (0051) now writes the key too, so new trainers'
--     library and "ספרייה כללית" copies get it.
--
-- Re-runnable.

alter table public.exercises
  add column if not exists muscle_key text;

alter table public.exercises drop constraint if exists exercises_muscle_key_check;
alter table public.exercises add constraint exercises_muscle_key_check
  check (muscle_key in ('legs', 'glutes', 'back', 'chest', 'shoulders', 'arms', 'core', 'other'));

-- 1. The stored label, in Hebrew or English.
update public.exercises e
set muscle_key = k.key
from unnest(array['legs', 'glutes', 'back', 'chest', 'shoulders', 'arms', 'core', 'other']) as k(key)
where e.muscle_key is null
  and e.muscle_group is not null
  and lower(btrim(e.muscle_group)) in (
    lower(public.exercise_catalog_label(k.key, 'he')),
    lower(public.exercise_catalog_label(k.key, 'en'))
  );

-- 2. Catalog copies the label didn't settle: the catalog's key.
update public.exercises e
set muscle_key = c.muscle_group
from public.exercise_catalog c
where e.catalog_slug = c.slug
  and e.muscle_key is null;

-- 3. No match: stays null.

-- Catalog copies get the key from now on. Same function as 0051, plus muscle_key.
create or replace function public.copy_catalog_to_trainer(p_trainer uuid, p_lang text, p_slugs text[])
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_n integer;
begin
  insert into public.exercises (trainer_id, catalog_slug, name, description, muscle_group, muscle_key, video_url, default_sets, default_reps)
  select
    p_trainer,
    c.slug,
    case when p_lang = 'en' then c.name_en else c.name_he end,
    case when p_lang = 'en' then c.cues_en else c.cues_he end,
    public.exercise_catalog_label(c.muscle_group, p_lang),
    c.muscle_group,
    c.video_url,
    c.default_sets,
    c.default_reps
  from public.exercise_catalog c
  where p_slugs is null or c.slug = any (p_slugs)
  order by c.position
  on conflict (trainer_id, catalog_slug) where catalog_slug is not null do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- create or replace keeps 0051's grants; restated so this file stands alone.
revoke all on function public.copy_catalog_to_trainer(uuid, text, text[]) from public, anon;
grant execute on function public.copy_catalog_to_trainer(uuid, text, text[]) to authenticated;
