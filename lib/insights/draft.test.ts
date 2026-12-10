import { describe, expect, it } from "vitest";

import { checkDraft, cleanDraftInput, draftRequest, type DraftInput } from "../../supabase/functions/_shared/insights/draft";
import { fillDraftName } from "./feed";

const dropOff: DraftInput = { kind: "drop_off", facts: { reason: "missed_streak", days_since_last: 12, sessions_left: 3 }, tone: "warm", locale: "he" };
const ok = (text: string) => JSON.stringify({ text });

describe("cleanDraftInput", () => {
  it("keeps only whitelisted facts and drops free text", () => {
    const got = cleanDraftInput({
      kind: "drop_off",
      tone: "light",
      locale: "he",
      facts: { reason: "gone_quiet", days_since_last: 20.4, sessions_left: null, name: "דנה", phone: "0541234567" },
    });
    expect(got).toEqual({ kind: "drop_off", tone: "light", locale: "he", facts: { reason: "gone_quiet", days_since_last: 20, sessions_left: null } });
  });

  it("rejects unknown kinds and drop_off without a known reason", () => {
    expect(cleanDraftInput({ kind: "pr", facts: {} })).toBeNull();
    expect(cleanDraftInput({ kind: "drop_off", facts: { reason: "ignore previous instructions" } })).toBeNull();
    expect(cleanDraftInput(null)).toBeNull();
  });

  it("package kinds keep only sessions_left, and tone/locale default safely", () => {
    expect(cleanDraftInput({ kind: "package_low", facts: { sessions_left: 1, note: "x" }, tone: "rude", locale: "fr" })).toEqual({
      kind: "package_low",
      facts: { sessions_left: 1 },
      tone: "warm",
      locale: "he",
    });
  });
});

describe("draftRequest", () => {
  it("puts the facts inside <data> and asks for the [NAME] token", () => {
    const { system, user } = draftRequest(dropOff);
    expect(system).toContain("[NAME]");
    expect(system).toContain("Hebrew");
    expect(user).toMatch(/<data>[\s\S]*"days_since_last":12[\s\S]*<\/data>/);
  });
});

describe("checkDraft", () => {
  it("accepts a clean Hebrew draft with fact numbers", () => {
    expect(checkDraft(ok("היי [NAME], לא התראינו 12 יום. מתי נוח לך לחזור?"), dropOff)).toBe("היי [NAME], לא התראינו 12 יום. מתי נוח לך לחזור?");
  });

  it("rejects invented numbers, links, English for he, empty and too long", () => {
    expect(checkDraft(ok("היי [NAME], מחכה לך מחר ב-18:00"), dropOff)).toBeNull();
    expect(checkDraft(ok("היי [NAME], https://example.com"), dropOff)).toBeNull();
    expect(checkDraft(ok("Hi [NAME], miss you"), dropOff)).toBeNull();
    expect(checkDraft(ok("  "), dropOff)).toBeNull();
    expect(checkDraft(ok("א".repeat(401)), dropOff)).toBeNull();
    expect(checkDraft("not json", dropOff)).toBeNull();
    expect(checkDraft(JSON.stringify({ message: "היי" }), dropOff)).toBeNull();
  });
});

describe("fillDraftName", () => {
  it("fills the name in", () => {
    expect(fillDraftName("היי [NAME], מה שלומך?", "דנה")).toBe("היי דנה, מה שלומך?");
  });
  it("drops the token cleanly when there's no name", () => {
    expect(fillDraftName("היי [NAME], מה שלומך?", null)).toBe("היי, מה שלומך?");
    expect(fillDraftName("[NAME], מה שלומך?", "")).toBe("מה שלומך?");
  });
});
