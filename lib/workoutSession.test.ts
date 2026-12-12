// lib/workoutSession.test.ts — the workout mode rules (docs/design/DESIGN.md
// §6.2) as plain reducer tests. Time is passed in, so nothing here needs fake
// timers or React Native.

import { describe, expect, it } from "vitest";

import {
  ADDED_SETS,
  canClosePicker,
  createSession,
  formatClock,
  formatElapsed,
  formatWeight,
  fromSaved,
  isPristine,
  isLastSetOverall,
  lastSessionOf,
  lastTimeSet,
  nextOpen,
  numbersAt,
  overview,
  pills,
  prefill,
  earnedStep,
  prefillSet,
  progress,
  restLeftMs,
  saveRows,
  sessionPrs,
  setsLogged,
  stepUpOnScreen,
  stepWeight,
  streakAfterCompleting,
  toSaved,
  workoutReducer,
  type HistorySet,
  type SessionExercise,
  type WorkoutAction,
  type WorkoutState,
} from "./workoutSession";

const T0 = 1_700_000_000_000;

function ex(over: Partial<SessionExercise> & { exerciseId: string }): SessionExercise {
  return {
    name: over.exerciseId,
    sets: 3,
    targetReps: 10,
    targetWeight: null,
    restSeconds: 90,
    last: null,
    history: [],
    ...over,
  };
}

function run(s: WorkoutState, ...actions: WorkoutAction[]): WorkoutState {
  return actions.reduce(workoutReducer, s);
}

const squat = ex({ exerciseId: "squat", sets: 2, targetReps: 8, last: { weight: 47.5, reps: 8 }, history: [{ weight: 47.5, reps: 8 }], restSeconds: 120 });
// First time on the RDL: the template's 42.5 is where it starts.
const rdl = ex({ exerciseId: "rdl", sets: 2, targetReps: 10, targetWeight: 42.5 });
const legRaise = ex({ exerciseId: "legraise", sets: 1, targetReps: 12, restSeconds: null });

describe("prefill (rule 1; the template's weight is a starting weight, Idan 2026-12-10)", () => {
  it("uses the template's weight only while the client has no last time", () => {
    expect(prefill(rdl)).toEqual({ weight: 42.5, reps: 10 });
    // One template, many clients: a lighter client isn't pushed to its 60...
    expect(prefill(ex({ exerciseId: "x", targetWeight: 60, last: { weight: 40, reps: 8 } }))).toEqual({ weight: 40, reps: 10 });
    // ...and a stronger one isn't held to its 30.
    expect(prefill(ex({ exerciseId: "x", targetWeight: 30, last: { weight: 35, reps: 6 } }))).toEqual({ weight: 35, reps: 10 });
  });
  it("is bodyweight when there's neither a last time nor a template weight", () => {
    expect(prefill(legRaise).weight).toBeNull();
  });
  it("falls back to last time's reps, then a default, when the template has none", () => {
    expect(prefill(ex({ exerciseId: "x", targetReps: null, last: { weight: 10, reps: 6 } })).reps).toBe(6);
    expect(prefill(ex({ exerciseId: "x", targetReps: null })).reps).toBe(10);
  });
});

