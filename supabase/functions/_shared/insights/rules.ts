// supabase/functions/_shared/insights/rules.ts — AI Insights step I1
// (docs/AI_INSIGHTS.md §4, §9): the deterministic rules that turn one
// subject's training history into insight candidates. Facts are computed
// here, never by the LLM (§2.1).
//
// WHERE: under supabase/functions/_shared so the nightly edge function (I2,
// compute-insights) imports it as `../_shared/insights/rules.ts`, the layout
// Supabase documents for shared code. §9 preferred lib/insights/; whether
// `supabase functions deploy` bundles a path outside supabase/functions
// couldn't be checked without deploying, so this takes the spec's fallback.
// The tests and fixtures stay in lib/insights/ (vitest's include), and tsc
// checks this file through their imports.
//
// PURE on purpose: no React Native, no Deno, no imports at all, so Node
// (vitest), Metro and Deno all load it as is. Date math is the same date-only
// arithmetic as lib/dates.ts (daysBetween); the caller passes days that are
// already LOCAL "YYYY-MM-DD" strings (lib/dates.ts toDateString,
// Asia/Jerusalem by default). rules.test.ts checks the two agree.
//
// Flow: computeInsights(history) lists every candidate; selectInsights() then
// applies §4's limits (one per kind, at most 3, the dismiss cooldown).
// insightsFor() does both.

// ---------------------------------------------------------------------------
// Thresholds (§4). Tune them here only.
// ---------------------------------------------------------------------------

/** muscle_gap: look-back window, in local days including today. */
export const MUSCLE_GAP_WINDOW_DAYS = 14;
/** muscle_gap: the subject must have trained at least this often in the window. */
export const MUSCLE_GAP_MIN_WORKOUTS = 3;
/** muscle_gap: the muscles a gap is raised for (arms and other never are). */
export const MUSCLE_GAP_MUSCLES = ["legs", "back", "chest", "shoulders", "glutes", "core"] as const;
/** muscle_gap, push:pull variant: look-back window. */
export const PUSH_PULL_WINDOW_DAYS = 28;
/** push:pull: (chest + shoulders) ÷ back at or above this is an imbalance. */
export const PUSH_PULL_MAX_RATIO = 2;
/** push:pull: needs at least this many chest + shoulders + back sets to judge. */
export const PUSH_PULL_MIN_SETS = 12;

/** stall: look-back window. */
export const STALL_WINDOW_DAYS = 35;
/** stall: the exercise must appear in at least this many sessions in the window. */
export const STALL_MIN_SESSIONS = 3;
/** stall: how many latest sessions are compared with everything before them. */
export const STALL_RECENT_SESSIONS = 3;
/** stall: the recent best e1RM must beat the earlier best by more than this. */
export const STALL_MIN_GAIN = 0.01;

/** overload_ready: how many latest sessions must hit the target at one weight. */
export const OVERLOAD_SESSIONS = 2;
/** overload_ready: the latest of those sessions must be this recent. */
export const OVERLOAD_MAX_AGE_DAYS = 14;
/** overload_ready: the suggested step, in kg. */
export const OVERLOAD_STEP_KG = 2.5;
/** overload_ready: the smaller step for these muscles. */
export const OVERLOAD_SMALL_STEP_KG = 1;
export const OVERLOAD_SMALL_STEP_MUSCLES: readonly MuscleKey[] = ["arms", "shoulders"];

/** Per subject per night (§4). */
export const MAX_INSIGHTS_PER_SUBJECT = 3;
/** A dismissed insight isn't raised again for the same fact for this long. */
export const DISMISS_COOLDOWN_DAYS = 21;
/** An accepted insight (the trainer acted on it) isn't raised again for this
 * long: the action needs time to show, and the same card the next morning
 * reads as if the tap did nothing. */
export const ACCEPT_COOLDOWN_DAYS = 7;

/** Higher first. Ties keep KIND_ORDER. */
export const SEVERITY: Record<InsightKind, number> = {
  drop_off: 3,
  muscle_gap: 2,
  stall: 2,
  overload_ready: 1,
};
export const KIND_ORDER: readonly InsightKind[] = ["drop_off", "muscle_gap", "stall", "overload_ready"];

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** exercises.muscle_key (0053); the same 8 keys as MUSCLE_KEYS in ExerciseForm. */
export type MuscleKey = "legs" | "glutes" | "back" | "chest" | "shoulders" | "arms" | "core" | "other";

