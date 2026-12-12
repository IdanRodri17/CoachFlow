// app/(tabs)/schedule/[id].tsx — edit a scheduled workout (trainer only).
//
// Lets the trainer "complete the details later": change the client, add/swap the
// template, set a time, edit the note — or delete it. Reuses ScheduleForm.
//
// V23 (Step 12): when the workout belongs to a series (0031) and later
// workouts of that series are still scheduled, saving a change to the time,
// template, note or with-trainer flag — or deleting — first asks "this
// workout only" or "this and all following". The rules (and the rule that
// completed and past workouts are never touched) live in lib/series.ts.
// A one-off, the last of a series, or a date/client-only edit behaves
// exactly as before, with no question.
//
// F2: a completed workout is history. It opens read-only — who, what, when,
// the note — with "צפייה באימון", and no form and no delete. The database
// enforces the same (0036, 'completed_workout_locked'): no delete, and its
// day, client and workout can't change.

import { useRef, useState } from "react";
import { Alert, ScrollView, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import Dumbbell from "lucide-react-native/icons/dumbbell";
import Eye from "lucide-react-native/icons/eye";
import Undo2 from "lucide-react-native/icons/undo-2";

import { qk } from "@/lib/queryKeys";
import { friendlyError, screenError } from "@/lib/friendlyError";
import { ScreenLoading, ScreenMessage } from "@/components/ui/ScreenState";
import { RoleGate } from "@/components/RoleGate";
import { AppText, Button, Card, Chip, colors, ListCard, ListRow, Sheet } from "@/components/ui";
import { longDate } from "@/components/home/format";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { useRosterClients } from "@/lib/useRoster";
import { createThen, type CreateSlot } from "@/lib/createThen";
import { insertManagedClient } from "@/lib/queries";
import {
  applyToSeries,
  canActOnSeries,
  changedSeriesFields,
  deleteFromSeries,
  futureSiblings,
  type SeriesMember,
  type SeriesPatch,
} from "@/lib/series";
import {
  ScheduleForm,
  type ScheduleFormInitial,
  type SchedulePayload,
} from "@/components/ScheduleForm";

/** What the series question needs to know about the workout as loaded. */
type LoadedRow = SeriesMember & {
  scheduled_time: string | null;
  template_id: string | null;
  notes: string | null;
  with_trainer: boolean;
};

/** The pending question: which action it's about, and how many workouts
 * "this and all following" would cover (this one included). */
type ScopeAsk =
  | { action: "save"; payload: SchedulePayload; patch: SeriesPatch; count: number }
  | { action: "delete"; count: number };

export default function EditScheduleScreen() {
  return (
    <RoleGate role="trainer">
      <EditScheduleScreenBody />
    </RoleGate>
  );
}

function EditScheduleScreenBody() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t, i18n } = useTranslation();

  const trainerId = session!.user.id;

  const [ask, setAsk] = useState<ScopeAsk | null>(null);
  const [checking, setChecking] = useState(false);

  const roster = useRosterClients(trainerId);
  const templates = useQuery({
    queryKey: qk.templates.list,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("workout_templates")
        .select("id, name")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const workout = useQuery({
    queryKey: qk.scheduledTrainer.one(id),
    queryFn: async (): Promise<{ initial: ScheduleFormInitial; row: LoadedRow; hasTraining: boolean }> => {
      const { data, error } = await supabase
        .from("scheduled_workouts")
        .select("*")
        .eq("id", id)
        .single();
      if (error) throw error;
      // U6 + 0045: a completed session can be reopened unless its log holds
      // real training (sets, skips or swaps). Marked-only sessions and empty
      // logs (a free workout finished with nothing in it) qualify.
      let hasTraining = false;
      if (data.status === "completed") {
        const { data: log, error: logErr } = await supabase
          .from("workout_logs")
          .select("id")
          .eq("scheduled_workout_id", id)
          .maybeSingle();
        if (logErr) throw logErr;
        if (log) {
          const [sets, adj] = await Promise.all([
            supabase.from("set_logs").select("id", { count: "exact", head: true }).eq("workout_log_id", log.id),
            supabase.from("exercise_adjustments").select("id", { count: "exact", head: true }).eq("workout_log_id", log.id),
          ]);
          if (sets.error) throw sets.error;
          if (adj.error) throw adj.error;
          hasTraining = (sets.count ?? 0) + (adj.count ?? 0) > 0;
        }
      }
      return {
        hasTraining,
        initial: {
          client: data.client_id
            ? { kind: "app", refId: data.client_id }
            : { kind: "managed", refId: data.managed_client_id! },
          templateId: data.template_id,
          date: data.scheduled_date,
          time: data.scheduled_time ? data.scheduled_time.slice(0, 5) : null, // "HH:MM:SS" -> "HH:MM"
          note: data.notes,
          withTrainer: data.with_trainer,
        },
        row: {
          id: data.id,
          series_id: data.series_id,
          status: data.status,
          scheduled_date: data.scheduled_date,
          client_id: data.client_id,
          managed_client_id: data.managed_client_id,
          scheduled_time: data.scheduled_time,
          template_id: data.template_id,
          notes: data.notes,
          with_trainer: data.with_trainer,
        },
      };
    },
  });

  const newClient = useRef<CreateSlot["current"]>(null);
  const updateMutation = useMutation({
    meta: { inlineError: true },
    mutationFn: async ({ payload, seriesPatch }: { payload: SchedulePayload; seriesPatch: SeriesPatch | null }) => {
      const save = async (client_id: string | null, managed_client_id: string | null) => {
        const { error } = await supabase
          .from("scheduled_workouts")
          .update({
            client_id,
            managed_client_id,
            template_id: payload.templateId,
            scheduled_date: payload.date,
            scheduled_time: payload.time,
            notes: payload.note,
            with_trainer: payload.withTrainer,
          })
          .eq("id", id);
        if (error) throw error;
      };

      if (payload.client.mode === "new") {
        const name = payload.client.name;
        // A failed save keeps the new client for the retry (lib/createThen.ts)
        // instead of making a second one. No undo: if the save did land,
        // deleting the client would take this session with it (cascade).
        await createThen(newClient, name, {
          create: () => insertManagedClient({ trainer_id: trainerId, name }),
          then: (mcId) => save(null, mcId),
        });
      } else if (payload.client.kind === "app") {
        await save(payload.client.refId, null);
      } else {
        await save(null, payload.client.refId);
      }

      if (seriesPatch && workout.data) await applyToSeries(supabase, workout.data.row, seriesPatch);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.scheduledTrainer.all });
      queryClient.invalidateQueries({ queryKey: qk.roster.all });
      router.back();
    },
  });

  const deleteMutation = useMutation({
    meta: { inlineError: true },
    mutationFn: async (scope: "one" | "future") => {
      if (scope === "future" && workout.data) {
        await deleteFromSeries(supabase, workout.data.row);
        return;
      }
      const { error } = await supabase.from("scheduled_workouts").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.scheduledTrainer.all });
      router.back();
    },
  });

  // U6: undo a mistaken "סימון כבוצע", or a session finished with nothing in
  // it. reopen_workout (0045) removes an empty log and reopens the session;
  // 0043 gives the package its session back.
  const unmark = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("reopen_workout", { p_scheduled_workout_id: id });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.scheduledTrainer.all });
      queryClient.invalidateQueries({ queryKey: qk.package.all });
      queryClient.invalidateQueries({ queryKey: qk.clientDetail.all });
      queryClient.invalidateQueries({ queryKey: qk.money.all });
    },
  });

  function confirmUnmark() {
    Alert.alert(t("schedule.detail.undoDone"), t("schedule.detail.undoDoneConfirm"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("schedule.detail.undoDone"), style: "destructive", onPress: () => unmark.mutate() },
    ]);
  }

  // How many later workouts of the series a scope question would cover.
  // Asked at tap time, so it's never stale. If the lookup fails, act on this
  // workout only — the same as before series existed.
  async function siblingCount(row: LoadedRow): Promise<number> {
    if (!canActOnSeries(row)) return 0;
    setChecking(true);
    try {
      return (await futureSiblings(supabase, row)).length;
    } catch {
      return 0;
    } finally {
      setChecking(false);
    }
  }

  async function submit(payload: SchedulePayload) {
    // C6: the form only renders with data, but a refetch can drop it (the row
    // was deleted elsewhere) while a press is in flight.
    const row = workout.data?.row;
    if (!row) return;
    const patch = changedSeriesFields(row, {
      scheduled_time: payload.time,
      template_id: payload.templateId,
      notes: payload.note,
      with_trainer: payload.withTrainer,
    });
    const siblings = Object.keys(patch).length > 0 ? await siblingCount(row) : 0;
    if (siblings > 0) setAsk({ action: "save", payload, patch, count: siblings + 1 });
    else updateMutation.mutate({ payload, seriesPatch: null });
  }

  async function confirmDelete() {
    const row = workout.data?.row;
    if (!row) return;
    const siblings = await siblingCount(row);
    if (siblings > 0) {
      setAsk({ action: "delete", count: siblings + 1 });
      return;
    }
    Alert.alert(t("schedule.detail.deleteWorkout"), t("schedule.detail.deleteWorkoutConfirm"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("schedule.detail.delete"), style: "destructive", onPress: () => deleteMutation.mutate("one") },
    ]);
  }

  function choose(scope: "one" | "future") {
    const current = ask;
    setAsk(null);
    if (!current) return;
    if (current.action === "delete") deleteMutation.mutate(scope);
    else updateMutation.mutate({ payload: current.payload, seriesPatch: scope === "future" ? current.patch : null });
  }

  if (workout.isLoading || roster.isLoading || templates.isLoading) return <ScreenLoading />;

  if (workout.error || !workout.data) {
    const s = screenError(workout.error, t, t("schedule.detail.workoutNotFound"));
    return (
      <ScreenMessage
        message={s.message}
        onRetry={s.canRetry ? () => void workout.refetch() : undefined}
        fallbackHref="/schedule"
      />
    );
  }

  const rawError = (updateMutation.error ?? deleteMutation.error) as Error | null;
  const mutationError = rawError
    ? rawError.message.includes("completed_workout_locked")
      ? t("schedule.detail.completedLocked")
      : friendlyError(rawError, t)
    : undefined;
  // V17 (Step 7): the trainer logs an offline client's workout themselves,
  // and can open any completed one (the read-only view below). An app
  // client's open workout is logged from the client's own phone, so it gets
  // no button.
  const completed = workout.data.row.status === "completed";
  const openWorkout = workout.data.initial.client?.kind === "managed";

  if (completed) {
    const { row, initial } = workout.data;
    const client = (roster.data ?? []).find((c) => c.kind === initial.client?.kind && c.refId === initial.client?.refId);
    const template = row.template_id ? (templates.data ?? []).find((tpl) => tpl.id === row.template_id) : null;
    return (
      <ScrollView style={{ flex: 1, backgroundColor: colors.chalk }} contentContainerStyle={{ padding: 20, gap: 16 }}>
        <Button
          label={t("schedule.detail.viewWorkout")}
          icon={Eye}
          variant="secondary"
          block
          onPress={() => router.push(`/workout/${id}`)}
        />
        <ListCard>
          <ListRow
            title={client?.name ?? t("schedule.home.client")}
            subtitle={t("sessionForm.client")}
            trailing={<Chip kind="done" label={t("trainerHome.done")} />}
          />
          <ListRow title={template?.name ?? t("sessionForm.free")} subtitle={t("sessionForm.workout")} />
          <ListRow
            title={[longDate(row.scheduled_date, i18n.language), row.scheduled_time ? row.scheduled_time.slice(0, 5) : null]
              .filter(Boolean)
              .join(" · ")}
            subtitle={row.with_trainer ? t("trainerHome.withTrainer") : t("trainerHome.solo")}
          />
          {row.notes ? <ListRow title={row.notes} subtitle={t("sessionForm.note")} /> : null}
        </ListCard>
        {workout.data.hasTraining ? null : (
          <Button
            label={t("schedule.detail.undoDone")}
            icon={Undo2}
            variant="secondary"
            block
            loading={unmark.isPending}
            onPress={confirmUnmark}
          />
        )}
        <Card style={{ padding: 14 }}>
          <AppText size={14} tone="graphite">
            {t("schedule.detail.completedLocked")}
          </AppText>
        </Card>
      </ScrollView>
    );
  }

  // 2026-11-21 (Idan): from an upcoming session, reach its exercises (they
  // live on the template, so editing them changes every session using it)
  // and the client's package (on the client card).
  const templateId = workout.data.row.template_id;
  const clientRef = workout.data.initial.client;

  return (
    <View style={{ flex: 1, backgroundColor: colors.chalk }}>
      <View style={{ paddingHorizontal: 20, paddingTop: 12, gap: 10 }}>
        {openWorkout ? (
          <Button
            label={t("schedule.detail.logWorkout")}
            icon={Dumbbell}
            variant="accent"
            block
            onPress={() => router.push(`/workout/${id}`)}
          />
        ) : null}
        {templateId || clientRef ? (
          <ListCard>
            {templateId ? (
              <ListRow
                title={t("schedule.detail.editExercises")}
                subtitle={t("schedule.detail.editExercisesHint")}
                chevron
                onPress={() => router.push(`/templates/${templateId}`, { withAnchor: true })}
              />
            ) : null}
            {clientRef ? (
              <ListRow
                title={t("schedule.detail.package")}
                subtitle={t("schedule.detail.packageHint")}
                chevron
                onPress={() => router.push(`/dashboard/${clientRef.refId}?kind=${clientRef.kind}`)}
              />
            ) : null}
          </ListCard>
        ) : null}
      </View>

      <ScheduleForm
        // U5: no archived client to switch to; this session's own client stays.
        roster={(roster.data ?? []).filter(
          (c) =>
            !c.archived ||
            (c.kind === workout.data.initial.client?.kind && c.refId === workout.data.initial.client?.refId),
        )}
        templates={templates.data ?? []}
        loadingRoster={false}
        loadingTemplates={false}
        initial={workout.data.initial}
        submitLabel={t("schedule.detail.saveChanges")}
        submitting={updateMutation.isPending || checking}
        errorMessage={mutationError ?? null}
        onSubmit={submit}
        footer={
          <Button
            label={t("schedule.detail.deleteWorkout")}
            variant="danger"
            size={52}
            block
            disabled={deleteMutation.isPending || checking}
            onPress={confirmDelete}
          />
        }
      />

      <Sheet
        visible={ask != null}
        onClose={() => setAsk(null)}
        closeLabel={t("common.cancel")}
        title={ask?.action === "delete" ? t("schedule.series.deleteTitle") : t("schedule.series.editTitle")}
      >
        <View style={{ gap: 10 }}>
          <AppText size={14} tone="graphite">
            {t("schedule.series.hint")}
          </AppText>
          <Button label={t("schedule.series.onlyThis")} variant="secondary" block onPress={() => choose("one")} />
          <Button
            label={t("schedule.series.thisAndFuture", { n: ask?.count ?? 0 })}
            variant={ask?.action === "delete" ? "danger" : "primary"}
            block
            onPress={() => choose("future")}
          />
        </View>
      </Sheet>
    </View>
  );
}
