// lib/clientFacts.ts — "חשוב לזכור" (0052_client_facts.sql): the short lines a
// trainer keeps about each client, app and offline alike (2026-12-05, Idan:
// "a trainer that has 10 clients, it's hard to remember which one has an
// injury, which one loves legs").
//
// Pure, so Vitest tests it without React Native: which lines belong to a
// client and in what order (limitations first: they're about safety), how a
// typed line is stored, and when the client's own questionnaire answer about
// injuries is offered as a line. Unit-tested in lib/clientFacts.test.ts.

export type FactKind = "limit" | "like" | "note";

/** Display and picker order: a limitation is the one thing never to miss. */
export const FACT_KINDS: readonly FactKind[] = ["limit", "like", "note"];

/** The table's own bound (0052: 1–120 characters). */
export const FACT_MAX_LENGTH = 120;

export type ClientFact = {
  id: string;
  client_id: string | null;
  managed_client_id: string | null;
  kind: FactKind;
  body: string;
  created_at: string;
};

export type FactSubject = { kind: "app" | "managed"; refId: string };

/** One client's lines: limitations, then likes, then the rest; oldest first
 * within a kind, so a line keeps its place when another is added. */
export function factsFor(facts: readonly ClientFact[], subject: FactSubject): ClientFact[] {
  return facts
    .filter((f) => (subject.kind === "app" ? f.client_id : f.managed_client_id) === subject.refId)
    .sort(
      (a, b) => FACT_KINDS.indexOf(a.kind) - FACT_KINDS.indexOf(b.kind) || a.created_at.localeCompare(b.created_at),
    );
}

/** A typed line as it's stored: one line, trimmed, runs of spaces collapsed. */
export function cleanFactBody(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** A longer text cut to fit one line: at a word break when there's one in
 * the second half, with "…" so it reads as shortened. */
export function fitFactBody(text: string): string {
  const clean = cleanFactBody(text);
  if (clean.length <= FACT_MAX_LENGTH) return clean;
  const cut = clean.slice(0, FACT_MAX_LENGTH - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > FACT_MAX_LENGTH / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** The client's questionnaire answer about injuries (app clients), offered as
 * a limitation while the trainer has written none: once there's a limitation
 * line, the trainer has decided what to keep. null = nothing to offer. */
export function intakeSuggestion(injuries: string | null | undefined, facts: readonly ClientFact[]): string | null {
  const text = fitFactBody(injuries ?? "");
  if (!text) return null;
  return facts.some((f) => f.kind === "limit") ? null : text;
}