export type InsightKind = "muscle_gap" | "stall" | "overload_ready" | "drop_off";

/** One set_logs row, with what the caller joined onto it. */
export type SetEntry = {
  exerciseId: string;
  /** exercises.muscle_key; null when unknown. */
  muscleKey: MuscleKey | null;
  reps: number | null;
  weight: number | null;
  /** template_exercises.target_reps for this exercise in this workout; null for own workouts. */
  targetReps?: number | null;
};

/** One completed workout_logs row. */
export type WorkoutEntry = {
  id: string;
  /** The subject's LOCAL day of the workout, "YYYY-MM-DD". */
  date: string;
  sets: SetEntry[];
};

/** The subject's client_risk row, if any (0016 → 0050). */
export type RiskEntry = {
  reason: "missed_streak" | "gone_quiet";
  daysSinceLast: number | null;
  sessionsLeft: number | null;
};

export type SubjectHistory = {
  /** The subject's local today, "YYYY-MM-DD". */
  today: string;
  /** Archived clients (0048) get nothing. */
  archived?: boolean;
  /** Completed workouts, any order. Older history helps stall find a baseline. */
  workouts: WorkoutEntry[];
  risk?: RiskEntry | null;
};

export type InsightCandidate = {
  kind: InsightKind;
  /** muscle_key, "push_pull" or exercise id: what the insight is about (dedupe key). */
  subjectRef: string | null;
  severity: number;
  /** The numbers behind it. Every number shown or phrased must come from here. */
  facts: Record<string, unknown>;
};

