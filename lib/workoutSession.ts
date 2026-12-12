// lib/workoutSession.ts — the workout mode's state machine (D20a; rules in
// docs/design/DESIGN.md §6, ported from docs/design/prototype/workout-logic.js).
//
// Pure on purpose: no React, no React Native, no Supabase. Time is passed in
// (`now`) instead of read, so every rule is a plain unit test
// (lib/workoutSession.test.ts). lib/useWorkoutSession.ts wraps it in a hook.
//
// The DB write is NOT here per set: logging a set only changes this state.
// saveRows() turns the finished session into the same rows the existing
// "complete" mutation already writes (set_logs, exercise_adjustments).
//
// Room for roadmap V17 (DESIGN.md §6.3): nothing here knows who the client is.
// The caller loads `last` and `history` for the workout's subject explicitly.

import { detectPRs, type SetPerf } from "./pr";

/** Below this the weight stepper moves 1 kg (light dumbbells: 1, 2 … 10);
 * from it up, 2.5 kg (plates). See stepWeight(). */
export const LIGHT_WEIGHT_LIMIT = 10;
/** Highest weight / reps the steppers and typing accept. */
export const MAX_WEIGHT = 999;
export const MAX_REPS = 999;
export const REST_STEP_SECONDS = 15;
export const DEFAULT_REST_SECONDS = 60;
/** Stepper start when neither the template nor history says anything. */
export const DEFAULT_REPS = 10;
/** Sets an exercise added during the workout starts with (a free workout
 * picks its exercises as it goes, 2026-11-26). */
export const ADDED_SETS = 3;

/** One set of last time; weight null = bodyweight. */
export type LastSet = { weight: number | null; reps: number | null };

/** The subject's most recent session of an exercise, set by set (2026-11-23:
 * "last time, set by set"). `completedAt` is the workout log's timestamp. */
export type LastSession = { completedAt: string; sets: LastSet[] };

/** One past set as the history query returns it, before grouping. */
export type HistorySet = SetPerf & { setIndex: number; completedAt: string; logId: string };

export type SessionExercise = {
  exerciseId: string;
  name: string;
  /** template_exercises.target_sets (≥ 1). */
  sets: number;
  /** The template's reps: the stepper's start, and the bar every set must
   * reach to earn a step up (earnedStep). null = none (no template). */
  targetReps: number | null;
  /** The template's weight: a starting weight, used only while this subject
   * has no last time of the exercise (Idan, 2026-12-10). */
  targetWeight: number | null;
  restSeconds: number | null;
  /** The subject's most recent set of this exercise (the final set of the
   * last session), or null. */
  last: { weight: number | null; reps: number | null } | null;
  /** The last session of this exercise, set by set; null or absent = none
   * (or not loaded: then `last` stands in for every set). */
  lastSession?: LastSession | null;
  /** Every past set of this exercise for this subject — the PR baseline. */
  history: SetPerf[];
};

export type LoggedSet = { weight: number | null; reps: number; pr: boolean };

export type Adjustment =
  | { type: "skip"; reason: string }
  | {
      type: "swap";
      reason: string;
      exerciseId: string;
      name: string;
      /** The substitute's starting numbers. */
      weight: number | null;
      reps: number;
      /** Sets already logged on the original when it was swapped: they stay
       * the original's (saveRows). Absent (saves from before 2026-12-12) = 0. */
      fromSet?: number;
    };

export type Position = { ex: number; set: number };

export type RestState = {
  /** Absolute end (ms epoch) — right after a background or a lock screen. */
  endsAt: number;
  totalMs: number;
  /** Set while paused: the time that was left. */
  pausedLeftMs: number | null;
};

