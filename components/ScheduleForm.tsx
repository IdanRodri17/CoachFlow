// components/ScheduleForm.tsx — shared body for creating/editing a scheduled
// workout. Used by schedule/new.tsx and schedule/[id].tsx.
//
// Designed to be FAST and forgiving (the trainer is often in a hurry):
//   - Client: pick one from the roster OR type a one-off name (which the screen
//     turns into an offline client). One of the two is required.
//   - Template: optional — "אימון חופשי" schedules without one.
//   - Time: optional ("כל שעה").
// It returns a clean payload; the screen does the DB work.
//
// D24b: rebuilt to docs/design/screens/trainer-new-session.html — client
// avatars (+ "אחר"), עם המאמן | עצמאי, template radio rows with exercise
// counts, date chips (+ "תאריך אחר"), time chips with the trainer's booked
// times crossed out, weekday toggles + 4 weeks / 8 weeks / 3 months, note
// chips + text, and a sticky footer with the summary and "קביעת N אימונים".
// N comes from lib/schedule.ts expandScheduleDates(), the same rule
// schedule/new.tsx inserts with, so the button never promises a different count.
// Props and payload are unchanged.
//
// V23 (Step 13): under the length control, "עד סוף החבילה" repeats exactly
// as many times as the picked client still has paid for — package total,
// minus used, minus what's already on the calendar (lib/schedule.ts
// sessionsUntilPackageEnds). No package, or nothing left, shows the chip
// disabled with the reason; it never falls back to a week count silently.
//
// V23 (Step 14): when creating, "מתאמן אחד | קבוצה" — a group picks two or
// more roster clients (app and offline mixed) for one slot, and the screen
// inserts one row per attendee (0035 session_group_id). No one-off name in a
// group, and no "עד סוף החבילה": each attendee has their own package.
//
// P37 (2026-11-30, Idan): TimeChips' "שעה אחרת" picks any time with the
// phone's own picker, so a note under the chips now says when the chosen time
// is a booked minute (ember; booking it asks first) or less than an hour from
// a session (gold; sessions take an hour, as the calendar assumes), with the
// clients' names. It checks the chosen date only, as "תפוס" always has.
// 2026-12-01 (Idan): only sessions with the trainer hold the trainer's time.
// A client's solo workout is never "תפוס" or in the note, and a new solo
// workout shows neither, since the trainer isn't there.
//
// 2026-12-05 (Idan): one picked client's "חשוב לזכור" lines (limitations
// first, components/ClientFacts.tsx) show under the avatars, so the workout
// is picked with them in view. Not for a group or a one-off name.

