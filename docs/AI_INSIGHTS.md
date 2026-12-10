# CoachFlow — AI Insights (spec for Claude Code)

Status: agreed with Idan on 2026-12-10. Written against `cloud/release-1.0` at 7c669ef.
Where this file says "today", it means that commit. Check the working tree first, since local work may be ahead of it.

> **Session rules are in `CLAUDE.md` and still apply:** one step per session, 1–2 files per step plus
> the matching migration, the smallest change that works, **stop before committing** so Idan can
> smoke-test, conventional commits, and new columns nullable or defaulted. Views use
> `security_invoker = true` with explicit grants. Dates go through `lib/dates.ts` (Asia/Jerusalem).
> Everything must be RTL-aware with he/en copy. Steps here are named **I0…I8** so they don't collide with the V-numbers.
> When a step lands, add a row for it to `docs/release/STATUS.md`.

---

## 1. Goal

The AI moves from **"a meal-plan generator"** to **"an assistant that knows each client"**. It reads the data
CoachFlow already has (workouts, sets, PRs, attendance, packages, the trainer's "חשוב לזכור" facts).
Every day it gives the trainer a few short insights about specific clients, each with a reason and one action.

The value is not the LLM. The value is the facts underneath it, the action next to each insight, and the
trainer saving time. A meal plan is something ChatGPT gives away for free; an insight about *this* client is not.

## 2. Principles (apply to every step)

1. **Facts are computed in code or SQL. The LLM never computes numbers.** This is the existing
   `CLAUDE.md` rule ("deterministic numbers … never hardcoded or faked"). The model only phrases
   facts it was given and picks from candidates it was given.
2. **The trainer stays in the loop.** Insights go to the trainer only. A client never sees AI text
   unless the trainer sent it. Nothing is sent automatically, ever.
3. **Compute at night, read from a table.** A nightly job writes `client_insights`. The app only
   reads that table, so it's fast, cheap and works offline. The LLM is called on demand only for drafts the trainer asks for.
4. **Structured output only.** Use tool use with a JSON schema and validate on the server. Any id the
   model returns must come from the candidate list it was given. No regex parsing of free text
   (today's `lib/nutritionPlan.ts` is the example of what not to repeat).
5. **Works without the LLM.** Every insight kind has a template text in `lib/locales`. If the model
   fails, times out, or the trainer has not consented, the template is shown. AI is a layer on top, not a dependency.
6. **Privacy.** Send the model aggregates and facts, never names, phone numbers or emails. Call the
   subject "the client". Ask the trainer for consent before the first call, naming the provider and
   what is sent (Apple App Review guideline 5.1.2(i)). Update the privacy policy to say the same.
7. **Every insight shows its reason and one action.** Every accept or dismiss is stored. The
   acceptance rate is the main signal of whether a rule is any good.
8. **Evals are tests.** Rules get fixture-based vitest tests. The LLM layer gets a separate eval script (§9).

## 3. What exists today (build on it, don't duplicate)

| Piece | Where | Notes |
|---|---|---|
| AI meal plan | `supabase/functions/nutrition-suggest` | Claude, free-text output, parsed by `lib/nutritionPlan.ts` (regex). Trainer-only. Daily cap via `consume_ai_call` (0040, `ai_usage`). **Keep it until §8 replaces it.** |
| "לתשומת לבך" feed | `components/home/AttentionFeed.tsx` ← `trainer_attention` view (0029) | Kinds: `risk`, `package_used_up`, `package_low`, `adjustment`, `pr`. `risk` already has a WhatsApp nudge action. New insight kinds plug in here. |
| At-risk clients | `client_risk` view (0016 → 0050) | `missed_streak` / `gone_quiet`, counts own workouts. Reuse it; don't re-derive it. |
| Trainer's facts | `client_facts` (0052) | `limit` / `like` / `note`, ≤120 chars, trainer-only RLS, XOR `client_id` / `managed_client_id`. `limit` lines must reach the LLM. |
| Morning email | `supabase/functions/send-trainer-digest` | Cron + `x-cron-secret`. §7 adds a section to it. |
| WhatsApp links | `lib/whatsapp.ts` (`buildWhatsAppLink`) | Drafts open WhatsApp pre-filled; the trainer edits and sends. |
| Sets | `set_logs` (`exercise_id`, `set_index`, `reps`, `weight`, `is_pr`) | Per set. There is no RPE per set; `workout_logs.effort_rating` is per workout. |
| Workouts | `workout_logs` | Subject is `client_id` **or** `managed_client_id`. `scheduled_workout_id` has been nullable since 0047 (own workouts). Page through history like `subjectSets` does (the API stops at 1,000 rows). |
| Muscle group | `exercises.muscle_group` | **A translated label** ("חזה" / "Chest"), written by `ExerciseForm`. Only `exercise_catalog.muscle_group` is a key (8 groups: legs, glutes, back, chest, shoulders, arms, core, other; see `exercise_catalog_label()` in 0051). **You can't count by it today → I0.** |
| Scheduling | pg_cron (see 0019) | pg_cron runs in UTC. Keep jobs idempotent, as the reminders are. |
| Progressive-overload prompts | Idan's work in progress (not on this branch) | If they exist in the working tree, `overload_ready` (§4) reuses their rule instead of adding a second one. |

## 4. Insight kinds (v1, deterministic)

All thresholds live as named constants in one module, so they can be tuned in one place. The window
is counted in the subject's local days via `lib/dates.ts`. A "working set" is a `set_logs` row with `reps > 0`.

| kind | Rule (v1) | Facts stored | Action |
|---|---|---|---|
| `muscle_gap` | The subject had ≥ 3 workouts in the last 14 days and **0 working sets** for a `muscle_key` in {legs, back, chest, shoulders, glutes, core}. Also: push:pull imbalance, where (chest + shoulders) sets ÷ back sets ≥ 2 over 28 days with ≥ 12 total sets. | muscle, sets per muscle (14 / 28 days), workouts count | Suggest an exercise for that muscle from the trainer's own library |
| `stall` | An exercise logged in ≥ 3 sessions in the last 35 days whose best e1RM (Epley: `w × (1 + reps/30)`) in the last 3 sessions is not more than 1% above the best before them. | exercise, last 3 best sets, e1RM values | Suggest a deload week or a variation |
| `overload_ready` | The same weight hit the template's top rep target in the last 2 sessions. | exercise, weight, reps, target | Suggest +2.5 kg (+1 kg for arms/shoulders) |
| `drop_off` | The subject is in `client_risk` (either reason). | reason, days since last workout, sessions left in package | Personal WhatsApp draft (§6) |

Rules for all kinds:

- At most **one open insight per subject per kind**, and **at most 3 per subject per night**, ordered by severity.
- An open insight expires after 7 days.
- A dismissed one is not re-raised for the same fact (same kind + muscle/exercise) for 21 days.
- Archived clients (`archived_at`, 0048) are skipped.

## 5. Data model

**I0: `exercises.muscle_key`** (new migration, next free number)

- `muscle_key text null check (muscle_key in ('legs','glutes','back','chest','shoulders','arms','core','other'))`.
- Backfill:
  1. From `catalog_slug` via `exercise_catalog`.
  2. Otherwise invert `exercise_catalog_label()` for both languages.
  3. Otherwise `null`.
- `ExerciseForm` writes the key from now on, and keeps writing the label for older builds.
- Later (not v1): `primary_muscles text[]` / `secondary_muscles text[]` on the catalog, with a finer list (lats, rear delts, quads, hamstrings, calves…). It feeds a finer muscle map.

**I2: `client_insights`**

```sql
create table public.client_insights (
  id uuid primary key default gen_random_uuid(),
  trainer_id uuid not null references public.profiles (id) on delete cascade,
  client_id uuid references public.profiles (id) on delete cascade,
  managed_client_id uuid references public.managed_clients (id) on delete cascade,
  kind text not null check (kind in ('muscle_gap','stall','overload_ready','drop_off')),
  subject_ref text,            -- muscle_key or exercise_id the insight is about (for dedupe)
  severity smallint not null default 1,
  facts jsonb not null,        -- the numbers, as computed; the UI shows them as the "why"
  message text,                -- LLM text (null → UI uses the locale template)
  suggested_exercise_id uuid references public.exercises (id) on delete set null,
  model text,                  -- which model wrote `message`, null if none
  computed_for date not null,  -- local day of the run
  status text not null default 'open' check (status in ('open','accepted','dismissed','expired')),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  constraint client_insights_one_client check ((client_id is not null) <> (managed_client_id is not null))
);
```

- Unique index on `(trainer_id, coalesce(client_id::text, 'm:'||managed_client_id::text), kind, subject_ref, computed_for)`. It keeps the job idempotent.
- RLS: copy `client_facts`. Trainer-only, the trainer reads and updates only their own rows, and there is **no client policy**. `revoke all … from anon, authenticated`, then grant `select, update` to `authenticated`. Only the job inserts, using the service role.
- The trainer may update only `status` / `decided_at`. Enforce this with a column-level grant or a small RPC.

## 6. LLM layer (I5, I6)

- **Models:** one constant module. A small, cheap model (Haiku class) for the nightly phrasing. A stronger model (Sonnet class, as `nutrition-suggest` uses today) for on-demand drafts.
- **Phrasing (nightly):** one tool, `emit_insight`, with this schema:
  `{ message: string (≤160 chars, trainer's language), suggested_exercise_id: string | null, why_short: string (≤60) }`.
  - **Input:** kind, facts JSON, the trainer's candidate exercises for that muscle (`id`, `name`, max 15), and the subject's `client_facts` lines, wrapped as quoted data and labelled as data.
  - **Server checks:** the id is in the candidate list; the message length is within the limit; every number in `message` appears in `facts`. If any check fails, store `message = null` and fall back to the template.
- **Limits:** `client_facts` `limit` lines are passed with the instruction to avoid conflicting exercises. The trainer still approves, so this is a safety net, not a guarantee.
- **Drafts (on demand, I6):** a new edge function `draft-message`, for `drop_off` and `package_low` / `package_used_up`.
  - Input: kind + facts + optional trainer tone.
  - Output: `{ text }` via tool use.
  - It is capped with `consume_ai_call` and opens `buildWhatsAppLink` pre-filled.
  - The copy avoids the client's gender, as `AttentionFeed` already does.
- **Consent:** a trainer setting, "AI insights", off until the consent screen is accepted. The screen names Anthropic as the provider and lists what is sent. Without consent the rules still run and show template text, so no third-party sharing happens.
- **As built in I5 (2026-12-10):**
  - Structured outputs (`output_config.format` with a JSON schema) instead of a forced `emit_insight` tool: same guarantee with less code, and the Sonnet model used for I6 drafts rejects a forced `tool_choice`.
  - No `why_short`: the "why" line is built from `facts` in the app (`lib/insights/feed.ts`), so the model can't get it wrong.
  - The window lengths (14, 28, 35 days; 2 or 3 sessions) count as allowed numbers next to the facts.
  - Consent is `profiles.ai_insights_consent_at` (0055), switched in Settings only, with no popup at launch. Nightly calls don't use `consume_ai_call`; they're capped at 40 per trainer and 300 per run, with a 90-second budget.
  - Code: `supabase/functions/_shared/insights/phrasing.ts` (prompt, schema, checks; tested in `lib/insights/phrasing.test.ts`) and `supabase/functions/compute-insights/phrase.ts` (the calls).
- **As built in I6 (2026-12-10):**
  - `supabase/functions/draft-message` with `MODELS.draft`, structured output `{ text }`, server-side fallback on, and the same `consume_ai_call` counter as `nutrition-suggest` (one budget of 20 AI calls a day for both).
  - Only for trainers who turned on AI insights (403 `consent_required` otherwise); the ✨ button is hidden without consent.
  - The body is whitelisted (`cleanDraftInput`): kind, reason code, days since the last session, sessions left, tone, language. The name is never sent: the model writes `[NAME]` and the app fills it in (`fillDraftName`).
  - The ✨ button sits on drop-off, risk and package rows that have a phone; the one-tap fixed nudge stays. Tones: warm, brief, light. If the AI fails, the sheet holds the fixed text.

## 7. UI

- **AttentionFeed:** adds the new kinds, with icon, template or LLM text, the "why" line from `facts`, and actions:
  - `muscle_gap` → "להוסיף תרגיל". It opens the client's next template or workout with the suggested exercise pre-selected. The exact target is confirmed with Idan at I3.
  - `stall` / `overload_ready` → opens the exercise history on the client card.
  - `drop_off` → keeps today's nudge and adds a "טיוטה אישית" button (I6).
  - Every row also has a dismiss option, which updates `status`.
- **Client card, muscle map (I4):** a simple front and back body made of our own SVG regions (react-native-svg is already a dependency), for the 8 `muscle_key` groups. Colour by working sets in the last 14 days: 0 = ember, low = gold, ok = volt (Chalk & Iron tokens). Tap a region to see the number of sets and the last date. **Draw our own figure; don't copy another app's artwork.**
- **Pre-workout brief:** one generated line built from the latest open insights plus the last session's muscles. Example: "בפעם הקודמת רגליים · חזה נח 3 ימים · לחיצת חזה תקועה על 70×8 · מגבלה: ברך".
- **Morning digest (I7):** a "3 לקוחות לתשומת לבך היום" section in `send-trainer-digest`, from the open insights with the highest severity.
  - **Not built (2026-12-10):** there is no morning channel to add it to. Email was dropped (login is SMS-only), `send-trainer-digest` is unscheduled and due to be deleted on live (STATUS S3), and the app has no push notifications. The same top-severity insights already lead "לתשומת לבך" on the trainer Home. Revisit after launch with push notifications (a native change) or a trainer SMS (a cost).

## 8. Nutrition (later, I8, after the insights ship)

- Replace "generate a whole day" with **free-text meal logging by the client**. The LLM only parses the text into items and grams, using structured output. Calories and macros come from a food-composition table (the Israeli Ministry of Health database; check its licence and terms before importing). The result is compared with the trainer's targets.
- Add **meal swap**: replace one meal with something of similar macros, under the client's `like` / `limit` facts.
- `nutrition-suggest` stays until this ships. A cheap interim win: switch it to tool-use JSON output and delete the regex parser.

## 9. Evals

- **Rules:** ~20 synthetic subject histories, each with a known problem (a missing muscle, a stall, overload-ready, drop-off) plus a few clean ones that must produce nothing. Fixtures go in `lib/insights/__fixtures__/`, tests in `lib/insights/rules.test.ts`.
- **Where the rules live:** a pure module with no React Native or Deno imports, `lib/insights/rules.ts`. The edge function imports it (`supabase/functions/compute-insights` → `../../../lib/insights/rules.ts`). **Verify in I1 that `supabase functions deploy` bundles that import.** If it doesn't, move the module to `supabase/functions/_shared/` and add that path to `vitest.config.ts` `include`.
- **LLM:** `npm run eval:insights`, run by hand and not in CI, because it costs money. It runs the fixtures through the phrasing call and checks:
  - the id is in the candidates
  - the language and length are right
  - the numbers in the message are a subset of the facts
  - nothing conflicts with a `limit` keyword

  Print a pass rate.
- **Online:** acceptance rate per kind from `client_insights.status`. A kind below ~20% acceptance after a month gets its rule rethought.

## 10. Steps (one per session; each ends with a smoke test by Idan)

| Step | What | Files (max 2 + migration) | Smoke test |
|---|---|---|---|
| **I0** | `muscle_key` + backfill; `ExerciseForm` writes it | migration, `components/ExerciseForm.tsx` | New and edited exercises get the key; catalog exercises are backfilled (SQL check) |
| **I1** | Pure rules + fixtures + tests | `lib/insights/rules.ts`, `lib/insights/rules.test.ts` (+ fixtures) | `npm test` green; each fixture yields exactly the expected kinds |
| **I2** | `client_insights` table + `compute-insights` function (rules only, no LLM) + pg_cron schedule | migration, `supabase/functions/compute-insights/index.ts` | Run by hand on test data → rows appear; a second run adds nothing |
| **I3** | Insight kinds in AttentionFeed + accept/dismiss | `components/home/AttentionFeed.tsx`, `lib/queries.ts` | Each kind renders in he/en, RTL; dismiss hides it |
| **I4** | Muscle map on the client card | new `components/MuscleMap.tsx`, client card screen | Colours match the sets in the test data |
| **I5** | LLM phrasing + consent screen | `compute-insights`, consent UI | With consent: generated text; without: template; a bad id from the model falls back |
| **I6** | `draft-message` + "טיוטה אישית" | new function, `AttentionFeed.tsx` | Draft opens WhatsApp pre-filled; cap enforced |
| **I7** | Digest section | `send-trainer-digest/index.ts` | The email lists the top 3 open insights |
| **I8** | Nutrition rework (§8) | separate spec when we get there | — |

Before starting, Idan decides whether I0–I4 go in before the 1.0 launch or right after it.

## 11. Not now

- A client-facing AI coach chat.
- Anything sent automatically.
- Wearables.
- Form checks from video.
- Per-set RPE (a separate small feature, not part of this spec).

## 12. Open questions for Idan

1. Thresholds in §4: keep the defaults for the first month, then tune by acceptance rate?
2. `muscle_gap` "להוסיף תרגיל": does it add to the client's template, or only to the next scheduled workout?
3. Consent screen: shown on first launch after the update, or the first time the trainer opens an insight?
4. Before launch or after: I0–I4?
