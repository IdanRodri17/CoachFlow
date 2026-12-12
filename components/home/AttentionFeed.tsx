// components/home/AttentionFeed.tsx — D23b: "לתשומת לבך" on the trainer Home
// (docs/design/screens/trainer-home.html), from the trainer_attention view
// (0029, main B2). It replaces the separate at-risk card.
//
// One row per item, with an icon and an action per kind:
//   risk             ember ⚠  "פספס 2 אימונים ברצף"   → "תזכורת" (WhatsApp nudge)
//   package_used_up  ember 🎟 "החבילה נגמרה…"          → "חידוש" (WhatsApp renewal)
//   package_low      gold 🎟  "נשאר אימון אחד בחבילה"  → "חידוש"
//   adjustment       ember ∿  "דילוג על … · "reason""  → the client card
//   pr               volt 🏆  "שיא אישי: … 90 ק״ג"     → the client card
// Without a phone on file the action falls back to the client card, where the
// package editor is. The view returns only the caller's rows; sorting and
// wording happen here. Copy avoids the client's gender ("דילוג על", not
// "דילגה על") — the app doesn't know it.
//
// I3 (docs/AI_INSIGHTS.md §7): the nightly insights (client_insights, 0054)
// join the same list, merged and ordered by lib/insights/feed.ts. Each has a
// "why" line from its numbers, one action and a hide (✕) button; both are
// stored (accepted / dismissed), since the acceptance rate judges each rule.
//   drop_off        ember ⚠  replaces the `risk` row  → "תזכורת" (same nudge)
//   muscle_gap      gold ◎   "חזה: אין סטים כבר שבועיים" → "להוסיף תרגיל":
//                   opens the template of the client's next workout (else
//                   their last one) for the trainer to add it; nothing is
//                   changed for them. No template → the client card.
//   stall           gold ↗   "בלי התקדמות ב-3 האימונים האחרונים" → "לבדיקה"
//   overload_ready  volt ↑   "אפשר לעלות ל-72.5 ק״ג" → "לבדיקה"
// "לבדיקה" opens the client card (there's no per-exercise history screen yet).
//
// 2026-12-10 (Idan: a long list gets ignored): only the 3 strongest insights
// across all clients show (lib/insights/feed.ts limitFeed); the rest wait
// behind a quiet "עוד N" under the list. Attention rows always show.
//
// I6: for a trainer who turned on AI insights (profiles.ai_insights_consent_at),
// drop-off, risk and package rows with a phone also get a ✨ "טיוטה אישית"
// button: DraftSheet asks draft-message for a personal WhatsApp draft. The
// one-tap fixed nudge stays as it was.
//
// R8: an insight whose line the AI wrote (`message`, set only by
// compute-insights' phrasing step) says "נוסח עם AI" under it.

