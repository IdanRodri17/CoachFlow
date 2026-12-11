import { describe, expect, it } from "vitest";

import he from "../locales/he.json";
import en from "../locales/en.json";
import { briefLine, sessionMuscles } from "./brief";
import type { FeedInsight } from "./feed";

function ins(over: Partial<FeedInsight> & Pick<FeedInsight, "id" | "kind">): FeedInsight {
  return {
    client_id: "c1",
    managed_client_id: null,
    subject_ref: null,
    severity: 2,
    message: null,
    computed_for: "2026-12-10",
    facts: {},
    subject_key: "c1",
    exercise_name: null,
    ...over,
  };
}

function makeT(dict: Record<string, unknown>, lang: "he" | "en") {
  const rules = new Intl.PluralRules(lang);
  const get = (key: string): unknown => key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], dict);
  return (key: string, opts: Record<string, unknown> = {}) => {
    let s = get(key);
    if (s === undefined && typeof opts.count === "number") {
      s = get(`${key}_${rules.select(opts.count)}`) ?? get(`${key}_other`);
    }
    if (typeof s !== "string") throw new Error(`missing key ${key}`);
    return s.replace(/\{\{(\w+)\}\}/g, (_, v) => String(opts[v]));
  };
}
const tHe = makeT(he, "he");
const tEn = makeT(en, "en");
const strip = (s: string | null) => s?.replace(/[⁦⁩]/g, "") ?? null;

const stall = ins({
  id: "s",
  kind: "stall",
  exercise_name: "לחיצת חזה",
  facts: { last_sets: [{ weight: 70, reps: 7 }, { weight: 70, reps: 8 }] },
});

describe("sessionMuscles", () => {
  it("orders by working sets and skips warm-ups, 'other' and unknown exercises", () => {
    const muscleOf = new Map<string, string | null>([
      ["squat", "legs"],
      ["row", "back"],
      ["plank", "other"],
      ["free", null],
    ]);
    const sets = [
      { exercise_id: "row", reps: 10 },
      { exercise_id: "squat", reps: 8 },
      { exercise_id: "squat", reps: 8 },
      { exercise_id: "squat", reps: 0 },
      { exercise_id: "plank", reps: 1 },
      { exercise_id: "free", reps: 5 },
      { exercise_id: "missing", reps: 5 },
    ];
    expect(sessionMuscles(sets, muscleOf)).toEqual(["legs", "back"]);
  });
});

describe("briefLine", () => {
  it("joins the last session's muscles with the strongest insights", () => {
    const line = briefLine(tHe, { lastMuscles: ["legs", "back", "arms"], insights: [stall] });
    expect(strip(line)).toBe("בפעם הקודמת: רגליים, גב · לחיצת חזה: בלי התקדמות (70×8)");
  });

  it("isolates weight×reps so RTL keeps its order", () => {
    expect(briefLine(tHe, { lastMuscles: [], insights: [stall] })).toContain("⁦70×8⁩");
  });

  it("caps insights at 2, strongest first, and leaves out drop_off", () => {
    const line = briefLine(tEn, {
      lastMuscles: [],
      insights: [
        ins({ id: "o", kind: "overload_ready", severity: 1, exercise_name: "Squat", facts: { suggested_weight: 62.5 } }),
        ins({ id: "d", kind: "drop_off", severity: 3 }),
        ins({ id: "g", kind: "muscle_gap", severity: 2, facts: { muscle: "chest" } }),
        { ...stall, exercise_name: "Bench press" },
      ],
    });
    expect(strip(line)).toBe("Chest: no sets for two weeks · Bench press: no progress (70×8)");
  });

  it("uses the template, not the AI message", () => {
    const line = briefLine(tEn, {
      lastMuscles: [],
      insights: [ins({ id: "g", kind: "muscle_gap", message: "Long AI sentence", facts: { muscle: "legs" } })],
    });
    expect(line).toBe("Legs: no sets for two weeks");
  });

  it("falls back without the last set, and is null with nothing to say", () => {
    expect(briefLine(tEn, { lastMuscles: [], insights: [ins({ id: "s", kind: "stall", exercise_name: "Row" })] })).toBe("Row: no progress");
    expect(briefLine(tEn, { lastMuscles: ["other"], insights: [ins({ id: "d", kind: "drop_off" })] })).toBeNull();
  });
});
