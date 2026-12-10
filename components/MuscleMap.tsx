// components/MuscleMap.tsx — I4: a front and back body on the client card,
// each muscle group coloured by its working sets in the last 14 days
// (docs/AI_INSIGHTS.md §7): 0 = ember, low = gold, ok = volt.
//
// The figure is our own: plain rounded shapes, one region per muscle_key
// (0053), drawn with react-native-svg. Tap a region to see its sets and the
// last day it was trained. The numbers come from lib/insights/muscleMap.ts,
// with the same window and counting as the nightly muscle_gap rule.
// Exercises whose label didn't map to a muscle_key (free text) aren't drawn.
// Hidden when the client logged nothing in the window: a body all in red
// says less than the "לתשומת לבך" feed already does.

import { useState } from "react";
import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import Svg, { Circle, Ellipse, Path, Rect } from "react-native-svg";

import { formatDisplayDate, toDateString, todayISO } from "@/lib/dates";
import {
  MAP_MUSCLES,
  MAP_OK_SETS,
  mapWindowStart,
  muscleStats,
  type MapLevel,
  type MapMuscle,
  type MapSet,
} from "@/lib/insights/muscleMap";
import { qk } from "@/lib/queryKeys";
import { supabase } from "@/lib/supabase";
import { AppText, Card, colors } from "@/components/ui";

type Shape =
  | { t: "rect"; x: number; y: number; w: number; h: number; r: number }
  | { t: "circle"; cx: number; cy: number; r: number }
  | { t: "ellipse"; cx: number; cy: number; rx: number; ry: number }
  | { t: "path"; d: string };
type Part = Shape & { muscle: MapMuscle | null };

// Both figures share a 100 × 200 box. Neutral parts (muscle: null) are the
// head, neck, hands and hips. Later parts draw over earlier ones.
const HEAD: Part[] = [
  { t: "circle", cx: 50, cy: 15, r: 11, muscle: null },
  { t: "rect", x: 45, y: 24, w: 10, h: 9, r: 3, muscle: null },
];
const ARMS: Part[] = [
  { t: "rect", x: 17, y: 47, w: 10, h: 30, r: 5, muscle: "arms" },
  { t: "rect", x: 73, y: 47, w: 10, h: 30, r: 5, muscle: "arms" },
  { t: "rect", x: 14, y: 79, w: 10, h: 30, r: 5, muscle: "arms" },
  { t: "rect", x: 76, y: 79, w: 10, h: 30, r: 5, muscle: "arms" },
  { t: "circle", cx: 19, cy: 114, r: 5, muscle: null },
  { t: "circle", cx: 81, cy: 114, r: 5, muscle: null },
];
const SHOULDERS: Part[] = [
  { t: "ellipse", cx: 30, cy: 40, rx: 10, ry: 8, muscle: "shoulders" },
  { t: "ellipse", cx: 70, cy: 40, rx: 10, ry: 8, muscle: "shoulders" },
];
const LOWER_LEGS: Part[] = [
  { t: "rect", x: 38, y: 160, w: 10, h: 34, r: 5, muscle: "legs" },
  { t: "rect", x: 52, y: 160, w: 10, h: 34, r: 5, muscle: "legs" },
];

const FRONT: Part[] = [
  ...HEAD,
  ...ARMS,
  { t: "rect", x: 36, y: 33, w: 13.5, h: 23, r: 5, muscle: "chest" },
  { t: "rect", x: 50.5, y: 33, w: 13.5, h: 23, r: 5, muscle: "chest" },
  ...SHOULDERS,
  { t: "rect", x: 37, y: 58, w: 26, h: 38, r: 6, muscle: "core" },
  { t: "path", d: "M37 98 H63 L60 112 H40 Z", muscle: null },
  { t: "rect", x: 36, y: 112, w: 13, h: 45, r: 6, muscle: "legs" },
  { t: "rect", x: 51, y: 112, w: 13, h: 45, r: 6, muscle: "legs" },
  ...LOWER_LEGS,
];

const BACK: Part[] = [
  ...HEAD,
  ...ARMS,
  { t: "rect", x: 36, y: 33, w: 28, h: 60, r: 6, muscle: "back" },
  ...SHOULDERS,
  { t: "ellipse", cx: 43, cy: 105, rx: 8, ry: 10, muscle: "glutes" },
  { t: "ellipse", cx: 57, cy: 105, rx: 8, ry: 10, muscle: "glutes" },
  { t: "rect", x: 36, y: 117, w: 13, h: 40, r: 6, muscle: "legs" },
  { t: "rect", x: 51, y: 117, w: 13, h: 40, r: 6, muscle: "legs" },
  ...LOWER_LEGS,
];

const FILL: Record<MapLevel, string> = { none: colors.ember, low: colors.gold, ok: colors.volt };

type Subject = { kind: "app" | "managed"; refId: string };

