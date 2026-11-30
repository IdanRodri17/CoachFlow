// components/TimeChips.tsx — the schedule form's time picker.
//
// Hourly slots (06:00–21:00) plus "Any time" (null). Values are "HH:MM" strings
// (or null).
//
// D24b: wrapped chips from the design (trainer-new-session.html) with the
// numbers in Barlow; times the trainer already has a session at are crossed
// out as "תפוס" and can't be picked. A current value that isn't on the hour
// (e.g. 09:30 when editing) gets its own chip so it stays visible.
//
// P37 (2026-11-30, Idan: a trainer couldn't book 17:30): "שעה אחרת" opens the
// phone's own time picker, like "תאריך אחר" opens more dates. On iOS a wheel
// (5-minute steps) opens under the chips and the time follows it as it turns;
// on Android the system clock dialog sets it on OK. A booked time that isn't
// on the hour now gets its own "תפוס" chip too, so the grid shows every
// session of the day. The picker carries the time on today's Date in the
// phone's zone and only "HH:MM" comes back: no date is compared here.

import { useState } from "react";
import { Platform, View } from "react-native";
import { useTranslation } from "react-i18next";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import Clock from "lucide-react-native/icons/clock";

import { AppText, colors, Num, Pressable, SelectChip } from "@/components/ui";
import { localMinutesNow } from "@/components/home/format";

const SLOTS: string[] = [];
for (let h = 6; h <= 21; h += 1) SLOTS.push(`${String(h).padStart(2, "0")}:00`);

const pad = (n: number) => String(n).padStart(2, "0");

function toPickerDate(time: string): Date {
  const [h, m] = time.split(":").map(Number);
  const d = new Date();
  d.setHours(h, m || 0, 0, 0);
  return d;
}

function fromPickerDate(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Where the picker starts with no time chosen: now, rounded up to 5 minutes. */
function nextFiveMinutes(): string {
  const m = Math.min(Math.ceil(localMinutesNow() / 5) * 5, 23 * 60 + 55);
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

export function TimeChips({
  value,
  onChange,
  busy = [],
}: {
  value: string | null;
  onChange: (time: string | null) => void;
  /** "HH:MM" times that are already booked on the chosen date. */
  busy?: string[];
}) {
  const { t } = useTranslation();
  // iOS only: the wheel under the chips is open.
  const [wheelOpen, setWheelOpen] = useState(false);
  const slots = [...new Set([...SLOTS, ...busy, ...(value ? [value] : [])])].sort();

  function pick(time: string | null) {
    setWheelOpen(false);
    onChange(time);
  }

  function openOtherTime() {
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({
        value: toPickerDate(value ?? nextFiveMinutes()),
        mode: "time",
        is24Hour: true,
        onValueChange: (_event, date) => onChange(fromPickerDate(date)),
      });
      return;
    }
    if (wheelOpen) {
      setWheelOpen(false);
      return;
    }
    // The wheel shows a time as soon as it opens, so that time is the choice.
    if (!value) onChange(nextFiveMinutes());
    setWheelOpen(true);
  }

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {slots.map((slot) => {
          const selected = slot === value;
          const taken = !selected && busy.includes(slot);
          return (
            <Pressable
              key={slot}
              onPress={() => pick(slot)}
              disabled={taken}
              accessibilityRole="button"
              accessibilityState={{ selected, disabled: taken }}
              accessibilityLabel={taken ? `${slot} ${t("sessionForm.busy")}` : slot}
              style={({ pressed }) => ({
                height: 44,
                paddingHorizontal: 14,
                borderRadius: 12,
                borderWidth: taken ? 0 : 1,
                borderColor: selected ? colors.ink : colors.lineStrong,
                backgroundColor: taken ? colors.mist : selected ? colors.ink : colors.paper,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                transform: [{ scale: pressed ? 0.97 : 1 }],
              })}
            >
              <Num
                size={17}
                weight="semibold"
                tone={taken ? "smoke" : selected ? "white" : "ink"}
                style={taken ? { textDecorationLine: "line-through" } : undefined}
              >
                {slot}
              </Num>
              {taken ? (
                <AppText size={12} tone="smoke">
                  {t("sessionForm.busy")}
                </AppText>
              ) : null}
            </Pressable>
          );
        })}
        <SelectChip label={t("sessionForm.otherTime")} icon={Clock} selected={wheelOpen} onPress={openOtherTime} />
        <SelectChip label={t("sessionForm.anyTime")} selected={value === null} onPress={() => pick(null)} />
      </View>
      {Platform.OS === "ios" && wheelOpen && value ? (
        <View
          style={{
            alignItems: "center",
            backgroundColor: colors.paper,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: colors.line,
          }}
        >
          {/* en-GB: a 24-hour wheel of numbers only, in the same order in
              Hebrew; light, so a phone in dark mode doesn't draw white on white. */}
          <DateTimePicker
            value={toPickerDate(value)}
            mode="time"
            display="spinner"
            minuteInterval={5}
            locale="en-GB"
            themeVariant="light"
            textColor={colors.ink}
            onValueChange={(_event, date) => onChange(fromPickerDate(date))}
          />
        </View>
      ) : null}
    </View>
  );
}
