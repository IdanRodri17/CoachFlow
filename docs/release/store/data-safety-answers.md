# Google Play – Data safety answers

Play Console → Policy → App content → Data safety. Every answer traces to `data-inventory.md`.
Under Play's definitions, data sent to a **service provider** that processes it for us (Supabase, SMS4Free,
Anthropic, Expo, Sentry) is *collected*, not *shared*. A WhatsApp message the trainer sends, or a progress card
they share, is a user-initiated transfer and is not *sharing* either.

## Data collection and security

| question | answer |
|---|---|
| Does your app collect or share any of the required user data types? | **Yes** |
| Is all of the user data collected by your app encrypted in transit? | **Yes** (HTTPS to Supabase, SMS4Free, Anthropic, Expo) |
| Which of the following methods of account creation does your app support? | **Other**: phone number + one-time SMS code (Supabase Auth phone OTP) |
| Delete account URL | `{{SITE_URL}}/delete-account-he.html` |
| Do you provide a way for users to request that some or all of their data is deleted, without requiring them to delete their account? | **Yes** (email route on the deletion page; some items deletable in the app) |
| Has your app successfully completed an independent security review (MASA)? | **No** |

## Data types

"Collected" = yes for every row below. "Shared" = **no** for every row. "Processed ephemerally" = **no** (all of it
is stored). Purposes use Play's names.

| category → type | required or optional | purposes | what it is |
|---|---|---|---|
| Personal info → **Name** | Required | App functionality, Account management | display name; offline clients' names typed by trainers |
| Personal info → **Phone number** | Required | App functionality, Account management, Fraud prevention, security and compliance | sign-in by SMS code; reminders; trainer's client phones |
| Personal info → **User IDs** | Required | App functionality, Account management | account id |
| Financial info → **Other financial info** | Optional | App functionality | package sizes, session prices, paid flags (trainer's records; no payments processed) |
| Health and fitness → **Health info** | Optional | App functionality | weight, measurements, injuries and limitations, weekly check-in, nutrition targets and preferences |
| Health and fitness → **Fitness info** | Required | App functionality | workouts, sets, reps, weights, effort, records |
| Photos and videos → **Photos** | Optional | App functionality | progress photos (private storage) |
| App activity → **Other user-generated content** | Optional | App functionality | trainer notes, "Keep in mind" lines, check-in notes, templates, AI meal plan text |
| Device or other IDs → **Device or other IDs** | Required | App functionality | random install id sent to Expo for app updates (`EAS-Client-ID`) |
| App info and performance → **Crash logs** *(only if Sentry ships in the build)* | Required | App functionality | crash reports |
| App info and performance → **Diagnostics** *(only if Sentry ships)* | Required | App functionality | device model, OS and app version with a crash |

Not collected: location, contacts, calendar, messages, audio, files, web browsing, app interactions/analytics,
search history, installed apps, financial account or card details, race, religion, sexual orientation, political views.

Note on "kosher": it's a diet chip that goes into the meal-plan request. We treat it as a dietary preference
(Health info), not as religious beliefs, because it isn't stored as such and the user picks it for food only.

## Related Play forms (same page)

- **Health apps** declaration: tick **Activity and Fitness** and **Nutrition and Weight Management** (RUNBOOK 3.3).
- **Ads**: the app contains no ads.
- **Target audience**: decision 10 (2026-11-20) is a 13+ app, so tick **13–15, 16–17, 18 and over**. No under-13 group,
  so the Families policy doesn't apply. RUNBOOK 3.3 still says "18+ only" and should be brought in line with the decision
  (or the decision changed); the Terms and the privacy policy say 13+.
- **App access**: sign-in required → test number, code and walkthrough (`review-notes.md`, not written yet).