import { useState } from "react";
import { Alert, Linking, View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import Activity from "lucide-react-native/icons/activity";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import MessageCircle from "lucide-react-native/icons/message-circle";
import Plus from "lucide-react-native/icons/plus";
import Sparkles from "lucide-react-native/icons/sparkles";
import Target from "lucide-react-native/icons/target";
import Ticket from "lucide-react-native/icons/ticket";
import TrendingUp from "lucide-react-native/icons/trending-up";
import TriangleAlert from "lucide-react-native/icons/triangle-alert";
import Trophy from "lucide-react-native/icons/trophy";
import X from "lucide-react-native/icons/x";

import { useAuth } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { HOME_MAX_INSIGHTS, insightText, limitFeed, mergeFeed, type FeedInsight } from "@/lib/insights/feed";
import {
  attentionQuery,
  decideInsight,
  insightTemplateFor,
  openInsightsQuery,
  type AttentionItem,
} from "@/lib/queries";
import { qk } from "@/lib/queryKeys";
import type { RosterClient } from "@/lib/useRoster";
import { buildWhatsAppLink } from "@/lib/whatsapp";
import { formatWeight } from "@/lib/workoutSession";
import { AppText, Button, colors, Icon, IconButton, ListCard, type IconComponent, Pressable } from "@/components/ui";

import { DraftSheet, type DraftTarget } from "./DraftSheet";
import { firstName } from "./format";

type Item = AttentionItem;

const MAX_ROWS = 8;

export function AttentionFeed({ roster }: { roster: RosterClient[] }) {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const [draftTarget, setDraftTarget] = useState<DraftTarget | null>(null);
  const [draftSeq, setDraftSeq] = useState(0);
  const [showAll, setShowAll] = useState(false);
  // I6: the ✨ draft button only for a trainer who opted in to AI.
  const openDraft = profile?.ai_insights_consent_at
    ? (target: DraftTarget) => {
        setDraftSeq((n) => n + 1);
        setDraftTarget(target);
      }
    : undefined;

  // Shared with the clients list (lib/queries.ts): sorted, all rows.
  const feed = useQuery(attentionQuery);
  // I3: a failed read only hides the insights; the rest of the feed stays.
  const insights = useQuery(openInsightsQuery);

  // Accept or hide: off the feed at once, stored in the background.
  const decide = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "accepted" | "dismissed" }) => decideInsight(id, status),
    onMutate: async ({ id }) => {
      await queryClient.cancelQueries({ queryKey: qk.insights.open });
      const before = queryClient.getQueryData<FeedInsight[]>(qk.insights.open);
      queryClient.setQueryData<FeedInsight[]>(qk.insights.open, (rows) => rows?.filter((r) => r.id !== id));
      return { before };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.before) queryClient.setQueryData(qk.insights.open, ctx.before);
      Alert.alert(t("insights.failed"));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: qk.insights.all }),
  });

  // U5: nothing about a client the trainer archived.
  const archived = new Set(roster.filter((c) => c.archived).map((c) => (c.kind === "app" ? c.refId : `m:${c.refId}`)));
  const all = mergeFeed(feed.data ?? [], insights.data ?? []).filter((e) => !archived.has(e.item.subject_key ?? ""));
  // At most 3 insights (the strongest) until the trainer asks for more.
  const { visible, hidden } = limitFeed(all, HOME_MAX_INSIGHTS, MAX_ROWS);
  const entries = showAll ? all : visible;
  if (entries.length === 0) return null;

  function clientOf(it: { client_id: string | null; managed_client_id: string | null }): RosterClient | undefined {
    const kind = it.client_id ? "app" : "managed";
    const refId = it.client_id ?? it.managed_client_id;
    return roster.find((c) => c.kind === kind && c.refId === refId);
  }

  const openCard = (client?: RosterClient) =>
    client ? () => router.push(`/dashboard/${client.refId}?kind=${client.kind}`) : undefined;

  /** muscle_gap: the template of the client's next (else last) workout. */
  async function openTemplate(ins: FeedInsight, client?: RosterClient) {
    let templateId: string | null = null;
    try {
      templateId = await insightTemplateFor(ins, todayISO());
    } catch {
      // Fall through to the client card.
    }
    if (templateId) router.push(`/templates/${templateId}`, { withAnchor: true });
    else openCard(client)?.();
  }

  return (
    <View style={{ gap: 10 }}>
      <View style={{ minHeight: 32, justifyContent: "center" }}>
        <AppText size={18} weight="semibold" lineHeight={23}>
          {t("trainerHome.attention")}
        </AppText>
      </View>
      <ListCard>
        {entries.map((e) => {
          const client = clientOf(e.item);
          return e.source === "attention" ? (
            <AttentionRow key={e.key} item={e.item} client={client} onOpen={openCard(client)} onDraft={openDraft} />
          ) : (
            <InsightRow
              key={e.key}
              item={e.item}
              client={client}
              onOpen={openCard(client)}
              onAccept={() => {
                decide.mutate({ id: e.item.id, status: "accepted" });
                if (e.item.kind === "muscle_gap") void openTemplate(e.item, client);
                else if (e.item.kind !== "drop_off") openCard(client)?.();
              }}
              onDismiss={() => decide.mutate({ id: e.item.id, status: "dismissed" })}
              onDraft={openDraft}
            />
          );
        })}
      </ListCard>
      {hidden > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setShowAll((v) => !v)}
          hitSlop={8}
          style={({ pressed }) => ({ alignSelf: "flex-start", minHeight: 44, justifyContent: "center", paddingHorizontal: 4, opacity: pressed ? 0.6 : 1 })}
        >
          <AppText size={14} weight="medium" tone="smoke">
            {showAll ? t("trainerHome.attentionLess") : t("trainerHome.attentionMore", { count: hidden })}
          </AppText>
        </Pressable>
      ) : null}
      <DraftSheet key={draftSeq} target={draftTarget} onClose={() => setDraftTarget(null)} />
    </View>
  );
}

