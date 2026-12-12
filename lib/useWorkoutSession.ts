// lib/useWorkoutSession.ts — the workout mode as a React hook (D20a), plus the
// two functions that touch the database: loadWorkout() and saveWorkout().
//
// The rules live in lib/workoutSession.ts (pure, unit-tested). This hook only
// adds a clock: `now` ticks 4×/s while resting (smooth ring) and 1×/s
// otherwise (elapsed time), and a rest that reaches 0 ends by itself.
//
// Room for roadmap V17's trainer mode (DESIGN.md §6.3): the hook takes the
// workout's `subject` and who is logging it (`loggedBy`) as inputs and never
// reads the signed-in user as "the client". "Last time" and the PR history are
// read for the subject explicitly (set_logs filtered through
// workout_logs.client_id / managed_client_id), not left to RLS — for a
// trainer, RLS returns every client's sets.
//
// V17 (Step 7): both modes are built. Trainer mode logs an offline client's
// workout (lib/workoutSubject.ts decides who may): history comes from the
// managed client's own logs, and the save writes managed_client_id plus
// logged_by = the trainer, which 0032's RLS requires.
//
// Phone-free (D20f): the screen stays awake during the workout and a rest
// that ends buzzes in the foreground or notifies in the background
// (lib/restAlerts.ts), both per the client's lib/workoutPrefs.ts settings.
// Resume (D20g): the open session is saved on the phone after every change,
// keyed `${loggedBy}:${scheduledId}` (a trainer can have several open), so
// minimizing or an app restart loses nothing; the save clears it.
// Own workouts (2026-11-27, 0047): a client's workout with no scheduled
// session. Its route id is "own-<log id>" (lib/workoutSubject.ts), made when
// it starts, so the save (log_own_workout) is safe to retry.

import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";

import i18next from "./i18n";
import { cancelRestAlert, restEndHaptic, scheduleRestAlert } from "./restAlerts";
import { supabase } from "./supabase";
import { todayISO } from "./dates";
import { detectPRs } from "./pr";
import { checkAndAwardBadges } from "./badges";
import { editRows, prFlagsAfterEdit, type EditGroup, type StoredSet } from "./workoutEdit";
import {
  createSession,
  exerciseName,
  fromSaved,
  ADDED_SETS,
  isPristine,
  lastSessionOf,
  REST_STEP_SECONDS,
  RESUME_MAX_AGE_MS,
  saveRows,
  toSaved,
  workoutReducer,
  type HistorySet,
  type SavedSession,
  type SessionExercise,
  type WorkoutState,
} from "./workoutSession";

export type WorkoutSubject = { kind: "app" | "managed"; id: string };
export type WorkoutMode = "client" | "trainer";

/** SessionExercise plus what the screens show around it. */
export type LoadedExercise = SessionExercise & { muscleGroup: string | null; videoUrl: string | null };

export type WorkoutData = {
  /** The scheduled workout's id; an own workout's route id ("own-<log id>"). */
  scheduledId: string;
  /** null for an own workout: no trainer's session, no streak to move. */
  trainerId: string | null;
  /** An own workout's log id (0047), else null. */
  ownLogId: string | null;
  scheduledDate: string;
  status: "scheduled" | "completed";
  note: string | null;
  /** The template's name, or null for a free workout. */
  title: string | null;
  exercises: LoadedExercise[];
};

export type WorkoutSession = ReturnType<typeof useWorkoutSession>;

const KEEP_AWAKE_TAG = "workout";
const SAVED_PREFIX = "coachflow.workout:";
const savedKey = (loggedBy: string, scheduledId: string) => `${SAVED_PREFIX}${loggedBy}:${scheduledId}`;
const alertKey = (loggedBy: string, scheduledId: string) => `${loggedBy}:${scheduledId}`;