describe("the step up (Idan, 2026-12-10)", () => {
  type S = { weight: number | null; reps: number };
  const at = (weight: number | null, reps: number, n = 3): S[] => Array.from({ length: n }, () => ({ weight, reps }));
  // A template bench of 3 × 10 that starts at 60; last time is the client's own.
  const bench = (sets: S[], over: Partial<SessionExercise> = {}) =>
    ex({
      exerciseId: "bench",
      sets: 3,
      targetReps: 10,
      targetWeight: 60,
      last: sets[sets.length - 1] ?? null,
      lastSession: { completedAt: "2026-12-01T08:00:00Z", sets },
      ...over,
    });

  it("adds one step to every set when every set reached the template's reps last time", () => {
    const e = bench([{ weight: 40, reps: 10 }, { weight: 40, reps: 12 }, { weight: 40, reps: 10 }]);
    expect(earnedStep(e)).toBe(true);
    expect([0, 1, 2].map((i) => prefillSet(e, i))).toEqual([
      { weight: 42.5, reps: 10 },
      { weight: 42.5, reps: 10 },
      { weight: 42.5, reps: 10 },
    ]);
  });

  it("steps from each set's own weight last time", () => {
    const e = bench([{ weight: 40, reps: 10 }, { weight: 45, reps: 10 }, { weight: 50, reps: 10 }]);
    expect([0, 1, 2].map((i) => prefillSet(e, i).weight)).toEqual([42.5, 47.5, 52.5]);
  });

  it("steps like the + button: 1 kg under 10 kg, onto the 2.5 kg grid from 10 kg", () => {
    expect(prefill(bench(at(8, 10))).weight).toBe(9);
    expect(prefill(bench(at(9.5, 10))).weight).toBe(10);
    expect(prefill(bench(at(11, 10))).weight).toBe(12.5);
  });

  it("keeps last time's weight when a set fell short, fewer sets than planned were done, or the template has no reps", () => {
    const short = bench([{ weight: 40, reps: 10 }, { weight: 40, reps: 10 }, { weight: 40, reps: 9 }]);
    expect(earnedStep(short)).toBe(false);
    expect(prefill(short).weight).toBe(40);
    expect(prefill(bench(at(40, 10, 2))).weight).toBe(40);
    expect(prefill(bench(at(40, 10), { targetReps: null })).weight).toBe(40);
    // Not loaded set by set: no step (and `last` stands in).
    expect(earnedStep(bench([], { last: { weight: 40, reps: 10 }, lastSession: null }))).toBe(false);
  });

  it("leaves bodyweight and 0 kg alone", () => {
    expect(prefill(bench(at(null, 12))).weight).toBeNull();
    expect(prefill(bench(at(0, 10))).weight).toBe(0);
  });

  it("starts the workout on the step, and the set screen says so while the stepper holds it", () => {
    let s = createSession([bench(at(40, 10))], T0);
    expect(s.weight).toBe(42.5);
    expect(stepUpOnScreen(s)).toEqual({ step: 2.5, shown: true });
    // Off the step: the line hides but keeps its room.
    expect(stepUpOnScreen(run(s, { type: "weight", delta: -2.5 }))).toEqual({ step: 2.5, shown: false });
    // The second set steps from last time's second set too.
    s = run(s, { type: "logSet", now: T0 }, { type: "restDone", now: T0 + 1000 });
    expect(s.weight).toBe(42.5);
    expect(stepUpOnScreen(s)).toEqual({ step: 2.5, shown: true });
    expect(stepUpOnScreen(createSession([bench(at(8, 10))], T0))).toEqual({ step: 1, shown: true });
    // No line without a step, the first time, or on a swap.
    expect(stepUpOnScreen(createSession([bench(at(40, 8))], T0))).toBeNull();
    expect(stepUpOnScreen(createSession([rdl], T0))).toBeNull();
    const swapped = run(createSession([bench(at(40, 10))], T0), { type: "swap", reason: "", exerciseId: "alt", name: "Alt", weight: 42.5, reps: 10 });
    expect(stepUpOnScreen(swapped)).toBeNull();
  });
});

describe("one-tap logging (rules 2, 5)", () => {
  it("logs the numbers on screen and starts the exercise's rest", () => {
    const s = run(createSession([squat, rdl], T0), { type: "weight", delta: 2.5 }, { type: "logSet", now: T0 + 5000 });
    expect(s.logs[0]).toEqual([{ weight: 50, reps: 8, pr: true }]);
    expect(s.screen).toBe("rest");
    expect(s.rest?.endsAt).toBe(T0 + 5000 + 120_000);
    expect(s.next).toEqual({ ex: 0, set: 1 });
  });

  it("keeps the numbers just logged for the next set of the same exercise", () => {
    const s = run(
      createSession([squat, rdl], T0),
      { type: "reps", delta: 2 },
      { type: "logSet", now: T0 },
      { type: "restDone", now: T0 + 1000 },
    );
    expect(s.screen).toBe("set");
    expect(s.ex).toBe(0);
    expect(s.reps).toBe(10);
    expect(s.weight).toBe(47.5);
  });

  it("moves to the next exercise with its pre-fill after the last set", () => {
    const s = run(
      createSession([squat, rdl], T0),
      { type: "logSet", now: T0 },
      { type: "restDone", now: T0 },
      { type: "logSet", now: T0 },
    );
    expect(s.next).toEqual({ ex: 1, set: 0 });
    const after = run(s, { type: "restDone", now: T0 });
    expect(after.ex).toBe(1);
    expect(after.weight).toBe(42.5);
    expect(after.reps).toBe(10);
  });

  it("goes straight to Finish after the last set of the workout, with no rest", () => {
    const s = createSession([legRaise], T0);
    expect(isLastSetOverall(s)).toBe(true);
    const done = run(s, { type: "logSet", now: T0 });
    expect(done.screen).toBe("finish");
    expect(done.rest).toBeNull();
  });

  it("never lets weight go below 0 or reps below 1, and leaves bodyweight alone", () => {
    const s = run(createSession([ex({ exerciseId: "x", targetWeight: 2.5, targetReps: 1 })], T0), { type: "weight", delta: -2.5 }, { type: "weight", delta: -2.5 }, { type: "reps", delta: -1 });
    expect(s.weight).toBe(0);
    expect(s.reps).toBe(1);
    expect(run(createSession([legRaise], T0), { type: "weight", delta: 2.5 }).weight).toBeNull();
  });
});

