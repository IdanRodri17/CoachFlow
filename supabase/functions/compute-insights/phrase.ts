// supabase/functions/compute-insights/phrase.ts — AI Insights step I5
// (docs/AI_INSIGHTS.md §6): the nightly job's LLM layer. It runs after the
// rules have built the night's new rows and before they're inserted, and only
// ever adds `message` / `suggested_exercise_id` / `model` to a row.
//
// Who: only trainers with profiles.ai_insights_consent_at set (0055). For
// everyone else nothing is sent and the app shows the locale templates.
//
// What is sent, per insight (and nothing else): the kind, its facts (numbers
// and muscle keys), the exercise's name for stall / overload_ready, up to 15
// of the trainer's own exercise names for that muscle, and the client's
// "חשוב לזכור" lines of kind 'limit'. Never a name, phone or email.
//
// Never fails the run: no key, a refusal, a timeout, a bad answer or any
// other error just leaves the row on its template. The checks themselves are
// pure and tested (../_shared/insights/phrasing.ts, checkPhrasing).
//
// Bounded: at most PER_TRAINER rows per trainer and PER_RUN per night, most
// severe first, and no new call starts after BUDGET_MS, so the function stays
// well inside its time limit. These calls don't count against the trainer's
// on-demand AI cap (consume_ai_call, 0040): that cap is for what they ask for.

import Anthropic from "npm:@anthropic-ai/sdk@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

import {
  checkPhrasing,
  MAX_CANDIDATES,
  MAX_LIMIT_LINES,
  MODELS,
  PHRASING_SCHEMA,
  phrasingRequest,
  type Candidate,
  type PhrasingInput,
  type PhrasingKind,
} from "../_shared/insights/phrasing.ts";

const PER_TRAINER = 40;
const PER_RUN = 300;
const CONCURRENCY = 6;
const BUDGET_MS = 90_000;
const IN_CHUNK = 200;
const PAGE = 1000;

/** A row compute-insights is about to insert. */
export type NewInsight = {
  trainer_id: string;
  client_id: string | null;
  managed_client_id: string | null;
  kind: PhrasingKind;
  subject_ref: string | null;
  severity: number;
  facts: Record<string, unknown>;
  computed_for: string;
  message?: string | null;
  suggested_exercise_id?: string | null;
  model?: string | null;
};

export type PhraseSummary = { consenting_trainers: number; attempted: number; phrased: number; failed: number };

const NONE: PhraseSummary = { consenting_trainers: 0, attempted: 0, phrased: 0, failed: 0 };

// deno-lint-ignore no-explicit-any
type Query = any;

/** Every row of `make(chunk)` for each chunk of ids, a page at a time (the API stops at 1,000). */
async function inChunks<T>(ids: string[], make: (chunk: string[]) => Query): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += IN_CHUNK) {
    const chunk = ids.slice(i, i + IN_CHUNK);
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await make(chunk).range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      out.push(...((data ?? []) as T[]));
      if (!data || data.length < PAGE) break;
    }
  }
  return out;
}

const subjectKey = (r: { client_id: string | null; managed_client_id: string | null }) =>
  r.client_id ? r.client_id : `m:${r.managed_client_id}`;

