// lib/queries.ts — queries more than one screen reads, defined once.
//
// WHY: two screens sharing a key must also share its queryFn, or whichever
// fetched first decides the cached shape for both (the qk.templates.list
// clash, fixed in D29a). A shared query lives here as TanStack's
// queryOptions({ queryKey, queryFn }) and every screen imports it instead of
// re-writing the select.

import { queryOptions, type QueryClient } from "@tanstack/react-query";

import { qk } from "./queryKeys";
import { supabase } from "./supabase";
import type { Database } from "./database.types";
import type { ClientFact } from "./clientFacts";
import { sessionMuscles } from "./insights/brief";
import { subjectKeyOf, type FeedInsight } from "./insights/feed";

/** "חשוב לזכור" (0052): every line the trainer keeps, about all their clients.
 * RLS returns only the caller's own rows (a client gets none); screens pick
 * one client's lines with lib/clientFacts.ts factsFor. A trainer keeps a
 * handful per client, so one small list serves the client card, the Home,
 * the schedule form and workout mode. */
export function clientFactsQuery() {
  return queryOptions({
    queryKey: qk.clientFacts.all,
    queryFn: async (): Promise<ClientFact[]> => {
      const { data, error } = await supabase
        .from("client_facts")
        .select("id, client_id, managed_client_id, kind, body, created_at")
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data;
    },
  });
}

export type AttentionItem = Database["public"]["Views"]["trainer_attention"]["Row"];

/** Renewals first (money and a booked slot at stake), then risk, then news. */
const ATTENTION_ORDER: Record<AttentionItem["kind"], number> = {
  package_used_up: 0,
  risk: 1,
  package_low: 2,
  adjustment: 3,
  pr: 4,
};

/** trainer_attention (0029), sorted: the trainer Home's "לתשומת לבך" and the
 * clients list's risk / package chips. RLS returns only the caller's rows. */
export const attentionQuery = queryOptions({
  queryKey: qk.scheduledTrainer.attention,
  queryFn: async (): Promise<AttentionItem[]> => {
    const { data, error } = await supabase.from("trainer_attention").select("*");
    if (error) throw error;
    return [...data].sort(
      (a, b) =>
        ATTENTION_ORDER[a.kind] - ATTENTION_ORDER[b.kind] || (b.happened_at ?? "").localeCompare(a.happened_at ?? ""),
    );
  },
});

/** I3: the open insights the nightly compute-insights wrote (0054), with the
 * exercise's name for stall / overload_ready. RLS returns only the caller's
 * rows (a client gets none); lib/insights/feed.ts merges them into the feed. */
export const openInsightsQuery = queryOptions({
  queryKey: qk.insights.open,
  queryFn: async (): Promise<FeedInsight[]> => {
    const { data, error } = await supabase
      .from("client_insights")
      .select("id, kind, client_id, managed_client_id, subject_ref, severity, message, computed_for, facts, status")
      // Open insights, plus drop_offs answered in the last week: mergeFeed
      // uses those only to keep that client's risk row from coming back.
      .or(`status.eq.open,and(kind.eq.drop_off,decided_at.gte.${new Date(Date.now() - 7 * 86_400_000).toISOString()})`);
    if (error) throw error;

    const exerciseIds = [
      ...new Set(
        data
          .map((r) => (r.facts && typeof r.facts === "object" && !Array.isArray(r.facts) ? r.facts.exercise_id : null))
          .filter((id): id is string => typeof id === "string"),
      ),
    ];
    const names = new Map<string, string>();
    if (exerciseIds.length > 0) {
      const ex = await supabase.from("exercises").select("id, name").in("id", exerciseIds);
      if (ex.error) throw ex.error;
      for (const e of ex.data) names.set(e.id, e.name);
    }
    return data.map((r) => {
      const facts = r.facts && typeof r.facts === "object" && !Array.isArray(r.facts) ? r.facts : {};
      const exId = typeof facts.exercise_id === "string" ? facts.exercise_id : null;
      return { ...r, subject_key: subjectKeyOf(r), exercise_name: exId ? (names.get(exId) ?? null) : null };
    });
  },
});

/** I3: the trainer's answer to an insight. RLS (0054) lets only the owner
 * move an open row to accepted or dismissed; every answer is kept, since the
 * acceptance rate per kind is how a rule is judged. A row that is no longer
 * open matches nothing, which is fine: it's already off the feed. */
