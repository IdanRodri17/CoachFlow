// lib/insights/muscleMap.ts — I4: the numbers behind the client card's muscle
// map (components/MuscleMap.tsx, docs/AI_INSIGHTS.md §7).
//
// Working sets (reps > 0, as the insight rules count them) per muscle_key
// over the last 14 local days, and the last day each muscle was trained.
// Same window and same counting as the nightly muscle_gap rule
// (supabase/functions/_shared/insights/rules.ts), so the map and the feed
// never disagree about "no chest for two weeks". Pure, so it is tested.

import { addDays, daysBetween } from "../dates";

export const MAP_WINDOW_DAYS = 14;
/** Fewer working sets than this in 14 days reads as "low" (gold); this many
 * or more reads as "ok" (volt). About 3 sets a week — a client training
 * twice a week covers it with one exercise. To be tuned with Idan. */
export const MAP_OK_SETS = 6;

/** The muscles the figure draws ("other" has no place on a body). */
export const MAP_MUSCLES = ["chest", "shoulders", "arms", "core", "back", "glutes", "legs"] as const;
export type MapMuscle = (typeof MAP_MUSCLES)[number];
export type MapLevel = "none" | "low" | "ok";

export type MapSet = { date: string; muscleKey: string | null; reps: number | null };
export type MuscleStat = { sets: number; lastDate: string | null; level: MapLevel };

export function levelOf(sets: number): MapLevel {
  if (sets <= 0) return "none";
  return sets < MAP_OK_SETS ? "low" : "ok";
}

/** The first day of the window: today and the 13 days before it. */
export function mapWindowStart(today: string): string {
  return addDays(today, -(MAP_WINDOW_DAYS - 1));
}

export function muscleStats(sets: MapSet[], today: string): Record<MapMuscle, MuscleStat> {
  const out = Object.fromEntries(MAP_MUSCLES.map((m) => [m, { sets: 0, lastDate: null, level: "none" }])) as Record<
    MapMuscle,
    MuscleStat
  >;
  for (const s of sets) {
    const ago = daysBetween(today, s.date);
    if (ago < 0 || ago >= MAP_WINDOW_DAYS) continue;
    if (s.reps == null || s.reps <= 0) continue;
    if (!s.muscleKey || !(MAP_MUSCLES as readonly string[]).includes(s.muscleKey)) continue;
    const stat = out[s.muscleKey as MapMuscle];
    stat.sets += 1;
    if (stat.lastDate == null || s.date > stat.lastDate) stat.lastDate = s.date;
  }
  for (const m of MAP_MUSCLES) out[m].level = levelOf(out[m].sets);
  return out;
}
