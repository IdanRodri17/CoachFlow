// supabase/functions/compute-insights/index.ts — AI Insights steps I2 + I5
// (docs/AI_INSIGHTS.md §2.3, §4, §5, §6): the nightly job that writes
// client_insights (0054). The rules decide everything; the LLM only words it.
//
// For every trainer's active (non-archived) client, app or managed:
//   1. expire open insights older than 7 days;
//   2. build the subject's history: completed workouts of the last
//      HISTORY_DAYS (paged, the API stops at 1,000 rows), each set with its
//      exercise's muscle_key and the template's target_reps. The last
//      workout day also counts sessions marked done without a log;
//   3. run the pure rules (../_shared/insights/rules.ts) with the subject's
//      client_risk row, package and recent dismissals;
//   4. word the new rows with the LLM, only for trainers who opted in
//      (./phrase.ts; I5). Any failure leaves a row on its locale template;
//   5. insert what's new, skipping a kind that already has an open insight
//      for that subject (one open per kind, §4).
// Idempotent: a second run on the same local day adds nothing (step 5, and
// 0054's unique index behind it), and so calls the model for nothing.
//
// Dates: every day is Asia/Jerusalem, like client_risk and trainer_attention.
//
// AUTH: only the pg_cron job (0054's invoke_compute_insights) or a manual
// call with the cron secret gets past verify_cron_secret (0022).
// DEPLOY WITH --no-verify-jwt: this check replaces the gateway's JWT check,
// and pg_net sends no Authorization header:
//   npx supabase functions deploy compute-insights --no-verify-jwt --project-ref <ref>
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are injected automatically.
// ANTHROPIC_API_KEY is the secret nutrition-suggest already uses; without it
// step 4 is skipped and every row keeps its template.
//
// Response: a JSON summary (subjects, inserted, skipped_open, expired, and
// phrasing: consenting_trainers / attempted / phrased / failed).

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

import {
  insightsFor,
  type DismissedInsight,
  type InsightCandidate,
  type MuscleKey,
  type RiskEntry,
  type WorkoutEntry,
} from "../_shared/insights/rules.ts";
import { phraseInsights, type NewInsight, type PhraseSummary } from "./phrase.ts";

const TIME_ZONE = "Asia/Jerusalem";
/** How far back history goes; stall compares with sessions before the last 3. */
const HISTORY_DAYS = 120;
/** An open insight expires after this many days (§4). */
const EXPIRE_AFTER_DAYS = 7;
/** Dismissals older than this can't block anything (rules.ts DISMISS_COOLDOWN_DAYS). */
const DISMISS_LOOKBACK_DAYS = 21;
const PAGE = 1000;
const IN_CHUNK = 200;

const MUSCLE_KEYS: readonly string[] = ["legs", "glutes", "back", "chest", "shoulders", "arms", "core", "other"];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

/** "YYYY-MM-DD" of an instant, in Israel. */
function localDay(at: Date | string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    typeof at === "string" ? new Date(at) : at,
  );
}

function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
}

function chunks<T>(list: T[], size = IN_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// deno-lint-ignore no-explicit-any
type Query = any;

/** Every row of a query, a page at a time. `make` builds a fresh, ordered query. */
async function all<T>(make: () => Query): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await make().range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data as T[]));
    if (!data || data.length < PAGE) return rows;
  }
}

/** `all` over an `in` list, split so the URL stays short. */
async function allIn<T>(ids: string[], make: (chunk: string[]) => Query): Promise<T[]> {
  const out: T[] = [];
  for (const c of chunks(ids)) out.push(...(await all<T>(() => make(c))));
  return out;
}

type Subject = { trainerId: string; clientId: string | null; managedClientId: string | null };
const keyOf = (s: { client_id?: string | null; managed_client_id?: string | null; clientId?: string | null; managedClientId?: string | null }) => {
  const c = s.client_id ?? s.clientId ?? null;
  const m = s.managed_client_id ?? s.managedClientId ?? null;
  return c ? c : `m:${m}`;
};