export function useWorkoutSession({
  scheduledId,
  title,
  exercises,
  subject,
  loggedBy,
  mode,
  restored,
  autoRest,
  restAlerts,
  keepAwake,
}: {
  scheduledId: string;
  /** The workout's name, saved with the session for Today's "חזרה לאימון" card. */
  title: string;
  exercises: SessionExercise[];
  subject: WorkoutSubject;
  loggedBy: string;
  mode: WorkoutMode;
  /** A saved open session to resume (loadSavedWorkout), else a fresh start. */
  restored?: WorkoutState | null;
  autoRest?: boolean;
  restAlerts?: boolean;
  keepAwake?: boolean;
}) {
  const [state, dispatch] = useReducer(workoutReducer, null, () => restored ?? createSession(exercises, Date.now()));
  const [now, setNow] = useState(() => Date.now());

  // D20g: saved after every change; nothing to resume yet → nothing stored.
  useEffect(() => {
    const key = savedKey(loggedBy, scheduledId);
    if (isPristine(state)) void AsyncStorage.removeItem(key).catch(() => undefined);
    else void AsyncStorage.setItem(key, JSON.stringify({ ...toSaved(state), title })).catch(() => undefined);
  }, [state, loggedBy, scheduledId, title]);

  // D20f: the screen stays on while the workout is open.
  useEffect(() => {
    if (!keepAwake) return;
    void activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
    return () => {
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
    };
  }, [keepAwake]);

  // D20f: a running rest has a notification at its end; any change to the
  // rest (±15, pause, skip, undo, finish) moves or cancels it. Not on
  // unmount: a minimized workout still buzzes when its rest ends.
  const rest = state.rest;
  const alertBody = state.next
    ? i18next.t("workout.alerts.restOverBody", {
        n: state.next.set + 1,
        name: exerciseName(state, state.next.ex),
      })
    : "";
  useEffect(() => {
    const key = alertKey(loggedBy, scheduledId);
    if (!restAlerts || !rest || rest.pausedLeftMs != null) void cancelRestAlert(key);
    else void scheduleRestAlert(key, rest.endsAt, alertBody);
  }, [rest, restAlerts, alertBody, loggedBy, scheduledId]);

  // D20f: the foreground buzz when a rest runs out (not for one that ended
  // before this screen opened — that's the resumed state's old stamp).
  const buzzedFor = useRef(state.restEndedAt);
  useEffect(() => {
    if (state.restEndedAt == null || state.restEndedAt === buzzedFor.current) return;
    buzzedFor.current = state.restEndedAt;
    if (restAlerts) restEndHaptic();
  }, [state.restEndedAt, restAlerts]);

  const resting = state.screen === "rest";
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), resting ? 250 : 1000);
    return () => clearInterval(id);
  }, [resting]);

  // A running rest that reaches 0 lands on the next set on its own.
  useEffect(() => {
    if (state.screen === "rest" && state.rest && state.rest.pausedLeftMs == null && now >= state.rest.endsAt) {
      dispatch({ type: "restDone", now, natural: true });
    }
  }, [now, state.screen, state.rest]);

  const actions = useMemo(
    () => ({
      weightDown: () => dispatch({ type: "weightStep", dir: -1 }),
      weightUp: () => dispatch({ type: "weightStep", dir: 1 }),
      setWeight: (value: number) => dispatch({ type: "setWeight", value }),
      repsDown: () => dispatch({ type: "reps", delta: -1 }),
      repsUp: () => dispatch({ type: "reps", delta: 1 }),
      setReps: (value: number) => dispatch({ type: "setReps", value }),
      logSet: () => dispatch({ type: "logSet", now: Date.now(), autoRest }),
      undo: () => dispatch({ type: "undo" }),
      startRest: () => dispatch({ type: "startRest", now: Date.now() }),
      restMinus: () => dispatch({ type: "restAdjust", seconds: -REST_STEP_SECONDS, now: Date.now() }),
      restPlus: () => dispatch({ type: "restAdjust", seconds: REST_STEP_SECONDS, now: Date.now() }),
      togglePause: (s: WorkoutState) =>
        dispatch({ type: s.rest?.pausedLeftMs != null ? "restResume" : "restPause", now: Date.now() }),
      skipRest: () => dispatch({ type: "restDone", now: Date.now() }),
      jump: (ex: number) => dispatch({ type: "jump", ex }),
      skip: (reason: string) => dispatch({ type: "skip", reason, now: Date.now() }),
      swap: (sub: { reason: string; exerciseId: string; name: string; weight: number | null; reps: number }) =>
        dispatch({ type: "swap", ...sub }),
      finishNow: () => dispatch({ type: "finishNow", now: Date.now() }),
      addExercise: (exercise: SessionExercise) => dispatch({ type: "addExercise", exercise }),
      openPicker: () => dispatch({ type: "openPicker" }),
      closePicker: () => dispatch({ type: "closePicker" }),
    }),
    [autoRest],
  );

  return { state, now, scheduledId, subject, loggedBy, mode, ...actions };
}

