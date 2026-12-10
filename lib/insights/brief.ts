// lib/insights/brief.ts — the pre-workout brief (docs/AI_INSIGHTS.md §7):
// one short line for the trainer before a client's next session, from the
// muscles of the last session and the client's open insights. Example:
//   "בפעם הקודמת: רגליים, גב · לחיצת חזה: בלי התקדמות (70×8)"
//
// Deterministic: templates filled from numbers the app already has, no LLM.
// Kept short on purpose (Idan, 2026-12-10: too much and it gets ignored):
// the last session's top 2 muscles and at most 2 insights, strongest first.
// drop_off is left out: the client is about to train. Nothing useful → null.
// Pure, so it is tested (brief.test.ts).

import { insightText, type FeedInsight } from "./feed";

/** Same as lib/i18n.ts ltr() (that file pulls in native modules). */
const ltr = (s: string) => `\u2066${s}\u2069`;

type T = (key: string, opts?: Record<string, unknown>) => string;

const BODY_MUSCLES = ["legs", "glutes", "back", "chest", "shoulders", "arms", "core"];
const KIND_ORDER = ["muscle_gap", "stall", "overload_ready"];
export const BRIEF_MAX_MUSCLES = 2;
export const BRIEF_MAX_INSIGHTS = 2;

/** The muscles of one session, most working sets (reps > 0) first. */
export function sessionMuscles(
  sets: { exercise_id: string; reps: number | null }[],
  muscleOf: ReadonlyMap<string, string | null>,
): string[] {
  const count = new Map<string, number>();
  for (const s of sets) {
    const m = muscleOf.get(s.exercise_id);
    if (!m || !BODY_MUSCLES.includes(m) || s.reps == null || s.reps <= 0) continue;
    count.set(m, (count.get(m) ?? 0) + 1);
  }
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1] || BODY_MUSCLES.indexOf(a[0]) - BODY_MUSCLES.indexOf(b[0]))
    .map(([m]) => m);
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** "70×8" from a stall's last session, isolated so RTL doesn't flip it. */
function lastSet(facts: unknown): string | null {
  const sets = facts && typeof facts === "object" ? (facts as { last_sets?: unknown }).last_sets : null;
  if (!Array.isArray(sets) || sets.length === 0) return null;
  const s = sets[sets.length - 1] as Record<string, unknown>;
  const w = num(s.weight);
  const r = num(s.reps);
  return w != null && r != null ? ltr(`${Math.round(w * 10) / 10}×${r}`) : null;
}

function insightPart(t: T, ins: FeedInsight): string {
  if (ins.kind === "stall") {
    const set = lastSet(ins.facts);
    const exercise = ins.exercise_name ?? "—";
    return set ? t("insights.brief.stallAt", { exercise, set }) : t("insights.brief.stall", { exercise });
  }
  // Template wording, never the LLM message: the brief stays factual.
  return insightText(t, { ...ins, message: null }).line;
}

export function briefLine(t: T, input: { lastMuscles: string[]; insights: FeedInsight[] }): string | null {
  const parts: string[] = [];
  const muscles = input.lastMuscles.filter((m) => BODY_MUSCLES.includes(m)).slice(0, BRIEF_MAX_MUSCLES);
  if (muscles.length > 0) {
    parts.push(t("insights.brief.last", { muscles: muscles.map((m) => t(`exercises.muscles.${m}`)).join(", ") }));
  }
  const picked = input.insights
    .filter((i) => KIND_ORDER.includes(i.kind))
    .sort((a, b) => b.severity - a.severity || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.id.localeCompare(b.id))
    .slice(0, BRIEF_MAX_INSIGHTS);
  for (const ins of picked) parts.push(insightPart(t, ins));
  return parts.length > 0 ? parts.join(" · ") : null;
}