/** I3: one nightly insight. The drop_off action is the WhatsApp nudge; the
 * press is stored as accepted either way (the link can't tell us it was sent). */
function InsightRow({
  item,
  client,
  onOpen,
  onAccept,
  onDismiss,
  onDraft,
}: {
  item: FeedInsight;
  client?: RosterClient;
  onOpen?: () => void;
  onAccept: () => void;
  onDismiss: () => void;
  onDraft?: (target: DraftTarget) => void;
}) {
  const { t } = useTranslation();
  const name = client?.name ?? "—";
  const { line, why } = insightText(t, item);

  let icon: IconComponent = TriangleAlert;
  let bg: string = colors.emberSoft;
  let fg: string = colors.ember;
  let action: { label: string; icon?: IconComponent; onPress: () => void } | null = null;
  let draft: DraftTarget | null = null;

  switch (item.kind) {
    case "drop_off": {
      const nudge = t("trainerHome.wa.nudge", { name: firstName(name) });
      const link = client?.phone ? buildWhatsAppLink(client.phone, nudge) : null;
      const f = (item.facts ?? {}) as Record<string, unknown>;
      if (link && client?.phone) {
        draft = {
          kind: "drop_off",
          facts: {
            reason: typeof f.reason === "string" ? f.reason : "gone_quiet",
            days_since_last: typeof f.days_since_last === "number" ? f.days_since_last : null,
            sessions_left: typeof f.sessions_left === "number" ? f.sessions_left : null,
          },
          firstName: firstName(name),
          phone: client.phone,
          fallback: nudge,
          onSent: onAccept,
        };
      }
      action = link
        ? {
            label: t("trainerHome.remind"),
            icon: MessageCircle,
            onPress: () => {
              onAccept();
              void Linking.openURL(link);
            },
          }
        : null;
      break;
    }
    case "muscle_gap":
      icon = Target;
      bg = colors.goldSoft;
      fg = colors.gold;
      action = { label: t("insights.addExercise"), icon: Plus, onPress: onAccept };
      break;
    case "stall":
      icon = TrendingUp;
      bg = colors.goldSoft;
      fg = colors.gold;
      action = client ? { label: t("insights.review"), onPress: onAccept } : null;
      break;
    case "overload_ready":
      icon = TrendingUp;
      bg = colors.volt;
      fg = colors.ink;
      action = client ? { label: t("insights.review"), onPress: onAccept } : null;
      break;
  }

  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 12, paddingStart: 14, paddingEnd: 6, minHeight: 72 }}>
      <View
        style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: bg, alignItems: "center", justifyContent: "center", marginEnd: 4 }}
      >
        <Icon icon={icon} size={20} color={fg} />
      </View>
      <Pressable
        accessibilityRole="button"
        disabled={!onOpen}
        onPress={onOpen}
        style={({ pressed }) => ({ flex: 1, minWidth: 0, gap: 2, opacity: pressed ? 0.7 : 1 })}
      >
        <AppText size={16} weight="semibold" numberOfLines={1}>
          {name}
        </AppText>
        <AppText size={14} tone="graphite" numberOfLines={2}>
          {line}
        </AppText>
        {why ? (
          <AppText size={12} tone="smoke" numberOfLines={2}>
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
      </Pressable>
      {draft && onDraft ? <DraftButton onPress={() => onDraft(draft)} /> : null}
      {action ? <Button label={action.label} icon={action.icon} variant="secondary" size={44} onPress={action.onPress} /> : null}
      <IconButton
        icon={X}
        accessibilityLabel={t("insights.hide")}
        variant="ghost"
        iconSize={18}
        iconColor={colors.smoke}
        onPress={onDismiss}
      />
    </View>
  );
}

/** I6: the ✨ "טיוטה אישית" button. */
function DraftButton({ onPress }: { onPress: () => void }) {
  const { t } = useTranslation();
  return <IconButton icon={Sparkles} accessibilityLabel={t("insights.draft.button")} variant="ghost" iconSize={20} onPress={onPress} />;
}