describe("rest timer (rule 3)", () => {
  const resting = run(createSession([squat, rdl], T0), { type: "logSet", now: T0 });

  it("counts down from an absolute end time, so a locked phone stays right", () => {
    expect(restLeftMs(resting, T0 + 20_000)).toBe(100_000);
    expect(restLeftMs(resting, T0 + 999_000)).toBe(0);
  });

  it("±15 moves the end; +15 can grow the total, −15 never goes below 1s", () => {
    const plus = run(resting, { type: "restAdjust", seconds: 15, now: T0 });
    expect(restLeftMs(plus, T0)).toBe(135_000);
    expect(plus.rest?.totalMs).toBe(135_000);
    const minus = run(resting, { type: "restAdjust", seconds: -15, now: T0 + 119_500 });
    expect(restLeftMs(minus, T0 + 119_500)).toBe(1000);
  });

  it("pause freezes the time left; resume continues from there", () => {
    const paused = run(resting, { type: "restPause", now: T0 + 30_000 });
    expect(restLeftMs(paused, T0 + 90_000)).toBe(90_000);
    const resumed = run(paused, { type: "restResume", now: T0 + 90_000 });
    expect(restLeftMs(resumed, T0 + 100_000)).toBe(80_000);
  });

  it("undo goes back to that set with its numbers and removes the log", () => {
    const s = run(createSession([squat, rdl], T0), { type: "weight", delta: 5 }, { type: "logSet", now: T0 }, { type: "undo" });
    expect(s.screen).toBe("set");
    expect(s.logs[0]).toEqual([]);
    expect(s.weight).toBe(52.5);
  });

  it("a natural end is stamped for the 'rest is over' flash; a skip is not", () => {
    expect(run(resting, { type: "restDone", now: T0 + 120_000, natural: true }).restEndedAt).toBe(T0 + 120_000);
    expect(run(resting, { type: "restDone", now: T0 + 5000 }).restEndedAt).toBeNull();
  });

  it("auto rest off: logs and moves on, offering a rest to start by hand", () => {
    const s = run(createSession([squat, rdl], T0), { type: "logSet", now: T0, autoRest: false });
    expect(s.screen).toBe("set");
    expect(s.restOfferSeconds).toBe(120);
    const r = run(s, { type: "startRest", now: T0 + 1000 });
    expect(r.screen).toBe("rest");
    expect(r.next).toEqual({ ex: 0, set: 1 });
  });
});

describe("live PRs (rule 6)", () => {
  it("flags a set that beats the history, and a second PR in the same session", () => {
    const s = run(
      createSession([squat, rdl], T0),
      { type: "logSet", now: T0 }, // 47.5 × 8 = equal, not a PR
      { type: "restDone", now: T0 },
      { type: "weight", delta: 2.5 },
      { type: "logSet", now: T0 }, // 50 × 8 = PR
    );
    expect(s.logs[0].map((l) => l.pr)).toEqual([false, true]);
    expect(sessionPrs(s)).toEqual([{ name: "squat", weight: 50, reps: 8 }]);
  });

  it("never flags the first set of an exercise with no history", () => {
    const s = run(createSession([ex({ exerciseId: "new", targetWeight: 20 })], T0), { type: "logSet", now: T0 });
    expect(s.logs[0][0].pr).toBe(false);
  });
});

