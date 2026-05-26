import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

const PROMPT_MAP: Record<string, string> = {
  today: "Analyze today's trades. Summarize performance, emotional state, mistakes, and what to do tomorrow.",
  week: "Analyze the last 7 days of trades. Identify pattern, focus area, and weekly grade.",
  mistake: "Find the most costly recurring mistake across all trades. Quantify cost in R and $.",
  should_trade: "Based on recent equity, emotion state, rule breaches, and today's checklist, advise whether to trade today.",
  last_trade: "Grade the most recent trade against the PO3 playbook (Accumulation/Manipulation/Distribution discipline, HTF bias alignment, risk).",
  tomorrow_plan: "Generate a structured kill-zone plan for tomorrow based on last 5 sessions (bias, pairs, levels to watch).",
  pre_trade: `PRE-TRADE ANALYSIS MODE.

The trader is about to take a position and wants your read BEFORE they pull the trigger. They may attach:
- Chart screenshots (HTF + LTF)
- Technical reports (PDF/doc)
- Fundamental reports, news, COT, economic calendar (PDF/doc)
- Their own written analysis / bias

Your job:
1. If you have ENOUGH context (charts or reports + instrument named): deliver a structured pre-trade read.
2. If context is THIN (no charts, no reports, no instrument): ask 2-4 targeted questions before analyzing. Specifically request the missing pieces — "Please attach your HTF chart and any technical/fundamental report you have, or paste your written bias."

When you analyze, output in this exact structure:
- **Instrument & Bias** (HTF direction, why)
- **Key Levels** (liquidity, FVG, OB, session highs/lows)
- **Trade Idea** (entry zone, stop, target, R:R)
- **Confluence Score** (X/10) — list confluences and conflicts
- **Fundamental Check** (news risk, sentiment, anything from attached reports)
- **Trader's Plan Critique** (if they shared their own analysis, validate or challenge it)
- **Verdict** — TAKE / SKIP / WAIT, with one-line reason

Be willing to say SKIP. Never validate a weak setup.`,
};

const AttachmentSchema = z.object({
  name: z.string().max(200),
  mimeType: z.string().max(100),
  // base64 (no data: prefix). Limit ~12MB encoded.
  dataBase64: z.string().min(10).max(16_000_000),
});

export const askCoach = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({
      action: z.enum(["today", "week", "mistake", "should_trade", "last_trade", "tomorrow_plan", "pre_trade", "freeform"]),
      prompt: z.string().max(4000).optional(),
      attachments: z.array(AttachmentSchema).max(6).optional(),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const apiKey = process.env.LOVABLE_API_KEY;
    if (!apiKey) throw new Error("AI not configured. LOVABLE_API_KEY missing.");

    // Pull recent context (last 30 trades, last 7 checklists, last 7 reviews)
    const { data: profile } = await supabase.from("profiles").select("active_account_id").eq("id", userId).maybeSingle();
    const activeId = (profile as any)?.active_account_id as string | null;

    const [{ data: trades }, { data: checklists }, { data: reviews }, { data: account }, { data: rules }, { data: settings }] = await Promise.all([
      (activeId
        ? supabase.from("trades").select("*").eq("account_id", activeId).order("date", { ascending: false }).order("time", { ascending: false }).limit(30)
        : supabase.from("trades").select("*").order("date", { ascending: false }).order("time", { ascending: false }).limit(30)),
      supabase.from("daily_checklists").select("*").order("date", { ascending: false }).limit(7),
      supabase.from("daily_reviews").select("*").order("date", { ascending: false }).limit(7),
      (activeId
        ? supabase.from("trading_accounts").select("*").eq("id", activeId).maybeSingle()
        : supabase.from("trading_accounts").select("*").eq("user_id", userId).limit(1).maybeSingle()),
      (activeId
        ? supabase.from("prop_firm_rules").select("*").eq("account_id", activeId).maybeSingle()
        : supabase.from("prop_firm_rules").select("*").eq("user_id", userId).limit(1).maybeSingle()),
      supabase.from("user_settings").select("*").eq("user_id", userId).maybeSingle(),
    ]);

    const instruction = data.action === "freeform"
      ? (data.prompt ?? "")
      : PROMPT_MAP[data.action];

    const system = `You are an elite prop-firm trading coach. The trader uses the PO3 (Power of Three: Accumulation, Manipulation, Distribution) ICT model. Be direct, specific, quantitative. Use R-multiples and dollar amounts. Surface rule breaches loudly. Keep responses under 400 words. Use markdown bullet points. When the user attaches chart screenshots, read structure (HTF bias, liquidity sweeps, FVGs, OBs, displacement, MSS) and judge entry quality. When they attach a market data document (news, COT, fundamentals, calendars), extract the relevant facts and integrate them with the trade context.`;

    const textPayload = `# TASK
${instruction}

# ACCOUNT
${JSON.stringify(account, null, 2)}

# RULES
${JSON.stringify(rules, null, 2)}

# SETTINGS
${JSON.stringify(settings, null, 2)}

# LAST 30 TRADES
${JSON.stringify(trades, null, 2)}

# LAST 7 CHECKLISTS
${JSON.stringify(checklists, null, 2)}

# LAST 7 REVIEWS
${JSON.stringify(reviews, null, 2)}`;

    const attachments = data.attachments ?? [];
    const hasAttach = attachments.length > 0;
    const contentParts: any[] = [{ type: "text", text: textPayload }];
    for (const a of attachments) {
      contentParts.push({
        type: "image_url",
        image_url: { url: `data:${a.mimeType};base64,${a.dataBase64}` },
      });
    }

    const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: hasAttach ? "google/gemini-2.5-pro" : "google/gemini-2.5-flash",
        messages: [
          { role: "system", content: system },
          { role: "user", content: hasAttach ? contentParts : textPayload },
        ],
      }),
    });

    if (res.status === 429) throw new Error("Rate limit reached. Try again in a minute.");
    if (res.status === 402) throw new Error("AI credits exhausted. Add credits in Workspace Settings.");
    if (!res.ok) throw new Error(`AI request failed: ${res.status}`);

    const json = await res.json();
    const reply = json.choices?.[0]?.message?.content ?? "(no response)";
    return { reply };
  });