export type WorkoutState = {
  exercises: SessionExercise[];
  /** How many of `exercises` came from the template; the rest were added
   * during the workout. 0 = a free workout (no template): it starts on the
   * exercise picker and goes back to it when an exercise is done. */
  planned: number;
  /** "pick": choosing the next exercise from the library. */
  screen: "set" | "rest" | "finish" | "pick";
  /** The exercise on screen. */
  ex: number;
  /** The stepper values. null weight = bodyweight. */
  weight: number | null;
  reps: number;
  logs: LoggedSet[][];
  adjustments: (Adjustment | null)[];
  rest: RestState | null;
  /** Where "rest over" lands. */
  next: Position | null;
  /** The set just logged, for "עריכה" (undo) on the rest screen. */
  lastLog: (Position & { weight: number | null; reps: number }) | null;
  /** Auto rest off (D20h): the rest the user may start by hand. */
  restOfferSeconds: number | null;
  startedAt: number;
  /** When the last rest ended on its own — the screen flashes / toasts. */
  restEndedAt: number | null;
  /** When Finish appeared: the workout's clock stops there, and a resumed
   * Finish keeps it (2026-12-12). null = not on Finish, or reached without
   * a time (FinishView then stops the clock at its first render). */
  finishedAt: number | null;
};

export type WorkoutAction =
  | { type: "weight"; delta: number }
  /** The − / + buttons: 1 kg steps under 10 kg, 2.5 kg from there. */
  | { type: "weightStep"; dir: 1 | -1 }
  /** A typed number (tap the value to type). */
  | { type: "setWeight"; value: number }
  | { type: "reps"; delta: number }
  | { type: "setReps"; value: number }
  | { type: "logSet"; now: number; autoRest?: boolean }
  | { type: "undo" }
  | { type: "startRest"; now: number }
  | { type: "restAdjust"; seconds: number; now: number }
  | { type: "restPause"; now: number }
  | { type: "restResume"; now: number }
  /** Rest reached 0 (`natural`) or the user skipped it. */
  | { type: "restDone"; now: number; natural?: boolean }
  | { type: "jump"; ex: number }
  | { type: "skip"; reason: string; now?: number }
  | {
      type: "swap";
      reason: string;
      exerciseId: string;
      name: string;
      weight: number | null;
      reps: number;
    }
  | { type: "finishNow"; now?: number }
  /** Add an exercise from the library and start its first set. */
  | { type: "addExercise"; exercise: SessionExercise }
  | { type: "openPicker" }
  /** Back from the picker to the next open set (nothing open: stays). */
  | { type: "closePicker" };

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

/** The most recent session in one exercise's history, its sets in order. */
export function lastSessionOf(rows: HistorySet[]): LastSession | null {
  let latest: HistorySet | null = null;
  for (const r of rows) if (!latest || r.completedAt > latest.completedAt) latest = r;
  if (!latest) return null;
  const logId = latest.logId;
  const sets = rows
    .filter((r) => r.logId === logId)
    .sort((a, b) => a.setIndex - b.setIndex)
    .map(({ weight, reps }) => ({ weight, reps }));
  return { completedAt: latest.completedAt, sets };
}

/** Last time's set number `index` (0-based): the same set of the last
 * session, or that session's final set when it had fewer. Without a loaded
 * last session, `last` stands in. null = never done. */
export function lastTimeSet(e: SessionExercise, index: number): LastSet | null {
  const sets = e.lastSession?.sets;
  if (sets && sets.length > 0) return sets[Math.min(Math.max(0, index), sets.length - 1)];
  return e.last;
}

/** Has this subject earned a step up on this exercise (Idan, 2026-12-10)?
 * Yes when last time every set reached the template's reps, with at least
 * the planned number of sets. Without the template's reps (an exercise added
 * during a free or extra workout) there's no bar, so no step. */
export function earnedStep(e: SessionExercise): boolean {
  const target = e.targetReps;
  const sets = e.lastSession?.sets;
  if (target == null || !sets || sets.length < e.sets) return false;
  return sets.every((x) => x.reps != null && x.reps >= target);
}

/** One step up from last time's weight: the + button's step (stepWeight:
 * 1 kg under 10 kg, 2.5 kg from 10 kg). Bodyweight and 0 kg stay put. */
function steppedUp(weight: number | null): number | null {
  return weight != null && weight > 0 ? stepWeight(weight, 1) : weight;
}

/** Rule 1, set by set (Idan, 2026-12-10: one template serves many clients, so
 * its weight can't push them all). Weight: last time's same set, one step up
 * when earnedStep(); the template's weight only when this subject has no last
 * time (it's a starting weight); null = bodyweight. Reps: the template's, else
 * last time's same set. */