describe("swap, skip and jump (rules 7, 8)", () => {
  it("a swap starts from the substitute's numbers and logs against it", () => {
    const s = run(
      createSession([squat, rdl], T0),
      { type: "swap", reason: "המכשיר תפוס", exerciseId: "legpress", name: "לחיצת רגליים", weight: 100, reps: 10 },
      { type: "weight", delta: 50 },
      { type: "logSet", now: T0 },
    );
    expect(s.logs[0][0]).toEqual({ weight: 150, reps: 10, pr: false });
    const rows = saveRows(s);
    expect(rows.sets).toEqual([{ exercise_id: "legpress", set_index: 0, reps: 10, weight: 150 }]);
    expect(rows.adjustments).toEqual([
      { exercise_id: "squat", action: "swapped", swapped_for_exercise_id: "legpress", reason: "המכשיר תפוס" },
    ]);
  });

  it("a skip moves on, shows the segment as done, and saves no sets", () => {
    const s = run(createSession([squat, rdl], T0), { type: "skip", reason: "כאב או אי נוחות" });
    expect(s.ex).toBe(1);
    expect(s.weight).toBe(42.5);
    expect(progress(s)[0]).toEqual({ fraction: 1, skipped: true });
    expect(saveRows(s).sets).toEqual([]);
    expect(saveRows(s).adjustments[0]).toMatchObject({ action: "skipped", reason: "כאב או אי נוחות" });
  });

  it("a skip after some sets keeps the sets that were logged", () => {
    const s = run(createSession([squat, rdl], T0), { type: "logSet", now: T0 }, { type: "restDone", now: T0 }, { type: "skip", reason: "" });
    expect(saveRows(s).sets).toEqual([{ exercise_id: "squat", set_index: 0, reps: 8, weight: 47.5 }]);
    expect(saveRows(s).adjustments[0]).toMatchObject({ exercise_id: "squat", action: "skipped", reason: null });
  });

  it("skipping the last open exercise finishes", () => {
    expect(run(createSession([legRaise], T0), { type: "skip", reason: "" }).screen).toBe("finish");
  });

  it("jump keeps the logs per exercise and refuses finished or skipped ones", () => {
    let s = run(createSession([squat, rdl, legRaise], T0), { type: "logSet", now: T0 }, { type: "restDone", now: T0 });
    s = run(s, { type: "jump", ex: 2 });
    expect(s.ex).toBe(2);
    expect(s.weight).toBeNull();
    s = run(s, { type: "logSet", now: T0 });
    // legRaise is done (1 set) → the next open exercise after it wraps to squat.
    expect(s.next).toEqual({ ex: 0, set: 1 });
    s = run(s, { type: "restDone", now: T0 }, { type: "jump", ex: 2 });
    expect(s.ex).toBe(0);
    expect(s.logs[0]).toHaveLength(1);
  });

  it("finish now saves only what was logged", () => {
    const s = run(createSession([squat, rdl], T0), { type: "logSet", now: T0 }, { type: "finishNow" });
    expect(s.screen).toBe("finish");
    expect(setsLogged(s)).toBe(1);
    expect(saveRows(s).sets).toHaveLength(1);
  });
});

describe("read-outs", () => {
  it("pills show done / now / todo with the logged numbers", () => {
    const s = run(createSession([ex({ exerciseId: "x", sets: 3, targetWeight: 40 })], T0), { type: "logSet", now: T0 }, { type: "restDone", now: T0 });
    expect(pills(s)).toEqual([
      { status: "done", index: 0, weight: 40, reps: 10, pr: false },
      { status: "now", index: 1 },
      { status: "todo", index: 2 },
    ]);
  });

  it("nextOpen wraps and returns null when everything is done", () => {
    expect(nextOpen([squat, rdl], [[{ weight: 1, reps: 1, pr: false }, { weight: 1, reps: 1, pr: false }], []], [null, null], 0)).toEqual({ ex: 1, set: 0 });
    expect(nextOpen([legRaise], [[{ weight: null, reps: 1, pr: false }]], [null], 0)).toBeNull();
  });

  it("formats weights and clocks the way the reference prints them", () => {
    expect(formatWeight(42.5)).toBe("42.5");
    expect(formatWeight(40)).toBe("40");
    expect(formatClock(90_000)).toBe("1:30");
    expect(formatClock(57_200)).toBe("0:58");
    expect(formatElapsed(18 * 60_000 + 40_000)).toBe("18:40");
    expect(formatElapsed(3_912_000)).toBe("1:05:12");
  });
});

