# AI disclosure wording

What the app should say wherever AI writes text, so the stores' AI rules (Apple 5.1.2(i), Google Play's
AI-generated content policy) and the privacy policy agree. Proposed i18n keys and text; **no app code is changed
in this PR**. Hebrew is gender-neutral, as in the rest of the app (R11).

## Status (cloud/release-1.0, updated 2026-12-12 after A3 + R8)

| feature | consent sheet | "AI" label on the result | report button |
|---|---|---|---|
| AI insight wording (`compute-insights`) | ✅ Settings → "ניסוח תובנות עם AI" (`settings.aiSheet*`), names Anthropic, off by default | ✅ `insights.aiWorded` under the line when the AI wrote it | ❌ |
| WhatsApp draft (`draft-message`) | ✅ covered by the insights consent (403 `consent_required` without it) | ✅ `insights.draft.note.ai` ("נוסח בעזרת AI. כדאי לעבור על הטקסט לפני השליחה.") | ❌ |
| Meal plan (`nutrition-suggest`) | ✅ A3: a sheet before the first "יצירת תפריט" on a device (`nutritionAi.consent*`) | ✅ R8 on the trainer's plan and the client's tab | ✅ R8: `ai_reports` (0042) |

## A3 – meal plan consent sheet (shown once, before the first "יצירת תפריט")

Proposed keys under `nutritionAi`:

| key | he | en |
|---|---|---|
| `consentTitle` | תפריט עם AI | Meal plan with AI |
| `consentBody` | את התפריט כותב Claude, מודל של חברת Anthropic. כדי לכתוב אותו, הנתונים האלה נשלחים ל-Anthropic: | The plan is written by Claude, a model made by Anthropic. To write it, this is sent to Anthropic: |
| `consentSent1` | יעדי הקלוריות והמאקרו | The calorie and macro targets |
| `consentSent2` | העדפות התזונה שסימנת ומה שכתבת בשדה ההעדפות | The diet options you ticked and what you typed in the preferences field |
| `consentNever` | לא נשלחים אף פעם: שם המתאמן, טלפון או מייל. התפריט הוא הצעה כללית, ולפני שמשתפים אותו כדאי לבדוק שהוא מתאים למתאמן. | Never sent: the client's name, phone or email. The plan is a general suggestion; check it fits the client before you share it. |
| `consentAccept` | אישור ויצירת תפריט | Agree and create the plan |
| `consentDecline` | לא עכשיו | Not now |

Declining sends nothing. The agreement is stored per user on the device (STATUS: "A3 consent is stored on the device").

## Hint under the preferences field

| key | he | en |
|---|---|---|
| `nutritionAi.prefsHint` | בלי שמות ובלי פרטים רפואיים. מה שכתוב כאן נשלח ל-AI. | No names or medical details. What you type here is sent to the AI. |

## R8 – label and report on every meal plan (trainer's and client's)

| key | he | en |
|---|---|---|
| `nutritionAi.aiLabel` | נכתב עם AI | Written with AI |
| `nutrition.aiLabel` (client) | נכתב עם AI ונבדק על ידי המאמן/ת | Written with AI and reviewed by your trainer |
| `nutritionAi.report` / `nutrition.report` | דיווח על התפריט | Report this plan |
| `report.reasonWrong` | מידע שגוי | Wrong information |
| `report.reasonUnsafe` | לא בטוח או לא מתאים | Unsafe or unsuitable |
| `report.reasonOther` | משהו אחר | Something else |
| `report.thanks` | תודה, קיבלנו את הדיווח. | Thanks, we got your report. |

The client's label says "reviewed by your trainer" because a client only sees a plan after the trainer saved and
shared it. If that changes (STATUS post-launch idea: clients generating plans), drop the second half.
Built with one addition: when the trainer's name is known the client's label names them (`nutrition.aiLabelName`,
"נכתב עם AI ונבדק על ידי {{name}}"), like the tab's other lines; the text above is the fallback.

## Insight cards

The draft sheet already says AI wrote it. The insight card doesn't; add a small line when `model` is set:

| key | he | en |
|---|---|---|
| `insights.aiWorded` | נוסח עם AI | Worded with AI |

## Where else AI is disclosed

- Privacy policy, section 4 (both languages): exactly what each feature sends, and that Anthropic can't train on it.
- Terms, section 4: AI can be wrong; the trainer reviews before sharing.
- Store descriptions: last paragraph names Anthropic's Claude.