export function prefillSet(e: SessionExercise, index: number): { weight: number | null; reps: number } {
  const last = lastTimeSet(e, index);
  if (!last) return { weight: e.targetWeight, reps: e.targetReps ?? DEFAULT_REPS };
  return {
    weight: earnedStep(e) ? steppedUp(last.weight) : last.weight,
    reps: e.targetReps ?? last.reps ?? DEFAULT_REPS,
  };
}

/** An exercise's first set (the preview, the overview's "3 × 10" line). */
export function prefill(e: SessionExercise): { weight: number | null; reps: number } {
  return prefillSet(e, 0);
}

export function restSecondsOf(e: SessionExercise): number {
  return e.restSeconds != null && e.restSeconds > 0 ? e.restSeconds : DEFAULT_REST_SECONDS;
}

function isOpen(exercises: SessionExercise[], logs: LoggedSet[][], adj: (Adjustment | null)[], i: number) {
  return adj[i]?.type !== "skip" && logs[i].length < exercises[i].sets;
}

/** Rule 5: the current exercise if it still has sets, else the next open one
 * after it (wrapping), skipping skipped and finished ones. null = all done. */
export function nextOpen(
  exercises: SessionExercise[],
  logs: LoggedSet[][],
  adj: (Adjustment | null)[],
  from: number,
): Position | null {
  for (let k = 0; k < exercises.length; k++) {
    const i = (from + k) % exercises.length;
    if (isOpen(exercises, logs, adj, i)) return { ex: i, set: logs[i].length };
  }
  return null;
}

/** How an exercise starts (the overview's "3 × 10 · 60 ק״ג" line): its swap's
 * numbers, else its first set's pre-fill. */
function startingNumbers(s: WorkoutState, ex: number) {
  const a = s.adjustments[ex];
  if (a?.type === "swap") return { weight: a.weight, reps: a.reps };
  return prefill(s.exercises[ex]);
}

/** The numbers a set starts from. A swapped exercise starts from the swap's
 * numbers and then keeps what was just logged. Otherwise last time's same set
 * (prefillSet) when the exercise has a last session; without one, the same
 * exercise keeps the numbers just logged and another starts from its
 * pre-fill. Exported so the rest screen's "up next" matches exactly. */
export function numbersAt(s: WorkoutState, pos: Position): { weight: number | null; reps: number } {
  const same = pos.ex === s.ex;
  const a = s.adjustments[pos.ex];
  if (a?.type === "swap") return same ? { weight: s.weight, reps: s.reps } : { weight: a.weight, reps: a.reps };
  const e = s.exercises[pos.ex];
  if (same && !e.lastSession?.sets.length) return { weight: s.weight, reps: s.reps };
  return prefillSet(e, pos.set);
}

/** Move to a position, starting from numbersAt(). */
function goTo(s: WorkoutState, pos: Position): WorkoutState {
  const nums = numbersAt(s, pos);
  return {
    ...s,
    screen: "set",
    ex: pos.ex,
    weight: nums.weight,
    reps: nums.reps,
    rest: null,
    next: null,
    lastLog: null,
  };
}

/** Rule 6: is this new set a PR against the history plus this session's
 * earlier sets of the same exercise? A swapped exercise has no loaded
 * history, so it never shows a live trophy (the save still computes is_pr). */