describe("overview and the finish streak (D20d, D20e)", () => {
  it("lists every exercise with its status; while resting, the next one is current", () => {
    const s = run(
      createSession([squat, rdl, legRaise], T0),
      { type: "logSet", now: T0 },
      { type: "restDone", now: T0 },
      { type: "logSet", now: T0 },
    );
    expect(s.screen).toBe("rest");
    const rows = overview(s);
    expect(rows.map((r) => r.status)).toEqual(["done", "current", "open"]);
    expect(rows[0]).toMatchObject({ logged: 2, sets: 2, pr: false, swapped: false, reason: null });
    expect(rows[1].start).toEqual({ weight: 42.5, reps: 10 });
    expect(rows[2].start).toEqual({ weight: null, reps: 12 });
  });

  it("shows skipped exercises with their reason and swaps under the substitute's name", () => {
    const s = run(
      createSession([squat, rdl], T0),
      { type: "swap", reason: "המכשיר תפוס", exerciseId: "legpress", name: "לחיצת רגליים", weight: 100, reps: 10 },
      { type: "jump", ex: 1 },
      { type: "skip", reason: " כאב " },
    );
    const rows = overview(s);
    expect(rows[0]).toMatchObject({ name: "לחיצת רגליים", swapped: true, status: "current", start: { weight: 100, reps: 10 } });
    expect(rows[1]).toMatchObject({ status: "skipped", reason: "כאב" });
  });

  it("the streak tile: today adds one, a future date adds nothing, a past one is unknown", () => {
    expect(streakAfterCompleting(8, "2026-10-03", "2026-10-03")).toBe(9);
    expect(streakAfterCompleting(0, "2026-10-03", "2026-10-03")).toBe(1);
    expect(streakAfterCompleting(8, "2026-10-04", "2026-10-03")).toBe(8);
    expect(streakAfterCompleting(8, "2026-10-01", "2026-10-03")).toBeNull();
  });
});

describe("weight stepper and typing (Idan, 2026-10-03)", () => {
  it("moves 1 kg below 10 kg and 2.5 kg from 10 kg up", () => {
    expect(stepWeight(0, 1)).toBe(1);
    expect(stepWeight(7, 1)).toBe(8);
    expect(stepWeight(9, 1)).toBe(10);
    expect(stepWeight(10, 1)).toBe(12.5);
    expect(stepWeight(42.5, 1)).toBe(45);
    expect(stepWeight(12.5, -1)).toBe(10);
    expect(stepWeight(10, -1)).toBe(9);
    expect(stepWeight(1, -1)).toBe(0);
    expect(stepWeight(0, -1)).toBe(0);
  });

  it("snaps a typed value onto the grid at the next tap", () => {
    expect(stepWeight(7.5, 1)).toBe(8);
    expect(stepWeight(7.5, -1)).toBe(7);
    expect(stepWeight(9.5, 1)).toBe(10);
    expect(stepWeight(11, 1)).toBe(12.5);
    expect(stepWeight(11, -1)).toBe(10);
    expect(stepWeight(13, -1)).toBe(12.5);
  });

  it("typed numbers are clamped and rounded; bodyweight ignores a typed weight", () => {
    const s = createSession([ex({ exerciseId: "x", targetWeight: 20 })], T0);
    expect(run(s, { type: "setWeight", value: 21.25 }).weight).toBe(21.25);
    expect(run(s, { type: "setWeight", value: -3 }).weight).toBe(0);
    expect(run(s, { type: "setWeight", value: Number.NaN }).weight).toBe(20);
    expect(run(s, { type: "setReps", value: 0 }).reps).toBe(1);
    expect(run(s, { type: "setReps", value: 12.4 }).reps).toBe(12);
    // A bodyweight set takes a typed weight (Idan, 2026-12-12)...
    expect(run(createSession([legRaise], T0), { type: "setWeight", value: 10 }).weight).toBe(10);
    // ...+ from bodyweight starts at 1 kg, and − at 0 kg goes back to bodyweight.
    expect(run(createSession([legRaise], T0), { type: "weightStep", dir: 1 }).weight).toBe(1);
    expect(run(createSession([legRaise], T0), { type: "weightStep", dir: -1 }).weight).toBeNull();
    const added = run(createSession([legRaise], T0), { type: "weightStep", dir: 1 }, { type: "weightStep", dir: -1 });
    expect(added.weight).toBe(0);
    expect(run(added, { type: "weightStep", dir: -1 }).weight).toBeNull();
    expect(run(added, { type: "setWeight", value: 10 }, { type: "logSet", now: T0 }).logs[0][0]).toEqual({ weight: 10, reps: 12, pr: false });
    expect(formatWeight(21.25)).toBe("21.25");
  });
});

