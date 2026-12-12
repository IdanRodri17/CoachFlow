// app/(tabs)/schedule/_layout.tsx — a Stack inside the Schedule tab (trainer-only).
// index (roster + upcoming) -> new (assign a workout).
//
// D24b: native headers styled to the design — chalk, no shadow, 17/600 title.
// D24a: the calendar draws its own "יומן" header.

import { Stack } from "expo-router";
import { useTranslation } from "react-i18next";

import { colors, fonts } from "@/components/ui";

// P40: a screen opened here from another tab (the quick-action sheet, a
// template card's "קביעה") gets the calendar under it when the push passes
// `withAnchor: true`. Deep links get the calendar too.
export const unstable_settings = { anchor: "index" };

export default function ScheduleStackLayout() {
  const { t } = useTranslation();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.chalk },
        headerShadowVisible: false,
        headerTintColor: colors.ink,
        headerTitleAlign: "center",
        headerTitleStyle: { fontFamily: fonts.semibold, fontSize: 17, color: colors.ink },
        contentStyle: { backgroundColor: colors.chalk },
      }}
    >
      <Stack.Screen name="index" options={{ title: t("schedule.home.title"), headerShown: false }} />
      <Stack.Screen name="new" options={{ title: t("schedule.home.scheduleWorkout") }} />
      <Stack.Screen name="[id]" options={{ title: t("schedule.home.editWorkout") }} />
    </Stack>
  );
}