/** Fills in message / suggested_exercise_id / model where it can. Mutates `rows`. */
export async function phraseInsights(supabase: SupabaseClient, rows: NewInsight[]): Promise<PhraseSummary> {
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey || rows.length === 0) return NONE;

  // 1. Consenting trainers among tonight's rows, with their language.
  const trainerIds = [...new Set(rows.map((r) => r.trainer_id))];
  const profiles = await inChunks<{ id: string; locale: string | null }>(trainerIds, (c) =>
    supabase
      .from("profiles")
      .select("id, locale")
      .in("id", c)
      .eq("role", "trainer")
      .not("ai_insights_consent_at", "is", null)
      .order("id"),
  );
  if (profiles.length === 0) return NONE;
  const localeOf = new Map(profiles.map((p) => [p.id, (p.locale ?? "he").startsWith("en") ? ("en" as const) : ("he" as const)]));

  // 2. Which rows: most severe first, capped per trainer and per run.
  const perTrainer = new Map<string, number>();
  const picked = rows
    .filter((r) => localeOf.has(r.trainer_id))
    .sort((a, b) => b.severity - a.severity)
    .filter((r) => {
      const n = perTrainer.get(r.trainer_id) ?? 0;
      if (n >= PER_TRAINER) return false;
      perTrainer.set(r.trainer_id, n + 1);
      return true;
    })
    .slice(0, PER_RUN);
  if (picked.length === 0) return { ...NONE, consenting_trainers: profiles.length };

  // 3. Their exercise libraries and the subjects' limit lines.
  const consenting = [...localeOf.keys()];
  const exercises = await inChunks<{ id: string; trainer_id: string; name: string; muscle_key: string | null }>(consenting, (c) =>
    supabase.from("exercises").select("id, trainer_id, name, muscle_key").in("trainer_id", c).order("id"),
  );
  const nameOf = new Map(exercises.map((e) => [e.id, e.name]));
  const byMuscle = new Map<string, Candidate[]>();
  for (const e of exercises) {
    if (!e.muscle_key) continue;
    const k = `${e.trainer_id}|${e.muscle_key}`;
    const list = byMuscle.get(k) ?? [];
    list.push({ id: e.id, name: e.name });
    byMuscle.set(k, list);
  }
  for (const list of byMuscle.values()) list.sort((a, b) => a.name.localeCompare(b.name));

  const appIds = [...new Set(picked.map((r) => r.client_id).filter((id): id is string => !!id))];
  const managedIds = [...new Set(picked.map((r) => r.managed_client_id).filter((id): id is string => !!id))];
  type FactRow = { trainer_id: string; client_id: string | null; managed_client_id: string | null; body: string };
  const limitRows = [
    ...(await inChunks<FactRow>(appIds, (c) =>
      supabase.from("client_facts").select("trainer_id, client_id, managed_client_id, body").eq("kind", "limit").in("client_id", c).order("created_at").order("id"),
    )),
    ...(await inChunks<FactRow>(managedIds, (c) =>
      supabase
        .from("client_facts")
        .select("trainer_id, client_id, managed_client_id, body")
        .eq("kind", "limit")
        .in("managed_client_id", c)
        .order("created_at")
        .order("id"),
    )),
  ];
  const limitsOf = new Map<string, string[]>();
  for (const f of limitRows) {
    const k = `${f.trainer_id}|${subjectKey(f)}`;
    const list = limitsOf.get(k) ?? [];
    if (list.length < MAX_LIMIT_LINES) list.push(f.body);
    limitsOf.set(k, list);
  }

  // 4. One call per row, a few at a time.
  const anthropic = new Anthropic({ apiKey, maxRetries: 1, timeout: 30_000 });
  const deadline = Date.now() + BUDGET_MS;
  const summary: PhraseSummary = { consenting_trainers: profiles.length, attempted: 0, phrased: 0, failed: 0 };

  const inputFor = (r: NewInsight): PhrasingInput => {
    const exerciseId = typeof r.facts.exercise_id === "string" ? r.facts.exercise_id : null;
    const muscle = typeof r.facts.muscle === "string" ? r.facts.muscle : null;
    let candidates: Candidate[] = [];
    if ((r.kind === "muscle_gap" || r.kind === "stall") && muscle && muscle !== "other") {
      candidates = (byMuscle.get(`${r.trainer_id}|${muscle}`) ?? []).filter((c) => c.id !== exerciseId).slice(0, MAX_CANDIDATES);
    }
    return {
      kind: r.kind,
      facts: r.facts,
      exerciseName: exerciseId ? nameOf.get(exerciseId) ?? null : null,
      candidates,
      limits: limitsOf.get(`${r.trainer_id}|${subjectKey(r)}`) ?? [],
      locale: localeOf.get(r.trainer_id) ?? "he",
    };
  };

  const phraseOne = async (r: NewInsight) => {
    const input = inputFor(r);
    const { system, user } = phrasingRequest(input);
    summary.attempted += 1;
    try {
      const res = await anthropic.messages.create({
        model: MODELS.phrasing,
        max_tokens: 1024,
        output_config: { effort: "low", format: { type: "json_schema", schema: PHRASING_SCHEMA } },
        system,
        messages: [{ role: "user", content: user }],
      });
      // A refusal or a cut-off answer is not a usable answer.
      if (res.stop_reason !== "end_turn") {
        summary.failed += 1;
        return;
      }
      const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
      const ok = checkPhrasing(text, input);
      if (!ok) {
        summary.failed += 1;
        return;
      }
      r.message = ok.message;
      r.suggested_exercise_id = ok.suggestedExerciseId;
      r.model = MODELS.phrasing;
      summary.phrased += 1;
    } catch {
      summary.failed += 1;
    }
  };

  let next = 0;
  const worker = async () => {
    while (next < picked.length && Date.now() < deadline) {
      const r = picked[next++];
      await phraseOne(r);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, picked.length) }, worker));
  return summary;
}