describe("resume (D20g)", () => {
  const exercises = [squat, rdl, legRaise];

  it("round-trips through JSON with the logs, position and rest end", () => {
    const s = run(createSession(exercises, T0), { type: "logSet", now: T0 + 1000 });
    expect(isPristine(s)).toBe(false);
    const back = fromSaved(JSON.parse(JSON.stringify(toSaved(s))), exercises, T0 + 60_000);
    expect(back).toEqual(s);
  });

  it("a fresh or merely opened session is pristine", () => {
    expect(isPristine(createSession(exercises, T0))).toBe(true);
    expect(isPristine(run(createSession(exercises, T0), { type: "jump", ex: 2 }))).toBe(true);
  });

  it("drops a stale session or garbage", () => {
    const saved = toSaved(run(createSession(exercises, T0), { type: "logSet", now: T0 }));
    expect(fromSaved(saved, exercises, T0 + 13 * 60 * 60 * 1000)).toBeNull();
    expect(fromSaved({ v: 2 }, exercises, T0)).toBeNull();
    expect(fromSaved("nope", exercises, T0)).toBeNull();
  });

  it("goes on with the exercises it started with when the template changed (2026-12-12)", () => {
    const s = run(createSession(exercises, T0), { type: "logSet", now: T0 });
    const saved = JSON.parse(JSON.stringify(toSaved(s)));
    // The trainer reordered the template and dropped the leg raise meanwhile.
    const back = fromSaved(saved, [rdl, squat], T0 + 60_000);
    expect(back?.exercises.map((e) => e.exerciseId)).toEqual(["squat", "rdl", "legraise"]);
    expect(back?.planned).toBe(3);
    expect(back?.logs[0]).toHaveLength(1);
    expect(saveRows(back!).sets).toEqual([expect.objectContaining({ exercise_id: "squat", set_index: 0 })]);
    // A save from before this change can't be matched to another version.
    expect(fromSaved({ ...saved, plannedExercises: undefined }, [rdl, squat], T0 + 60_000)).toBeNull();
  });

  it("keeps the time Finish appeared, so a resume doesn't count the time away", () => {
    const done = run(createSession([legRaise], T0), { type: "logSet", now: T0 + 5000 });
    expect(done.screen).toBe("finish");
    expect(done.finishedAt).toBe(T0 + 5000);
    const back = fromSaved(JSON.parse(JSON.stringify(toSaved(done))), [legRaise], T0 + 60 * 60 * 1000);
    expect(back?.finishedAt).toBe(T0 + 5000);
    // Back to a set from Finish restarts the clock; finishing again stops it.
    const reopened = run(createSession(exercises, T0), { type: "finishNow", now: T0 + 1000 }, { type: "jump", ex: 1 });
    expect(reopened.finishedAt).toBeNull();
    expect(run(reopened, { type: "finishNow", now: T0 + 9000 }).finishedAt).toBe(T0 + 9000);
    // A skip that ends the workout stops it too.
    expect(run(createSession([legRaise], T0), { type: "skip", reason: "", now: T0 + 3000 }).finishedAt).toBe(T0 + 3000);
  });
});

describe("a swap after logged sets (2026-12-12)", () => {
  const sub = { type: "swap" as const, reason: "", exerciseId: "legpress", name: "Leg press", weight: 100, reps: 10 };

  it("keeps the sets so far as the original's and counts the substitute's from 0", () => {
    const s = run(
      createSession([ex({ exerciseId: "squat", sets: 3 })], T0),
      { type: "logSet", now: T0 },
      { type: "restDone", now: T0 + 500 },
      sub,
      { type: "logSet", now: T0 + 1000 },
    );
    expect(saveRows(s).sets.map((x) => [x.exercise_id, x.set_index])).toEqual([
      ["squat", 0],
      ["legpress", 0],
    ]);
    expect(saveRows(s).adjustments).toEqual([expect.objectContaining({ exercise_id: "squat", swapped_for_exercise_id: "legpress" })]);
  });

  it("names a PR set before the swap after the original exercise", () => {
    const first = ex({ exerciseId: "squat", name: "Squat", sets: 3, history: [{ weight: 40, reps: 8 }], last: { weight: 50, reps: 8 } });
    const s = run(createSession([first], T0), { type: "logSet", now: T0 }, { type: "restDone", now: T0 + 500 }, sub);
    expect(s.logs[0][0].pr).toBe(true);
    expect(sessionPrs(s)).toEqual([{ name: "Squat", weight: 50, reps: 10 }]);
  });
});

