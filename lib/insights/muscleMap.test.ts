import { describe, expect, it } from "vitest";

import { MUSCLE_GAP_WINDOW_DAYS } from "../../supabase/functions/_shared/insights/rules";
import { levelOf, MAP_OK_SETS, MAP_WINDOW_DAYS, mapWindowStart, muscleStats } from "./muscleMap";

const TODAY = "2026-12-10";

describe("muscleStats", () => {
  it("counts working sets per muscle in the 14-day window, with the last day", () => {
    const stats = muscleStats(
      [
        { date: "2026-12-10", muscleKey: "chest", reps: 8 },
        { date: "2026-12-04", muscleKey: "chest", reps: 8 },
        { date: "2026-11-27", muscleKey: "chest", reps: 8 }, // day 13: still in
        { date: "2026-11-26", muscleKey: "chest", reps: 8 }, // day 14: out
        { date: "2026-12-11", muscleKey: "chest", reps: 8 }, // tomorrow: out
        { date: "2026-12-09", muscleKey: "legs", reps: 0 }, // not a working set
        { date: "2026-12-09", muscleKey: "legs", reps: null },
        { date: "2026-12-09", muscleKey: "other", reps: 10 }, // not drawn
        { date: "2026-12-09", muscleKey: null, reps: 10 }, // free-text label
      ],
      TODAY,
    );
    expect(stats.chest).toEqual({ sets: 3, lastDate: "2026-12-10", level: "low" });
    expect(stats.legs).toEqual({ sets: 0, lastDate: null, level: "none" });
    expect(Object.keys(stats)).not.toContain("other");
  });

  it("uses the same window as the muscle_gap rule", () => {
    expect(MAP_WINDOW_DAYS).toBe(MUSCLE_GAP_WINDOW_DAYS);
    expect(mapWindowStart(TODAY)).toBe("2026-11-27");
  });

  it("levels: 0 none, under the bar low, at the bar ok", () => {
    expect(levelOf(0)).toBe("none");
    expect(levelOf(1)).toBe("low");
    expect(levelOf(MAP_OK_SETS - 1)).toBe("low");
    expect(levelOf(MAP_OK_SETS)).toBe("ok");
  });
});
