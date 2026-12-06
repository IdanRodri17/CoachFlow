// components/ClientFacts.tsx — "חשוב לזכור" (0052_client_facts.sql): the short
// lines a trainer keeps about a client, app and offline alike (2026-12-05,
// Idan: with ten clients a trainer forgets who has an injury and who loves
// legs). Trainer-only: a client never sees them.
//
//   - ClientFactsCard: the client card's section. The lines (tap one to edit
//     it; swipe or long-press for edit / delete), the client's own
//     questionnaire answer about injuries offered as a line until the trainer
//     has a limitation of their own, and "הוספה". Adding and editing happen
//     in one sheet: the kind as three chips, the text as one line.
//   - FactLines: the compact read-only list shown where decisions happen: the
//     Home's "הבא בתור" (dark), the schedule form, workout mode (dark).
//   - useClientFacts(subject): one client's lines out of the trainer's list
//     (lib/queries.ts clientFactsQuery, ordered by lib/clientFacts.ts).
//
// Look: a limitation is the one ember thing (emberSoft square, triangle), as
// pain and risk are everywhere else; likes (heart) and the rest (note) stay
// neutral, so nothing competes with it.

import { useMemo, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import Heart from "lucide-react-native/icons/heart";
import Lock from "lucide-react-native/icons/lock";
import Pencil from "lucide-react-native/icons/pencil";
import Plus from "lucide-react-native/icons/plus";
import StickyNote from "lucide-react-native/icons/sticky-note";
import Trash from "lucide-react-native/icons/trash";
import TriangleAlert from "lucide-react-native/icons/triangle-alert";

import { qk } from "@/lib/queryKeys";
import { supabase } from "@/lib/supabase";
import { friendlyError } from "@/lib/friendlyError";
import { clientFactsQuery } from "@/lib/queries";
import {
  cleanFactBody,
  factsFor,
  FACT_KINDS,
  FACT_MAX_LENGTH,
  intakeSuggestion,
  type ClientFact,
  type FactKind,
  type FactSubject,
} from "@/lib/clientFacts";
import { ActionRow } from "@/components/ui/ActionRow";
import { InlineError } from "@/components/ui/ScreenState";
import { AppText, Button, Card, colors, Divider, Icon, Input, Pressable, SelectChip, Sheet } from "@/components/ui";

const KIND_ICON = { limit: TriangleAlert, like: Heart, note: StickyNote } as const;

/** One client's lines, in display order. `subject` null = none (nothing fetched). */
export function useClientFacts(subject: FactSubject | null) {
  const query = useQuery({ ...clientFactsQuery(), enabled: subject != null });
  const kind = subject?.kind;
  const refId = subject?.refId;
  const facts = useMemo(
    () => (kind && refId && query.data ? factsFor(query.data, { kind, refId }) : []),
    [query.data, kind, refId],
  );
  return { facts, query };
}

/** The kind marker: a small rounded square, ember for a limitation. */
export function FactBadge({ kind, dark }: { kind: FactKind; dark?: boolean }) {
  const limit = kind === "limit";
  return (
    <View
      style={{
        width: 26,
        height: 26,
        borderRadius: 8,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: limit ? colors.emberSoft : dark ? colors.ironLine : colors.mist,
      }}
    >
      <Icon icon={KIND_ICON[kind]} size={14} color={limit ? colors.ember : dark ? colors.ash : colors.graphite} />
    </View>
  );
}

/** Read-only lines for the places a session is decided or run. Shows `max`
 * lines (limitations come first), then "ועוד N". */
export function FactLines({ facts, dark, max = 4 }: { facts: ClientFact[]; dark?: boolean; max?: number }) {
  const { t } = useTranslation();
  if (facts.length === 0) return null;
  const shown = facts.slice(0, max);
  const more = facts.length - shown.length;
  return (
    <View style={{ gap: 8 }}>
      {shown.map((f) => (
        <View
          key={f.id}
          accessible
          accessibilityLabel={t("facts.lineLabel", { kind: t(`facts.kind.${f.kind}`), body: f.body })}
          style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
        >
          <FactBadge kind={f.kind} dark={dark} />
          <AppText size={14} tone={dark ? "bone" : "ink"} style={{ flex: 1 }}>
            {f.body}
          </AppText>
        </View>
      ))}
      {more > 0 ? (
        <AppText size={13} tone={dark ? "ash" : "graphite"}>
          {t("facts.more", { count: more })}
        </AppText>
      ) : null}
    </View>
  );
}

type Draft = { id: string | null; kind: FactKind; body: string };

/** The client card's "חשוב לזכור" (both client kinds). `intakeInjuries` is an
 * app client's questionnaire answer, offered as a line. */
export function ClientFactsCard({
  subject,
  intakeInjuries,
}: {
  subject: FactSubject;
  intakeInjuries?: string | null;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { facts, query } = useClientFacts(subject);
  const [draft, setDraft] = useState<Draft | null>(null);
  const suggestion = query.data ? intakeSuggestion(intakeInjuries, facts) : null;

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("client_facts").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: qk.clientFacts.all }),
  });

  return (
    <Card style={{ padding: 14, gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon icon={Lock} size={18} color={colors.graphite} />
        <AppText size={18} weight="semibold" lineHeight={23} style={{ flexShrink: 1 }}>
          {t("facts.title")}
        </AppText>
        <View style={{ flex: 1 }} />
        <AppText size={13} tone="smoke">
          {t("facts.onlyYou")}
        </AppText>
      </View>

      {query.isLoading ? <ActivityIndicator color={colors.ink} /> : null}
      {query.error ? (
        <InlineError message={friendlyError(query.error, t)} onRetry={() => void query.refetch()} />
      ) : null}

      {query.data && facts.length === 0 && !suggestion ? (
        <AppText size={14} tone="graphite" lineHeight={21}>
          {t("facts.empty")}
        </AppText>
      ) : null}

      {facts.length > 0 ? (
        <View>
          {facts.map((f, i) => (
            <View key={f.id}>
              {i > 0 ? <Divider inset={0} /> : null}
              <ActionRow
                sheetTitle={t("facts.title")}
                actions={[
                  {
                    key: "edit",
                    label: t("facts.edit"),
                    icon: Pencil,
                    tone: "edit",
                    onPress: () => setDraft({ id: f.id, kind: f.kind, body: f.body }),
                  },
                  {
                    key: "delete",
                    label: t("facts.delete"),
                    icon: Trash,
                    tone: "delete",
                    onPress: () => remove.mutate(f.id),
                    confirm: {
                      title: t("facts.deleteTitle"),
                      message: t("facts.deleteMessage"),
                      confirmLabel: t("facts.delete"),
                    },
                  },
                ]}
              >
                {(openMenu) => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("facts.lineLabel", { kind: t(`facts.kind.${f.kind}`), body: f.body })}
                    accessibilityHint={t("facts.edit")}
                    onPress={() => setDraft({ id: f.id, kind: f.kind, body: f.body })}
                    onLongPress={openMenu}
                    delayLongPress={350}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                      paddingVertical: 11,
                      backgroundColor: colors.paper,
                    }}
                  >
                    <FactBadge kind={f.kind} />
                    <AppText size={15} lineHeight={22} style={{ flex: 1 }}>
                      {f.body}
                    </AppText>
                  </Pressable>
                )}
              </ActionRow>
            </View>
          ))}
        </View>
      ) : null}

      {suggestion ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            padding: 12,
            borderRadius: 14,
            backgroundColor: colors.chalk,
          }}
        >
          <FactBadge kind="limit" />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText size={12} tone="smoke">
              {t("facts.fromIntake")}
            </AppText>
            <AppText size={14} lineHeight={20}>
              {suggestion}
            </AppText>
          </View>
          <Button
            label={t("facts.add")}
            icon={Plus}
            variant="secondary"
            size={44}
            accessibilityLabel={`${t("facts.add")}: ${suggestion}`}
            onPress={() => setDraft({ id: null, kind: "limit", body: suggestion })}
          />
        </View>
      ) : null}

      {query.data ? (
        <Button
          label={t("facts.add")}
          icon={Plus}
          variant="secondary"
          size={44}
          style={{ alignSelf: "flex-start" }}
          onPress={() => setDraft({ id: null, kind: "limit", body: "" })}
        />
      ) : null}
      {facts.length > 0 ? (
        <AppText size={13} tone="smoke">
          {t("facts.hint")}
        </AppText>
      ) : null}

      <Sheet
        visible={draft != null}
        onClose={() => setDraft(null)}
        closeLabel={t("common.cancel")}
        title={draft?.id ? t("facts.editTitle") : t("facts.addTitle")}
      >
        {draft ? <FactForm subject={subject} draft={draft} onDone={() => setDraft(null)} /> : null}
      </Sheet>
    </Card>
  );
}

