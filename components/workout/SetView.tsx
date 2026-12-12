// components/workout/SetView.tsx — D20a: the dark set screen of workout mode
// (docs/design/screens/workout-set.html, DESIGN.md §6.1). One exercise at a
// time, two big steppers, set pills, and one tap — "סט בוצע" — per set.
//
// Presentational: everything comes from the session hook
// (lib/useWorkoutSession.ts). Swap / skip / demo / overview are callbacks so
// the screen that hosts this decides which sheet opens.
//
// 2026-12-05: in trainer mode the client's limitations from "חשוב לזכור"
// (components/ClientFacts.tsx) stay under the header, so the weights are
// picked with them in view.

import { useState, type ComponentProps } from "react";
import { InputAccessoryView, Keyboard, Platform, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import ArrowLeftRight from "lucide-react-native/icons/arrow-left-right";
import ArrowUp from "lucide-react-native/icons/arrow-up";
import Check from "lucide-react-native/icons/check";
import ChevronsRight from "lucide-react-native/icons/chevrons-right";
import Minus from "lucide-react-native/icons/minus";
import Pencil from "lucide-react-native/icons/pencil";
import Play from "lucide-react-native/icons/play";
import Plus from "lucide-react-native/icons/plus";
import Trophy from "lucide-react-native/icons/trophy";

import { layoutDirection, ltr } from "@/lib/i18n";
import { toDateString } from "@/lib/dates";
import { shortDate } from "@/components/home/format";
import type { WorkoutSession } from "@/lib/useWorkoutSession";
import {
  exerciseName,
  formatClock,
  formatWeight,
  isLastSetOverall,
  isSwapped,
  lastTimeSet,
  pills,
  restSecondsOf,
  stepUpOnScreen,
  type Pill,
} from "@/lib/workoutSession";
import {
  AppText,
  Button,
  colors,
  Display,
  fonts,
  Icon,
  IconButton,
  Num,
  Pressable,
  TextButton,
  type IconComponent,
} from "@/components/ui";
import { FormScrollView } from "@/components/ui/KeyboardForm";

import { FactLines } from "@/components/ClientFacts";
import type { ClientFact } from "@/lib/clientFacts";

import { WorkoutHeader } from "./WorkoutHeader";

/** How long the volt "rest is over" banner stays after a rest ends. */
const REST_OVER_BANNER_MS = 1850;
/** iOS number pads have no return key: a "סיום" bar above the keyboard. */
const NUMBER_ACCESSORY_ID = "workout-number-entry";

export function SetView({
  session,
  title,
  onMinimize,
  onOverview,
  onDemo,
  onSwap,
  onSkip,
  limits,
}: {
  session: WorkoutSession;
  /** Workout (template) name for the header. */
  title: string;
  /** Trainer mode: the client's limitation lines ("חשוב לזכור"). */
  limits?: ClientFact[];
  onMinimize: () => void;
  onOverview: () => void;
  onDemo?: () => void;
  onSwap: () => void;
  onSkip: () => void;
}) {
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const { state: s, now } = session;
  const e = s.exercises[s.ex];
  const swapped = isSwapped(s, s.ex);
  const setNo = s.logs[s.ex].length + 1;
  const stepUp = stepUpOnScreen(s);
  const lastSet = isLastSetOverall(s);
  const showRestOver = s.restEndedAt != null && now - s.restEndedAt < REST_OVER_BANNER_MS;
  // "משקל גוף" was tapped: the weight stepper is open, typing a first weight.
  const [addingWeight, setAddingWeight] = useState(false);

  // Last time's same set (or that session's last, when it had fewer), with
  // the day it was done: "בפעם הקודמת (20.11): 42.5 × 8" (2026-11-23).
  const prev = swapped ? null : lastTimeSet(e, s.logs[s.ex].length);
  const lastNums = prev
    ? prev.weight != null
      ? `${formatWeight(prev.weight)} × ${prev.reps ?? "—"}`
      : `${prev.reps ?? "—"}`
    : null;
  const lastDate = e.lastSession ? shortDate(toDateString(new Date(e.lastSession.completedAt)), i18n.language) : null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.iron }}>
      <FormScrollView
        // A tap on − / + / "סט בוצע" works while the keyboard is up; typed
        // numbers are in the session already (every keystroke dispatches).
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: insets.top,
          paddingBottom: Math.max(insets.bottom, 16) + 14,
          paddingHorizontal: 20,
          gap: 12,
        }}
      >
        <WorkoutHeader state={s} now={now} title={title} onMinimize={onMinimize} onOverview={onOverview} />

        {limits && limits.length > 0 ? (
          <View style={{ backgroundColor: colors.iron3, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 12 }}>
            <FactLines facts={limits} dark max={2} />
          </View>
        ) : null}

        {showRestOver ? (
          <View
            accessibilityLiveRegion="polite"
            style={{
              height: 44,
              borderRadius: 14,
              backgroundColor: colors.volt,
              alignItems: "center",
              justifyContent: "center",
              paddingHorizontal: 16,
            }}
          >
            <AppText size={15} weight="semibold" center>
              {t("workout.mode.restOver", { n: setNo })}
            </AppText>
          </View>
        ) : null}

        {/* Exercise header */}
        <View style={{ gap: 4 }}>
          <AppText size={14} weight="medium" tone="ash">
            {t("workout.mode.exerciseOf", { n: s.ex + 1, total: s.exercises.length })}
          </AppText>
          <Display size={48} tone="bone">
            {exerciseName(s, s.ex)}
          </Display>
          {stepUp != null ? (
            // Every set reached the reps last time, so this set starts one
            // step heavier (Idan, 2026-12-10). Off the step it hides but keeps
            // its room, so the steppers below don't jump under a finger.
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6, opacity: stepUp.shown ? 1 : 0 }}
              importantForAccessibility={stepUp.shown ? "auto" : "no-hide-descendants"}
              accessibilityElementsHidden={!stepUp.shown}
            >
              <View
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 11,
                  backgroundColor: colors.volt,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Icon icon={ArrowUp} size={14} color={colors.ink} />
              </View>
              <AppText size={14} tone="ash">
                {t("workout.mode.stepUp", { step: ltr(`+${formatWeight(stepUp.step)}`) })}
              </AppText>
            </View>
          ) : null}
        </View>

        {/* הדגמה · החלפה · דילוג */}
        <View style={{ flexDirection: "row", gap: 8 }}>
          <SecondaryAction icon={Play} filled label={t("workout.mode.demo")} onPress={onDemo} />
          <SecondaryAction icon={ArrowLeftRight} label={t("workout.mode.swap")} onPress={onSwap} />
          <SecondaryAction icon={ChevronsRight} mirror label={t("workout.mode.skip")} onPress={onSkip} />
        </View>

        {/* Set line */}
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <AppText size={18} weight="semibold" tone="bone">
            {t("workout.mode.setOf", { n: setNo, total: e.sets })}
          </AppText>
          <AppText size={14} tone="ash" style={{ flexShrink: 1 }}>
            {swapped
              ? t("workout.mode.swappedNoHistory")
              : lastNums
                ? lastDate
                  ? t("workout.mode.lastTimeOn", { date: ltr(lastDate), nums: ltr(lastNums) })
                  : t("workout.mode.lastTime", { nums: ltr(lastNums) })
                : ""}
          </AppText>
        </View>

        {/* The two big steppers (bodyweight: a 64-tall row instead of weight;
            tapping it opens the weight to type one, Idan 2026-12-12) */}
        <View style={{ gap: 10 }}>
          {s.weight != null || addingWeight ? (
            <BigStepper
              key="weight"
              label={t("workout.mode.weightGroup")}
              value={s.weight != null ? formatWeight(s.weight) : ""}
              unit={t("workout.mode.kg")}
              downLabel={t("workout.mode.weightDown")}
              upLabel={t("workout.mode.weightUp")}
              onDown={session.weightDown}
              onUp={session.weightUp}
              onSet={session.setWeight}
              startTyping={addingWeight}
              onTypingEnd={() => setAddingWeight(false)}
              decimal
            />
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("workout.mode.bodyweight")}
              accessibilityHint={t("workout.mode.addWeight")}
              onPress={() => setAddingWeight(true)}
              style={({ pressed }) => ({
                height: 64,
                borderRadius: 20,
                backgroundColor: colors.iron2,
                alignItems: "center",
                justifyContent: "center",
                gap: 2,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <AppText size={17} weight="semibold" tone="bone" center>
                {t("workout.mode.bodyweight")}
              </AppText>
              <AppText size={13} tone="ash" center>
                {t("workout.mode.addWeight")}
              </AppText>
            </Pressable>
          )}
          <BigStepper
            label={t("workout.mode.repsGroup")}
            value={String(s.reps)}
            unit={t("workout.mode.reps")}
            downLabel={t("workout.mode.repsDown")}
            upLabel={t("workout.mode.repsUp")}
            onDown={session.repsDown}
            onUp={session.repsUp}
            onSet={session.setReps}
          />
        </View>

        {/* Set pills */}
        <View style={{ flexDirection: "row", gap: 8 }}>
          {pills(s).map((p) => (
            <SetPill key={p.index} pill={p} />
          ))}
        </View>

        <View style={{ flex: 1, minHeight: 8 }} />

        {s.restOfferSeconds != null ? (
          <Button
            label={`${t("workout.mode.startRest")} ${formatClock(s.restOfferSeconds * 1000)}`}
            variant="darkOutline"
            size={56}
            block
            onPress={session.startRest}
          />
        ) : null}

        <Button
          label={t("workout.mode.setDone")}
          variant="accent"
          size={72}
          icon={Check}
          block
          onPress={() => {
            Keyboard.dismiss();
            session.logSet();
          }}
        />
        <AppText size={13} tone="ash" center>
          {lastSet
            ? t("workout.mode.lastSetHint")
            : t("workout.mode.restHint", { time: ltr(formatClock(restSecondsOf(e) * 1000)) })}
        </AppText>
      </FormScrollView>

      {Platform.OS === "ios" ? (
        <InputAccessoryView nativeID={NUMBER_ACCESSORY_ID} backgroundColor={colors.iron3}>
          <View
            style={{
              height: 48,
              paddingHorizontal: 12,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "flex-end",
              direction: layoutDirection(),
            }}
          >
            <TextButton label={t("workout.mode.doneTyping")} tone="volt" size={17} onPress={() => Keyboard.dismiss()} />
          </View>
        </InputAccessoryView>
      ) : null}
    </View>
  );
}