/** The saved open session for this workout, if it still fits these exercises. */
export async function loadSavedWorkout(
  loggedBy: string,
  scheduledId: string,
  exercises: SessionExercise[],
): Promise<WorkoutState | null> {
  try {
    const raw = await AsyncStorage.getItem(savedKey(loggedBy, scheduledId));
    if (!raw) return null;
    const state = fromSaved(JSON.parse(raw), exercises, Date.now());
    if (!state) await AsyncStorage.removeItem(savedKey(loggedBy, scheduledId));
    return state;
  } catch {
    return null;
  }
}

export type OpenWorkout = { scheduledId: string; title: string; startedAt: number; minutesAgo: number; sets: number };

/** The open (saved, not yet finished) workouts on this phone for this user,
 * newest first — Today's "חזרה לאימון" card. Stale ones are dropped. */
export async function listOpenWorkouts(loggedBy: string): Promise<OpenWorkout[]> {
  try {
    const prefix = `${SAVED_PREFIX}${loggedBy}:`;
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(prefix));
    if (keys.length === 0) return [];
    const open: OpenWorkout[] = [];
    for (const [key, raw] of await AsyncStorage.multiGet(keys)) {
      const saved = raw ? (JSON.parse(raw) as Partial<SavedSession> & { title?: string }) : null;
      if (!saved || saved.v !== 1 || typeof saved.startedAt !== "number" || Date.now() - saved.startedAt > RESUME_MAX_AGE_MS) {
        await AsyncStorage.removeItem(key);
        continue;
      }
      open.push({
        scheduledId: key.slice(prefix.length),
        title: saved.title ?? "",
        startedAt: saved.startedAt,
        minutesAgo: Math.max(1, Math.round((Date.now() - saved.startedAt) / 60_000)),
        sets: (saved.logs ?? []).reduce((n, l) => n + l.length, 0),
      });
    }
    return open.sort((a, b) => b.startedAt - a.startedAt);
  } catch {
    return [];
  }
}

/** Forget an open session: after the save, or when the workout is already done. */
export async function clearSavedWorkout(loggedBy: string, scheduledId: string): Promise<void> {
  await cancelRestAlert(alertKey(loggedBy, scheduledId));
  await AsyncStorage.removeItem(savedKey(loggedBy, scheduledId)).catch(() => undefined);
}

// ---------------------------------------------------------------------------
// Database
// ---------------------------------------------------------------------------

type HistoryRow = HistorySet & { exerciseId: string };

/** Every past set of these exercises for the subject, newest first, with
 * its set number, session (workout log) and when that session was done, so
 * "last time" can be shown set by set (lastSessionOf).
 *
 * Paged (subjectSets, 2026-11-27): a single request stops at the API's
 * 1,000-row cap, in no particular order. An active client's history of a
 * workout's exercises passes that within months, and the newest sets would
 * go missing: "last time" would show old numbers and the PRs (lib/pr.ts)
 * would be measured against an old best. */
export async function subjectHistory(exerciseIds: string[], subject: WorkoutSubject): Promise<HistoryRow[]> {
  const stored = await subjectSets(exerciseIds, subject);
  return stored
    .map((s) => ({
      exerciseId: s.exerciseId,
      weight: s.weight,
      reps: s.reps,
      setIndex: s.setIndex,
      logId: s.logId,
      completedAt: s.completedAt,
    }))
    .sort((a, b) => b.completedAt.localeCompare(a.completedAt) || b.setIndex - a.setIndex);
}

/** The scheduled workout and its exercises, with "last time" (the subject's
 * last session of each, set by set) and the PR baseline per exercise. */
