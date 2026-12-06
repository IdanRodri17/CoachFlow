// lib/clientFacts.test.ts — "חשוב לזכור" rules (lib/clientFacts.ts).

import { describe, expect, it } from "vitest";

import {
  cleanFactBody,
  factsFor,
  fitFactBody,
  FACT_MAX_LENGTH,
  intakeSuggestion,
  type ClientFact,
} from "./clientFacts";

const fact = (over: Partial<ClientFact>): ClientFact => ({
  id: "f",
  client_id: null,
  managed_client_id: "m1",
  kind: "note",
  body: "x",
  created_at: "2026-12-05T10:00:00Z",
  ...over,
});

describe("factsFor", () => {
  it("keeps only the client's own lines, app and offline apart", () => {
    const facts = [
      fact({ id: "a", client_id: "c1", managed_client_id: null }),
      fact({ id: "b", managed_client_id: "m1" }),
      fact({ id: "c", managed_client_id: "m2" }),
      // An app client and an offline client never share an id, but a line
      // must match by the right column all the same.
      fact({ id: "d", client_id: "m1", managed_client_id: null }),
    ];
    expect(factsFor(facts, { kind: "app", refId: "c1" }).map((f) => f.id)).toEqual(["a"]);
    expect(factsFor(facts, { kind: "managed", refId: "m1" }).map((f) => f.id)).toEqual(["b"]);
    expect(factsFor(facts, { kind: "managed", refId: "zz" })).toEqual([]);
  });

  it("puts limitations first, then likes, then the rest; oldest first within a kind", () => {
    const facts = [
      fact({ id: "note", kind: "note", created_at: "2026-12-01T00:00:00Z" }),
      fact({ id: "like2", kind: "like", created_at: "2026-12-04T00:00:00Z" }),
      fact({ id: "limit2", kind: "limit", created_at: "2026-12-05T00:00:00Z" }),
      fact({ id: "like1", kind: "like", created_at: "2026-12-02T00:00:00Z" }),
      fact({ id: "limit1", kind: "limit", created_at: "2026-12-03T00:00:00Z" }),
    ];
    expect(factsFor(facts, { kind: "managed", refId: "m1" }).map((f) => f.id)).toEqual([
      "limit1",
      "limit2",
      "like1",
      "like2",
      "note",
    ]);
  });

  it("doesn't reorder the list it was given", () => {
    const facts = [fact({ id: "n", kind: "note" }), fact({ id: "l", kind: "limit" })];
    factsFor(facts, { kind: "managed", refId: "m1" });
    expect(facts.map((f) => f.id)).toEqual(["n", "l"]);
  });
});

describe("cleanFactBody / fitFactBody", () => {
  it("makes one trimmed line", () => {
    expect(cleanFactBody("  ברך   שמאל\n בלי קפיצות  ")).toBe("ברך שמאל בלי קפיצות");
    expect(cleanFactBody(" \n ")).toBe("");
  });

  it("leaves a line that fits as it is", () => {
    const text = "x".repeat(FACT_MAX_LENGTH);
    expect(fitFactBody(text)).toBe(text);
  });

  it("cuts a long text at a word break, with an ellipsis, within the limit", () => {
    const long = "כאבי גב תחתון אחרי לידה, רגישות בברך ימין, ".repeat(5);
    const fit = fitFactBody(long);
    expect(fit.length).toBeLessThanOrEqual(FACT_MAX_LENGTH);
    expect(fit.endsWith("…")).toBe(true);
    expect(fit.slice(0, -1).endsWith(" ")).toBe(false);
    expect(long.startsWith(fit.slice(0, -1))).toBe(true);
  });

  it("cuts mid-word when the text has no break late enough", () => {
    const fit = fitFactBody("y".repeat(200));
    expect(fit).toBe(`${"y".repeat(FACT_MAX_LENGTH - 1)}…`);
  });
});

describe("intakeSuggestion", () => {
  it("offers the questionnaire's injuries while there's no limitation line", () => {
    expect(intakeSuggestion("  כאבי גב תחתון ", [])).toBe("כאבי גב תחתון");
    expect(intakeSuggestion("כאבי גב תחתון", [fact({ kind: "like" }), fact({ kind: "note" })])).toBe("כאבי גב תחתון");
  });

  it("steps aside once the trainer has any limitation", () => {
    expect(intakeSuggestion("כאבי גב תחתון", [fact({ kind: "limit", body: "ברך שמאל" })])).toBeNull();
  });

  it("offers nothing without an answer", () => {
    expect(intakeSuggestion(null, [])).toBeNull();
    expect(intakeSuggestion(undefined, [])).toBeNull();
    expect(intakeSuggestion("   ", [])).toBeNull();
  });
});