/** A past decision on an insight, from client_insights (I2). */
export type DismissedInsight = {
  kind: InsightKind;
  subjectRef: string | null;
  /** Local day it was decided, "YYYY-MM-DD". */
  decidedOn: string;
  /** How it was decided. Missing = dismissed. */
  status?: "dismissed" | "accepted";
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Same as lib/dates.ts daysBetween: a − b in whole days. */
export function daysBetween(aISO: string, bISO: string): number {
  const a = Date.parse(`${aISO}T00:00:00Z`);
  const b = Date.parse(`${bISO}T00:00:00Z`);
  return Math.round((a - b) / 86_400_000);
}

/** The window is today and the `days − 1` days before it. */
function inWindow(today: string, date: string, days: number): boolean {
  const ago = daysBetween(today, date);
  return ago >= 0 && ago < days;
}

/** A working set has reps > 0 (§4). */
function isWorking(s: SetEntry): boolean {
  return s.reps != null && s.reps > 0;
}

/** A working set with a load, which is all e1RM and overload can use. */
function isLoaded(s: SetEntry): s is SetEntry & { reps: number; weight: number } {
  return isWorking(s) && s.weight != null && s.weight > 0;
}

/** Epley: w × (1 + reps/30). */
export function e1rm(weight: number, reps: number): number {
  return weight * (1 + reps / 30);
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function byDate(a: WorkoutEntry, b: WorkoutEntry): number {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Working sets per muscle_key over the window. */
function setsPerMuscle(h: SubjectHistory, days: number): Record<MuscleKey, number> {
  const out: Record<MuscleKey, number> = {
    legs: 0, glutes: 0, back: 0, chest: 0, shoulders: 0, arms: 0, core: 0, other: 0,
  };
  for (const w of h.workouts) {
    if (!inWindow(h.today, w.date, days)) continue;
    for (const s of w.sets) if (s.muscleKey && isWorking(s)) out[s.muscleKey] += 1;
  }
  return out;
}

/** One exercise's sessions, oldest first: each workout that has a loaded set of it. */
type Session = { date: string; sets: (SetEntry & { reps: number; weight: number })[]; targetReps: number | null };

function sessionsByExercise(h: SubjectHistory): Map<string, { muscleKey: MuscleKey | null; sessions: Session[] }> {
  const map = new Map<string, { muscleKey: MuscleKey | null; sessions: Session[] }>();
  for (const w of [...h.workouts].sort(byDate)) {
    if (daysBetween(h.today, w.date) < 0) continue; // ignore anything dated after today
    const per = new Map<string, Session>();
    for (const s of w.sets) {
      if (!isLoaded(s)) continue;
      let sess = per.get(s.exerciseId);
      if (!sess) {
        sess = { date: w.date, sets: [], targetReps: null };
        per.set(s.exerciseId, sess);
      }
      sess.sets.push(s);
      if (s.targetReps != null && s.targetReps > 0) sess.targetReps = s.targetReps;
    }
    for (const [id, sess] of per) {
      const entry = map.get(id) ?? { muscleKey: sess.sets[0].muscleKey, sessions: [] };
      entry.sessions.push(sess);
      map.set(id, entry);
    }
  }
  return map;
}

/** The best e1RM of a session, and the set that gave it. */
function bestOf(sess: Session): { weight: number; reps: number; e1rm: number } {
  let best = { weight: 0, reps: 0, e1rm: 0 };
  for (const s of sess.sets) {
    const v = e1rm(s.weight, s.reps);
    if (v > best.e1rm) best = { weight: s.weight, reps: s.reps, e1rm: v };
  }
  return best;
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

export function muscleGapCandidates(h: SubjectHistory): InsightCandidate[] {
  const out: InsightCandidate[] = [];
  const sets14 = setsPerMuscle(h, MUSCLE_GAP_WINDOW_DAYS);
  const sets28 = setsPerMuscle(h, PUSH_PULL_WINDOW_DAYS);
  const workouts14 = h.workouts.filter((w) => inWindow(h.today, w.date, MUSCLE_GAP_WINDOW_DAYS)).length;

  if (workouts14 >= MUSCLE_GAP_MIN_WORKOUTS) {
    // The most neglected first: fewest sets over 28 days, then the list order.
    const missing = MUSCLE_GAP_MUSCLES.filter((m) => sets14[m] === 0).sort(
      (a, b) => sets28[a] - sets28[b] || MUSCLE_GAP_MUSCLES.indexOf(a) - MUSCLE_GAP_MUSCLES.indexOf(b),
    );
    for (const muscle of missing) {
      out.push({
        kind: "muscle_gap",
        subjectRef: muscle,
        severity: SEVERITY.muscle_gap,
        facts: {
          variant: "zero_sets",
          muscle,
          sets_14d: sets14[muscle],
          sets_28d: sets28[muscle],
          workouts_14d: workouts14,
        },
      });
    }
  }

  const push = sets28.chest + sets28.shoulders;
  const pull = sets28.back;
  if (push + pull >= PUSH_PULL_MIN_SETS && (pull === 0 || push / pull >= PUSH_PULL_MAX_RATIO)) {
    out.push({
      kind: "muscle_gap",
      subjectRef: "push_pull",
      severity: SEVERITY.muscle_gap,
      facts: {
        variant: "push_pull",
        muscle: "back",
        push_sets_28d: push,
        pull_sets_28d: pull,
        ratio: pull === 0 ? null : round1(push / pull),
      },
    });
  }
  return out;
}

export function overloadCandidates(h: SubjectHistory): InsightCandidate[] {
  const out: InsightCandidate[] = [];
  for (const [exerciseId, { muscleKey, sessions }] of sessionsByExercise(h)) {
    if (sessions.length < OVERLOAD_SESSIONS) continue;
    const last = sessions.slice(-OVERLOAD_SESSIONS);
    if (daysBetween(h.today, last[last.length - 1].date) >= OVERLOAD_MAX_AGE_DAYS) continue;

    // Each session: its top weight, and every set at that weight reached the target.
    const tops = last.map((sess) => {
      if (sess.targetReps == null) return null;
      const top = Math.max(...sess.sets.map((s) => s.weight));
      const atTop = sess.sets.filter((s) => s.weight === top);
      const hit = atTop.every((s) => s.reps >= sess.targetReps!);
      return hit ? { weight: top, target: sess.targetReps, minReps: Math.min(...atTop.map((s) => s.reps)) } : null;
    });
    if (tops.some((t) => t === null)) continue;
    const weight = tops[0]!.weight;
    if (!tops.every((t) => t!.weight === weight)) continue;

    const step = muscleKey && OVERLOAD_SMALL_STEP_MUSCLES.includes(muscleKey) ? OVERLOAD_SMALL_STEP_KG : OVERLOAD_STEP_KG;
    const latest = tops[tops.length - 1]!;
    out.push({
      kind: "overload_ready",
      subjectRef: exerciseId,
      severity: SEVERITY.overload_ready,
      facts: {
        exercise_id: exerciseId,
        muscle: muscleKey,
        weight,
        reps: latest.minReps,
        target_reps: latest.target,
        sessions: OVERLOAD_SESSIONS,
        step_kg: step,
        suggested_weight: round1(weight + step),
      },
    });
  }
  // The heaviest lift first, then the id, so the pick is stable.
  return out.sort(
    (a, b) => (b.facts.weight as number) - (a.facts.weight as number) || String(a.subjectRef).localeCompare(String(b.subjectRef)),
  );
}

export function stallCandidates(h: SubjectHistory, skip: ReadonlySet<string> = new Set()): InsightCandidate[] {
  const out: (InsightCandidate & { inWindow: number })[] = [];
  for (const [exerciseId, { muscleKey, sessions }] of sessionsByExercise(h)) {
    if (skip.has(exerciseId)) continue;
    const windowed = sessions.filter((s) => inWindow(h.today, s.date, STALL_WINDOW_DAYS)).length;
    if (windowed < STALL_MIN_SESSIONS) continue;
    const recent = sessions.slice(-STALL_RECENT_SESSIONS);
    const before = sessions.slice(0, -STALL_RECENT_SESSIONS);
    if (before.length === 0) continue; // no baseline to stall against

    const recentBest = recent.map(bestOf);
    const bestRecent = Math.max(...recentBest.map((b) => b.e1rm));
    const bestBefore = Math.max(...before.map((s) => bestOf(s).e1rm));
    if (bestRecent > bestBefore * (1 + STALL_MIN_GAIN)) continue;

    out.push({
      kind: "stall",
      subjectRef: exerciseId,
      severity: SEVERITY.stall,
      inWindow: windowed,
      facts: {
        exercise_id: exerciseId,
        muscle: muscleKey,
        last_sets: recent.map((s, i) => ({
          date: s.date,
          weight: recentBest[i].weight,
          reps: recentBest[i].reps,
          e1rm: round1(recentBest[i].e1rm),
        })),
        best_e1rm_recent: round1(bestRecent),
        best_e1rm_before: round1(bestBefore),
        sessions_35d: windowed,
      },
    });
  }
  // The most trained exercise first, then the id.
  return out
    .sort((a, b) => b.inWindow - a.inWindow || String(a.subjectRef).localeCompare(String(b.subjectRef)))
    .map(({ inWindow: _n, ...c }) => c);
}

export function dropOffCandidates(h: SubjectHistory): InsightCandidate[] {
  if (!h.risk) return [];
  return [
    {
      kind: "drop_off",
      subjectRef: h.risk.reason,
      severity: SEVERITY.drop_off,
      facts: {
        reason: h.risk.reason,
        days_since_last: h.risk.daysSinceLast,
        sessions_left: h.risk.sessionsLeft,
      },
    },
  ];
}

/** Every candidate for one subject, before the per-night limits. */
export function computeInsights(h: SubjectHistory): InsightCandidate[] {
  if (h.archived) return [];
  const overload = overloadCandidates(h);
  // An exercise that's ready to go up isn't also "stalled": the two would
  // give opposite advice for the same lift.
  const ready = new Set(overload.map((c) => c.subjectRef as string));
  return [...dropOffCandidates(h), ...muscleGapCandidates(h), ...stallCandidates(h, ready), ...overload];
}

/** §4's limits: drop what's in its dismiss cooldown, keep one per kind, at most 3, by severity. */
export function selectInsights(
  candidates: InsightCandidate[],
  opts: { today: string; dismissed?: DismissedInsight[] },
): InsightCandidate[] {
  const cooling = (c: InsightCandidate) =>
    (opts.dismissed ?? []).some(
      (d) =>
        d.kind === c.kind &&
        d.subjectRef === c.subjectRef &&
        daysBetween(opts.today, d.decidedOn) <
          (d.status === "accepted" ? ACCEPT_COOLDOWN_DAYS : DISMISS_COOLDOWN_DAYS),
    );
  const firstPerKind = new Map<InsightKind, InsightCandidate>();
  for (const c of candidates) {
    if (cooling(c) || firstPerKind.has(c.kind)) continue;
    firstPerKind.set(c.kind, c);
  }
  return [...firstPerKind.values()]
    .sort((a, b) => b.severity - a.severity || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
    .slice(0, MAX_INSIGHTS_PER_SUBJECT);
}

/** What the nightly job stores for one subject. */
export function insightsFor(h: SubjectHistory, dismissed: DismissedInsight[] = []): InsightCandidate[] {
  return selectInsights(computeInsights(h), { today: h.today, dismissed });
}
