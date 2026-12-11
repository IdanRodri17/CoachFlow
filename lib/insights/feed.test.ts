import { describe, expect, it } from "vitest";

import he from "../locales/he.json";
import en from "../locales/en.json";
import type { Database } from "../database.types";
import { insightText, limitFeed, mergeFeed, subjectKeyOf, type FeedInsight } from "./feed";

type AttentionRow = Database["public"]["Views"]["trainer_attention"]["Row"];

function att(kind: AttentionRow["kind"], subject: string, happened = "2026-12-09"): AttentionRow {
  return { kind, subject_key: subject, happened_at: happened } as AttentionRow;
}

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

/** A tiny t(): looks the key up in the locale and fills {{vars}}, with the
 * i18next plural suffixes the app uses (_one / _two / _other). */
function makeT(dict: Record<string, unknown>, lang: "he" | "en") {
  const rules = new Intl.PluralRules(lang);
  const get = (key: string): unknown => key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], dict);
  return (key: string, opts: Record<string, unknown> = {}) => {
    let s = get(key);
    if (s === undefined && typeof opts.count === "number") {
      s = get(`${key}_${rules.select(opts.count)}`) ?? get(`${key}_other`);
    }
    if (typeof s !== "string") throw new Error(`missing ${lang} key ${key}`);
    return s.replace(/\{\{(\w+)\}\}/g, (_, v) => String(opts[v]));
  };
}

describe("mergeFeed", () => {
  it("a drop_off insight replaces the risk row of the same client only", () => {
    const out = mergeFeed(
      [att("risk", "c1"), att("risk", "m:m2")],
      [ins({ id: "i1", kind: "drop_off", subject_key: "c1" })],
    );
    expect(out.map((e) => e.key)).toEqual(["i-i1", "a-risk-m:m2-2026-12-09"]);
  });

  it("a drop_off whose client trained since (no risk row) leaves the feed", () => {
    const out = mergeFeed([att("risk", "c2")], [ins({ id: "old", kind: "drop_off", subject_key: "c1" })]);
    expect(out.map((e) => e.key)).toEqual(["a-risk-c2-2026-12-09"]);
  });

  it("an answered drop_off keeps its client's risk row hidden, and isn't shown itself", () => {
    const out = mergeFeed(
      [att("risk", "c1"), att("risk", "c2")],
      [ins({ id: "done", kind: "drop_off", subject_key: "c1", status: "accepted" })],
    );
    expect(out.map((e) => e.key)).toEqual(["a-risk-c2-2026-12-09"]);
  });

  it("orders renewals, slipping clients, advice, then news", () => {
    const out = mergeFeed(
      [att("pr", "c9"), att("package_low", "c8"), att("package_used_up", "c7"), att("adjustment", "c6"), att("risk", "c5")],
      [
        ins({ id: "ov", kind: "overload_ready", severity: 1 }),
        ins({ id: "gap", kind: "muscle_gap" }),
        ins({ id: "drop", kind: "drop_off", severity: 3, subject_key: "c5" }),
      ],
    );
    expect(out.map((e) => (e.source === "attention" ? e.item.kind : e.item.kind))).toEqual([
      "package_used_up",
      "drop_off",
      "package_low",
      "muscle_gap",
      "adjustment",
      "overload_ready",
      "pr",
    ]);
  });

  it("within one rank, the newer day first, then the higher severity", () => {
    const out = mergeFeed(
      [],
      [
        ins({ id: "old", kind: "stall", severity: 3, computed_for: "2026-12-08" }),
        ins({ id: "low", kind: "stall", severity: 1, computed_for: "2026-12-10" }),
        ins({ id: "new", kind: "muscle_gap", severity: 2, computed_for: "2026-12-10" }),
      ],
    );
    expect(out.map((e) => e.key)).toEqual(["i-new", "i-low", "i-old"]);
  });

  it("subjectKeyOf matches trainer_attention's subject_key", () => {
    expect(subjectKeyOf({ client_id: "c1", managed_client_id: null })).toBe("c1");
    expect(subjectKeyOf({ client_id: null, managed_client_id: "m2" })).toBe("m:m2");
  });
});

