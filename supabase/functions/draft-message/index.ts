// supabase/functions/draft-message/index.ts — AI Insights step I6
// (docs/AI_INSIGHTS.md §6): "טיוטה אישית", an on-demand WhatsApp draft for a
// client who dropped off or whose package is (almost) used up.
//
// Called from the trainer Home (components/home/DraftSheet.tsx) through
// supabase.functions.invoke. It ONLY returns text: the trainer reads it,
// edits it if they like, and sends it from WhatsApp themselves. Nothing is
// sent automatically and nothing is written but the usage counter.
//
// What is sent to the model: the kind, a reason code and at most two numbers
// (days since the last session, sessions left), the tone and the language.
// The body is whitelisted by cleanDraftInput (../_shared/insights/draft.ts):
// any other key or free text is dropped. Never the client's name or phone:
// the model writes [NAME] and the app fills the first name in on the phone.
//
// AUTH, same as nutrition-suggest: the caller's own session, profiles.role
// must be 'trainer', and the trainer must have opted in to AI insights
// (profiles.ai_insights_consent_at, 0055) — 403 "consent_required" otherwise.
// DAILY CAP: consume_ai_call (0040), the same per-trainer counter as
// nutrition-suggest, so one budget of DAILY_CAP AI calls a day covers both;
// the next call gets 429 "daily_limit". Counted only after the body checks.
//
// Model: MODELS.draft (Sonnet class), structured output { text }, low effort.
// Server-side fallback ("default") is on, so a refusal on the main model is
// retried on another; a refusal that still stands, a cut-off answer or a
// failed check returns 502 "no_draft" and the app offers the fixed text.
//
// Deploy (JWT verified by the gateway, like nutrition-suggest):
//   npx supabase functions deploy draft-message --project-ref <ref>
// ANTHROPIC_API_KEY is the secret nutrition-suggest already uses.

import Anthropic from "npm:@anthropic-ai/sdk@1";
import { createClient } from "npm:@supabase/supabase-js@2";

import { checkDraft, cleanDraftInput, DRAFT_SCHEMA, draftRequest } from "../_shared/insights/draft.ts";
import { MODELS } from "../_shared/insights/phrasing.ts";

const DAILY_CAP = 20;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      },
    });
  }

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return json({ error: "ANTHROPIC_API_KEY secret is not set." }, 500);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "Missing Authorization header." }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const callerClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await callerClient.auth.getUser();
  if (userErr || !userData.user) return json({ error: "Not authenticated." }, 401);

  const admin = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: profile, error: profileErr } = await admin
    .from("profiles")
    .select("role, ai_insights_consent_at")
    .eq("id", userData.user.id)
    .maybeSingle();
  if (profileErr) return json({ error: profileErr.message }, 500);
  if (profile?.role !== "trainer") return json({ error: "Only a trainer can draft a message." }, 403);
  if (!profile.ai_insights_consent_at) return json({ error: "consent_required" }, 403);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }
  const input = cleanDraftInput(body);
  if (!input) return json({ error: "Invalid draft request." }, 400);

  // Fail closed: if the check itself fails, no Anthropic call.
  const { data: allowed, error: usageErr } = await admin.rpc("consume_ai_call", {
    p_trainer: userData.user.id,
    p_cap: DAILY_CAP,
  });
  if (usageErr) return json({ error: "Usage check failed." }, 500);
  if (!allowed) return json({ error: "daily_limit" }, 429);

  const { system, user } = draftRequest(input);
  const anthropic = new Anthropic({ apiKey, maxRetries: 1, timeout: 45_000 });
  try {
    const res = await anthropic.beta.messages.create({
      model: MODELS.draft,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      max_tokens: 2048,
      output_config: { effort: "low", format: { type: "json_schema", schema: DRAFT_SCHEMA } },
      system,
      messages: [{ role: "user", content: user }],
    });
    if (res.stop_reason !== "end_turn") return json({ error: "no_draft" }, 502);
    const raw = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    const text = checkDraft(raw, input);
    if (!text) return json({ error: "no_draft" }, 502);
    return json({ text });
  } catch (e) {
    return json({ error: "no_draft", detail: e instanceof Error ? e.message : String(e) }, 502);
  }
});
