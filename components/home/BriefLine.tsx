// components/home/BriefLine.tsx — the pre-workout brief (docs/AI_INSIGHTS.md
// §7): one quiet line before a client's next session, e.g.
// "בפעם הקודמת: רגליים, גב · לחיצת חזה: בלי התקדמות (70×8)".
// Shown on the Home's "הבא בתור" card and on the client card when a session
// is coming up. Built by lib/insights/brief.ts from the last session's
// muscles (clientContextQuery) and the client's open insights (the same
// cached read as "לתשומת לבך"). No LLM call. Nothing to say → nothing shown.

import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import Lightbulb from "lucide-react-native/icons/lightbulb";

import { briefLine } from "@/lib/insights/brief";
import { clientContextQuery, openInsightsQuery } from "@/lib/queries";
import { AppText, colors, Icon } from "@/components/ui";

export function BriefLine({ kind, refId, dark = false }: { kind: "app" | "managed"; refId: string; dark?: boolean }) {
  const { t } = useTranslation();
  const context = useQuery(clientContextQuery(kind, refId));
  const insights = useQuery(openInsightsQuery);
  const key = kind === "app" ? refId : `m:${refId}`;

  const line = briefLine(t, {
    lastMuscles: context.data?.last?.muscles ?? [],
    insights: (insights.data ?? []).filter((i) => i.subject_key === key),
  });
  if (!line) return null;

  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
      <Icon icon={Lightbulb} size={16} color={dark ? colors.ash : colors.smoke} />
      <AppText size={14} tone={dark ? "bone" : "graphite"} numberOfLines={2} style={{ flex: 1 }}>
        {line}
      </AppText>
    </View>
  );
}
