// lib/insights/rules.test.ts — I1: the insight rules against the synthetic
// histories in __fixtures__ (docs/AI_INSIGHTS.md §9). Each fixture must yield
// exactly its expected kinds, in order; clean ones yield nothing.

import { describe, expect, it } from "vitest";

import { addDays, daysBetween as datesDaysBetween } from "../dates";
import {
  computeInsights,
  daysBetween,
  e1rm,
  insightsFor,
  MAX_INSIGHTS_PER_SUBJECT,
  type InsightCandidate,
} from "../../supabase/functions/_shared/insights/rules";
import { ago, FIXTURES, fullBody, sets, TODAY, workout } from "./__fixtures__/histories";

const pick = (list: InsightCandidate[]) => list.map((c) => ({ kind: c.kind, subjectRef: c.subjectRef }));
const find = (name: string) => {
  const f = FIXTURES.find((x) => x.name.startsWith(name));
  if (!f) throw new Error(`no fixture ${name}`);
  return f;
};

describe("fixtures", () => {
  it("has about 20 histories, some of them clean", () => {
    expect(FIXTURES.length).toBeGreaterThanOrEqual(20);
    expect(FIXTURES.filter((f) => f.expected.length === 0).length).toBeGreaterThanOrEqual(5);
  });

  for (const f of FIXTURES) {
    it(f.name, () => {
      const got = insightsFor(f.history, f.dismissed ?? []);
      expect(pick(got)).toEqual(f.expected);
      expect(got.length).toBeLessThanOrEqual(MAX_INSIGHTS_PER_SUBJECT);
    });
  }
});

describe("facts", () => {
  it("overload_ready suggests +2.5 kg, or +1 kg for arms and shoulders", () => {
    const [squat] = insightsFor(find("overload_ready: squat").history);
    expect(squat.facts).toMatchObject({ weight: 60, reps: 10, target_reps: 10, step_kg: 2.5, suggested_weight: 62.5 });
    const [curl] = insightsFor(find("overload_ready: curls").history);
    expect(curl.facts).toMatchObject({ weight: 12, step_kg: 1, suggested_weight: 13, muscle: "arms" });
  });

  it("stall stores the last three best sets and both e1RM bests", () => {
    const [stall] = insightsFor(find("stall: bench").history);
    expect(stall.facts).toMatchObject({
      exercise_id: "bench",
      best_e1rm_recent: 88.7,
      best_e1rm_before: 88.7,
      sessions_35d: 4,
    });
    expect((stall.facts.last_sets as unknown[]).length).toBe(3);
  });

  it("muscle_gap stores the counts it was judged on", () => {
    const [gap] = insightsFor(find("muscle_gap: no legs").history);
    expect(gap.facts).toEqual({ variant: "zero_sets", muscle: "legs", sets_14d: 0, sets_28d: 0, workouts_14d: 3 });
    const [pp] = insightsFor(find("muscle_gap: push:pull").history);
    expect(pp.facts).toEqual({ variant: "push_pull", muscle: "back", push_sets_28d: 17, pull_sets_28d: 4, ratio: 4.3 });
  });

  it("drop_off passes the risk row through", () => {
    const [d] = insightsFor(find("drop_off").history);
    expect(d.facts).toEqual({ reason: "gone_quiet", days_since_last: 30, sessions_left: 4 });
  });

  it("all facts are plain JSON", () => {
    for (const f of FIXTURES) {
      for (const c of computeInsights(f.history)) expect(JSON.parse(JSON.stringify(c.facts))).toEqual(c.facts);
    }
  });
});

describe("helpers", () => {
  it("e1rm is Epley", () => {
    expect(e1rm(100, 0)).toBe(100);
    expect(e1rm(60, 10)).toBe(80);
  });

  it("daysBetween matches lib/dates.ts", () => {
    for (const n of [0, 1, 13, 14, 35, 400]) {
      const d = addDays(TODAY, -n);
      expect(daysBetween(TODAY, d)).toBe(datesDaysBetween(TODAY, d));
      expect(daysBetween(TODAY, d)).toBe(n);
    }
    // Across the October DST change in Israel, still whole days.
    expect(daysBetween("2026-10-30", "2026-10-20")).toBe(10);
  });

  it("a workout dated after today is ignored", () => {
    const tomorrow = { ...workout(0, ...fullBody(), sets("squat", "legs", 60, 10, 10)), date: addDays(TODAY, 1) };
    const history = { today: TODAY, workouts: [workout(4, ...fullBody(), sets("squat", "legs", 60, 10, 10)), tomorrow] };
    expect(insightsFor(history)).toEqual([]);
  });

  it("input order doesn't matter", () => {
    const f = find("stall: bench");
    const reversed = { ...f.history, workouts: [...f.history.workouts].reverse() };
    expect(insightsFor(reversed)).toEqual(insightsFor(f.history));
  });

  it("fixture dates count back from today", () => {
    expect(ago(0)).toBe(TODAY);
    expect(ago(14)).toBe("2026-11-26");
  });
});