describe("insightText", () => {
  const cases: FeedInsight[] = [
    ins({ id: "1", kind: "muscle_gap", facts: { variant: "zero_sets", muscle: "chest", sets_14d: 0, sets_28d: 4, workouts_14d: 3 } }),
    ins({ id: "2", kind: "muscle_gap", facts: { variant: "push_pull", muscle: "back", push_sets_28d: 18, pull_sets_28d: 4, ratio: 4.5 } }),
    ins({
      id: "3",
      kind: "stall",
      exercise_name: "לחיצת חזה",
      facts: { exercise_id: "e1", best_e1rm_recent: 88.7, best_e1rm_before: 88.7 },
    }),
    ins({
      id: "4",
      kind: "overload_ready",
      exercise_name: "סקוואט",
      facts: { exercise_id: "e2", weight: 70, target_reps: 8, sessions: 2, suggested_weight: 72.5 },
    }),
    ins({ id: "5", kind: "drop_off", facts: { reason: "missed_streak", days_since_last: 12, sessions_left: 0 } }),
    ins({ id: "6", kind: "drop_off", facts: { reason: "gone_quiet", days_since_last: 2, sessions_left: 1 } }),
  ];

  it("every kind renders in he and en with no missing key or {{var}}", () => {
    for (const [dict, lang] of [
      [he, "he"],
      [en, "en"],
    ] as const) {
      const t = makeT(dict, lang);
      for (const c of cases) {
        const { line, why } = insightText(t, c);
        expect(line.length, `${lang} ${c.kind} line`).toBeGreaterThan(0);
        expect(why.length, `${lang} ${c.kind} why`).toBeGreaterThan(0);
        expect(`${line} ${why}`).not.toMatch(/\{\{|undefined|NaN/);
      }
    }
  });

  it("the numbers in the why line come from facts", () => {
    const t = makeT(he, "he");
    expect(insightText(t, cases[0])).toEqual({
      line: "חזה: אין סטים כבר שבועיים",
      why: "3 אימונים בשבועיים · 4 סטים של חזה ב-4 שבועות",
    });
    expect(insightText(t, cases[3])).toEqual({
      line: "סקוואט: אפשר לעלות ל-72.5 ק״ג",
      why: "8 חזרות ב-70 ק״ג בשני האימונים האחרונים",
    });
    expect(insightText(t, cases[4]).why).toBe("12 ימים מהאימון האחרון · החבילה נגמרה");
    expect(insightText(t, cases[5]).why).toBe("יומיים מהאימון האחרון · נשאר אימון אחד בחבילה");
  });

  it("an LLM message (I5) replaces the line but not the why", () => {
    const t = makeT(en, "en");
    const out = insightText(t, { ...cases[2], message: "  Bench is stuck at 70×8.  " });
    expect(out.line).toBe("Bench is stuck at 70×8.");
    expect(out.why).toBe("Estimated 1RM 88.7 kg, vs 88.7 kg before");
  });

  it("odd facts don't crash: unknown muscle and missing numbers", () => {
    const t = makeT(en, "en");
    const out = insightText(t, ins({ id: "x", kind: "muscle_gap", facts: { muscle: "calves" } }));
    expect(out.line).toBe("—: no sets for two weeks");
    expect(insightText(t, ins({ id: "y", kind: "drop_off", facts: null })).why).toBe("");
  });
});

describe("limitFeed", () => {
  const feed = () =>
    mergeFeed(
      // c2's drop_off shows only while c2 has a live risk row (it replaces it).
      [att("package_used_up", "c9"), att("pr", "c8"), att("risk", "c2")],
      [
        ins({ id: "a", kind: "overload_ready", severity: 1, subject_key: "c1" }),
        ins({ id: "b", kind: "drop_off", severity: 3, subject_key: "c2" }),
        ins({ id: "c", kind: "stall", severity: 2, subject_key: "c3" }),
        ins({ id: "d", kind: "muscle_gap", severity: 2, subject_key: "c4" }),
        ins({ id: "e", kind: "muscle_gap", severity: 2, subject_key: "c5" }),
      ],
    );

  it("keeps every attention row and only the 3 strongest insights, in feed order", () => {
    const { visible, hidden } = limitFeed(feed());
    expect(visible.map((e) => e.key)).toEqual(["a-package_used_up-c9-2026-12-09", "i-b", "i-c", "i-d", "a-pr-c8-2026-12-09"]);
    expect(hidden).toBe(2);
  });

  it("shows everything when the cap is high enough", () => {
    expect(limitFeed(feed(), 10).hidden).toBe(0);
  });

  it("counts rows cut by maxRows as hidden too", () => {
    const { visible, hidden } = limitFeed(feed(), 3, 2);
    expect(visible).toHaveLength(2);
    expect(hidden).toBe(5);
  });
});
