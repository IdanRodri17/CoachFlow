// lib/insights/__fixtures__/histories.ts — synthetic subject histories for the
// I1 rules (docs/AI_INSIGHTS.md §9). Each one has a known problem, or none,
// and the kinds (and subjects) insightsFor() must return, in order.
// No real client data: ids are made up and every date counts back from TODAY.

import type { DismissedInsight, MuscleKey, SetEntry, SubjectHistory, WorkoutEntry } from "../../../supabase/functions/_shared/insights/rules";

export const TODAY = "2026-12-10";

/** The local day `n` days before TODAY. */
export function ago(n: number): string {
  const ms = Date.parse(`${TODAY}T00:00:00Z`) - n * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

/** `count` sets of one exercise. weight null = bodyweight. */
export function sets(
  exerciseId: string,
  muscleKey: MuscleKey | null,
  weight: number | null,
  reps: number | (number | null)[],
  targetReps: number | null = null,
  count = 3,
): SetEntry[] {
  const list = Array.isArray(reps) ? reps : Array.from({ length: count }, () => reps);
  return list.map((r) => ({ exerciseId, muscleKey, weight, reps: r, targetReps }));
}

let seq = 0;
export function workout(daysAgo: number, ...groups: SetEntry[][]): WorkoutEntry {
  seq += 1;
  return { id: `w${String(seq).padStart(3, "0")}`, date: ago(daysAgo), sets: groups.flat() };
}

/** Bodyweight work for every gap muscle: no load, so it never stalls or overloads. */
export function fullBody(): SetEntry[][] {
  return [
    sets("bw-squat", "legs", null, 15),
    sets("bw-glute-bridge", "glutes", null, 15),
    sets("bw-row", "back", null, 12, null, 4),
    sets("bw-pushup", "chest", null, 12, null, 2),
    sets("bw-pike", "shoulders", null, 10, null, 1),
    sets("bw-plank", "core", null, 1),
  ];
}

/** fullBody() without one muscle. */
export function fullBodyWithout(muscle: MuscleKey): SetEntry[][] {
  return fullBody().filter((g) => g[0].muscleKey !== muscle);
}

export type Expected = { kind: string; subjectRef: string | null };

export type Fixture = {
  name: string;
  history: SubjectHistory;
  dismissed?: DismissedInsight[];
  expected: Expected[];
};

const h = (workouts: WorkoutEntry[], extra: Partial<SubjectHistory> = {}): SubjectHistory => ({
  today: TODAY,
  workouts,
  ...extra,
});

export const FIXTURES: Fixture[] = [
  // ----- clean: nothing to say -----
  {
    name: "clean: balanced full-body, three times in two weeks",
    history: h([workout(1, ...fullBody()), workout(5, ...fullBody()), workout(9, ...fullBody())]),
    expected: [],
  },
  {
    name: "clean: no workouts and not at risk",
    history: h([]),
    expected: [],
  },
  {
    name: "clean: only two workouts in 14 days, so no gap is judged",
    history: h([workout(2, ...fullBodyWithout("legs")), workout(6, ...fullBodyWithout("legs"))]),
    expected: [],
  },
  {
    name: "clean: a loaded lift that keeps progressing",
    history: h([
      workout(30, ...fullBody(), sets("bench", "chest", 60, 8)),
      workout(20, ...fullBody(), sets("bench", "chest", 62.5, 8)),
      workout(12, ...fullBody(), sets("bench", "chest", 65, 8)),
      workout(6, ...fullBody(), sets("bench", "chest", 67.5, 8)),
      workout(2, ...fullBody(), sets("bench", "chest", 70, 8)),
    ]),
    expected: [],
  },

  // ----- muscle_gap -----
  {
    name: "muscle_gap: no legs in 14 days",
    history: h([
      workout(1, ...fullBodyWithout("legs")),
      workout(4, ...fullBodyWithout("legs")),
      workout(8, ...fullBodyWithout("legs")),
    ]),
    expected: [{ kind: "muscle_gap", subjectRef: "legs" }],
  },
  {
    name: "muscle_gap: chest and core missing, chest is more neglected over 28 days",
    history: h([
      workout(20, ...fullBodyWithout("chest")),
      workout(2, ...fullBodyWithout("chest").filter((g) => g[0].muscleKey !== "core")),
      workout(6, ...fullBodyWithout("chest").filter((g) => g[0].muscleKey !== "core")),
      workout(10, ...fullBodyWithout("chest").filter((g) => g[0].muscleKey !== "core")),
    ]),
    expected: [{ kind: "muscle_gap", subjectRef: "chest" }],
  },
  {
    name: "muscle_gap: leg sets with 0 or no reps are not working sets",
    history: h([
      workout(1, ...fullBodyWithout("legs"), sets("squat", "legs", 60, [0, null, 0])),
      workout(5, ...fullBodyWithout("legs"), sets("squat", "legs", 60, 0)),
      workout(9, ...fullBodyWithout("legs")),
    ]),
    expected: [{ kind: "muscle_gap", subjectRef: "legs" }],
  },
  {
    name: "muscle_gap: a leg day exactly 14 days ago is outside the window",
    history: h([
      workout(14, ...fullBody()),
      workout(2, ...fullBodyWithout("legs")),
      workout(6, ...fullBodyWithout("legs")),
      workout(10, ...fullBodyWithout("legs")),
    ]),
    expected: [{ kind: "muscle_gap", subjectRef: "legs" }],
  },
  {
    name: "muscle_gap: push:pull imbalance, 17 pushing sets against 4 back sets in 28 days",
    history: h([
      workout(3, ...fullBodyWithout("back"), sets("db-press", "chest", null, 10, null, 4), sets("row", "back", null, 10, null, 2)),
      workout(10, ...fullBodyWithout("back"), sets("db-press", "chest", null, 10, null, 4), sets("row", "back", null, 10, null, 1)),
      workout(17, ...fullBodyWithout("back"), sets("row", "back", null, 10, null, 1)),
    ]),
    expected: [{ kind: "muscle_gap", subjectRef: "push_pull" }],
  },
  {
    name: "clean: push-heavy but under 12 push + pull sets",
    history: h([
      workout(2, sets("bw-squat", "legs", null, 15), sets("bw-glute-bridge", "glutes", null, 15), sets("bw-plank", "core", null, 1), sets("pushup", "chest", null, 10, null, 2), sets("pike", "shoulders", null, 10, null, 1), sets("row", "back", null, 10, null, 1)),
      workout(6, sets("bw-squat", "legs", null, 15), sets("bw-glute-bridge", "glutes", null, 15), sets("bw-plank", "core", null, 1), sets("pushup", "chest", null, 10, null, 2), sets("pike", "shoulders", null, 10, null, 1), sets("row", "back", null, 10, null, 1)),
      workout(10, sets("bw-squat", "legs", null, 15), sets("bw-glute-bridge", "glutes", null, 15), sets("bw-plank", "core", null, 1), sets("pushup", "chest", null, 10, null, 1), sets("row", "back", null, 10, null, 1)),
    ]),
    expected: [],
  },

  // ----- stall -----
  {
    name: "stall: bench flat for the last three sessions",
    history: h([
      workout(40, ...fullBody(), sets("bench", "chest", 65, 8)),
      workout(25, ...fullBody(), sets("bench", "chest", 70, 8)),
      workout(12, ...fullBody(), sets("bench", "chest", 70, 8)),
      workout(6, ...fullBody(), sets("bench", "chest", 70, [8, 7, 7])),
      workout(2, ...fullBody(), sets("bench", "chest", 70, 8)),
    ]),
    expected: [{ kind: "stall", subjectRef: "bench" }],
  },
  {
    name: "clean: only two bench sessions in 35 days",
    history: h([
      workout(60, ...fullBody(), sets("bench", "chest", 70, 8)),
      workout(50, ...fullBody(), sets("bench", "chest", 70, 8)),
      workout(9, ...fullBody(), sets("bench", "chest", 70, 8)),
      workout(2, ...fullBody(), sets("bench", "chest", 70, 8)),
    ]),
    expected: [],
  },
  {
    name: "clean: three sessions and nothing before them to compare with",
    history: h([
      workout(12, ...fullBody(), sets("bench", "chest", 70, 8)),
      workout(6, ...fullBody(), sets("bench", "chest", 70, 8)),
      workout(2, ...fullBody(), sets("bench", "chest", 70, 8)),
    ]),
    expected: [],
  },
  {
    name: "clean: 72.5 kg after 70 kg (about 3.6% e1RM) is progress, not a stall",
    history: h([
      workout(30, ...fullBody(), sets("bench", "chest", 70, 8)),
      workout(12, ...fullBody(), sets("bench", "chest", 70, 8)),
      workout(6, ...fullBody(), sets("bench", "chest", 70, 8)),
      workout(2, ...fullBody(), sets("bench", "chest", 72.5, 8)),
    ]),
    expected: [],
  },

  // ----- overload_ready -----
  {
    name: "overload_ready: squat 60 kg × 10 on every set, twice, target 10",
    history: h([
      workout(9, ...fullBody(), sets("squat", "legs", 55, 10, 10)),
      workout(5, ...fullBody(), sets("squat", "legs", 60, 10, 10)),
      workout(1, ...fullBody(), sets("squat", "legs", 60, [10, 11, 10], 10)),
    ]),
    expected: [{ kind: "overload_ready", subjectRef: "squat" }],
  },
  {
    name: "overload_ready: curls step by 1 kg (arms)",
    history: h([
      workout(6, ...fullBody(), sets("curl", "arms", 12, 12, 12)),
      workout(2, ...fullBody(), sets("curl", "arms", 12, 12, 12)),
    ]),
    expected: [{ kind: "overload_ready", subjectRef: "curl" }],
  },
  {
    name: "clean: one set short of the target last time",
    history: h([
      workout(6, ...fullBody(), sets("squat", "legs", 60, 10, 10)),
      workout(2, ...fullBody(), sets("squat", "legs", 60, [10, 10, 9], 10)),
    ]),
    expected: [],
  },
  {
    name: "clean: the target was hit at two different weights",
    history: h([
      workout(6, ...fullBody(), sets("squat", "legs", 57.5, 10, 10)),
      workout(2, ...fullBody(), sets("squat", "legs", 60, 10, 10)),
    ]),
    expected: [],
  },
  {
    name: "clean: own workouts have no template target",
    history: h([
      workout(6, ...fullBody(), sets("squat", "legs", 60, 10)),
      workout(2, ...fullBody(), sets("squat", "legs", 60, 10)),
    ]),
    expected: [],
  },
  {
    name: "clean: overload-ready, but the last session was 20 days ago",
    history: h([
      workout(24, ...fullBody(), sets("squat", "legs", 60, 10, 10)),
      workout(20, ...fullBody(), sets("squat", "legs", 60, 10, 10)),
    ]),
    expected: [],
  },
  {
    name: "overload_ready wins over stall for the same lift",
    history: h([
      workout(40, ...fullBody(), sets("press", "shoulders", 40, 8, 8)),
      workout(12, ...fullBody(), sets("press", "shoulders", 40, 7, 8)),
      workout(6, ...fullBody(), sets("press", "shoulders", 40, 8, 8)),
      workout(2, ...fullBody(), sets("press", "shoulders", 40, 8, 8)),
    ]),
    expected: [{ kind: "overload_ready", subjectRef: "press" }],
  },

  // ----- drop_off -----
  {
    name: "drop_off: gone quiet, nothing logged lately",
    history: h([workout(30, ...fullBody())], {
      risk: { reason: "gone_quiet", daysSinceLast: 30, sessionsLeft: 4 },
    }),
    expected: [{ kind: "drop_off", subjectRef: "gone_quiet" }],
  },
  {
    name: "archived: at risk and with a gap, still nothing",
    history: h(
      [workout(1, ...fullBodyWithout("legs")), workout(4, ...fullBodyWithout("legs")), workout(8, ...fullBodyWithout("legs"))],
      { archived: true, risk: { reason: "missed_streak", daysSinceLast: 1, sessionsLeft: 2 } },
    ),
    expected: [],
  },

  // ----- limits -----
  {
    name: "limits: four kinds at once keep the top three by severity",
    history: h(
      [
        workout(40, ...fullBodyWithout("legs"), sets("bench", "chest", 70, 8), sets("curl", "arms", 12, 12, 12)),
        workout(12, ...fullBodyWithout("legs"), sets("bench", "chest", 70, 8), sets("curl", "arms", 12, 12, 12)),
        workout(6, ...fullBodyWithout("legs"), sets("bench", "chest", 70, 8), sets("curl", "arms", 12, 12, 12)),
        workout(2, ...fullBodyWithout("legs"), sets("bench", "chest", 70, 8), sets("curl", "arms", 12, 12, 12)),
      ],
      { risk: { reason: "missed_streak", daysSinceLast: 2, sessionsLeft: 1 } },
    ),
    expected: [
      { kind: "drop_off", subjectRef: "missed_streak" },
      { kind: "muscle_gap", subjectRef: "legs" },
      { kind: "stall", subjectRef: "bench" },
    ],
  },
  {
    name: "limits: a legs gap dismissed 5 days ago isn't raised again",
    history: h([
      workout(1, ...fullBodyWithout("legs")),
      workout(4, ...fullBodyWithout("legs")),
      workout(8, ...fullBodyWithout("legs")),
    ]),
    dismissed: [{ kind: "muscle_gap", subjectRef: "legs", decidedOn: ago(5) }],
    expected: [],
  },
  {
    name: "limits: dismissed 21 days ago, the cooldown is over",
    history: h([
      workout(1, ...fullBodyWithout("legs")),
      workout(4, ...fullBodyWithout("legs")),
      workout(8, ...fullBodyWithout("legs")),
    ]),
    dismissed: [{ kind: "muscle_gap", subjectRef: "legs", decidedOn: ago(21) }],
    expected: [{ kind: "muscle_gap", subjectRef: "legs" }],
  },
  {
    name: "limits: a legs gap accepted yesterday isn't raised again the next morning",
    history: h([
      workout(1, ...fullBodyWithout("legs")),
      workout(4, ...fullBodyWithout("legs")),
      workout(8, ...fullBodyWithout("legs")),
    ]),
    dismissed: [{ kind: "muscle_gap", subjectRef: "legs", decidedOn: ago(1), status: "accepted" }],
    expected: [],
  },
  {
    name: "limits: accepted 7 days ago and still missing, it comes back",
    history: h([
      workout(1, ...fullBodyWithout("legs")),
      workout(4, ...fullBodyWithout("legs")),
      workout(8, ...fullBodyWithout("legs")),
    ]),
    dismissed: [{ kind: "muscle_gap", subjectRef: "legs", decidedOn: ago(7), status: "accepted" }],
    expected: [{ kind: "muscle_gap", subjectRef: "legs" }],
  },
  {
    name: "limits: a dismissed chest gap lets the next missing muscle through",
    history: h([
      workout(2, ...fullBodyWithout("chest").filter((g) => g[0].muscleKey !== "core")),
      workout(6, ...fullBodyWithout("chest").filter((g) => g[0].muscleKey !== "core")),
      workout(10, ...fullBodyWithout("chest").filter((g) => g[0].muscleKey !== "core")),
    ]),
    dismissed: [{ kind: "muscle_gap", subjectRef: "chest", decidedOn: ago(3) }],
    expected: [{ kind: "muscle_gap", subjectRef: "core" }],
  },
];