import { useState, type ReactNode } from "react";
import { Alert, KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import Calendar from "lucide-react-native/icons/calendar";
import CalendarPlus from "lucide-react-native/icons/calendar-plus";
import Check from "lucide-react-native/icons/check";
import Clock from "lucide-react-native/icons/clock";
import PackageIcon from "lucide-react-native/icons/package";
import Plus from "lucide-react-native/icons/plus";
import TriangleAlert from "lucide-react-native/icons/triangle-alert";
import User from "lucide-react-native/icons/user";
import Users from "lucide-react-native/icons/users";

import { qk } from "@/lib/queryKeys";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { addDays, todayISO } from "@/lib/dates";
import {
  expandScheduleDates,
  sessionsUntilPackageEnds,
  timeClash,
  type PackageBalance,
  type ScheduleRepeat,
} from "@/lib/schedule";
import type { RosterClient } from "@/lib/useRoster";
import { DateChips } from "@/components/DateChips";
import { TimeChips } from "@/components/TimeChips";
import { FactLines, useClientFacts } from "@/components/ClientFacts";
import { firstName, localMinutesNow, minutesOf, shortDate, weekdayLetter } from "@/components/home/format";
import {
  AppText,
  Avatar,
  Button,
  Card,
  colors,
  Icon,
  Input,
  ListCard,
  Pressable,
  Segmented,
  SelectChip,
} from "@/components/ui";
import { FormScrollView, KeyboardFooter } from "@/components/ui/KeyboardForm";

type ClientRef = { kind: "app" | "managed"; refId: string };

export type ClientChoice =
  | { mode: "existing"; kind: "app" | "managed"; refId: string }
  | { mode: "new"; name: string };

export type SchedulePayload = {
  client: ClientChoice;
  templateId: string | null;
  date: string;
  time: string | null;
  note: string | null;
  // true = a fixed session with the trainer (client can't move it);
  // false = a solo workout the client can shift.
  withTrainer: boolean;
  // When set, repeat on these weekdays (0=Sun..6=Sat) for `count` weeks/months
  // from `date` — or, unit "sessions", exactly `count` workouts.
  repeat?: ScheduleRepeat;
  // A group session (2+ attendees): one row each per date. `client` is then
  // the first attendee, so the single-client path still type-checks.
  group?: ClientRef[];
};

export type ScheduleFormInitial = {
  client?: ClientRef;
  templateId?: string | null;
  date?: string;
  time?: string | null;
  note?: string | null;
  withTrainer?: boolean;
};

const WEEKDAY_KEYS = [
  "schedule.form.weekday.sun",
  "schedule.form.weekday.mon",
  "schedule.form.weekday.tue",
  "schedule.form.weekday.wed",
  "schedule.form.weekday.thu",
  "schedule.form.weekday.fri",
  "schedule.form.weekday.sat",
];

const DURATIONS = {
  w4: { count: 4, unit: "weeks" },
  w8: { count: 8, unit: "weeks" },
  m3: { count: 3, unit: "months" },
} as const;
type Duration = keyof typeof DURATIONS;

const NOTE_CHIPS = ["noteLight", "noteTechnique", "noteWarmup"] as const;


export function ScheduleForm({
  roster,
  templates,
  loadingRoster,
  loadingTemplates,
  initial,
  submitLabel,
  submitting,
  errorMessage,
  onSubmit,
  footer,
  allowRepeat,
}: {
  roster: RosterClient[];
  templates: { id: string; name: string }[];
  loadingRoster: boolean;
  loadingTemplates: boolean;
  initial?: ScheduleFormInitial;
  submitLabel: string;
  submitting: boolean;
  errorMessage?: string | null;
  onSubmit: (payload: SchedulePayload) => void;
  footer?: ReactNode;
  allowRepeat?: boolean; // show the "repeat weekly" option (creating, not editing)
}) {
  const { t, i18n } = useTranslation();
  const { session } = useAuth();
  const insets = useSafeAreaInsets();
  const lang = i18n.language;
  const today = todayISO();

  const [selected, setSelected] = useState<ClientRef | null>(initial?.client ?? null);
  const [groupMode, setGroupMode] = useState(false);
  const [group, setGroup] = useState<ClientRef[]>([]);
  const [showNewName, setShowNewName] = useState(false);
  const [newName, setNewName] = useState("");
  const [templateId, setTemplateId] = useState<string | null>(initial?.templateId ?? null);
  const [date, setDate] = useState(initial?.date ?? addDays(today, 1));
  const [time, setTime] = useState<string | null>(initial?.time ? initial.time.slice(0, 5) : null);
  const [noteChips, setNoteChips] = useState<string[]>([]);
  const [note, setNote] = useState(initial?.note ?? "");
  const [withTrainer, setWithTrainer] = useState(initial?.withTrainer ?? true);
  const [repeatDays, setRepeatDays] = useState<number[]>([]);
  const [duration, setDuration] = useState<Duration | "package">("w4");
  const [validationError, setValidationError] = useState<string | null>(null);
  // The sticky footer's height: on Android it rides the keyboard (P39), so a
  // focused field has to clear it as well as the keyboard.
  const [footerHeight, setFooterHeight] = useState(0);

  const quickDates = [0, 1, 2, 3].map((i) => addDays(today, i));
  const [showOtherDate, setShowOtherDate] = useState(!quickDates.includes(date));

  // The trainer's sessions on the chosen day, for "תפוס" and the clash note
  // (under "scheduled-trainer", so every schedule change refreshes it). Only
  // sessions with the trainer: a client's solo workout doesn't take their time.
  const busy = useQuery({
    queryKey: qk.scheduledTrainer.day(date),
    enabled: !!session,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("scheduled_workouts")
        .select("scheduled_time, client_id, managed_client_id")
        .eq("trainer_id", session!.user.id)
        .eq("scheduled_date", date)
        .eq("with_trainer", true)
        .not("scheduled_time", "is", null);
      if (error) throw error;
      return data.map((r) => ({
        time: (r.scheduled_time as string).slice(0, 5),
        refId: r.client_id ?? r.managed_client_id,
      }));
    },
  });
  // Editing: the session's own time isn't "booked" against itself (a solo
  // session's row isn't in the list, so there's nothing to leave out). A new
  // solo workout is checked against nothing: the trainer isn't there.
  const ownTime =
    initial?.withTrainer !== false && initial?.date === date && initial?.time ? initial.time.slice(0, 5) : null;
  const booked = withTrainer ? (busy.data ?? []).filter((b) => b.time !== ownTime) : [];
  const busyTimes = [...new Set(booked.map((b) => b.time))];
  // P37: the chosen time against the day's sessions, an hour each as the
  // calendar assumes: the same minute is "taken" (only the phone's picker can
  // land there; its chip is "תפוס"), less than an hour away is "close".
  const clash = time ? timeClash(time, busyTimes) : null;
  const clashNames = clash
    ? booked
        .filter((b) => b.time === clash.time)
        .map((b) => roster.find((c) => c.refId === b.refId)?.name)
        .filter((name): name is string => !!name)
        .map(firstName)
        .join(", ")
    : "";

  const counts = useQuery({
    queryKey: qk.templates.exerciseCounts,
    queryFn: async () => {
      const { data, error } = await supabase.from("template_exercises").select("template_id");
      if (error) throw error;
      const m = new Map<string, number>();
      data.forEach((r) => m.set(r.template_id, (m.get(r.template_id) ?? 0) + 1));
      return m;
    },
  });

  const usingNewName = showNewName && newName.trim().length > 0;
  // "חשוב לזכור" for one picked roster client.
  const { facts } = useClientFacts(!groupMode && selected && !usingNewName ? selected : null);

  // "Until the package ends": the picked client's package and the workouts
  // already scheduled for them from today on. Always refetched on open — a
  // stale count would book sessions twice.
  const packageClient = allowRepeat && !groupMode && selected && !usingNewName ? selected : null;
  const balance = useQuery({
    queryKey: qk.package.left(packageClient?.kind ?? null, packageClient?.refId),
    enabled: !!session && !!packageClient,
    staleTime: 0,
    queryFn: async (): Promise<PackageBalance | null> => {
      const column = packageClient!.kind === "app" ? "client_id" : "managed_client_id";
      const [pkg, upcoming] = await Promise.all([
        supabase
          .from("packages")
          .select("total_sessions, used_sessions")
          .eq("trainer_id", session!.user.id)
          .eq(column, packageClient!.refId)
          .maybeSingle(),
        supabase
          .from("scheduled_workouts")
          .select("id", { count: "exact", head: true })
          .eq("trainer_id", session!.user.id)
          .eq(column, packageClient!.refId)
          .eq("status", "scheduled")
          .gte("scheduled_date", todayISO()),
      ]);
      if (pkg.error) throw pkg.error;
      if (upcoming.error) throw upcoming.error;
      if (!pkg.data) return null;
      return { total: pkg.data.total_sessions, used: pkg.data.used_sessions, upcoming: upcoming.count ?? 0 };
    },
  });
  const packagePlan = packageClient && balance.data !== undefined ? sessionsUntilPackageEnds(balance.data) : null;
  const usePackage = duration === "package" && packagePlan?.ok === true;
  // Switching to a client without a package drops back to the default length.
  const weeksOrMonths: Duration = duration === "package" ? "w4" : duration;

  const sortedDays = [...repeatDays].sort((a, b) => a - b);
  const repeat: ScheduleRepeat | undefined =
    allowRepeat && repeatDays.length > 0
      ? usePackage && packagePlan?.ok
        ? { days: sortedDays, count: packagePlan.sessions, unit: "sessions" }
        : { days: sortedDays, ...DURATIONS[weeksOrMonths] }
      : undefined;
  const dates = expandScheduleDates(date, repeat);

  function handleSubmit() {
    let client: ClientChoice | null = null;
    if (groupMode) {
      if (group.length < 2) {
        setValidationError(t("sessionForm.groupPickTwo"));
        return;
      }
      client = { mode: "existing", kind: group[0].kind, refId: group[0].refId };
    } else if (usingNewName) client = { mode: "new", name: newName.trim() };
    else if (selected) client = { mode: "existing", kind: selected.kind, refId: selected.refId };
    if (!client) {
      setValidationError(t("schedule.form.pickClientError"));
      return;
    }
    setValidationError(null);
    const fullNote = [...noteChips.map((k) => t(`sessionForm.${k}`)), note.trim()].filter(Boolean).join(" · ");
    const payload: SchedulePayload = {
      client,
      templateId,
      date,
      time,
      note: fullNote.length > 0 ? fullNote : null,
      withTrainer,
      repeat,
      group: groupMode ? group : undefined,
    };
    // 2026-11-26 (Idan): a time that has already passed is allowed, with a
    // warning. An edit that keeps the session's own day and time isn't asked
    // again (a note on yesterday's session shouldn't nag).
    const ownSlot = initial != null && initial.date === date && (initial.time ? initial.time.slice(0, 5) : null) === time;
    const past = date < today || (date === today && time != null && minutesOf(time) < localMinutesNow());
    const book = () => {
      if (past && !ownSlot) {
        Alert.alert(t("sessionForm.pastTitle"), t("sessionForm.pastBody"), [
          { text: t("common.cancel"), style: "cancel" },
          { text: t("sessionForm.pastConfirm"), onPress: () => onSubmit(payload) },
        ]);
        return;
      }
      onSubmit(payload);
    };
    // P37: a second session at a booked minute needs a yes; "close" only notes it.
    if (clash?.kind === "taken") {
      Alert.alert(t("sessionForm.clashTitle"), t("sessionForm.clashBody", { time: clash.time }), [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("sessionForm.clashConfirm"), onPress: book },
      ]);
      return;
    }
    book();
  }

  const inGroup = (c: ClientRef) => group.some((g) => g.kind === c.kind && g.refId === c.refId);

  // "16 אימונים · ימי א׳ וה׳ ב-09:30 · עד 22.11" / "ו׳ 2.10 · 09:30"
  const dayNames = (repeat?.days ?? []).map((d) => t(WEEKDAY_KEYS[d]));
  const joinedDays =
    dayNames.length > 1
      ? `${dayNames.slice(0, -1).join(", ")}${t("sessionForm.and")}${dayNames[dayNames.length - 1]}`
      : dayNames[0];
  const when = repeat
    ? [
        usePackage ? t("sessionForm.untilPackageEndsShort") : null,
        t("sessionForm.sessions", { count: dates.length }),
        [t("sessionForm.onDays", { days: joinedDays }), time ? t("sessionForm.at", { time }) : null]
          .filter(Boolean)
          .join(" "),
        t("sessionForm.until", { date: shortDate(dates[dates.length - 1], lang) }),
      ]
        .filter(Boolean)
        .join(" · ")
    : [`${weekdayLetter(date, lang)} ${shortDate(date, lang)}`, time].filter(Boolean).join(" · ");
  const summary = groupMode ? `${t("sessionForm.groupSummary", { count: group.length })} · ${when}` : when;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.chalk }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? 100 : 0}
    >
      <FormScrollView
        keyboardShouldPersistTaps="handled"
        bottomOffset={footerHeight}
        contentContainerStyle={{ paddingTop: 12, paddingBottom: 24, gap: 22 }}
      >
        {/* Client */}
        <Section title={t("sessionForm.client")}>
          {allowRepeat ? (
            <View style={{ paddingHorizontal: 20 }}>
              <Segmented
                value={groupMode ? "group" : "one"}
                onChange={(v) => {
                  setGroupMode(v === "group");
                  setValidationError(null);
                  // Carry the picked client into the group, and back out.
                  if (v === "group") {
                    setGroup(selected && !usingNewName ? [selected] : []);
                    setShowNewName(false);
                    setNewName("");
                  } else {
                    setSelected(group[0] ?? null);
                  }
                }}
                options={[
                  { value: "one", label: t("sessionForm.oneClient"), icon: User },
                  { value: "group", label: t("sessionForm.group"), icon: Users },
                ]}
              />
            </View>
          ) : null}
          {loadingRoster ? null : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 20, gap: 6, paddingTop: 4 }}
            >
              {roster.map((c) => {
                const on = groupMode
                  ? inGroup(c)
                  : !usingNewName && selected?.kind === c.kind && selected?.refId === c.refId;
                return (
                  <Pressable
                    key={`${c.kind}-${c.refId}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={c.name}
                    onPress={() => {
                      if (groupMode) {
                        const ref = { kind: c.kind, refId: c.refId };
                        setGroup((prev) => (inGroup(ref) ? prev.filter((g) => g.kind !== ref.kind || g.refId !== ref.refId) : [...prev, ref]));
                        return;
                      }
                      setSelected({ kind: c.kind, refId: c.refId });
                      setShowNewName(false);
                      setNewName("");
                    }}
                    style={{ width: 62, alignItems: "center", gap: 6 }}
                  >
                    <View>
                      <Avatar id={c.refId} name={c.name} size={52} />
                      {on ? (
                        <View
                          style={{
                            position: "absolute",
                            top: -2,
                            end: -2,
                            width: 22,
                            height: 22,
                            borderRadius: 11,
                            backgroundColor: colors.volt,
                            borderWidth: 2,
                            borderColor: colors.chalk,
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Icon icon={Check} size={12} strokeWidth={3} />
                        </View>
                      ) : null}
                    </View>
                    <AppText size={13} weight={on ? "semibold" : "medium"} center numberOfLines={1}>
                      {firstName(c.name)}
                    </AppText>
                  </Pressable>
                );
              })}
              {groupMode ? null : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: showNewName }}
                  onPress={() => {
                    setShowNewName(true);
                    setSelected(null);
                  }}
                  style={{ width: 62, alignItems: "center", gap: 6 }}
                >
                  <View
                    style={{
                      width: 52,
                      height: 52,
                      borderRadius: 26,
                      borderWidth: 1.5,
                      borderStyle: "dashed",
                      borderColor: showNewName ? colors.ink : colors.ash,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Icon icon={Plus} size={22} color={colors.graphite} />
                  </View>
                  <AppText size={13} weight="medium" tone="graphite" center>
                    {t("sessionForm.other")}
                  </AppText>
                </Pressable>
              )}
            </ScrollView>
          )}
          {groupMode ? (
            <AppText size={13} tone="graphite" style={{ paddingHorizontal: 20 }}>
              {group.length >= 2 ? t("sessionForm.groupPicked", { count: group.length }) : t("sessionForm.groupPickTwo")}
            </AppText>
          ) : null}
          {showNewName ? (
            <View style={{ paddingHorizontal: 20 }}>
              <Input
                size="md"
                value={newName}
                onChangeText={setNewName}
                placeholder={t("sessionForm.oneOffPlaceholder")}
                autoCapitalize="words"
                autoFocus
                editable={!submitting}
                accessibilityLabel={t("sessionForm.oneOffPlaceholder")}
              />
            </View>
          ) : null}
          {facts.length > 0 ? (
            <View style={{ paddingHorizontal: 20 }}>
              <Card style={{ padding: 14, gap: 10 }}>
                <AppText size={13} weight="medium" tone="smoke">
                  {t("facts.title")}
                </AppText>
                <FactLines facts={facts} max={3} />
              </Card>
            </View>
          ) : null}
        </Section>

        {/* Type */}
        <Section title={t("sessionForm.type")}>
          <View style={{ paddingHorizontal: 20, gap: 10 }}>
            <Segmented
              size="lg"
              value={withTrainer ? "with" : "solo"}
              onChange={(v) => setWithTrainer(v === "with")}
              options={[
                { value: "with", label: t("sessionForm.withTrainer"), icon: Users },
                { value: "solo", label: t("sessionForm.solo"), icon: User },
              ]}
            />
            <AppText size={13} tone="graphite">
              {withTrainer ? t("sessionForm.withTrainerHint") : t("sessionForm.soloHint")}
            </AppText>
          </View>
        </Section>

        {/* Workout */}
        <Section title={t("sessionForm.workout")}>
          <View style={{ paddingHorizontal: 20 }}>
            {loadingTemplates ? null : (
              <ListCard inset={16}>
                {[...templates.map((tpl) => ({ id: tpl.id as string | null, name: tpl.name })), { id: null, name: "" }].map(
                  (row) => {
                    const on = templateId === row.id;
                    const count = row.id ? counts.data?.get(row.id) ?? 0 : null;
                    return (
                      <Pressable
                        key={row.id ?? "free"}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: on }}
                        onPress={() => setTemplateId(row.id)}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 12,
                          minHeight: 56,
                          paddingHorizontal: 16,
                          backgroundColor: on ? colors.chalk : undefined,
                        }}
                      >
                        <View
                          style={{
                            width: 22,
                            height: 22,
                            borderRadius: 11,
                            borderWidth: on ? 7 : 2,
                            borderColor: on ? colors.ink : colors.ash,
                          }}
                        />
                        <AppText size={16} weight={on ? "semibold" : "medium"} style={{ flex: 1 }} numberOfLines={1}>
                          {row.id ? row.name : t("sessionForm.free")}
                        </AppText>
                        <AppText size={13} tone="graphite">
                          {row.id ? t("sessionForm.exercises", { count: count ?? 0 }) : t("sessionForm.noTemplate")}
                        </AppText>
                      </Pressable>
                    );
                  },
                )}
              </ListCard>
            )}
          </View>
        </Section>

        {/* When */}
        <Section title={t("sessionForm.when")}>
          <View style={{ paddingHorizontal: 20, gap: 12 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {quickDates.map((d, i) => (
                <SelectChip
                  key={d}
                  label={
                    i === 0
                      ? t("sessionForm.today", { date: shortDate(d, lang) })
                      : i === 1
                        ? t("sessionForm.tomorrow", { date: shortDate(d, lang) })
                        : `${weekdayLetter(d, lang)} ${shortDate(d, lang)}`
                  }
                  selected={date === d && !showOtherDate}
                  onPress={() => {
                    setDate(d);
                    setShowOtherDate(false);
                  }}
                />
              ))}
              <SelectChip
                label={t("sessionForm.otherDate")}
                icon={Calendar}
                selected={showOtherDate}
                onPress={() => setShowOtherDate((v) => !v)}
              />
            </View>
            {showOtherDate ? <DateChips value={date} onChange={setDate} /> : null}
            <TimeChips value={time} onChange={setTime} busy={busyTimes} />
            {clash ? (
              <View
                accessibilityLiveRegion="polite"
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  padding: 12,
                  borderRadius: 14,
                  backgroundColor: clash.kind === "taken" ? colors.emberSoft : colors.goldSoft,
                }}
              >
                <Icon
                  icon={clash.kind === "taken" ? TriangleAlert : Clock}
                  size={18}
                  color={clash.kind === "taken" ? colors.ember : colors.gold}
                />
                <AppText size={14} weight="medium" tone={clash.kind === "taken" ? "ember" : "gold"} style={{ flex: 1 }}>
                  {[
                    t(clash.kind === "taken" ? "sessionForm.clashTaken" : "sessionForm.clashClose", { time: clash.time }),
                    clashNames,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </AppText>
              </View>
            ) : null}
          </View>
        </Section>

        {/* Repeats weekly (create only) */}
        {allowRepeat ? (
          <Section title={t("sessionForm.repeat")}>
            <View style={{ paddingHorizontal: 20, gap: 12 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                {WEEKDAY_KEYS.map((key, i) => {
                  const on = repeatDays.includes(i);
                  return (
                    <Pressable
                      key={key}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      onPress={() => setRepeatDays((prev) => (on ? prev.filter((d) => d !== i) : [...prev, i]))}
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 22,
                        borderWidth: on ? 0 : 1,
                        borderColor: colors.lineStrong,
                        backgroundColor: on ? colors.ink : colors.paper,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <AppText size={15} weight="semibold" tone={on ? "white" : "ink"} center>
                        {t(key)}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
              <Segmented
                value={usePackage ? null : weeksOrMonths}
                onChange={setDuration}
                options={[
                  { value: "w4", label: t("sessionForm.weeks4") },
                  { value: "w8", label: t("sessionForm.weeks8") },
                  { value: "m3", label: t("sessionForm.months3") },
                ]}
              />
              {/* A chip row under the segmented control: a 4th segment would
                  squeeze the Hebrew labels at phone width. */}
              {packageClient ? (
                <View style={{ alignItems: "flex-start", gap: 6 }}>
                  <SelectChip
                    label={
                      packagePlan?.ok
                        ? t("sessionForm.untilPackageEnds", { n: packagePlan.sessions })
                        : t("sessionForm.untilPackageEndsShort")
                    }
                    icon={PackageIcon}
                    selected={usePackage}
                    disabled={!packagePlan?.ok}
                    onPress={() => setDuration(usePackage ? "w4" : "package")}
                  />
                  {packagePlan && !packagePlan.ok ? (
                    <AppText size={13} tone="graphite">
                      {packagePlan.reason === "noPackage"
                        ? t("sessionForm.packageNone")
                        : t("sessionForm.packageNothingLeft")}
                    </AppText>
                  ) : usePackage && balance.data && balance.data.upcoming > 0 ? (
                    <AppText size={13} tone="graphite">
                      {t("sessionForm.packageUpcoming", { n: balance.data.upcoming })}
                    </AppText>
                  ) : null}
                </View>
              ) : null}
            </View>
          </Section>
        ) : null}

        {/* Note */}
        <Section title={t("sessionForm.note")}>
          <View style={{ paddingHorizontal: 20, gap: 8 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {NOTE_CHIPS.map((k) => {
                const on = noteChips.includes(k);
                return (
                  <SelectChip
                    key={k}
                    label={t(`sessionForm.${k}`)}
                    selected={on}
                    onPress={() => setNoteChips((prev) => (on ? prev.filter((x) => x !== k) : [...prev, k]))}
                  />
                );
              })}
            </View>
            <Input
              size="md"
              value={note}
              onChangeText={setNote}
              placeholder={t("sessionForm.notePlaceholder")}
              editable={!submitting}
              accessibilityLabel={t("sessionForm.note")}
            />
            <AppText size={13} tone="graphite">
              {t("sessionForm.noteHint")}
            </AppText>
          </View>
        </Section>

        {footer ? <View style={{ paddingHorizontal: 20 }}>{footer}</View> : null}
      </FormScrollView>

      {/* Sticky footer: the summary + the one button (rides the keyboard on Android, P39) */}
      <KeyboardFooter
        onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}
        style={{
          backgroundColor: colors.paper,
          borderTopWidth: 1,
          borderTopColor: colors.line,
          paddingTop: 14,
          paddingHorizontal: 20,
          paddingBottom: Math.max(insets.bottom, 16) + 8,
          gap: 10,
        }}
      >
        {validationError || errorMessage ? (
          <AppText size={14} tone="ember" center>
            {validationError ?? errorMessage}
          </AppText>
        ) : (
          <AppText size={14} tone="graphite" center numberOfLines={2}>
            {summary}
          </AppText>
        )}
        <Button
          label={repeat ? t("sessionForm.submitMany", { count: dates.length }) : submitLabel}
          icon={CalendarPlus}
          size={56}
          block
          loading={submitting}
          onPress={handleSubmit}
        />
      </KeyboardFooter>
    </KeyboardAvoidingView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <View style={{ paddingHorizontal: 20 }}>
        <AppText size={15} weight="semibold" tone="graphite">
          {title}
        </AppText>
      </View>
      {children}
    </View>
  );
}