function AttentionRow({
  item,
  client,
  onOpen,
  onDraft,
}: {
  item: Item;
  client?: RosterClient;
  onOpen?: () => void;
  onDraft?: (target: DraftTarget) => void;
}) {
  const { t } = useTranslation();
  const name = client?.name ?? "—";
  const left = item.sessions_left ?? 0;

  let icon: IconComponent = TriangleAlert;
  let bg: string = colors.emberSoft;
  let fg: string = colors.ember;
  let line = "";
  let action: { label: string; icon?: IconComponent; text: string } | null = null;

  switch (item.kind) {
    case "risk":
      line = item.detail === "missed_streak" ? t("home.atRisk.missedStreak") : t("home.atRisk.goneQuiet");
      action = {
        label: t("trainerHome.remind"),
        icon: MessageCircle,
        text: t("trainerHome.wa.nudge", { name: firstName(name) }),
      };
      break;
    case "package_used_up":
    case "package_low":
      icon = Ticket;
      if (item.kind === "package_low" && left > 0) {
        bg = colors.goldSoft;
        fg = colors.gold;
      }
      line =
        item.kind === "package_used_up"
          ? t("trainerHome.att.usedUp")
          : left > 0
            ? t("trainerHome.att.packageLow", { count: left })
            : t("trainerHome.att.packageEmpty");
      action = {
        label: t("trainerHome.renew"),
        text: left > 0 ? t("trainerHome.wa.renewLeft", { name: firstName(name), count: left }) : t("trainerHome.wa.renewDone", { name: firstName(name) }),
      };
      break;
    case "adjustment": {
      icon = Activity;
      const what =
        item.action === "swapped"
          ? t("trainerHome.att.swapped", { exercise: item.exercise_name ?? "—" })
          : t("trainerHome.att.skipped", { exercise: item.exercise_name ?? "—" });
      line = item.detail ? `${what} · "${item.detail}"` : what;
      break;
    }
    case "pr": {
      icon = Trophy;
      bg = colors.volt;
      fg = colors.ink;
      const pr = t("trainerHome.att.pr", {
        exercise: item.exercise_name ?? "—",
        weight: item.weight != null ? formatWeight(item.weight) : "—",
      });
      const more = (item.item_count ?? 1) - 1;
      line = more > 0 ? `${pr} · ${t("trainerHome.att.more", { count: more })}` : pr;
      break;
    }
  }

  const link = action && client?.phone ? buildWhatsAppLink(client.phone, action.text) : null;
  const draft: DraftTarget | null =
    action && link && client?.phone
      ? item.kind === "risk"
        ? {
            kind: "drop_off",
            facts: {
              reason: item.detail === "missed_streak" ? "missed_streak" : "gone_quiet",
              days_since_last: null,
              sessions_left: item.sessions_left ?? null,
            },
            firstName: firstName(name),
            phone: client.phone,
            fallback: action.text,
          }
        : item.kind === "package_used_up" || item.kind === "package_low"
          ? {
              kind: item.kind === "package_low" && left > 0 ? "package_low" : "package_used_up",
              facts: { sessions_left: left },
              firstName: firstName(name),
              phone: client.phone,
              fallback: action.text,
            }
          : null
      : null;

  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, paddingHorizontal: 14, minHeight: 72 }}>
      <View
        style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}
      >
        <Icon icon={icon} size={20} color={fg} />
      </View>
      <Pressable
        accessibilityRole="button"
        disabled={!onOpen}
        onPress={onOpen}
        style={({ pressed }) => ({ flex: 1, minWidth: 0, gap: 2, opacity: pressed ? 0.7 : 1 })}
      >
        <AppText size={16} weight="semibold" numberOfLines={1}>
          {name}
        </AppText>
        <AppText size={14} tone="graphite" numberOfLines={2}>
          {line}
        </AppText>
      </Pressable>
      {draft && onDraft ? <DraftButton onPress={() => onDraft(draft)} /> : null}
      {action && (link || onOpen) ? (
        <Button
          label={action.label}
          icon={action.icon}
          variant="secondary"
          size={44}
          onPress={() => (link ? Linking.openURL(link) : onOpen?.())}
        />
      ) : onOpen ? (
        <Icon icon={ChevronRight} size={20} color={colors.smoke} mirror />
      ) : null}
    </View>
  );
}
