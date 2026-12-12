// app/(tabs)/schedule/new.tsx — assign a workout (create), with optional weekly
// recurrence. If the trainer typed a one-off name we create an offline client
// first; then we insert one scheduled workout per date (a single date, or every
// chosen weekday for N weeks). If those fail, the new client goes too, so a
// retry doesn't make a second one (lib/createThen.ts).
//
// V23 (Step 11): a repeat that creates more than one workout stamps one shared
// series_id on every row, so the edit screen can later offer "this and all
// future" (lib/series.ts). A single workout stays a one-off (null).
//
// V23 (Step 14): a group session inserts one row per attendee per date. Each
// date's rows share a session_group_id (0035); with a repeat, every row of
// every date also shares the one series_id — the two ids are independent.

import { useRef } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { randomUUID } from "expo-crypto";

import { qk } from "@/lib/queryKeys";
import { createThen, type CreateSlot } from "@/lib/createThen";
import { deleteManagedClient, insertManagedClient } from "@/lib/queries";
import { friendlyError } from "@/lib/friendlyError";
import { RoleGate } from "@/components/RoleGate";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { activeClients, useRosterClients } from "@/lib/useRoster";
import { expandScheduleDates } from "@/lib/schedule";
import { ScheduleForm, type SchedulePayload } from "@/components/ScheduleForm";

export default function NewScheduleScreen() {
  return (
    <RoleGate role="trainer">
      <NewScheduleScreenBody />
    </RoleGate>
  );
}

function NewScheduleScreenBody() {
  const { session } = useAuth();
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  // D29a: "קביעה" on a template card opens this form with it already picked.
  // D24a: "קביעה" on a free calendar slot opens it at that date and time.
  // D21b: a quick-add avatar opens it with that client picked.
  const { templateId, date, time, clientKind, clientId } = useLocalSearchParams<{
    templateId?: string;
    date?: string;
    time?: string;
    clientKind?: "app" | "managed";
    clientId?: string;
  }>();
  const client = clientKind && clientId ? { kind: clientKind, refId: clientId } : undefined;

  const trainerId = session!.user.id;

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

  const newClient = useRef<CreateSlot["current"]>(null);
  const mutation = useMutation({
    meta: { inlineError: true },
    mutationFn: async (payload: SchedulePayload) => {
      // A typed name creates an offline client first; its sessions go in
      // after it, and if they fail the new client is deleted again (or the
      // retry reuses it) — lib/createThen.ts, bug round 2.
      if (payload.client.mode === "new") {
        const name = payload.client.name;
        return createThen(newClient, name, {
          create: () => insertManagedClient({ trainer_id: trainerId, name }),
          then: (id) => insertSessions(payload, null, id),
          undo: deleteManagedClient,
        });
      }
      if (payload.client.kind === "app") return insertSessions(payload, payload.client.refId, null);
      return insertSessions(payload, null, payload.client.refId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.scheduledTrainer.all });
      queryClient.invalidateQueries({ queryKey: qk.roster.all });
      router.back();
    },
  });

  async function insertSessions(payload: SchedulePayload, client_id: string | null, managed_client_id: string | null) {
    // The same rule the form uses to show "קביעת N אימונים" — so the count
    // on the button and the rows inserted can't disagree (lib/schedule.ts,
    // unit-tested).
    const dates = expandScheduleDates(payload.date, payload.repeat);
    const series_id = dates.length > 1 ? randomUUID() : null;

    // Solo: the one client resolved above. Group: every attendee picked.
    const attendees = payload.group
      ? payload.group.map((a) => ({
          client_id: a.kind === "app" ? a.refId : null,
          managed_client_id: a.kind === "managed" ? a.refId : null,
        }))
      : [{ client_id, managed_client_id }];

    const rows = dates.flatMap((d) => {
      const session_group_id = payload.group ? randomUUID() : null;
      return attendees.map((a) => ({
        trainer_id: trainerId,
        ...a,
        template_id: payload.templateId,
        scheduled_date: d,
        scheduled_time: payload.time,
        notes: payload.note,
        with_trainer: payload.withTrainer,
        status: "scheduled" as const,
        series_id,
        session_group_id,
      }));
    });
    const { error } = await supabase.from("scheduled_workouts").insert(rows);
    if (error) throw error;
  }

  return (
    <ScheduleForm
      // U5: an archived client can't be scheduled.
      roster={activeClients(roster.data)}
      templates={templates.data ?? []}
      loadingRoster={roster.isLoading}
      loadingTemplates={templates.isLoading}
      submitLabel={t("schedule.form.assignWorkout")}
      submitting={mutation.isPending}
      errorMessage={mutation.error ? friendlyError(mutation.error, t) : null}
      onSubmit={(payload) => mutation.mutate(payload)}
      initial={
        templateId || date || client ? { templateId: templateId ?? null, date, time: time ?? null, client } : undefined
      }
      allowRepeat
    />
  );
}