describe("last time, set by set (2026-11-23)", () => {
  const h = (logId: string, completedAt: string, setIndex: number, weight: number | null, reps: number): HistorySet => ({
    logId,
    completedAt,
    setIndex,
    weight,
    reps,
  });
  // Newest first, as subjectHistory returns them; two sessions of one exercise.
  const rows = [
    h("L2", "2026-11-20T08:00:00Z", 2, 45, 6),
    h("L2", "2026-11-20T08:00:00Z", 0, 40, 10),
    h("L2", "2026-11-20T08:00:00Z", 1, 42.5, 8),
    h("L1", "2026-11-13T08:00:00Z", 0, 37.5, 10),
    h("L1", "2026-11-13T08:00:00Z", 1, 37.5, 10),
  ];
  const lastSession = lastSessionOf(rows);
  const press = ex({ exerciseId: "press", sets: 3, targetReps: null, last: { weight: 45, reps: 6 }, lastSession });

  it("groups the history by session and keeps only the latest, in set order", () => {
    expect(lastSession).toEqual({
      completedAt: "2026-11-20T08:00:00Z",
      sets: [
        { weight: 40, reps: 10 },
        { weight: 42.5, reps: 8 },
        { weight: 45, reps: 6 },
      ],
    });
    expect(lastSessionOf([])).toBeNull();
  });

  it("reads the same set, else that session's last set, else `last`", () => {
    expect(lastTimeSet(press, 1)).toEqual({ weight: 42.5, reps: 8 });
    // This time has a 4th set; last time had 3.
    expect(lastTimeSet(press, 3)).toEqual({ weight: 45, reps: 6 });
    // Not loaded set by set: `last` stands in for every set.
    expect(lastTimeSet(ex({ exerciseId: "x", last: { weight: 20, reps: 12 } }), 2)).toEqual({ weight: 20, reps: 12 });
    expect(lastTimeSet(ex({ exerciseId: "x" }), 0)).toBeNull();
  });

  it("prefills each set from last time's same set; the template's reps win, its weight is only a start", () => {
    expect(prefillSet(press, 0)).toEqual({ weight: 40, reps: 10 });
    expect(prefillSet(press, 2)).toEqual({ weight: 45, reps: 6 });
    // The 3rd set's 6 fell short of the template's 8: no step up, and the
    // template's 42.5 doesn't apply to someone with a last time.
    const planned = { ...press, targetReps: 8, targetWeight: 42.5 };
    expect(prefillSet(planned, 0)).toEqual({ weight: 40, reps: 8 });
    expect(prefillSet(planned, 2)).toEqual({ weight: 45, reps: 8 });
    // Bodyweight last time and no target weight: stays bodyweight.
    const pushup = ex({
      exerciseId: "pushup",
      targetReps: null,
      lastSession: { completedAt: "2026-11-20T08:00:00Z", sets: [{ weight: null, reps: 15 }] },
    });
    expect(prefillSet(pushup, 0)).toEqual({ weight: null, reps: 15 });
  });

  it("starts the workout on last time's first set, and each next set on its own", () => {
    let s = createSession([press], T0);
    expect([s.weight, s.reps]).toEqual([40, 10]);
    s = run(s, { type: "weight", delta: 2.5 }, { type: "logSet", now: T0 }, { type: "restDone", now: T0 + 1000 });
    expect([s.weight, s.reps]).toEqual([42.5, 8]);
    s = run(s, { type: "logSet", now: T0 + 2000 }, { type: "restDone", now: T0 + 3000 });
    expect([s.weight, s.reps]).toEqual([45, 6]);
  });

  it("without a last session, the next set keeps the numbers just logged, as before", () => {
    let s = createSession([ex({ exerciseId: "new", sets: 2, targetReps: 10, targetWeight: 25 })], T0);
    s = run(s, { type: "setWeight", value: 30 }, { type: "logSet", now: T0 }, { type: "restDone", now: T0 + 1000 });
    expect([s.weight, s.reps]).toEqual([30, 10]);
  });

  it("the rest screen's up-next numbers are exactly where the next set starts", () => {
    const s = run(createSession([press], T0), { type: "logSet", now: T0 });
    expect(s.next).not.toBeNull();
    expect(numbersAt(s, s.next!)).toEqual({ weight: 42.5, reps: 8 });
  });

  it("the overview carries last time's sets, but not for a swap", () => {
    const s = createSession([press, ex({ exerciseId: "other" })], T0);
    expect(overview(s)[0].lastTime).toEqual(lastSession);
    expect(overview(s)[1].lastTime).toBeNull();
    const swapped = run(s, { type: "swap", reason: "", exerciseId: "alt", name: "Alt", weight: 30, reps: 10 });
    expect(overview(swapped)[0].lastTime).toBeNull();
  });
});