type LogRow = { id: string; client_id: string | null; managed_client_id: string | null; scheduled_workout_id: string | null; completed_at: string };
type DoneRow = { client_id: string | null; managed_client_id: string | null; scheduled_date: string };
type SetRow = { workout_log_id: string; exercise_id: string; set_index: number; reps: number | null; weight: number | null };
type InsightRow = {
  trainer_id: string;
  client_id: string | null;
  managed_client_id: string | null;
  kind: InsightCandidate["kind"];
  subject_ref: string | null;
  status: string;
  decided_at: string | null;
};

async function run(supabase: SupabaseClient) {
  const today = localDay(new Date());
  const sinceInstant = new Date(Date.now() - (HISTORY_DAYS + 1) * 86_400_000).toISOString();

  // 1. Expire what has been open for 7 days.
  const { data: expired, error: expErr } = await supabase
    .from("client_insights")
    .update({ status: "expired" })
    .eq("status", "open")
    .lte("computed_for", addDays(today, -EXPIRE_AFTER_DAYS))
    .select("id");
  if (expErr) throw new Error(expErr.message);

  // 2. Who: every active subject of every trainer.
  const [appClients, managedClients] = await Promise.all([
    all<{ trainer_id: string; client_id: string }>(() =>
      supabase.from("trainer_clients").select("trainer_id, client_id").is("archived_at", null).order("id"),
    ),
    all<{ id: string; trainer_id: string }>(() =>
      supabase.from("managed_clients").select("id, trainer_id").is("archived_at", null).order("id"),
    ),
  ]);
  const subjects: Subject[] = [
    ...appClients.map((r) => ({ trainerId: r.trainer_id, clientId: r.client_id, managedClientId: null })),
    ...managedClients.map((r) => ({ trainerId: r.trainer_id, clientId: null, managedClientId: r.id })),
  ];
  if (subjects.length === 0) return { today, subjects: 0, inserted: 0, skipped_open: 0, expired: expired?.length ?? 0, phrasing: null };

  // Their workouts, sets, exercises and template targets.
  const appIds = [...new Set(appClients.map((r) => r.client_id))];
  const managedIds = [...new Set(managedClients.map((r) => r.id))];
  const logCols = "id, client_id, managed_client_id, scheduled_workout_id, completed_at";
  const logs = [
    ...(await allIn<LogRow>(appIds, (c) =>
      supabase.from("workout_logs").select(logCols).in("client_id", c).gte("completed_at", sinceInstant).order("id"),
    )),
    ...(await allIn<LogRow>(managedIds, (c) =>
      supabase.from("workout_logs").select(logCols).in("managed_client_id", c).gte("completed_at", sinceInstant).order("id"),
    )),
  ];
  const sets = await allIn<SetRow>(
    logs.map((l) => l.id),
    (c) => supabase.from("set_logs").select("workout_log_id, exercise_id, set_index, reps, weight").in("workout_log_id", c).order("id"),
  );
  const exerciseIds = [...new Set(sets.map((s) => s.exercise_id))];
  const exercises = await allIn<{ id: string; muscle_key: string | null }>(exerciseIds, (c) =>
    supabase.from("exercises").select("id, muscle_key").in("id", c).order("id"),
  );
  const muscleOf = new Map(
    exercises.map((e) => [e.id, (e.muscle_key && MUSCLE_KEYS.includes(e.muscle_key) ? e.muscle_key : null) as MuscleKey | null]),
  );
  const scheduledIds = [...new Set(logs.map((l) => l.scheduled_workout_id).filter((id): id is string => !!id))];
  const scheduled = await allIn<{ id: string; template_id: string | null }>(scheduledIds, (c) =>
    supabase.from("scheduled_workouts").select("id, template_id").in("id", c).order("id"),
  );
  const templateOf = new Map(scheduled.map((s) => [s.id, s.template_id]));
  const templateIds = [...new Set(scheduled.map((s) => s.template_id).filter((id): id is string => !!id))];
  const targets = await allIn<{ template_id: string; exercise_id: string; target_reps: number | null }>(templateIds, (c) =>
    supabase.from("template_exercises").select("template_id, exercise_id, target_reps").in("template_id", c).order("id"),
  );
  const targetOf = new Map(targets.map((t) => [`${t.template_id}:${t.exercise_id}`, t.target_reps]));

  const setsByLog = new Map<string, SetRow[]>();
  for (const s of sets) {
    const list = setsByLog.get(s.workout_log_id) ?? [];
    list.push(s);
    setsByLog.set(s.workout_log_id, list);
  }
  const workoutsBySubject = new Map<string, WorkoutEntry[]>();
  const lastDayBySubject = new Map<string, string>();
  for (const l of logs) {
    const key = keyOf(l);
    const day = localDay(l.completed_at);
    const template = l.scheduled_workout_id ? templateOf.get(l.scheduled_workout_id) ?? null : null;
    const entry: WorkoutEntry = {
      id: l.id,
      date: day,
      sets: (setsByLog.get(l.id) ?? [])
        .sort((a, b) => a.set_index - b.set_index)
        .map((s) => ({
          exerciseId: s.exercise_id,
          muscleKey: muscleOf.get(s.exercise_id) ?? null,
          reps: s.reps,
          weight: s.weight == null ? null : Number(s.weight),
          targetReps: template ? targetOf.get(`${template}:${s.exercise_id}`) ?? null : null,
        })),
    };
    const list = workoutsBySubject.get(key) ?? [];
    list.push(entry);
    workoutsBySubject.set(key, list);
    if (!lastDayBySubject.has(key) || lastDayBySubject.get(key)! < day) lastDayBySubject.set(key, day);
  }
  // A session the trainer marked done without a workout log is still the
  // client's last workout for days_since_last (bug round 2: on 2026-12-12 two
  // drop_off cards had no day count). scheduled_date is already a local day.
  const sinceDay = addDays(today, -(HISTORY_DAYS + 1));
  const doneCols = "client_id, managed_client_id, scheduled_date";
  const done = [
    ...(await allIn<DoneRow>(appIds, (c) =>
      supabase
        .from("scheduled_workouts")
        .select(doneCols)
        .eq("status", "completed")
        .in("client_id", c)
        .gte("scheduled_date", sinceDay)
        .order("id"),
    )),
    ...(await allIn<DoneRow>(managedIds, (c) =>
      supabase
        .from("scheduled_workouts")
        .select(doneCols)
        .eq("status", "completed")
        .in("managed_client_id", c)
        .gte("scheduled_date", sinceDay)
        .order("id"),
    )),
  ];
  for (const d of done) {
    const key = keyOf(d);
    if (!lastDayBySubject.has(key) || lastDayBySubject.get(key)! < d.scheduled_date) lastDayBySubject.set(key, d.scheduled_date);
  }

  // Risk, packages, and what's already open or recently dismissed.
  const [risk, packages, existing] = await Promise.all([
    all<{ trainer_id: string; client_id: string | null; managed_client_id: string | null; reason: RiskEntry["reason"] }>(() =>
      supabase.from("client_risk").select("trainer_id, client_id, managed_client_id, reason").order("subject_key"),
    ),
    all<{ trainer_id: string; client_id: string | null; managed_client_id: string | null; total_sessions: number; used_sessions: number }>(
      () => supabase.from("packages").select("trainer_id, client_id, managed_client_id, total_sessions, used_sessions").order("id"),
    ),
    Promise.all([
      all<InsightRow>(() =>
        supabase
          .from("client_insights")
          .select("trainer_id, client_id, managed_client_id, kind, subject_ref, status, decided_at")
          .eq("status", "open")
          .order("id"),
      ),
      all<InsightRow>(() =>
        supabase
          .from("client_insights")
          .select("trainer_id, client_id, managed_client_id, kind, subject_ref, status, decided_at")
          .in("status", ["dismissed", "accepted"])
          .gte("decided_at", new Date(Date.now() - (DISMISS_LOOKBACK_DAYS + 1) * 86_400_000).toISOString())
          .order("id"),
      ),
    ]).then(([open, dismissed]) => [...open, ...dismissed]),
  ]);
  const riskOf = new Map(risk.map((r) => [`${r.trainer_id}|${keyOf(r)}`, r.reason]));
  // total_sessions = 0 is a price with no package (pay per session), not a
  // package that ran out: leave sessionsLeft unknown for those (0057).
  const packageOf = new Map(
    packages
      .filter((p) => p.total_sessions > 0)
      .map((p) => [`${p.trainer_id}|${keyOf(p)}`, p.total_sessions - p.used_sessions]),
  );
  const openKinds = new Map<string, Set<string>>();
  const dismissedOf = new Map<string, DismissedInsight[]>();
  for (const e of existing) {
    const k = `${e.trainer_id}|${keyOf(e)}`;
    if (e.status === "open") {
      const set = openKinds.get(k) ?? new Set<string>();
      set.add(e.kind);
      openKinds.set(k, set);
    } else if (e.decided_at) {
      const list = dismissedOf.get(k) ?? [];
      list.push({
        kind: e.kind,
        subjectRef: e.subject_ref,
        decidedOn: localDay(e.decided_at),
        status: e.status === "accepted" ? "accepted" : "dismissed",
      });
      dismissedOf.set(k, list);
    }
  }

  // 3. Rules.
  const rows: NewInsight[] = [];
  let skippedOpen = 0;
  for (const s of subjects) {
    const subjectKey = keyOf(s);
    const k = `${s.trainerId}|${subjectKey}`;
    const reason = riskOf.get(k);
    const last = lastDayBySubject.get(subjectKey);
    const candidates = insightsFor(
      {
        today,
        workouts: workoutsBySubject.get(subjectKey) ?? [],
        risk: reason
          ? { reason, daysSinceLast: last ? daysBetween(today, last) : null, sessionsLeft: packageOf.get(k) ?? null }
          : null,
      },
      dismissedOf.get(k) ?? [],
    );
    for (const c of candidates) {
      if (openKinds.get(k)?.has(c.kind)) {
        skippedOpen += 1;
        continue;
      }
      rows.push({
        trainer_id: s.trainerId,
        client_id: s.clientId,
        managed_client_id: s.managedClientId,
        kind: c.kind,
        subject_ref: c.subjectRef,
        severity: c.severity,
        facts: c.facts,
        computed_for: today,
      });
    }
  }

  // 4. Wording, for trainers who opted in. Never fails the run.
  let phrasing: PhraseSummary | { error: string } | null = null;
  try {
    phrasing = await phraseInsights(supabase, rows);
  } catch (e) {
    for (const r of rows) {
      r.message = null;
      r.suggested_exercise_id = null;
      r.model = null;
    }
    phrasing = { error: e instanceof Error ? e.message : String(e) };
  }

  // 5. Insert what's new.

  // A batch insert fails whole on one duplicate (a second run racing this
  // one); then fall back to one row at a time and skip the duplicates.
  let inserted = 0;
  for (const batch of chunks(rows, 500)) {
    const { error } = await supabase.from("client_insights").insert(batch);
    if (!error) {
      inserted += batch.length;
      continue;
    }
    if (error.code !== "23505") throw new Error(error.message);
    for (const row of batch) {
      const { error: rowErr } = await supabase.from("client_insights").insert(row);
      if (!rowErr) inserted += 1;
      else if (rowErr.code !== "23505") throw new Error(rowErr.message);
    }
  }

  return { today, subjects: subjects.length, inserted, skipped_open: skippedOpen, expired: expired?.length ?? 0, phrasing };
}

Deno.serve(async (req) => {
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const { data: authorized, error: authErr } = await supabase.rpc("verify_cron_secret", {
    p_secret: req.headers.get("x-cron-secret") ?? "",
  });
  if (authErr) return json({ error: `cron secret check failed: ${authErr.message}` }, 500);
  if (!authorized) return json({ error: "Forbidden" }, 401);

  try {
    return json(await run(supabase));
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