export async function loadWorkout(
  scheduledId: string,
  subject: WorkoutSubject,
  fallbackName: string,
): Promise<WorkoutData> {
  const { data: sw, error } = await supabase.from("scheduled_workouts").select("*").eq("id", scheduledId).single();
  if (error) throw error;

  const base = {
    scheduledId,
    trainerId: sw.trainer_id,
    ownLogId: null,
    scheduledDate: sw.scheduled_date,
    status: sw.status,
    note: sw.notes,
  };
  if (!sw.template_id) return { ...base, title: null, exercises: [] };

  const [tplRes, teRes] = await Promise.all([
    supabase.from("workout_templates").select("name").eq("id", sw.template_id).maybeSingle(),
    supabase.from("template_exercises").select("*").eq("template_id", sw.template_id).order("position"),
  ]);
  if (teRes.error) throw teRes.error;
  const tes = teRes.data;
  const exIds = [...new Set(tes.map((te) => te.exercise_id))];

  const info = new Map<string, { name: string; muscleGroup: string | null; videoUrl: string | null }>();
  if (exIds.length > 0) {
    const { data: exs, error: exErr } = await supabase
      .from("exercises")
      .select("id, name, muscle_group, video_url")
      .in("id", exIds);
    if (exErr) throw exErr;
    exs.forEach((e) => info.set(e.id, { name: e.name, muscleGroup: e.muscle_group, videoUrl: e.video_url }));
  }
  const history = await subjectHistory(exIds, subject);

  const exercises: LoadedExercise[] = tes.map((te) => {
    const sets = history.filter((h) => h.exerciseId === te.exercise_id);
    const ex = info.get(te.exercise_id);
    return {
      exerciseId: te.exercise_id,
      name: ex?.name ?? fallbackName,
      muscleGroup: ex?.muscleGroup ?? null,
      videoUrl: ex?.videoUrl ?? null,
      sets: te.target_sets && te.target_sets > 0 ? te.target_sets : 1,
      targetReps: te.target_reps,
      targetWeight: te.target_weight,
      restSeconds: te.rest_seconds,
      last: sets[0] ? { weight: sets[0].weight, reps: sets[0].reps } : null,
      lastSession: lastSessionOf(sets),
      history: sets.map(({ weight, reps }) => ({ weight, reps })),
    };
  });
  return { ...base, title: tplRes.data?.name ?? null, exercises };
}

/** An own workout (0047): nothing planned, so it starts on the picker. */
export function ownWorkoutData(
  routeId: string,
  logId: string,
  { date, status, title }: { date: string; status: "scheduled" | "completed"; title: string },
): WorkoutData {
  return { scheduledId: routeId, trainerId: null, ownLogId: logId, scheduledDate: date, status, note: null, title, exercises: [] };
}

/** An exercise picked from the library during the workout (2026-11-26: a
 * free workout picks as it goes), with the subject's own history so last
 * time, the prefill and live PRs work as for a planned one. */
export async function loadAddedExercise(
  row: { id: string; name: string; muscle_group: string | null; video_url: string | null; default_reps: number | null },
  subject: WorkoutSubject,
): Promise<LoadedExercise> {
  const sets = await subjectHistory([row.id], subject);
  return {
    exerciseId: row.id,
    name: row.name,
    muscleGroup: row.muscle_group,
    videoUrl: row.video_url,
    sets: ADDED_SETS,
    // No template: last time leads; with no history, the library's default.
    targetReps: sets.length === 0 ? row.default_reps : null,
    targetWeight: null,
    restSeconds: null,
    last: sets[0] ? { weight: sets[0].weight, reps: sets[0].reps } : null,
    lastSession: lastSessionOf(sets),
    history: sets.map(({ weight, reps }) => ({ weight, reps })),
  };
}

/** The one save: the workout log (+ effort and note), its sets with PR flags,
 * the skips and swaps, the scheduled workout marked completed — all in one
 * transaction (rpc complete_workout, 0037), safe to retry — then (client
 * mode) badges. Swaps log against the substitute. logged_by is the caller
 * (0032's default). An own workout (ownLogId) has no session to complete:
 * rpc log_own_workout (0047) writes the log under the id made at its start. */