/** The client's working sets of the window, with each exercise's muscle_key. */
async function loadSets({ kind, refId }: Subject, today: string): Promise<MapSet[]> {
  // A day early in UTC, so a workout just after local midnight isn't missed;
  // muscleStats drops anything outside the local window.
  const since = `${mapWindowStart(today)}T00:00:00Z`;
  const logs = await supabase
    .from("workout_logs")
    .select("id, completed_at")
    .eq(kind === "app" ? "client_id" : "managed_client_id", refId)
    .gte("completed_at", new Date(Date.parse(since) - 86_400_000).toISOString());
  if (logs.error) throw logs.error;
  if (logs.data.length === 0) return [];

  const dayOf = new Map(logs.data.map((l) => [l.id, toDateString(new Date(l.completed_at))]));
  const sets = await supabase
    .from("set_logs")
    .select("workout_log_id, exercise_id, reps")
    .in("workout_log_id", [...dayOf.keys()]);
  if (sets.error) throw sets.error;

  const exerciseIds = [...new Set(sets.data.map((s) => s.exercise_id))];
  const muscleOf = new Map<string, string | null>();
  if (exerciseIds.length > 0) {
    const ex = await supabase.from("exercises").select("id, muscle_key").in("id", exerciseIds);
    if (ex.error) throw ex.error;
    for (const e of ex.data) muscleOf.set(e.id, e.muscle_key);
  }
  return sets.data.map((s) => ({
    date: dayOf.get(s.workout_log_id) ?? "",
    muscleKey: muscleOf.get(s.exercise_id) ?? null,
    reps: s.reps,
  }));
}

export function MuscleMap(subject: Subject) {
  const { t, i18n } = useTranslation();
  const today = todayISO();
  const [selected, setSelected] = useState<MapMuscle | null>(null);

  const q = useQuery({
    queryKey: qk.clientContext.muscles(subject.kind, subject.refId),
    queryFn: () => loadSets(subject, today),
  });
  const sets = q.data ?? [];
  if (!sets.some((s) => s.date >= mapWindowStart(today))) return null;

  const stats = muscleStats(sets, today);
  const name = (m: MapMuscle) => t(`exercises.muscles.${m}`);
  const summary = t("clientCard.muscles.summary", {
    list: MAP_MUSCLES.map((m) => `${name(m)} ${stats[m].sets}`).join(", "),
  });

  let detail = t("clientCard.muscles.hint");
  if (selected) {
    const s = stats[selected];
    detail =
      s.sets > 0 && s.lastDate
        ? t("clientCard.muscles.detail", {
            muscle: name(selected),
            count: s.sets,
            date: formatDisplayDate(s.lastDate, i18n.language),
          })
        : t("clientCard.muscles.detailNone", { muscle: name(selected) });
  }

  return (
    <Card style={{ gap: 12 }}>
      <AppText size={16} weight="semibold">
        {t("clientCard.muscles.title")}
      </AppText>
      <View accessible accessibilityLabel={summary} style={{ flexDirection: "row", justifyContent: "center", gap: 16 }}>
        <Figure parts={FRONT} label={t("clientCard.muscles.front")} stats={stats} selected={selected} onSelect={setSelected} />
        <Figure parts={BACK} label={t("clientCard.muscles.back")} stats={stats} selected={selected} onSelect={setSelected} />
      </View>
      <AppText size={14} tone={selected ? "ink" : "smoke"} style={{ textAlign: "center" }}>
        {detail}
      </AppText>
      <View style={{ flexDirection: "row", justifyContent: "center", gap: 16 }}>
        <Legend level="none" label={t("clientCard.muscles.none")} />
        <Legend level="low" label={t("clientCard.muscles.low", { max: MAP_OK_SETS - 1 })} />
        <Legend level="ok" label={t("clientCard.muscles.ok", { min: MAP_OK_SETS })} />
      </View>
    </Card>
  );
}

function Figure({
  parts,
  label,
  stats,
  selected,
  onSelect,
}: {
  parts: Part[];
  label: string;
  stats: ReturnType<typeof muscleStats>;
  selected: MapMuscle | null;
  onSelect: (m: MapMuscle | null) => void;
}) {
  return (
    <View style={{ alignItems: "center", gap: 4 }}>
      <Svg width={110} height={220} viewBox="0 0 100 200">
        {parts.map((p, i) => {
          const m = p.muscle;
          const props = {
            fill: m ? FILL[stats[m].level] : colors.mist,
            stroke: m && m === selected ? colors.ink : colors.paper,
            strokeWidth: m && m === selected ? 2 : 1.5,
            onPress: m ? () => onSelect(m === selected ? null : m) : undefined,
          };
          switch (p.t) {
            case "rect":
              return <Rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} rx={p.r} {...props} />;
            case "circle":
              return <Circle key={i} cx={p.cx} cy={p.cy} r={p.r} {...props} />;
            case "ellipse":
              return <Ellipse key={i} cx={p.cx} cy={p.cy} rx={p.rx} ry={p.ry} {...props} />;
            case "path":
              return <Path key={i} d={p.d} {...props} />;
          }
        })}
      </Svg>
      <AppText size={12} tone="smoke">
        {label}
      </AppText>
    </View>
  );
}

function Legend({ level, label }: { level: MapLevel; label: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: FILL[level] }} />
      <AppText size={12} tone="graphite">
        {label}
      </AppText>
    </View>
  );
}
