# App Store Connect – App Privacy answers

App Store Connect → the app → App Privacy. Every answer traces to `data-inventory.md`.

**Privacy Policy URL**: `{{SITE_URL}}/privacy-he.html` (the page links to the English version).

**Do you or your third-party partners collect data from this app?** Yes.

**Tracking**: no data type is used for tracking. There's no ads SDK, no data broker and no linking with other
companies' data. So `NSPrivacyTracking` = false and no App Tracking Transparency prompt.

## Data types

For every type below: used for **App Functionality** only, **not used for tracking**.

| Apple category → type | linked to the user? | what it is |
|---|---|---|
| Contact Info → **Name** | Linked | display name; offline clients' names typed by trainers |
| Contact Info → **Phone Number** | Linked | sign-in by SMS code; reminders; trainer's client phones |
| Health & Fitness → **Health** | Linked | weight, measurements, injuries and limitations, weekly check-in, nutrition targets |
| Health & Fitness → **Fitness** | Linked | workouts, sets, reps, weights, effort, records |
| Financial Info → **Other Financial Info** | Linked | package sizes, session prices, paid flags (records only) |
| User Content → **Photos or Videos** | Linked | progress photos |
| User Content → **Other User Content** | Linked | trainer notes, "Keep in mind" lines, check-in notes, templates, AI meal plan text |
| Identifiers → **User ID** | Linked | account id |
| Identifiers → **Device ID** | Not linked | random install id sent to Expo for app updates |
| Diagnostics → **Crash Data** *(only if Sentry ships)* | Not linked, as long as the app doesn't call `Sentry.setUser` | crash reports |

Not collected: Location, Sensitive Info, Contacts, Browsing History, Search History, Purchases, Usage Data,
Emails or Text Messages, Audio Data, Gameplay Content, Customer Support, Advertising Data, Other Diagnostic Data
(unless Sentry sends performance data; keep `tracesSampleRate` at 0 or declare Performance Data too).

## Related App Store items

- **Third-party AI (guideline 5.1.2(i))**: the app must name Anthropic and get the trainer's agreement before personal
  data goes to it. AI insights already have this sheet (Settings → "ניסוח תובנות עם AI"). The meal plan's sheet (A3)
  isn't built yet; its wording is in `ai-disclosure.md`. Build it before submitting.
- **Account deletion (5.1.1(v))**: in the app, Profile → Delete account. Works for both roles.
- **Privacy manifest**: A15 in STATUS (after the first iOS build).
- **Age rating**: `age-rating-answers.md`.
