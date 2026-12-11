// lib/insights/feed.ts — I3: how the nightly insights (client_insights, 0054)
// join the trainer Home's "לתשומת לבך" feed (components/home/AttentionFeed.tsx).
//
// Pure, so it is tested (feed.test.ts) without Supabase:
//   - mergeFeed: one list of attention rows (trainer_attention, 0029) and
//     open insights, in one order. A `drop_off` insight is built from the same
//     client_risk row as the view's `risk` row, so it replaces that row for its
//     client: one line, with the same WhatsApp nudge, whose press is stored.
//   - insightText: the template line and the "why" line, from `facts`
//     (supabase/functions/_shared/insights/rules.ts). The LLM `message` (I5)
//     replaces the line when there is one; the "why" line always comes from
//     the numbers. The copy avoids the client's gender, as the feed does.

import type { Database, Json } from "../database.types";

type InsightRow = Database["public"]["Tables"]["client_insights"]["Row"];
type AttentionRow = Database["public"]["Views"]["trainer_attention"]["Row"];

export type InsightKind = InsightRow["kind"];

/** An open insight as the feed needs it. */
export type FeedInsight = Pick<
  InsightRow,
  "id" | "kind" | "client_id" | "managed_client_id" | "subject_ref" | "severity" | "message" | "computed_for"
> & {
  facts: Json;
  /** "<client id>" or "m:<managed id>", as trainer_attention's subject_key. */
  subject_key: string;
  /** The exercise's name, for stall / overload_ready (looked up by facts.exercise_id). */
  exercise_name: string | null;
  /** Missing or "open": on the feed. A drop_off the trainer decided in the
   * last week comes along only to keep its client's risk row hidden. */
  status?: InsightRow["status"];
};

export type FeedEntry =
  | { source: "attention"; key: string; item: AttentionRow }
  | { source: "insight"; key: string; item: FeedInsight };

/** Renewals first (money and a booked slot at stake), then who's slipping
 * away, then training advice, then news. */
const FEED_ORDER: Record<AttentionRow["kind"] | InsightKind, number> = {
  package_used_up: 0,
  risk: 1,
  drop_off: 1,
  package_low: 2,
  muscle_gap: 3,
  stall: 3,
  adjustment: 4,
  overload_ready: 5,
  pr: 6,
};

export function subjectKeyOf(row: { client_id: string | null; managed_client_id: string | null }): string {
  return row.client_id ?? `m:${row.managed_client_id}`;
}

export function mergeFeed(attention: AttentionRow[], insights: FeedInsight[]): FeedEntry[] {
  // The live risk rows say who is slipping away right now. A drop_off insight
  // is a snapshot from last night: once its client has trained (no risk row),
  // it's stale and leaves the feed. And a drop_off the trainer already
  // answered keeps the risk row hidden, or the same line came straight back.
  const atRisk = new Set(attention.filter((a) => a.kind === "risk").map((a) => a.subject_key ?? ""));
  const isOpen = (i: FeedInsight) => (i.status ?? "open") === "open";
  const shown = insights.filter((i) => isOpen(i) && (i.kind !== "drop_off" || atRisk.has(i.subject_key)));
  const dropOff = new Set(insights.filter((i) => i.kind === "drop_off").map((i) => i.subject_key));
  // Within one rank: the newer day first, then the higher severity.
  const entries: (FeedEntry & { order: number; day: string; severity: number })[] = [
    ...attention
      .filter((a) => !(a.kind === "risk" && dropOff.has(a.subject_key ?? "")))
      .map((a, i) => ({
        source: "attention" as const,
        key: `a-${a.kind}-${a.subject_key}-${a.happened_at ?? i}`,
        item: a,
        order: FEED_ORDER[a.kind],
        day: (a.happened_at ?? "").slice(0, 10),
        severity: 0,
      })),
    ...shown.map((ins) => ({
      source: "insight" as const,
      key: `i-${ins.id}`,
      item: ins,
      order: FEED_ORDER[ins.kind],
      day: ins.computed_for,
      severity: ins.severity,
    })),
  ];
  return entries
    .sort(
      (a, b) => a.order - b.order || b.day.localeCompare(a.day) || b.severity - a.severity || a.key.localeCompare(b.key),
    )
    .map(({ order: _o, day: _d, severity: _s, ...e }) => e as FeedEntry);
}