/** "42.5", "42,5" (a comma keyboard) or "12." → a number; "" → null. */
function parseTyped(v: string): number | null {
  const clean = v.trim().replace(",", ".");
  if (clean === "") return null;
  const n = Number(clean);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function SecondaryAction({
  icon,
  label,
  onPress,
  mirror,
  filled,
}: {
  icon: IconComponent;
  label: string;
  onPress?: () => void;
  mirror?: boolean;
  filled?: boolean;
}) {
  // A 44-tall iron-3 tile, radius 12, icon 18 + 14/600 (the reference's row).
  return (
    <View style={{ flex: 1 }}>
      <Button label={label} variant="dark" size={44} icon={filled ? FilledPlay : icon} iconMirror={mirror} block onPress={onPress} disabled={!onPress} />
    </View>
  );
}

/** The demo icon is a filled triangle in the reference. */
function FilledPlay(props: ComponentProps<typeof Play>) {
  return <Play {...props} fill={props.color} />;
}

function BigStepper({
  label,
  value,
  unit,
  downLabel,
  upLabel,
  onDown,
  onUp,
  onSet,
  decimal,
  startTyping,
  onTypingEnd,
}: {
  label: string;
  value: string;
  unit: string;
  downLabel: string;
  upLabel: string;
  onDown: () => void;
  onUp: () => void;
  /** A typed number: tap the value to type it (Idan, 2026-10-03). */
  onSet: (value: number) => void;
  decimal?: boolean;
  /** Open already typing, empty (a weight added to a bodyweight set). */
  startTyping?: boolean;
  /** Typing ended (the field closed, or − / + was tapped). */
  onTypingEnd?: () => void;
}) {
  const { t } = useTranslation();
  // null = showing the number; a string = typing (the field's text).
  const [draft, setDraft] = useState<string | null>(() => (startTyping ? "" : null));
  const typing = draft != null;
  const stopTyping = () => {
    setDraft(null);
    onTypingEnd?.();
  };

  // [−] value [+] in logical order: − lands on the right in Hebrew.
  return (
    <View
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      style={{
        height: 104,
        paddingHorizontal: 14,
        borderRadius: 24,
        borderWidth: 2,
        borderColor: typing ? colors.volt : colors.iron2,
        backgroundColor: colors.iron2,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
      }}
    >
      <IconButton
        icon={Minus}
        variant="dark"
        size={64}
        shape="square"
        accessibilityLabel={downLabel}
        onPress={() => {
          stopTyping();
          onDown();
        }}
      />
      {typing ? (
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }}>
          <TextInput
            value={draft}
            onChangeText={(v) => {
              setDraft(v);
              const n = parseTyped(v);
              if (n != null) onSet(n);
            }}
            onBlur={stopTyping}
            onSubmitEditing={() => Keyboard.dismiss()}
            autoFocus
            selectTextOnFocus
            keyboardType={decimal ? "decimal-pad" : "number-pad"}
            returnKeyType="done"
            inputAccessoryViewID={Platform.OS === "ios" ? NUMBER_ACCESSORY_ID : undefined}
            maxLength={6}
            accessibilityLabel={label}
            selectionColor={colors.volt}
            style={{
              flex: 1,
              minWidth: 0,
              height: 84,
              paddingVertical: 0,
              fontFamily: fonts.numBold,
              fontSize: 76,
              color: colors.bone,
              textAlign: "center",
              writingDirection: "ltr",
            }}
          />
          <AppText size={17} weight="medium" tone="ash">
            {unit}
          </AppText>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label} ${value} ${unit}`}
          accessibilityHint={t("workout.mode.tapToType")}
          onPress={() => setDraft(value)}
          style={({ pressed }) => ({
            flex: 1,
            flexDirection: "row",
            alignItems: "baseline",
            justifyContent: "center",
            gap: 8,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <Num size={76} tone="bone">
            {value}
          </Num>
          <AppText size={17} weight="medium" tone="ash">
            {unit}
          </AppText>
          <Icon icon={Pencil} size={14} color={colors.ash2} />
        </Pressable>
      )}
      <IconButton
        icon={Plus}
        variant="dark"
        size={64}
        shape="square"
        accessibilityLabel={upLabel}
        onPress={() => {
          stopTyping();
          onUp();
        }}
      />
    </View>
  );
}

function SetPill({ pill }: { pill: Pill }) {
  const { t } = useTranslation();
  const base = { flex: 1, height: 52, borderRadius: 14, alignItems: "center", justifyContent: "center" } as const;
  if (pill.status === "done") {
    const nums = pill.weight != null ? `${formatWeight(pill.weight)}×${pill.reps}` : String(pill.reps);
    return (
      <View
        accessibilityLabel={t("workout.mode.editSet", { n: pill.index + 1 })}
        style={[base, { backgroundColor: colors.iron3, gap: 3 }]}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <Icon icon={Check} size={13} color={colors.volt} strokeWidth={2.6} />
          <AppText size={12} lineHeight={15} tone="ash">
            {t("workout.mode.setShort", { n: pill.index + 1 })}
          </AppText>
          {pill.pr ? <Icon icon={Trophy} size={15} color={colors.volt} strokeWidth={2.2} /> : null}
        </View>
        <Num size={17} weight="semibold" tone="bone">
          {nums}
        </Num>
      </View>
    );
  }
  if (pill.status === "now") {
    return (
      <View style={[base, { borderWidth: 2, borderColor: colors.volt, gap: 2 }]}>
        <AppText size={12} lineHeight={15} weight="semibold" tone="volt">
          {t("workout.mode.now")}
        </AppText>
        <AppText size={14} lineHeight={18} weight="semibold" tone="bone">
          {t("workout.mode.setShort", { n: pill.index + 1 })}
        </AppText>
      </View>
    );
  }
  return (
    <View style={[base, { borderWidth: 1, borderColor: colors.ironLine }]}>
      <AppText size={14} weight="medium" tone="ash2">
        {t("workout.mode.setShort", { n: pill.index + 1 })}
      </AppText>
    </View>
  );
}
