// app/(tabs)/templates/[id].tsx — edit an existing template (trainer only).
//
// Loads the template + its ordered exercises (with names) into the builder.
// On save it updates the template and REPLACES its template_exercises (delete +
// re-insert in the new order) — simplest correct way to persist reordering and
// added/removed rows. Also supports deleting the whole template.
// D29a: the loading / error states and the delete button use the kit.

import { Alert } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { qk } from "@/lib/queryKeys";
import { friendlyError, screenError } from "@/lib/friendlyError";
import { ScreenLoading, ScreenMessage } from "@/components/ui/ScreenState";
import { RoleGate } from "@/components/RoleGate";
import { supabase } from "@/lib/supabase";
import {
  TemplateBuilder,
  type TemplateBuilderInitial,
  type TemplateInput,
} from "@/components/TemplateBuilder";
import { Button } from "@/components/ui";

export default function EditTemplateScreen() {
  return (
    <RoleGate role="trainer">
      <EditTemplateScreenBody />
    </RoleGate>
  );
}

function EditTemplateScreenBody() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t } = useTranslation();


  const exerciseFallback = t("templates.detail.exerciseFallback");

  // Load the template, its exercises (ordered), and the exercise names.
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: qk.templates.one(id),
    queryFn: async (): Promise<TemplateBuilderInitial> => {
      const { data: tpl, error: tErr } = await supabase
        .from("workout_templates")
        .select("*")
        .eq("id", id)
        .single();
      if (tErr) throw tErr;

      const { data: tes, error: teErr } = await supabase
        .from("template_exercises")
        .select("*")
        .eq("template_id", id)
        .order("position");
      if (teErr) throw teErr;

      // Map exercise ids -> names (one extra query keeps types simple).
      const ids = tes.map((te) => te.exercise_id);
      const names = new Map<string, string>();
      if (ids.length > 0) {
        const { data: exs, error: exErr } = await supabase
          .from("exercises")
          .select("id, name")
          .in("id", ids);
        if (exErr) throw exErr;
        exs.forEach((e) => names.set(e.id, e.name));
      }

      return {
        name: tpl.name,
        description: tpl.description,
        notes: tpl.notes,
        items: tes.map((te) => ({
          exercise_id: te.exercise_id,
          exercise_name: names.get(te.exercise_id) ?? exerciseFallback,
          target_sets: te.target_sets,
          target_reps: te.target_reps,
          target_weight: te.target_weight,
          rest_seconds: te.rest_seconds,
        })),
      };
    },
  });

  const updateMutation = useMutation({
    meta: { inlineError: true },
    mutationFn: async (input: TemplateInput) => {
      const { error: tErr } = await supabase
        .from("workout_templates")
        .update({ name: input.name, description: input.description, notes: input.notes })
        .eq("id", id);
      if (tErr) throw tErr;

      // Replace the exercise rows (handles reorder/add/remove in one go).
      // New rows first, old ones only after they're in: deleting first left
      // the template with no exercises whenever the insert failed (offline,
      // a dropped request), and every session using it opened empty.
      const { data: oldRows, error: oldErr } = await supabase
        .from("template_exercises")
        .select("id")
        .eq("template_id", id);
      if (oldErr) throw oldErr;

      const rows = input.items.map((it, index) => ({
        template_id: id,
        exercise_id: it.exercise_id,
        position: index,
        target_sets: it.target_sets,
        target_reps: it.target_reps,
        target_weight: it.target_weight,
        rest_seconds: it.rest_seconds,
      }));
      const { error: insErr } = await supabase.from("template_exercises").insert(rows);
      if (insErr) throw insErr;

      const oldIds = (oldRows ?? []).map((r) => r.id);
      if (oldIds.length > 0) {
        const { error: delErr } = await supabase.from("template_exercises").delete().in("id", oldIds);
        if (delErr) throw delErr;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.templates.all });
      router.back();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      // template_exercises cascade-delete with the template.
      const { error } = await supabase.from("workout_templates").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.templates.all });
      router.back();
    },
  });

  function confirmDelete() {
    Alert.alert(t("templates.detail.deleteTitle"), t("templates.detail.deleteMessage"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("templates.detail.delete"), style: "destructive", onPress: () => deleteMutation.mutate() },
    ]);
  }

  if (isLoading) return <ScreenLoading />;

  if (error || !data) {
    const s = screenError(error, t, t("templates.detail.notFound"));
    return <ScreenMessage message={s.message} onRetry={s.canRetry ? () => void refetch() : undefined} />;
  }

  return (
    <TemplateBuilder
      initial={data}
      submitLabel={t("templates.detail.saveChanges")}
      submitting={updateMutation.isPending}
      errorMessage={updateMutation.error ? friendlyError(updateMutation.error, t) : null}
      onSubmit={(input) => updateMutation.mutate(input)}
      footer={
        <Button
          label={t("templates.detail.deleteTemplate")}
          variant="danger"
          size={52}
          block
          disabled={deleteMutation.isPending}
          onPress={confirmDelete}
        />
      }
    />
  );
}