describe("free workout: pick exercises as you go (2026-11-26)", () => {
  const bench = ex({
    exerciseId: "bench",
    sets: ADDED_SETS,
    targetReps: null,
    last: { weight: 60, reps: 8 },
    lastSession: { completedAt: "2026-11-20T08:00:00Z", sets: [{ weight: 55, reps: 10 }, { weight: 60, reps: 8 }] },
  });

  it("starts on the picker, not on Finish", () => {
    const s = createSession([], T0);
    expect(s.screen).toBe("pick");
    expect(s.planned).toBe(0);
    expect(isPristine(s)).toBe(true);
  });

  it("adding an exercise starts its first set from last time", () => {
    const s = run(createSession([], T0), { type: "addExercise", exercise: bench });
    expect(s.screen).toBe("set");
    expect(s.ex).toBe(0);
    expect([s.weight, s.reps]).toEqual([55, 10]);
    expect(s.logs).toEqual([[]]);
    expect(s.adjustments).toEqual([null]);
    expect(isPristine(s)).toBe(false);
  });

  it("a free workout goes back to the picker when its exercises are done", () => {
    let s = run(createSession([], T0), { type: "addExercise", exercise: ex({ exerciseId: "row", sets: 2 }) });
    expect(isLastSetOverall(s)).toBe(false);
    s = run(s, { type: "logSet", now: T0 }, { type: "restDone", now: T0 + 1000 }, { type: "logSet", now: T0 + 2000 });
    expect(s.screen).toBe("pick");
    expect(canClosePicker(s)).toBe(false);
    // ...and from there, Finish.
    expect(run(s, { type: "finishNow" }).screen).toBe("finish");
  });

  it("a planned workout can add an exercise from the overview, and go back", () => {
    let s = createSession([squat], T0);
    s = run(s, { type: "openPicker" });
    expect(s.screen).toBe("pick");
    expect(canClosePicker(s)).toBe(true);
    expect(run(s, { type: "closePicker" }).screen).toBe("set");
    s = run(s, { type: "addExercise", exercise: bench });
    expect(s.exercises.map((e) => e.exerciseId)).toEqual(["squat", "bench"]);
    expect(s.planned).toBe(1);
    expect(s.ex).toBe(1);
  });

  it("closing the picker with nothing open stays put", () => {
    const s = createSession([], T0);
    expect(run(s, { type: "closePicker" })).toBe(s);
  });

  it("the sets of an added exercise save like planned ones", () => {
    const s = run(createSession([], T0), { type: "addExercise", exercise: bench }, { type: "logSet", now: T0 });
    expect(saveRows(s).sets).toEqual([expect.objectContaining({ exercise_id: "bench", set_index: 0, weight: 55, reps: 10 })]);
  });

  it("resumes with the added exercises (and old saves still load)", () => {
    const s = run(createSession([squat], T0), { type: "addExercise", exercise: bench }, { type: "logSet", now: T0 });
    const saved = JSON.parse(JSON.stringify(toSaved(s)));
    const back = fromSaved(saved, [squat], T0 + 60_000);
    expect(back?.exercises.map((e) => e.exerciseId)).toEqual(["squat", "bench"]);
    expect(back?.planned).toBe(1);
    expect(back?.logs[1]).toHaveLength(1);
    // A save from before this change: no `added`.
    const old = { ...saved, added: undefined, logs: [saved.logs[0]], adjustments: [saved.adjustments[0]], ex: 0 };
    expect(fromSaved(old, [squat], T0 + 60_000)?.exercises).toHaveLength(1);
  });
});
