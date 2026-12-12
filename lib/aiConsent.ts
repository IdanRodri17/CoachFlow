// lib/aiConsent.ts — A3: a trainer's one-time OK before the first AI meal
// plan (Apple 5.1.2(i)). The consent sheet in
// app/dashboard/nutrition/[refId].tsx names Anthropic and lists what is sent;
// only its "אישור ויצירת תפריט" stores the OK, and "לא עכשיו" sends nothing.
//
// Kept on the device, per user id (STATUS decision, 2026-11-20), so it needs
// no migration; the privacy policy carries the lasting disclosure. A second
// account on the same phone is asked again. AI wording of insights has its
// own, server-side consent (profiles.ai_insights_consent_at, 0055).

import * as SecureStore from "expo-secure-store";

// SecureStore keys allow letters, digits, ".", "-" and "_": a uuid fits.
const key = (userId: string) => `coachflow.mealPlanAiConsent.${userId}`;

export async function hasMealPlanAiConsent(userId: string): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(key(userId))) != null;
  } catch {
    // Unreadable: ask again, the safe side.
    return false;
  }
}

export async function saveMealPlanAiConsent(userId: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(key(userId), new Date().toISOString());
  } catch {
    // Not stored: the sheet shows again next time.
  }
}