type T = (key: string, opts?: Record<string, unknown>) => string;

function obj(facts: Json): Record<string, unknown> {
  return facts && typeof facts === "object" && !Array.isArray(facts) ? (facts as Record<string, unknown>) : {};
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** 72.5 → "72.5", 70 → "70". */
function kg(v: number | null): string {
  if (v == null) return "—";
  return String(Math.round(v * 10) / 10);
}

const MUSCLES = ["legs", "glutes", "back", "chest", "shoulders", "arms", "core", "other"];

function muscleName(t: T, key: unknown): string {
  return typeof key === "string" && MUSCLES.includes(key) ? t(`exercises.muscles.${key}`) : "—";
}

/** The row's two lines. `line` is the LLM message when I5 wrote one. */
export function insightText(t: T, ins: FeedInsight): { line: string; why: string } {
  const f = obj(ins.facts);
  const exercise = ins.exercise_name ?? "—";
  let line = "";
  let why = "";

  switch (ins.kind) {
    case "muscle_gap":
      if (f.variant === "push_pull") {
        line = t("insights.pushPull.line");
        why = t("insights.pushPull.why", { push: num(f.push_sets_28d) ?? 0, pull: num(f.pull_sets_28d) ?? 0 });
      } else {
        line = t("insights.muscleGap.line", { muscle: muscleName(t, f.muscle) });
        why = t("insights.muscleGap.why", {
          count: num(f.workouts_14d) ?? 0,
          sets: num(f.sets_28d) ?? 0,
          muscle: muscleName(t, f.muscle),
        });
      }
      break;
    case "stall":
      line = t("insights.stall.line", { exercise });
      why = t("insights.stall.why", { recent: kg(num(f.best_e1rm_recent)), before: kg(num(f.best_e1rm_before)) });
      break;
    case "overload_ready":
      line = t("insights.overload.line", { exercise, weight: kg(num(f.suggested_weight)) });
      why = t("insights.overload.why", {
        reps: num(f.target_reps) ?? 0,
        weight: kg(num(f.weight)),
        count: num(f.sessions) ?? 2,
      });
      break;
    case "drop_off": {
      line = f.reason === "missed_streak" ? t("home.atRisk.missedStreak") : t("home.atRisk.goneQuiet");
      const days = num(f.days_since_last);
      const left = num(f.sessions_left);
      const parts: string[] = [];
      if (days != null) parts.push(t("insights.dropOff.days", { count: days }));
      if (left != null) parts.push(left > 0 ? t("insights.dropOff.left", { count: left }) : t("insights.dropOff.leftNone"));
      why = parts.join(" · ");
      break;
    }
  }
  return { line: ins.message?.trim() ? ins.message.trim() : line, why };
}

/** I6: put the client's first name where the AI draft wrote [NAME]. The name
 * is never sent to the model; it's filled in here, on the phone. No name →
 * the token and the space or comma next to it go. */
export function fillDraftName(text: string, name: string | null | undefined): string {
  const n = name?.trim();
  if (n) return text.split("[NAME]").join(n);
  return text
    .replace(/\s*\[NAME\]\s*([,!.]?)/g, "$1")
    .replace(/^[,!.]\s*/, "")
    .replace(/ +([,!.])/g, "$1")
    .trim();
}

/** How many insights the Home feed shows before "עוד N" (Idan, 2026-12-10:
 * a long list gets ignored). */
export const HOME_MAX_INSIGHTS = 3;

/**
 * The Home's short version of the feed: every attention row (renewals, PRs,
 * swaps — facts, not advice) and only the `maxInsights` strongest insights
 * across all clients, by severity, then the feed's own order. What's left
 * out is counted for the "עוד N" link. The rows keep mergeFeed's order.
 */
export function limitFeed(
  entries: FeedEntry[],
  maxInsights: number = HOME_MAX_INSIGHTS,
  maxRows: number = Infinity,
): { visible: FeedEntry[]; hidden: number } {
  const ranked = entries
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => e.source === "insight")
    .sort((a, b) => (b.e.item as FeedInsight).severity - (a.e.item as FeedInsight).severity || a.i - b.i)
    .slice(0, maxInsights);
  const keep = new Set(ranked.map(({ e }) => e.key));
  const visible = entries.filter((e) => e.source === "attention" || keep.has(e.key)).slice(0, maxRows);
  return { visible, hidden: entries.length - visible.length };
}
