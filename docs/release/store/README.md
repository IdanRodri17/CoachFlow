# Store package (RELEASE_PLAYBOOK Phase 5, R13) — draft

Drafts for Idan to review; not legal advice. Every data claim traces to `data-inventory.md`, which was checked against
`cloud/release-1.0` at f3190cd (2026-12-12).

| file | what it's for |
|---|---|
| `data-inventory.md` | what the app stores and sends, with the code behind each line |
| `privacy-policy-he.md` / `-en.md` | privacy policy (R1, A12) |
| `terms-he.md` / `-en.md` | terms of use (R1, A11, A12) |
| `delete-account-he.md` / `-en.md` | web deletion page, incl. an email route for clients without the app (R3, A4, A12) |
| `listing-he.md` / `-en.md` | Play and App Store listing texts, character counts checked |
| `data-safety-answers.md` | Play Data safety, plus Health apps, Ads and Target audience |
| `app-privacy-answers.md` | App Store Connect App Privacy |
| `content-rating-answers.md` / `age-rating-answers.md` | IARC questionnaire / Apple age rating |
| `ai-disclosure.md` | AI wording for the meal-plan consent sheet (A3), labels and report (R8), insight cards |
| `site/` | the six pages as static HTML + `index.html` + `style.css`, for the `coachflow-site` repo (RUNBOOK 0.5) |
| `tools/` | `build_site.py` (Markdown → `site/`, needs pandoc), `fill_site.py` (fills placeholders, plain Python) |

## Placeholders to fill

Fill them in `tools/site.config.json` (copy the example), run `python docs/release/store/tools/fill_site.py`, and upload
`site-out/` to `coachflow-site`. In the store forms, replace them by hand.

| placeholder | what goes there |
|---|---|
| `{{DEVELOPER_NAME}}` | the legal name the stores show as the developer (your name, or a business name if you register one) |
| `{{SUPPORT_EMAIL}}` | the CoachFlow Gmail (RUNBOOK 0.4) |
| `{{SITE_URL}}` | `https://<github-user>.github.io/coachflow-site` once Pages is on |
| `{{EFFECTIVE_DATE}}` | the day the pages go live |
| `{{JURISDICTION_CITY_HE}}`, `{{JURISDICTION_CITY_EN}}` | the city for courts; Tel Aviv-Jaffa is the usual choice |
| `{{SENTRY_REGION}}` + `SENTRY_IN_BUILD` | set `true` only if Sentry is in the build; it adds the crash-report lines |

## Must be true before these pages go live

1. **Meal-plan AI consent (A3)** is built. The policy and Apple 5.1.2(i) assume the trainer agrees before anything goes to Anthropic. Wording: `ai-disclosure.md`.
2. **AI labels and report (R8)** are built. The Terms say AI content is labeled in the app; meal plans and insight cards aren't yet.
3. **`delete-account` with photo removal (R2)** is deployed. The policy says deletion removes progress photos.
4. **Privacy policy link in the app (R1)**: the onboarding checkbox links to the Terms only; add the privacy policy and the "Legal & support" card, with the URLs in one `lib/legal.ts`.
5. **Sentry**: if it ships, set `SENTRY_IN_BUILD`, don't call `Sentry.setUser`, and keep `tracesSampleRate` at 0 (or declare performance data too).

## Gaps found while writing

- **A trainer can't delete an offline client** in the app (archive only, U5), and **a client can't leave a trainer** (R15). The pages send both requests to the support email. That's enough for the stores, but each one is manual work for you.
- **Progress photos and measurements can't be deleted one at a time** in the app. The deletion page sends these to the support email too.
- **Target audience**: decision 10 says 13+, RUNBOOK 3.3 says "18+ only" for Play. These drafts follow the decision (13+, under 18 with a parent's consent). Pick one and update the other.
- The app name is assumed to stay **CoachFlow**.

## Not written yet (rest of Phase 5)

`review-notes.md` (test numbers, demo accounts, walkthrough) and `screenshots-plan.md`.