function livePr(s: WorkoutState, ex: number, set: { weight: number | null; reps: number }): boolean {
  if (s.adjustments[ex]?.type === "swap") return false;
  const flags = detectPRs(s.exercises[ex].history, [...s.logs[ex], set]);
  return flags[flags.length - 1] ?? false;
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export function createSession(exercises: SessionExercise[], now: number): WorkoutState {
  const logs = exercises.map(() => [] as LoggedSet[]);
  const adjustments = exercises.map(() => null);
  const first = exercises.length ? prefillSet(exercises[0], 0) : { weight: null, reps: DEFAULT_REPS };
  return {
    exercises,
    planned: exercises.length,
    // A free workout (no template) starts by picking its first exercise.
    screen: exercises.length ? "set" : "pick",
    ex: 0,
    weight: first.weight,
    reps: first.reps,
    logs,
    adjustments,
    rest: null,
    next: null,
    lastLog: null,
    restOfferSeconds: null,
    startedAt: now,
    restEndedAt: null,
    finishedAt: null,
  };
}

export function workoutReducer(s: WorkoutState, a: WorkoutAction): WorkoutState {
  const next = reduce(s, a);
  // The clock stops when Finish appears and starts again if the workout goes
  // back to a set from there (finishedAt).
  if (next.screen !== "finish") return next.finishedAt == null ? next : { ...next, finishedAt: null };
  if (s.screen === "finish") return next;
  return { ...next, finishedAt: "now" in a && typeof a.now === "number" ? a.now : null };
}

function reduce(s: WorkoutState, a: WorkoutAction): WorkoutState {
  switch (a.type) {
    case "weight": {
      if (s.weight == null) return s;
      return { ...s, weight: Math.max(0, round2(s.weight + a.delta)) };
    }
    case "weightStep":
      // A bodyweight set can take a weight (Idan, 2026-12-12): + from
      // bodyweight starts at the first step, − at 0 kg goes back to it.
      if (s.weight == null) return a.dir > 0 ? { ...s, weight: stepWeight(0, 1) } : s;
      if (a.dir < 0 && s.weight <= 0) return { ...s, weight: null };
      return { ...s, weight: stepWeight(s.weight, a.dir) };
    case "setWeight":
      // Typing a weight works on a bodyweight set too (2026-12-12).
      if (!Number.isFinite(a.value)) return s;
      return { ...s, weight: Math.min(MAX_WEIGHT, Math.max(0, round2(a.value))) };
    case "reps":
      return { ...s, reps: Math.min(MAX_REPS, Math.max(1, s.reps + a.delta)) };
    case "setReps":
      if (!Number.isFinite(a.value)) return s;
      return { ...s, reps: Math.min(MAX_REPS, Math.max(1, Math.round(a.value))) };

    case "logSet": {
      if (s.screen !== "set") return s;
      const set = { weight: s.weight, reps: s.reps };
      const pr = livePr(s, s.ex, set);
      const logs = s.logs.map((l, i) => (i === s.ex ? [...l, { ...set, pr }] : l));
      const lastLog = { ex: s.ex, set: s.logs[s.ex].length, ...set };
      const next = nextOpen(s.exercises, logs, s.adjustments, s.ex);
      // Last set of the whole workout: straight to Finish, no rest. A free
      // workout has no last set: back to the picker (next exercise, or finish).
      if (!next) return { ...s, logs, lastLog, screen: endScreen(s), rest: null, next: null, restOfferSeconds: null };
      const seconds = restSecondsOf(s.exercises[s.ex]);
      if (a.autoRest === false) {
        return { ...goTo({ ...s, logs }, next), restOfferSeconds: seconds };
      }
      return {
        ...s,
        logs,
        lastLog,
        screen: "rest",
        next,
        restOfferSeconds: null,
        rest: { endsAt: a.now + seconds * 1000, totalMs: seconds * 1000, pausedLeftMs: null },
      };
    }

    case "undo": {
      // "עריכה" on the rest screen: back to that set with its numbers.
      const l = s.lastLog;
      if (!l) return s;
      const logs = s.logs.map((x, i) => (i === l.ex ? x.slice(0, -1) : x));
      return {
        ...s,
        logs,
        screen: "set",
        ex: l.ex,
        weight: l.weight,
        reps: l.reps,
        rest: null,
        next: null,
        lastLog: null,
      };
    }

    case "startRest": {
      if (s.restOfferSeconds == null || s.screen !== "set") return s;
      const ms = s.restOfferSeconds * 1000;
      return {
        ...s,
        screen: "rest",
        next: { ex: s.ex, set: s.logs[s.ex].length },
        rest: { endsAt: a.now + ms, totalMs: ms, pausedLeftMs: null },
        restOfferSeconds: null,
      };
    }

    case "restAdjust": {
      if (!s.rest) return s;
      const left = restLeftMs(s, a.now) + a.seconds * 1000;
      const nextLeft = Math.max(1000, left);
      const rest: RestState = s.rest.pausedLeftMs != null
        ? { ...s.rest, pausedLeftMs: nextLeft }
        : { ...s.rest, endsAt: a.now + nextLeft };
      return { ...s, rest: { ...rest, totalMs: Math.max(s.rest.totalMs, nextLeft) } };
    }

    case "restPause":
      if (!s.rest || s.rest.pausedLeftMs != null) return s;
      return { ...s, rest: { ...s.rest, pausedLeftMs: restLeftMs(s, a.now) } };

    case "restResume":
      if (!s.rest || s.rest.pausedLeftMs == null) return s;
      return { ...s, rest: { ...s.rest, endsAt: a.now + s.rest.pausedLeftMs, pausedLeftMs: null } };

    case "restDone": {
      if (s.screen !== "rest" || !s.next) return s;
      return { ...goTo(s, s.next), restEndedAt: a.natural ? a.now : null };
    }

    case "jump": {
      // Rule 8: any unfinished, unskipped exercise; its logs stay.
      if (a.ex < 0 || a.ex >= s.exercises.length) return s;
      if (!isOpen(s.exercises, s.logs, s.adjustments, a.ex)) return s;
      return goTo(s, { ex: a.ex, set: s.logs[a.ex].length });
    }

    case "skip": {
      const adjustments = s.adjustments.map((x, i) => (i === s.ex ? { type: "skip" as const, reason: a.reason } : x));
      const next = nextOpen(s.exercises, s.logs, adjustments, s.ex);
      if (!next) return { ...s, adjustments, screen: endScreen(s), rest: null, next: null };
      return goTo({ ...s, adjustments }, next);
    }

    case "swap": {
      // Rule 7: the substitute's sets log against it; its numbers start fresh.
      const adjustments = s.adjustments.map((x, i) =>
        i === s.ex
          ? {
              type: "swap" as const,
              reason: a.reason,
              exerciseId: a.exerciseId,
              name: a.name,
              weight: a.weight,
              reps: a.reps,
              // Swapped mid-exercise: the sets so far stay the original's.
              fromSet: s.logs[s.ex].length,
            }
          : x,
      );
      return { ...s, adjustments, weight: a.weight, reps: a.reps };
    }

    case "finishNow":
      return { ...s, screen: "finish", rest: null, next: null };

    case "addExercise": {
      const exercises = [...s.exercises, a.exercise];
      const first = prefillSet(a.exercise, 0);
      return {
        ...s,
        exercises,
        logs: [...s.logs, []],
        adjustments: [...s.adjustments, null],
        screen: "set",
        ex: exercises.length - 1,
        weight: first.weight,
        reps: first.reps,
        rest: null,
        next: null,
        lastLog: null,
        restOfferSeconds: null,
      };
    }

    case "openPicker":
      if (s.screen === "finish") return s;
      return { ...s, screen: "pick", rest: null, next: null, restOfferSeconds: null };

    case "closePicker": {
      if (s.screen !== "pick") return s;
      const pos = nextOpen(s.exercises, s.logs, s.adjustments, s.ex);
      return pos ? goTo(s, pos) : s;
    }
  }
}

/** Where a workout lands when nothing is left open: Finish, or for a free
 * workout the picker (another exercise, or finish from there). */
function endScreen(s: WorkoutState): WorkoutState["screen"] {
  return s.planned === 0 ? "pick" : "finish";
}

/** The picker can go back to a set only while one is still open. */
export function canClosePicker(s: WorkoutState): boolean {
  return nextOpen(s.exercises, s.logs, s.adjustments, s.ex) != null;
}

// ---------------------------------------------------------------------------
// Read-outs for the screens
// ---------------------------------------------------------------------------

export function restLeftMs(s: WorkoutState, now: number): number {
  if (!s.rest) return 0;
  if (s.rest.pausedLeftMs != null) return s.rest.pausedLeftMs;
  return Math.max(0, s.rest.endsAt - now);
}

export function exerciseName(s: WorkoutState, i: number): string {
  const a = s.adjustments[i];
  return a?.type === "swap" ? a.name : s.exercises[i].name;
}

export function isSwapped(s: WorkoutState, i: number): boolean {
  return s.adjustments[i]?.type === "swap";
}

/** Progress segments: fraction of sets done; skipped exercises show full in ash. */
export function progress(s: WorkoutState): { fraction: number; skipped: boolean }[] {
  return s.exercises.map((e, i) => {
    const skipped = s.adjustments[i]?.type === "skip";
    return { skipped, fraction: skipped ? 1 : Math.min(1, s.logs[i].length / e.sets) };
  });
}

export type Pill =
  | { status: "done"; index: number; weight: number | null; reps: number; pr: boolean }
  | { status: "now" | "todo"; index: number };

export function pills(s: WorkoutState): Pill[] {
  const e = s.exercises[s.ex];
  const logs = s.logs[s.ex];
  return Array.from({ length: e.sets }, (_, i): Pill => {
    if (i < logs.length) return { status: "done", index: i, ...logs[i] };
    return { status: i === logs.length ? "now" : "todo", index: i };
  });
}

/** The set screen's "+2.5 ק״ג מהפעם הקודמת": the set on screen starts one
 * step above last time's same set (earnedStep). `step` in kg; `shown` while
 * the stepper still holds the stepped-up weight. The screen keeps the line's
 * room when it isn't shown, so the steppers don't jump under a finger. Null
 * when no step was earned. */
export function stepUpOnScreen(s: WorkoutState): { step: number; shown: boolean } | null {
  const e = s.exercises[s.ex];
  if (isSwapped(s, s.ex) || !earnedStep(e)) return null;
  const last = lastTimeSet(e, s.logs[s.ex].length)?.weight;
  const next = steppedUp(last ?? null);
  if (last == null || next == null || next <= last) return null;
  return { step: round2(next - last), shown: s.weight === next };
}

/** True when logging the set on screen ends the workout (no rest follows). */
export function isLastSetOverall(s: WorkoutState): boolean {
  // A free workout never ends on a set: the picker comes next.
  if (s.planned === 0) return false;
  const logs = s.logs.map((l, i) => (i === s.ex ? [...l, { weight: null, reps: 0, pr: false }] : l));
  return nextOpen(s.exercises, logs, s.adjustments, s.ex) == null;
}

export function setsLogged(s: WorkoutState): number {
  return s.logs.reduce((n, l) => n + l.length, 0);
}

/** One entry per exercise with a live PR: its best PR set (for Finish). */
export function sessionPrs(s: WorkoutState): { name: string; weight: number; reps: number }[] {
  const out: { name: string; weight: number; reps: number }[] = [];
  s.logs.forEach((logs, i) => {
    let at = -1;
    logs.forEach((l, idx) => {
      if (l.pr && l.weight != null) at = idx;
    });
    if (at < 0) return;
    const best = logs[at];
    const a = s.adjustments[i];
    // A PR set before a swap was the original exercise's.
    const name = a?.type === "swap" && at < (a.fromSet ?? 0) ? s.exercises[i].name : exerciseName(s, i);
    out.push({ name, weight: best.weight!, reps: best.reps });
  });
  return out;
}

export type OverviewRow = {
  index: number;
  name: string;
  /** done = every set logged; current = on screen (or next, while resting). */
  status: "done" | "current" | "open" | "skipped";
  logged: number;
  sets: number;
  pr: boolean;
  swapped: boolean;
  reason: string | null;
  /** The numbers the exercise starts from (the "3 × 10 · 60 ק״ג" line). */
  start: { weight: number | null; reps: number };
  /** Last time's sets of this exercise (none for a swap: no history). */
  lastTime: LastSession | null;
};

/** The all-exercises sheet (D20d): one row per exercise with its status. */
export function overview(s: WorkoutState): OverviewRow[] {
  const current = s.screen === "rest" && s.next ? s.next.ex : s.ex;
  return s.exercises.map((e, i) => {
    const a = s.adjustments[i];
    const logged = s.logs[i].length;
    const status: OverviewRow["status"] =
      a?.type === "skip" ? "skipped" : logged >= e.sets ? "done" : i === current ? "current" : "open";
    return {
      index: i,
      name: exerciseName(s, i),
      status,
      logged,
      sets: e.sets,
      pr: s.logs[i].some((l) => l.pr),
      swapped: a?.type === "swap",
      reason: a && a.reason.trim() !== "" ? a.reason.trim() : null,
      start: startingNumbers(s, i),
      lastTime: a?.type === "swap" ? null : (e.lastSession ?? null),
    };
  });
}

/** The finish step's streak tile, BEFORE the save. client_streaks (0008)
 * counts completed workouts dated up to today, newer than the latest missed
 * one. Completing today's workout adds exactly one; a future-dated one isn't
 * counted until its day comes; completing a past (missed) one removes a miss
 * and re-joins runs only the view can recount — null, so the tile hides
 * rather than show a guess. */
export function streakAfterCompleting(current: number, scheduledDate: string, today: string): number | null {
  if (scheduledDate === today) return current + 1;
  if (scheduledDate > today) return current;
  return null;
}

/** The rows the existing complete mutation writes. Swaps log against the
 * substitute; a skip skips the REST of an exercise, so sets logged before it
 * are kept (they happened). set_index restarts per exercise. */
export function saveRows(s: WorkoutState): {
  sets: { exercise_id: string; set_index: number; reps: number; weight: number | null }[];
  adjustments: {
    exercise_id: string;
    action: "skipped" | "swapped";
    swapped_for_exercise_id: string | null;
    reason: string | null;
  }[];
} {
  const sets = s.exercises.flatMap((e, i) => {
    const a = s.adjustments[i];
    const swap = a?.type === "swap" ? a : null;
    // Sets logged before a swap stay the original exercise's (2026-12-12);
    // the substitute's own sets count from 0.
    const from = swap ? Math.min(swap.fromSet ?? 0, s.logs[i].length) : s.logs[i].length;
    return s.logs[i].map((l, idx) => ({
      exercise_id: idx < from || !swap ? e.exerciseId : swap.exerciseId,
      set_index: idx < from ? idx : idx - from,
      reps: l.reps,
      weight: l.weight,
    }));
  });
  const adjustments = s.exercises.flatMap((e, i) => {
    const a = s.adjustments[i];
    if (!a) return [];
    return [
      {
        exercise_id: e.exerciseId,
        action: a.type === "skip" ? ("skipped" as const) : ("swapped" as const),
        swapped_for_exercise_id: a.type === "swap" ? a.exerciseId : null,
        reason: a.reason.trim() === "" ? null : a.reason.trim(),
      },
    ];
  });
  return { sets, adjustments };
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** The weight stepper (Idan, 2026-10-03): 1 kg steps below 10 kg, where
 * 2.5 kg jumps skip whole dumbbells, and 2.5 kg from 10 kg up. A typed value
 * off that grid snaps onto it at the next tap (11 → 12.5 up, → 10 down). */
export function stepWeight(w: number, dir: 1 | -1): number {
  const eps = 1e-9;
  if (dir > 0) {
    if (w < LIGHT_WEIGHT_LIMIT) return Math.min(LIGHT_WEIGHT_LIMIT, Math.floor(w + eps) + 1);
    return Math.min(MAX_WEIGHT, round2(Math.floor(w / 2.5 + eps) * 2.5 + 2.5));
  }
  if (w <= LIGHT_WEIGHT_LIMIT) return Math.max(0, Math.ceil(w - eps) - 1);
  return Math.max(LIGHT_WEIGHT_LIMIT, round2(Math.ceil(w / 2.5 - eps) * 2.5 - 2.5));
}

/** 42.5 → "42.5", 40 → "40", 21.25 → "21.25" (typed micro plates). */
export function formatWeight(w: number): string {
  return String(round2(w));
}

/** ms → "1:30" (rounded up, so a timer never shows 0:00 while running). */
export function formatClock(ms: number): string {
  const t = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

/** ms → "18:40" / "1:05:12" for the elapsed workout time. */
export function formatElapsed(ms: number): string {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

// ---------------------------------------------------------------------------
// Resume (D20g): an open workout survives minimize and an app restart
// ---------------------------------------------------------------------------

/** Older than this, a saved open workout is dropped instead of resumed. */
export const RESUME_MAX_AGE_MS = 12 * 60 * 60 * 1000;

/** What's stored on the phone: the state minus the loaded exercises (they're
 * re-read on open), plus their ids to check the template didn't change. */
export type SavedSession = Omit<WorkoutState, "exercises" | "planned" | "finishedAt"> & {
  v: 1;
  /** The template's exercises, to check it didn't change. */
  exerciseIds: string[];
  /** The template's exercises as the workout started: when the template
   * changed meanwhile, the resumed workout goes on with these, so no logged
   * set is lost (2026-12-12). Saved without their history (the PR baseline),
   * since the session is saved on every tap; such a resume just shows no live
   * trophies, and the save still marks PRs from a fresh history. Absent in
   * older saves. */
  plannedExercises?: SessionExercise[];
  finishedAt?: number | null;
  /** Exercises added during the workout (not in the template), kept whole. */
  added?: SessionExercise[];
};

/** Nothing worth resuming yet: no set logged, nothing skipped or swapped. */
export function isPristine(s: WorkoutState): boolean {
  return setsLogged(s) === 0 && s.adjustments.every((a) => a == null) && s.exercises.length === s.planned;
}

export function toSaved(s: WorkoutState): SavedSession {
  return {
    v: 1,
    exerciseIds: s.exercises.slice(0, s.planned).map((e) => e.exerciseId),
    plannedExercises: s.exercises.slice(0, s.planned).map((e) => ({ ...e, history: [] })),
    added: s.exercises.slice(s.planned),
    screen: s.screen,
    ex: s.ex,
    weight: s.weight,
    reps: s.reps,
    logs: s.logs,
    adjustments: s.adjustments,
    rest: s.rest,
    next: s.next,
    lastLog: s.lastLog,
    restOfferSeconds: s.restOfferSeconds,
    startedAt: s.startedAt,
    restEndedAt: s.restEndedAt,
    finishedAt: s.finishedAt,
  };
}

/** A saved session back into a state for these freshly loaded exercises (or,
 * when the template changed since, the ones it started with), or null when
 * it doesn't fit (too old, malformed, an older save of another version). */
export function fromSaved(saved: unknown, exercises: SessionExercise[], now: number): WorkoutState | null {
  if (!saved || typeof saved !== "object") return null;
  const v = saved as Partial<SavedSession>;
  if (v.v !== 1 || typeof v.startedAt !== "number" || now - v.startedAt > RESUME_MAX_AGE_MS) return null;
  if (!Array.isArray(v.exerciseIds)) return null;
  const savedIds = v.exerciseIds.join("|");
  const startedWith =
    Array.isArray(v.plannedExercises) && v.plannedExercises.map((e) => e?.exerciseId).join("|") === savedIds
      ? v.plannedExercises
      : null;
  const planned = exercises.map((e) => e.exerciseId).join("|") === savedIds ? exercises : startedWith;
  if (!planned) return null;
  const added = Array.isArray(v.added) ? v.added : [];
  const all = [...planned, ...added];
  if (!Array.isArray(v.logs) || v.logs.length !== all.length) return null;
  if (!Array.isArray(v.adjustments) || v.adjustments.length !== all.length) return null;
  if (typeof v.ex !== "number" || v.ex < 0 || (all.length > 0 && v.ex >= all.length)) return null;
  if (v.screen !== "set" && v.screen !== "rest" && v.screen !== "finish" && v.screen !== "pick") return null;
  return {
    exercises: all,
    planned: planned.length,
    screen: v.screen,
    ex: v.ex,
    weight: v.weight ?? null,
    reps: typeof v.reps === "number" ? v.reps : DEFAULT_REPS,
    logs: v.logs,
    adjustments: v.adjustments,
    rest: v.rest ?? null,
    next: v.next ?? null,
    lastLog: v.lastLog ?? null,
    restOfferSeconds: v.restOfferSeconds ?? null,
    startedAt: v.startedAt,
    restEndedAt: v.restEndedAt ?? null,
    finishedAt: typeof v.finishedAt === "number" ? v.finishedAt : null,
  };
}
