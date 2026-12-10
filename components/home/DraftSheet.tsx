// components/home/DraftSheet.tsx — AI Insights step I6 (docs/AI_INSIGHTS.md
// §6, §7): "טיוטה אישית". Opened from a drop-off or package row on the
// trainer Home (AttentionFeed), only for a trainer who turned on AI insights.
//
// It asks draft-message for a WhatsApp draft in the chosen tone, fills the
// client's first name in here (the name is never sent), and lets the trainer
// edit it. "פתיחה בוואטסאפ" opens the chat pre-filled; the trainer sends it.
// If the AI can't help (daily limit, a failed check, no network) the field
// holds the usual fixed text instead, with a line saying why.

import { useEffect, useState } from "react";
import { ActivityIndicator, Linking, View } from "react-native";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import MessageCircle from "lucide-react-native/icons/message-circle";

import { fillDraftName } from "@/lib/insights/feed";
import { isDailyLimitError } from "@/lib/nutritionPlan";
import { supabase } from "@/lib/supabase";
import { buildWhatsAppLink } from "@/lib/whatsapp";
import { AppText, Button, colors, Input, Segmented, Sheet } from "@/components/ui";

export type DraftKind = "drop_off" | "package_low" | "package_used_up";
type Tone = "warm" | "brief" | "light";

export type DraftTarget = {
  kind: DraftKind;
  /** drop_off: reason, days_since_last, sessions_left; package_*: sessions_left. */
  facts: Record<string, number | string | null>;
  firstName: string;
  phone: string;
  /** The fixed text the row would send without AI. */
  fallback: string;
  /** Called when the trainer opens WhatsApp (an insight row marks itself accepted). */
  onSent?: () => void;
};

export function DraftSheet({ target, onClose }: { target: DraftTarget | null; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [tone, setTone] = useState<Tone>("warm");
  const [text, setText] = useState("");
  const [note, setNote] = useState<"ai" | "limit" | "failed" | null>(null);

  const draft = useMutation({
    mutationFn: async ({ target: tg, tone: tn }: { target: DraftTarget; tone: Tone }) => {
      const { data, error } = await supabase.functions.invoke("draft-message", {
        body: { kind: tg.kind, facts: tg.facts, tone: tn, locale: i18n.language === "en" ? "en" : "he" },
      });
      if (error) throw new Error(isDailyLimitError(error) ? "daily_limit" : "no_draft");
      if (typeof data?.text !== "string") throw new Error("no_draft");
      return fillDraftName(data.text, tg.firstName);
    },
    onSuccess: (out) => {
      setText(out);
      setNote("ai");
    },
    onError: (e, { target: tg }) => {
      setText(tg.fallback);
      setNote(e instanceof Error && e.message === "daily_limit" ? "limit" : "failed");
    },
  });

  // A fresh draft each time the sheet opens for a row (the parent remounts
  // this component per opening, with a new key, so state starts clean).
  useEffect(() => {
    if (target) draft.mutate({ target, tone: "warm" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  if (!target) return null;
  const link = text.trim() ? buildWhatsAppLink(target.phone, text.trim()) : null;

  return (
    <Sheet visible onClose={onClose} closeLabel={t("common.cancel")} title={t("insights.draft.title", { name: target.firstName })}>
      <Segmented<Tone>
        size="lg"
        value={tone}
        onChange={(v) => {
          if (draft.isPending) return; // one draft at a time, so a late answer can't overwrite
          setTone(v);
          draft.mutate({ target, tone: v });
        }}
        options={[
          { value: "warm", label: t("insights.draft.tone.warm") },
          { value: "brief", label: t("insights.draft.tone.brief") },
          { value: "light", label: t("insights.draft.tone.light") },
        ]}
      />
      {draft.isPending ? (
        <View style={{ minHeight: 120, alignItems: "center", justifyContent: "center", gap: 8 }}>
          <ActivityIndicator color={colors.graphite} />
          <AppText size={14} tone="graphite">
            {t("insights.draft.writing")}
          </AppText>
        </View>
      ) : (
        <Input
          multiline
          value={text}
          onChangeText={setText}
          maxLength={600}
          style={{ minHeight: 120 }}
          accessibilityLabel={t("insights.draft.title", { name: target.firstName })}
        />
      )}
      {note && !draft.isPending ? (
        <AppText size={13} tone={note === "ai" ? "graphite" : "ember"} lineHeight={19}>
          {t(`insights.draft.note.${note}`)}
        </AppText>
      ) : null}
      <Button
        label={t("insights.draft.send")}
        icon={MessageCircle}
        size={56}
        block
        disabled={!link || draft.isPending}
        onPress={() => {
          if (!link) return;
          target.onSent?.();
          onClose();
          void Linking.openURL(link);
        }}
      />
    </Sheet>
  );
}