export async function decideInsight(id: string, status: "accepted" | "dismissed"): Promise<void> {
  const { error } = await supabase
    .from("client_insights")
    .update({ status, decided_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "open");
  if (error) throw error;
}

/** The template a muscle_gap's "להוסיף תרגיל" opens: the client's next
 * scheduled workout's, else the last one they had. Null when they have none. */
export async function insightTemplateFor(subject: { client_id: string | null; managed_client_id: string | null }, today: string) {
  const base = () => {
    const q = supabase.from("scheduled_workouts").select("template_id, scheduled_date").not("template_id", "is", null);
    return subject.client_id ? q.eq("client_id", subject.client_id) : q.eq("managed_client_id", subject.managed_client_id ?? "");
  };
  const next = await base().eq("status", "scheduled").gte("scheduled_date", today).order("scheduled_date").limit(1);
  if (next.error) throw next.error;
  if (next.data[0]?.template_id) return next.data[0].template_id;
  const last = await base().lte("scheduled_date", today).order("scheduled_date", { ascending: false }).limit(1);
  if (last.error) throw last.error;
  return last.data[0]?.template_id ?? null;
}

export type Owed = { count: number; amount: number };

/** Money owed per client, all time: completed sessions not marked paid × the
 * package's price per session (sessions without a price owe nothing shown).
 * Keyed like the views' subject_key: client id, or "m:" + managed id. The
 * clients list's "₪ לתשלום" chip and Money's "לא שולם" list. */
export function owedQuery(trainerId: string) {
  return queryOptions({
    queryKey: qk.scheduledTrainer.owed,
    queryFn: async (): Promise<Map<string, Owed>> => {
      const [unpaidRes, pkgRes] = await Promise.all([
        supabase
          .from("scheduled_workouts")
          .select("client_id, managed_client_id, price")
          .eq("trainer_id", trainerId)
          .eq("status", "completed")
          .eq("paid", false),
        supabase.from("packages").select("client_id, managed_client_id, price_per_session").eq("trainer_id", trainerId),
      ]);
      if (unpaidRes.error) throw unpaidRes.error;
      if (pkgRes.error) throw pkgRes.error;
      const price = new Map<string, number>();
      pkgRes.data.forEach((p) => {
        if (p.price_per_session != null) price.set(p.client_id ?? `m:${p.managed_client_id}`, p.price_per_session);
      });
      const out = new Map<string, Owed>();
      unpaidRes.data.forEach((w) => {
        const key = w.client_id ?? `m:${w.managed_client_id}`;
        // U8 (0049): the price it was done at; the package's only when it had none.
        const p = w.price ?? price.get(key);
        if (p == null) return;
        const cur = out.get(key) ?? { count: 0, amount: 0 };
        out.set(key, { count: cur.count + 1, amount: cur.amount + p });
      });
      return out;
    },
  });
}

/** The client's current streak: client_streaks has one row per trainer, the
 * client screens show the best run (Today's week strip, Progress, Profile). */
export function clientStreakQuery(clientId: string) {
  return queryOptions({
    queryKey: qk.clientStreak.own(clientId),
    queryFn: async (): Promise<number> => {
      const { data, error } = await supabase.from("client_streaks").select("current_streak").eq("client_id", clientId);
      if (error) throw error;
      return Math.max(0, ...data.map((r) => r.current_streak));
    },
  });
}

export type OwnPackage = { total_sessions: number; used_sessions: number };

/** The signed-in client's session package — Today and Profile. A client who
 * has had two trainers has a package with each (RLS shows both), so the
 * newest one is shown: the current trainer's. A single-row read errored on
 * two rows and left both screens without a package. */
export function ownPackageQuery(clientId: string) {
  return queryOptions({
    queryKey: qk.package.own(clientId),
    queryFn: async (): Promise<OwnPackage | null> => {
      const { data, error } = await supabase
        .from("packages")
        .select("total_sessions, used_sessions")
        .eq("client_id", clientId)
        .order("created_at", { ascending: false })
        .limit(1);
      if (error) throw error;
      return data[0] ?? null;
    },
  });
}

export type TodaySession = {
  id: string;
  client_id: string | null;
  managed_client_id: string | null;
  template_id: string | null;
  scheduled_time: string | null;
  status: "scheduled" | "completed";
  with_trainer: boolean;
  /** null: a free workout (no template); the screens say so. */
  template_name: string | null;
};

/** The trainer's sessions on one day, in time order, with template names — the
 * trainer Home's "היום" and quick-add's "מחכה לך". Under scheduled-trainer, so
 * every schedule mutation refreshes it. */
export function todaySessionsQuery(trainerId: string, date: string) {
  return queryOptions({
    queryKey: qk.scheduledTrainer.today(date),
    queryFn: async (): Promise<TodaySession[]> => {
      const { data, error } = await supabase
        .from("scheduled_workouts")
        .select("id, client_id, managed_client_id, template_id, scheduled_time, status, with_trainer")
        .eq("trainer_id", trainerId)
        .eq("scheduled_date", date)
        .order("scheduled_time", { ascending: true, nullsFirst: false });
      if (error) throw error;
      const tplIds = [...new Set(data.map((x) => x.template_id).filter(Boolean) as string[])];
      const names = new Map<string, string>();
      if (tplIds.length > 0) {
        const { data: tpls } = await supabase.from("workout_templates").select("id, name").in("id", tplIds);
        tpls?.forEach((tpl) => names.set(tpl.id, tpl.name));
      }
      return data.map((x) => ({ ...x, template_name: x.template_id ? (names.get(x.template_id) ?? null) : null }));
    },
  });
}

/** The five clients with the most sessions in the last 30 days (up to today),
 * as subject keys — quick-add's "קביעה מהירה ל…". */
export function frequentClientsQuery(trainerId: string, from: string, to: string) {
  return queryOptions({
    queryKey: qk.scheduledTrainer.frequent(from),
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await supabase
        .from("scheduled_workouts")
        .select("client_id, managed_client_id")
        .eq("trainer_id", trainerId)
        .gte("scheduled_date", from)
        .lte("scheduled_date", to);
      if (error) throw error;
      const count = new Map<string, number>();
      data.forEach((w) => {
        const key = w.client_id ?? `m:${w.managed_client_id}`;
        count.set(key, (count.get(key) ?? 0) + 1);
      });
      return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([key]) => key);
    },
  });
}