/** The sheet's body: kind chips, one line of text, save (and delete when editing). */
function FactForm({ subject, draft, onDone }: { subject: FactSubject; draft: Draft; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<FactKind>(draft.kind);
  const [body, setBody] = useState(draft.body);
  const text = cleanFactBody(body);

  const save = useMutation({
    meta: { inlineError: true },
    mutationFn: async () => {
      if (draft.id) {
        const { error } = await supabase.from("client_facts").update({ kind, body: text }).eq("id", draft.id);
        if (error) throw error;
        return;
      }
      const { error } = await supabase.from("client_facts").insert({
        ...(subject.kind === "app" ? { client_id: subject.refId } : { managed_client_id: subject.refId }),
        kind,
        body: text,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.clientFacts.all });
      onDone();
    },
  });

  const remove = useMutation({
    meta: { inlineError: true },
    mutationFn: async () => {
      const { error } = await supabase.from("client_facts").delete().eq("id", draft.id!);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.clientFacts.all });
      onDone();
    },
  });

  const busy = save.isPending || remove.isPending;
  const error = save.error ?? remove.error;

  return (
    <>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {FACT_KINDS.map((k) => (
          <SelectChip
            key={k}
            label={t(`facts.kind.${k}`)}
            icon={KIND_ICON[k]}
            selected={kind === k}
            onPress={() => setKind(k)}
          />
        ))}
      </View>
      <Input
        size="md"
        value={body}
        onChangeText={setBody}
        maxLength={FACT_MAX_LENGTH}
        autoFocus={!draft.body}
        placeholder={t(`facts.placeholder.${kind}`)}
        accessibilityLabel={t(`facts.kind.${kind}`)}
        returnKeyType="done"
        onSubmitEditing={() => {
          if (text && !busy) save.mutate();
        }}
      />
      {error ? (
        <AppText size={14} tone="ember">
          {friendlyError(error, t)}
        </AppText>
      ) : null}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button
          label={t("facts.save")}
          size={52}
          block
          style={{ flex: 1 }}
          loading={save.isPending}
          disabled={busy || text.length === 0}
          onPress={() => save.mutate()}
        />
        {draft.id ? (
          <Button
            label={t("facts.delete")}
            icon={Trash}
            variant="danger"
            size={52}
            loading={remove.isPending}
            disabled={busy}
            onPress={() => remove.mutate()}
          />
        ) : null}
      </View>
    </>
  );
}
