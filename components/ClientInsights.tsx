// components/ClientInsights.tsx — the client's open insights on the client
// card, with their whole text (Idan, 2026-12-12: on Home a line is cut after
// two rows, and tapping it opens this card). The same text as Home's
// "לתשומת לבך" (lib/insights/feed.ts insightText) and the same "נוסח עם AI"
// mark; read-only, the actions stay on Home. Hidden when there are none.
// The rows come from Home's own query (openInsightsQuery), so no extra fetch.

import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import Sparkles from "lucide-react-native/icons/sparkles";
import Target from "lucide-react-native/icons/target";
import TrendingUp from "lucide-react-native/icons/trending-up";
import TriangleAlert from "lucide-react-native/icons/triangle-alert";

import { insightText, type FeedInsight } from "@/lib/insights/feed";
import { openInsightsQuery } from "@/lib/queries";
import { AppText, Card, colors, Icon, type IconComponent } from "@/components/ui";

export function ClientInsights({ kind, refId }: { kind: "app" | "managed"; refId: string }) {
  const { t } = useTranslation();
  const { data } = useQuery(openInsightsQuery);
  const mine = (data ?? [])
    .filter((i) => (i.status ?? "open") === "open" && (kind === "app" ? i.client_id === refId : i.managed_client_id === refId))
    .sort((a, b) => b.severity - a.severity);
  if (mine.length === 0) return null;

  return (
    <Card style={{ gap: 14 }}>
      <AppText size={16} weight="semibold">
        {t("clientCard.insights.title")}
      </AppText>
      {mine.map((item) => (
        <InsightLine key={item.id} item={item} />
      ))}
    </Card>
  );
}

const LOOK: Record<FeedInsight["kind"], { icon: IconComponent; bg: string; fg: string }> = {
  drop_off: { icon: TriangleAlert, bg: colors.emberSoft, fg: colors.ember },
  muscle_gap: { icon: Target, bg: colors.goldSoft, fg: colors.gold },
  stall: { icon: TrendingUp, bg: colors.goldSoft, fg: colors.gold },
  overload_ready: { icon: TrendingUp, bg: colors.volt, fg: colors.ink },
};

function InsightLine({ item }: { item: FeedInsight }) {
  const { t } = useTranslation();
  const { line, why } = insightText(t, item);
  const look = LOOK[item.kind];
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
      <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: look.bg, alignItems: "center", justifyContent: "center" }}>
        <Icon icon={look.icon} size={18} color={look.fg} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <AppText size={15} lineHeight={21}>
          {line}
        </AppText>
        {why ? (
          <AppText size={13} tone="smoke">
            {why}
          </AppText>
        ) : null}
        {item.message?.trim() ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Icon icon={Sparkles} size={12} color={colors.smoke} />
            <AppText size={12} tone="smoke">
              {t("insights.aiWorded")}
            </AppText>
          </View>
        ) : null}
      </View>
    </View>
  );
}
