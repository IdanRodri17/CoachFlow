# Data inventory (checked against the code, 2026-12-12)

The source for the privacy policy, `data-safety-answers.md` and `app-privacy-answers.md`.
Base: `cloud/release-1.0` at f3190cd. It updates audit A's inventory in `STATUS.md` (2026-11-19) with what
landed since: AI Insights (0053–0055, `compute-insights`, `draft-message`), "חשוב לזכור" (0052),
own workouts (0047), the exercise catalog with YouTube demos (0051).

No ads, no analytics SDK, no tracking, no data sold. No location, contacts, camera or microphone.
Crash reporting (Sentry) is decided but **not wired yet**: every Sentry line below is marked *if Sentry ships*.

## What is stored, and where in the code

| data | who enters it | where | seen by | optional | store category |
|---|---|---|---|---|---|
| Phone number | user at sign-in | Supabase Auth (`auth.users`) | the user | required | Contact info: phone |
| Display name, role, locale, consent stamps (`accepted_terms_at`, `accepted_health_disclaimer_at`, `ai_insights_consent_at`), SMS reminders switch | user | `profiles` (0001, 0028, 0055) | user; trainer sees a linked client's name | name required | Contact info: name |
| User id | system | `auth.users`, every table | — | required | Identifiers: user id |
| Workouts: sets, reps, weights, effort, duration, notes, skips and swaps, own workouts | client or trainer | `workout_logs`, `set_logs` (0005–0006, 0047) | client + their trainer | core | Health & fitness: fitness |
| Weight, measurements | client or trainer | `progress_entries` (0007, 0044) | client + trainer | optional | Health & fitness: health |
| Progress photos | client, or trainer for an offline client | Storage bucket `progress-photos`, private, signed links | client + trainer | optional | Photos |
| Intake: goals, injuries/limitations, equipment, experience | client | `profiles.intake` (0012) | client + trainer | optional | Health & fitness: health |
| Weekly check-in: sleep, energy, soreness, adherence (1–5), note | client | `check_ins` (0010) | client + trainer | optional | Health & fitness: health |
| Nutrition targets + AI plan text | trainer | `nutrition_plans` (0015) | trainer; client when shared | optional | Health & fitness: health; user content |
| "חשוב לזכור" lines (limitation / like / note) | trainer | `client_facts` (0052) | **trainer only** | optional | Health (limitations); user content |
| Trainer notes about a client | trainer | `client_notes` (0008b) | **trainer only** | optional | User content |
| Insights (rule results, optional AI wording) | system | `client_insights` (0054) | trainer only | — | derived from fitness data |
| Packages, session prices, paid flags | trainer | `packages`, `scheduled_workouts` (0010, 0014, 0049) | trainer; client sees their package | optional | Financial: other |
| Schedule (date, time, template, with/without trainer) | trainer / client | `scheduled_workouts` | both | core | App activity / fitness |
| Offline clients: name, phone, note, and everything above entered by the trainer | trainer | `managed_clients` (0004b, 0011) + the same tables | trainer only | optional | Contact info + health/fitness of non-users |
| Client contact phone kept by trainer | trainer | `trainer_clients.contact_phone` (0011) | trainer | optional | Contact info: phone |
| Invites: code, label, price | trainer | `client_invites` (0020, 0021, 0027) | trainer | optional | — |
| Exercise library, templates (incl. demo video links) | trainer | `exercises`, `workout_templates` | trainer + their clients | core | User content |
| Badges (first workout, streaks, PRs) | system | `badges` (0009) | client + trainer | — | Health & fitness: fitness |
| Reminder log: recipient phone, provider status | system | `reminder_log` (0023), deleted with its session | nobody in the app | — | Contact info: phone |
| AI call counter | system | `ai_usage` (0040) | nobody in the app | — | — |

On the device: the sign-in session (SecureStore / AsyncStorage), the nutrition-AI consent flag (planned, A3),
a saved in-progress workout, cached query data. Local notifications only (rest timer, `lib/restAlerts.ts`);
remote push is off in the store build (PR #12), so no push token is created.

Permissions (app.json, R4): photo library through the system picker only (the app sees only the picked photo);
camera, microphone, READ_MEDIA_*, SYSTEM_ALERT_WINDOW and Face ID are blocked. Notifications permission for the rest timer.

## Where data goes (processors)

| processor | what it gets | why | where | code |
|---|---|---|---|---|
| Supabase | everything stored above; IP and device headers in auth logs | database, sign-in, file storage, functions | EU, Frankfurt (eu-central-1) | `lib/supabase.ts` |
| SMS4Free | phone number + sign-in code; reminder text: client first name, trainer name, workout name, day and time | sign-in codes, workout reminders | Israel | `send-sms-hook`, `send-sms-reminders` |
| Anthropic (Claude) | **nutrition plan**: daily calories and macros, the diet choices and the free-text preferences (up to 300 characters), language. **AI insights** (opt-in, 0055): the kind of insight and its numbers, the exercise's name, up to 15 exercise names from the trainer's library, the client's "limitation" lines. **Draft message** (opt-in): kind, a reason code, up to two numbers (days since last session, sessions left), tone, language. Never a name, phone or email | generating text | United States | `nutrition-suggest`, `compute-insights/phrase.ts`, `draft-message` |
| Expo (EAS Update) | install id (`EAS-Client-ID`), platform, runtime version, IP | delivering app updates | United States | `expo-updates` |
| YouTube (Google), Vimeo | IP, device, cookies of their player | playing a demo video the user opens | US | `lib/video.ts`, `react-native-youtube-iframe` |
| WhatsApp | nothing from CoachFlow directly: the app opens WhatsApp with a prepared text, and the trainer sends it | trainer messages a client | — | `lib/whatsapp.ts` (user-initiated) |
| Sentry *(if Sentry ships)* | crash reports: stack trace, device model, OS, app version | fixing crashes | US or EU (pick the region) | not wired yet |

## Deletion (what the policy promises)

- In the app: פרופיל → מחיקת החשבון (`app/(tabs)/profile.tsx`, `delete-account`).
- `delete-account` removes the progress photos first (own folder + each offline client's folder), then the user;
  every table cascades from `profiles` (no FK is RESTRICT, STATUS "Facts gathered").
- A trainer's deletion also removes their offline clients and the history app clients logged with them.
- A client's deletion also removes the trainer's package, payments, notes and "חשוב לזכור" lines about that client.
- Kept: Supabase auth logs for their retention period; SMS records at SMS4Free; on the trainer's side, an invite's
  label and price after the client who used it deletes their account (`used_by` set null).
- **Check before publishing**: the live `delete-account` must be the version with photo removal (R2). Until it's
  deployed, the policy's line on photos isn't true.
