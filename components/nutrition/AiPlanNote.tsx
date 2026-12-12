// components/nutrition/AiPlanNote.tsx — R8: every AI meal plan says it was
// written with AI and offers "דיווח על התפריט" (Apple 5.1.2(i), Google Play's
// AI-generated content policy), on the trainer's plan screen
// (app/dashboard/nutrition/[refId].tsx) and the client's Nutrition tab.
//
// The report sheet offers three reasons; one press inserts into ai_reports
// (0042), which no app role can read back. The row carries the plan text as
// shown, so a fresh, unsaved suggestion can be reported too. A second report
// on the same saved plan hits the one-per-plan index (23505) and counts as
// sent.

import { useState } from "react";
import { View } from "react-native";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import Flag from "lucide-react-native/icons/flag";
import Sparkles from "lucide-react-native/icons/sparkles";

import { supabase } from "@/lib/supabase";
import { friendlyError } from "@/lib/friendlyError";
import { AppText, Button, colors, Icon, Pressable, Sheet } from "@/components/ui";

const REASONS = [
  ["wrong", "report.reasonWrong"],
  ["unsafe", "report.reasonUnsafe"],
  ["other", "report.reasonOther"],
] as const;
type Reason = (typeof REASONS)[number][0];

export function AiPlanNote({
  label,
  reportLabel,
  planId,
  planText,
}: {
  /** "נכתב עם AI" on the trainer's screen; the client's also says the trainer reviewed it. */
  label: string;
  /** "דיווח על התפריט": the link and the sheet's title. */
  reportLabel: string;
  /** The saved plan's id; null for a fresh suggestion that isn't saved yet. */
  planId: string | null;
  /** The AI text as shown. */
  planText: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const report = useMutation({
    meta: { inlineError: true },
    mutationFn: async (reason: Reason) => {
      const { error } = await supabase.from("ai_reports").insert({ plan_id: planId, plan_text: planText, reason });
      if (error && error.code !== "23505") throw error;
    },
  });
  const close = () => {
    setOpen(false);
    report.reset();
  };

  return (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 }}>
          <Icon icon={Sparkles} size={14} color={colors.graphite} />
          <AppText size={13} tone="graphite" style={{ flexShrink: 1 }}>
            {label}
          </AppText>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => setOpen(true)}
          hitSlop={8}
          style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, opacity: pressed ? 0.6 : 1 })}
        >
          <Icon icon={Flag} size={14} color={colors.smoke} />
          <AppText size={13} weight="medium" tone="smoke">
            {reportLabel}
          </AppText>
        </Pressable>
      </View>

      <Sheet visible={open} onClose={close} closeLabel={t("common.cancel")} title={reportLabel}>
        {report.isSuccess ? (
          <AppText size={15} lineHeight={22}>
            {t("report.thanks")}
          </AppText>
        ) : (
          <View style={{ gap: 10 }}>
            {REASONS.map(([reason, key]) => (
              <Button
                key={reason}
                label={t(key)}
                variant="secondary"
                size={52}
                block
                loading={report.isPending && report.variables === reason}
                disabled={report.isPending}
                onPress={() => report.mutate(reason)}
              />
            ))}
            {report.error ? (
              <AppText size={14} tone="ember">
                {friendlyError(report.error, t)}
              </AppText>
            ) : null}
          </View>
        )}
      </Sheet>
    </>
  );
}