export async function saveWorkout(
  session: Pick<WorkoutSession, "state" | "scheduledId" | "subject" | "loggedBy" | "mode">,
  {
    durationSeconds,
    effort,
    note,
    scheduledDate,
    ownLogId = null,
  }: {
    durationSeconds: number | null;
    effort: number | null;
    note: string | null;
    scheduledDate: string;
    ownLogId?: string | null;
  },
): Promise<void> {
  const { state, scheduledId, subject, loggedBy, mode } = session;
  const rows = saveRows(state);

  // A solo workout done before its day (2026-11-26) moves to today, so the
  // calendar shows when it really happened and the planned day frees up.
  // 0045 refuses completing anything dated after today; RLS and
  // prevent_client_reschedule let a client move their own solo session.
  const today = todayISO();
  if (!ownLogId && scheduledDate > today) {
    const { error: moveErr } = await supabase
      .from("scheduled_workouts")
      .update({ scheduled_date: today })
      .eq("id", scheduledId);
    if (moveErr) throw moveErr;
  }

  // PR flags against the subject's own history (lib/pr.ts) — the same rule
  // the live trophies use, recomputed here because a swap has no history.
  const exIds = [...new Set(rows.sets.map((r) => r.exercise_id))];
  const history = await subjectHistory(exIds, subject);
  const isPr = new Array<boolean>(rows.sets.length).fill(false);
  exIds.forEach((exId) => {
    const idxs = rows.sets.flatMap((r, i) => (r.exercise_id === exId ? [i] : []));
    const flags = detectPRs(
      history.filter((h) => h.exerciseId === exId),
      idxs.map((i) => ({ weight: rows.sets[i].weight, reps: rows.sets[i].reps })),
    );
    idxs.forEach((i, k) => (isPr[i] = flags[k]));
  });

  // F3 (0037): one transaction — the log, its sets with PR flags, the
  // skips and swaps, and the status. A retry after a dropped connection
  // gets the first save back instead of a second log. Same for an own
  // workout (0047), keyed by the log id made at its start.
  const sets = rows.sets.map((r, i) => ({ ...r, is_pr: isPr[i] }));
  const { error } = ownLogId
    ? await supabase.rpc("log_own_workout", {
        p_log_id: ownLogId,
        p_duration_seconds: durationSeconds,
        p_effort_rating: effort,
        p_client_note: note,
        p_sets: sets,
        p_adjustments: rows.adjustments,
      })
    : await supabase.rpc("complete_workout", {
        p_scheduled_workout_id: scheduledId,
        p_duration_seconds: durationSeconds,
        p_effort_rating: effort,
        p_client_note: note,
        p_sets: sets,
        p_adjustments: rows.adjustments,
      });
  if (error) throw error;

  // Saved: nothing left to resume.
  await clearSavedWorkout(loggedBy, scheduledId);

  // Badges (V9) are the client's own — deterministic, from client_streaks.
  // The workout is already saved: a failure here must not read as a failed
  // save. Progress runs the same (idempotent) check when it loads.
  if (mode === "client") {
    try {
      await checkAndAwardBadges(subject.id);
    } catch (e) {
      if (__DEV__) console.warn("[workout] badge check failed after save", e);
    }
  }
}

// ---------------------------------------------------------------------------
// Editing a finished workout (2026-11-27; the rules: lib/workoutEdit.ts)
// ---------------------------------------------------------------------------

const PAGE = 1000;

/** Every stored set of these exercises for the subject (explicitly the
 * subject's, not left to RLS: a trainer reads every client's sets). Paged,
 * so a long history isn't cut at the API's row limit. */
export async function subjectSets(exerciseIds: string[], subject: WorkoutSubject): Promise<StoredSet[]> {
  if (exerciseIds.length === 0) return [];
  const out: StoredSet[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("set_logs")
      .select("id, exercise_id, weight, reps, set_index, is_pr, workout_log_id, workout_logs!inner(client_id, managed_client_id, completed_at)")
      .in("exercise_id", exerciseIds)
      .eq(subject.kind === "app" ? "workout_logs.client_id" : "workout_logs.managed_client_id", subject.id)
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    for (const row of data) {
      out.push({
        id: row.id,
        logId: row.workout_log_id,
        exerciseId: row.exercise_id,
        setIndex: row.set_index,
        weight: row.weight,
        reps: row.reps,
        isPr: row.is_pr,
        completedAt: (row.workout_logs as unknown as { completed_at: string }).completed_at,
      });
    }
    if (data.length < PAGE) return out;
  }
}

/** The save: the session's sets with their PR flags, the effort and the note,
 * and the other sessions' flags the edit changed — one transaction (0046). */
export async function saveWorkoutEdit({
  logId,
  completedAt,
  subject,
  exercisesBefore,
  groups,
  effort,
  note,
}: {
  logId: string;
  completedAt: string;
  subject: WorkoutSubject;
  /** The exercises the session had before the edit (their later flags may change too). */
  exercisesBefore: string[];
  groups: EditGroup[];
  effort: number | null;
  note: string | null;
}): Promise<void> {
  const rows = editRows(groups);
  const exerciseIds = [...new Set([...exercisesBefore, ...rows.map((r) => r.exercise_id)])];
  const stored = await subjectSets(exerciseIds, subject);
  const { flags, updates } = prFlagsAfterEdit(stored, logId, completedAt, rows);
  const { error } = await supabase.rpc("edit_workout_log", {
    p_log_id: logId,
    p_effort_rating: effort,
    p_client_note: note,
    p_sets: rows.map((r, i) => ({ ...r, is_pr: flags[i] })),
    p_pr_updates: updates,
  });
  if (error) throw error;
}