export type ClientContext = {
  /** The intake answers that matter at session time (app clients). */
  intake: { goals: string | null; injuries: string | null } | null;
  pkg: { total_sessions: number; used_sessions: number } | null;
  /** The last logged workout: by an app client, or by the trainer for an offline one. */
  last: {
    id: string;
    completedAt: string;
    effort: number | null;
    note: string | null;
    minutes: number | null;
    templateName: string | null;
    sets: number;
    /** The muscle_keys trained, most working sets first (pre-workout brief). */
    muscles: string[];
    prs: { exercise: string; weight: number | null; reps: number | null }[];
    changes: { action: "skipped" | "swapped"; exercise: string; swappedFor: string | null; reason: string | null }[];
  } | null;
};

/** The client at session time (DESIGN.md §8, roadmap V26): intake goal and
 * injuries, the last completed session (effort, note, duration, sets, PRs,
 * swaps/skips with reasons) and the package balance. The trainer Home's
 * next-up card and the client card (D26b) both read it. Offline clients have
 * no intake; their last workout is the one the trainer logged (V17). */
export function clientContextQuery(kind: "app" | "managed", refId: string) {
  return queryOptions({
    queryKey: qk.clientContext.subject(kind, refId),
    queryFn: async (): Promise<ClientContext> => {
      const [intakeRes, logRes, pkgRes] = await Promise.all([
        kind === "app"
          ? supabase.from("profiles").select("intake").eq("id", refId).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        // V17: an offline client's workouts are logged by the trainer.
        supabase
          .from("workout_logs")
          .select("id, scheduled_workout_id, completed_at, effort_rating, client_note, duration_seconds")
          .eq(kind === "app" ? "client_id" : "managed_client_id", refId)
          .order("completed_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from("packages")
          .select("total_sessions, used_sessions")
          .eq(kind === "app" ? "client_id" : "managed_client_id", refId)
          .maybeSingle(),
      ]);
      if (intakeRes.error) throw intakeRes.error;
      if (logRes.error) throw logRes.error;
      if (pkgRes.error) throw pkgRes.error;

      // intake is client-written jsonb: only strings count.
      const raw = (intakeRes.data?.intake ?? null) as Record<string, unknown> | null;
      const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
      const intake = raw ? { goals: text(raw.goals), injuries: text(raw.injuries) } : null;

      const log = logRes.data;
      if (!log) return { intake, pkg: pkgRes.data, last: null };

      const [swRes, setsRes, adjRes] = await Promise.all([
        // An own workout (0047) has no scheduled session, so no template.
        log.scheduled_workout_id
          ? supabase.from("scheduled_workouts").select("template_id").eq("id", log.scheduled_workout_id).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        supabase.from("set_logs").select("exercise_id, reps, weight, is_pr").eq("workout_log_id", log.id),
        supabase
          .from("exercise_adjustments")
          .select("action, exercise_id, swapped_for_exercise_id, reason")
          .eq("workout_log_id", log.id),
      ]);
      if (setsRes.error) throw setsRes.error;
      if (adjRes.error) throw adjRes.error;

      const prSets = setsRes.data.filter((s) => s.is_pr);
      const exIds = [
        ...new Set([
          ...setsRes.data.map((s) => s.exercise_id),
          ...adjRes.data.flatMap((a) => [a.exercise_id, a.swapped_for_exercise_id].filter(Boolean) as string[]),
        ]),
      ];
      const [tplRes, exRes] = await Promise.all([
        swRes.data?.template_id
          ? supabase.from("workout_templates").select("name").eq("id", swRes.data.template_id).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        exIds.length > 0
          ? supabase.from("exercises").select("id, name, muscle_key").in("id", exIds)
          : Promise.resolve({ data: [] as { id: string; name: string; muscle_key: string | null }[], error: null }),
      ]);
      const exName = new Map((exRes.data ?? []).map((e) => [e.id, e.name]));
      const muscleOf = new Map((exRes.data ?? []).map((e) => [e.id, e.muscle_key]));

      return {
        intake,
        pkg: pkgRes.data,
        last: {
          id: log.id,
          completedAt: log.completed_at,
          effort: log.effort_rating,
          note: log.client_note,
          minutes: log.duration_seconds != null ? Math.round(log.duration_seconds / 60) : null,
          templateName: tplRes.data?.name ?? null,
          sets: setsRes.data.length,
          muscles: sessionMuscles(setsRes.data, muscleOf),
          prs: prSets.map((s) => ({ exercise: exName.get(s.exercise_id) ?? "—", weight: s.weight, reps: s.reps })),
          changes: adjRes.data.map((a) => ({
            action: a.action,
            exercise: exName.get(a.exercise_id) ?? "—",
            swappedFor: a.swapped_for_exercise_id ? (exName.get(a.swapped_for_exercise_id) ?? null) : null,
            reason: a.reason,
          })),
        },
      };
    },
  });
}

/** Everything a completed (or un-completed) session moves: the schedule, the
 * package balance, money, the at-risk list, the streak, the client card and
 * Home's next-up context. One list, so the calendar, Home and the group sheet
 * refresh the same things (they used to differ, and the client card showed an
 * old package balance after "סימון כבוצע"). */
export function invalidateAfterCompletion(queryClient: QueryClient): void {
  for (const queryKey of [
    qk.scheduledTrainer.all,
    qk.package.all,
    qk.money.all,
    qk.clientRisk.all,
    qk.clientStreak.all,
    qk.clientDetail.all,
    qk.clientContext.all,
  ]) {
    queryClient.invalidateQueries({ queryKey });
  }
}

// ---------------------------------------------------------------------------
// Two-step creates (lib/createThen.ts, bug round 2): the first rows and their
// undo. Deleting a client or a template made a moment ago takes its package,
// sessions or exercises with it (on delete cascade).
// ---------------------------------------------------------------------------

/** A new offline client (managed_clients). Returns its id. */
export async function insertManagedClient(fields: { trainer_id: string; name: string; phone?: string | null }): Promise<string> {
  const { data, error } = await supabase.from("managed_clients").insert(fields).select("id").single();
  if (error) throw error;
  return data.id;
}

export async function deleteManagedClient(id: string): Promise<void> {
  const { error } = await supabase.from("managed_clients").delete().eq("id", id);
  if (error) throw error;
}

export async function deleteTemplate(id: string): Promise<void> {
  const { error } = await supabase.from("workout_templates").delete().eq("id", id);
  if (error) throw error;
}
