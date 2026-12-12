---
title: Privacy Policy – CoachFlow
lang: en
dir: ltr
---

# Privacy Policy

**Effective {{EFFECTIVE_DATE}}**

CoachFlow is an app for personal trainers and their clients: a training schedule, workout logging, progress tracking and session packages. It is operated by {{DEVELOPER_NAME}} ("we"). For any privacy question, write to {{SUPPORT_EMAIL}}.

This policy explains what the app stores, why, who it goes to and how to delete it. It covers three kinds of people:

- **Trainers** who open an account.
- **Clients** who open an account after a trainer invites them.
- **Clients without the app**: people a trainer manages on their own (for example their name, phone and workouts) who never opened an account.

The app has no ads, no analytics tools and no tracking across apps or websites. We don't sell data or use it for marketing.

## 1. What we store

**Account details.** Your phone number (you sign in with a code sent by SMS), your name, whether you're a trainer or a client, the app's language, and when you accepted the Terms and the health statement.

**Workouts.** Scheduled and completed workouts: exercises, sets, reps, weights, effort, duration, notes, skipped or swapped exercises, personal records and badges.

**Health and fitness information** (optional). Weight and measurements, progress photos, the intake questionnaire (goals, injuries or limitations, equipment, experience), the weekly check-in (sleep, energy, soreness, adherence and a note), and nutrition targets and meal plans.

**What trainers write.** Notes about clients and "Keep in mind" lines (limitations, likes and general notes). Only the trainer sees them. The client doesn't.

**The trainer's bookkeeping.** Session packages, the price of a session, and whether a session was paid. These are records only: the app doesn't take payments and stores no card or bank details.

**Reminders.** To send an SMS reminder before a session we store the client's phone number, when it was sent and the SMS provider's response.

**Technical data.** When the app talks to our servers, the IP address, device type and app version are kept in our hosting provider's security logs. To receive app updates, a random install id is sent to Expo's update service. {{IF_SENTRY: If the app crashes, a crash report is sent (what failed, device model, OS version and app version), without your name or phone number.}}

**Device permissions.** The app lets you pick a photo through the system's photo picker and sees only the photo you picked. It asks for notification permission for rest-timer alerts, which are created on the device itself. The app doesn't use the camera, microphone, location or contacts.

## 2. Why we use it

- To run the app: sign-in, the schedule, logging, progress tracking, and showing the information to the trainer and the client.
- To send sign-in codes and SMS reminders before sessions. You can turn reminders off at any time: Profile → Reminders.
- To write text with AI, only when asked (details in section 4).
- To keep accounts secure, prevent abuse and fix problems.
- To meet legal requirements.

## 3. Who sees what inside the app

- **A client with an account** sees their own information, plus the meal plan their trainer shared and their package.
- **The trainer** sees the information of the clients linked to them: workouts, progress, photos, check-ins and the intake questionnaire. A client is linked to a trainer only when they join through that trainer's invite.
- **Trainer notes, "Keep in mind" lines and insights** are visible to the trainer only.
- One trainer never sees another trainer's clients.

When a trainer shares a progress card or sends a WhatsApp message, the app only prepares the image or the text. Sending it happens on the trainer's own device, through the app they choose and under that app's privacy terms.

## 4. Artificial intelligence (AI)

Three features write text with Claude, a model made by Anthropic. They are for trainers, and none of them receives the client's name, phone number or email.

- **Meal plan.** When a trainer taps "Create a plan", Anthropic receives the calorie and macro targets, the diet options ticked (for example vegetarian or kosher), whatever the trainer typed in the preferences field, and the app's language. Please don't type names or medical details in that field. The plan is a general suggestion, not medical or dietary advice.
- **Insight wording** (off by default; turned on in Settings). Every night the app works out insights from the training data, such as a muscle group that hasn't been trained lately or a weight that can go up. If the trainer turned this on, Anthropic receives the kind of insight and its numbers, the exercise's name, up to 15 exercise names from the trainer's library, and the client's "limitation" lines from "Keep in mind". Turning it off stops this.
- **Personal WhatsApp draft** (only while insight wording is on). Anthropic receives the kind of message, a reason, up to two numbers (days since the last session, sessions left in the package), the tone and the language. The model writes [NAME], and the app fills in the first name on the trainer's phone. Nothing is sent to the client automatically.

Anthropic processes this data for us under its commercial terms, which don't allow it to train models on it.

## 5. Who we share data with

We use service providers that process data for us, only for what's listed here:

| provider | what it receives | what for | where |
|---|---|---|---|
| Supabase | everything in section 1 | database, sign-in, photo storage | European Union (Frankfurt) |
| SMS4Free | phone number, sign-in code, and the reminder text (client's first name, trainer's name, workout name, day and time) | sending SMS | Israel |
| Anthropic | only what section 4 lists | writing text with AI | United States |
| Expo | install id, device type, version, IP address | app updates | United States |
{{IF_SENTRY: | Sentry | crash reports | fixing problems | {{SENTRY_REGION}} |}}

**Demo videos.** An exercise can include a YouTube or Vimeo video. When you open one, the player loads from their servers, and they see your IP address and device details under their own privacy policies.

Apart from that, we share data only when the law requires it, or to protect users' safety. If the service moves to another operator, the data moves with it and this policy keeps applying.

Some providers are outside Israel, so data is transferred to the European Union and the United States.

## 6. Clients without the app

A trainer can manage clients who never opened an account and store their name, phone, workouts, measurements, photos and meal plans. The trainer is responsible for getting their consent before entering this information, especially health information and photos. If you're such a client and want to see or delete your information, write to {{SUPPORT_EMAIL}}. Your trainer can also pass the request on to us.

## 7. How long we keep data, and how to delete it

Data is kept while the account exists. You can delete your account at any time in the app (Profile → Delete account) or from the deletion page: {{SITE_URL}}/delete-account-en.html.

Deletion is permanent and removes all of the account's data, including progress photos. Worth knowing:

- **A trainer who deletes their account** also deletes their clients without the app, with all their information and photos, and the workouts that clients with the app logged with them. Those clients keep their own accounts.
- **A client who deletes their account** also deletes what the trainer kept about them: the package, payments, notes and "Keep in mind" lines.
- What remains: our hosting provider's security logs and the SMS provider's sending records are deleted on their own retention schedules. On the trainer's side, the name and price the trainer typed into an invite they sent remain.

## 8. Your rights

Under Israel's Privacy Protection Law you can ask to see the information we hold about you, correct it or delete it. Most of it you can see and edit in the app itself. For anything else, write to {{SUPPORT_EMAIL}}. We'll answer within 30 days, and we may ask you to confirm the request is yours, for example with a code sent to the account's phone number.

A client who wants to end the link with a trainer, so the trainer no longer sees their information, can write to us and we'll do it.

## 9. Security

Data is encrypted in transit (HTTPS). Each user can reach only the data they're allowed to, and these permissions are enforced in the database itself. Progress photos are kept in private storage and open only through short-lived links. No system is fully secure; if there's a breach, we'll notify as the law requires.

## 10. Age

The app is for people aged 13 and over. Under 18, a parent's or guardian's consent is required. If we learn an account was opened for a child under 13, we'll delete it. Parents can contact us at {{SUPPORT_EMAIL}}.

## 11. Changes

If we change this policy, we'll update the date at the top. We'll announce a material change in the app before it takes effect.

## 12. Contact

{{DEVELOPER_NAME}} · {{SUPPORT_EMAIL}}

[גרסה בעברית](privacy-he.html)
