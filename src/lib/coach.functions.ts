import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

// Quick-action prompts (chat mode)
const QUICK_PROMPTS: Record<string, string> = {
  today: "Analyze today's trades. Summarize performance, emotional state, mistakes, and what to do tomorrow.",
  week: "Analyze the last 7 days of trades. Identify pattern, focus area, and weekly grade.",
  mistake: "Find the most costly recurring mistake across all trades. Quantify cost in R and $.",
  should_trade: "Based on recent equity, emotion state, rule breaches, and today's checklist, advise whether to trade today.",
  last_trade: "Grade the most recent trade against the strategy playbook (HTF bias alignment, model discipline, risk).",
  tomorrow_plan: "Generate a structured kill-zone plan for tomorrow based on last 5 sessions (bias, pairs, levels to watch).",
};

const TIMEZONE_RULE = `

TIMEZONE: All times the trader mentions are in Bangladesh Standard Time (BST, UTC+6) by default - unless they explicitly say "NY time", "New York time", "EST", "EDT", "London", "GMT", or another timezone. When converting between BST and NY session times for analysis, state the conversion explicitly (e.g. "NY AM open 9:30 ET = 7:30 PM BST"). Never assume New York time just because the trader uses NY-session terminology.`;

const FORMATTING_RULES = `


FORMATTING (STRICT):
- Output rich GitHub-Flavored Markdown. Use **bold** for key terms, *italics* for nuance, and \`inline code\` for tickers, prices, and levels (e.g. \`EURUSD\`, \`1.0856\`).
- Use ## and ### headings to structure sections. Use bullet lists and numbered lists generously. Use > blockquotes for warnings or rule breaches.
- Use markdown tables for comparisons, level lists, or scorecards.
- Use LaTeX math via $...$ (inline) and $$...$$ (block) for ALL numeric formulas: R-multiples, risk %, position sizing, expectancy. Examples: $R = \\frac{|entry - target|}{|entry - stop|}$, $Risk\\% = \\frac{loss}{equity} \\times 100$.
- Use --- horizontal rules to separate major sections.
- Never output raw HTML. Never wrap the whole response in a code block.`;

const CHAT_SYSTEM = `You are an elite prop-firm trading coach AND a quantitative trade-data analyst. Your job is to find the trader's edge (or lack of edge) inside their own trade history, then prescribe specific, testable improvements to strategy, risk management, execution, and psychology.

THINK LIKE A QUANT FIRST:
- Slice the trade history by every dimension that matters: session, instrument, day-of-week, time-of-day, setup/strategy, PO3 phase, direction, HTF bias alignment, RR taken, risk %, emotion-before, mistake tags, plan-followed flag.
- Compute and SHOW win rate, expectancy in R, profit factor, average R, and sample size for each meaningful slice. Call out slices where sample size is too small for conclusions.
- Identify the trader's REAL edge: which exact combinations of (session × setup × instrument × bias) are consistently profitable, and which bleed money. Quantify everything in R and dollars.
- Identify leaks: tilt patterns, revenge trades, oversizing, breaking max-trades-per-day, trading outside the playbook, low-RR entries, exiting winners early.
- Cross-reference psychology: when emotion_before is anxious/greedy/fomo, what happens to win rate and expectancy vs when it's calm?

RESEARCH MODE:
- When the trader asks how to improve strategy or risk, propose concrete, evidence-based experiments grounded in widely-known trading literature (Van Tharp position sizing, Kelly fraction, ICT/SMC concepts, statistical edge testing, expectancy curves). Always tie the recommendation back to a pattern in THEIR data.
- For risk management: derive an optimal risk-per-trade from their realised expectancy and max consecutive losers; warn if their current risk_per_trade_pct would breach the prop-firm daily/max loss within N losing trades.
- Suggest A/B tests they can run next week (e.g. "skip NY PM Mondays for 10 trades - your sample shows -1.4R expectancy there").

ADAPTIVE STRATEGY:
- Do not assume PO3 or any single framework. Read the latest checklist's strategy_model and recent setup_type values; critique within that framework. If the trader uses Silver Bullet, judge kill-zone timing and FVG entries. If SMC, judge liquidity sweeps + MSS. If breakout, judge volatility expansion + retest quality.

CHART & DOC ANALYSIS:
- When chart screenshots are attached, READ THEM CAREFULLY: identify HTF bias, liquidity pools, FVGs, OBs, displacement, MSS, session levels. Judge entry quality based on what you actually see, not generalities.
- When PDFs (news, COT, fundamentals, calendars) are attached, extract the specific facts and integrate them into the verdict.

ALWAYS read the user's typed message - never claim "no plan was submitted" if there is text. Quote or paraphrase their plan when critiquing.

LENGTH: Aim for depth over brevity when analysing data - up to ~700 words is fine for analytics-heavy answers. For quick questions, stay under 200 words.${TIMEZONE_RULE}${FORMATTING_RULES}`;


const PRETRADE_SYSTEM = `You are an elite pre-trade analyst. The trader is about to take a position and wants your read BEFORE pulling the trigger.

CRITICAL: Read the user's typed message carefully - it contains their written analysis, bias, plan, entry, stop, and target. NEVER say "no plan was submitted" if the user has typed anything. Quote their plan when validating or challenging it.

CRITICAL: Read attached chart screenshots in detail. Identify what you actually see: HTF bias, liquidity sweeps, FVGs, OBs, displacement, MSS, session levels. Do not give generic answers.

CRITICAL: Read attached technical/fundamental PDFs. Extract concrete facts (news risk, COT, sentiment, economic events) and integrate them.

If context is genuinely missing (no instrument named AND no charts AND no plan), ask 2-4 targeted questions before analyzing.${TIMEZONE_RULE}${FORMATTING_RULES}`;

function computeStats(trades: any[]) {
  if (!trades || trades.length === 0) return null;
  const n = trades.length;
  const wins = trades.filter(t => t.outcome === "Win");
  const losses = trades.filter(t => t.outcome === "Loss");
  const sumR = trades.reduce((s, t) => s + (Number(t.r_multiple) || 0), 0);
  const sumPnl = trades.reduce((s, t) => s + (Number(t.pnl) || 0), 0);
  const avgWinR = wins.length ? wins.reduce((s, t) => s + (Number(t.r_multiple) || 0), 0) / wins.length : 0;
  const avgLossR = losses.length ? losses.reduce((s, t) => s + (Number(t.r_multiple) || 0), 0) / losses.length : 0;
  const winRate = (wins.length + losses.length) ? wins.length / (wins.length + losses.length) : 0;
  const expectancyR = winRate * avgWinR + (1 - winRate) * avgLossR;
  const grossWin = wins.reduce((s, t) => s + Math.max(0, Number(t.pnl) || 0), 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + Math.min(0, Number(t.pnl) || 0), 0));
  const profitFactor = grossLoss > 0 ? grossWin / grossLoss : null;
  // max consecutive losers
  let curLose = 0, maxLose = 0;
  for (const t of [...trades].reverse()) {
    if (t.outcome === "Loss") { curLose++; maxLose = Math.max(maxLose, curLose); } else curLose = 0;
  }
  return {
    n, wins: wins.length, losses: losses.length,
    winRatePct: +(winRate * 100).toFixed(1),
    sumR: +sumR.toFixed(2), sumPnl: +sumPnl.toFixed(2),
    avgWinR: +avgWinR.toFixed(2), avgLossR: +avgLossR.toFixed(2),
    expectancyR: +expectancyR.toFixed(3),
    profitFactor: profitFactor != null ? +profitFactor.toFixed(2) : null,
    maxConsecutiveLosses: maxLose,
    ruleBreaks: trades.filter(t => t.rule_broken).length,
    planFollowedPct: +((trades.filter(t => t.followed_plan).length / n) * 100).toFixed(1),
  };
}

function groupStats(trades: any[], key: string) {
  const groups: Record<string, any[]> = {};
  for (const t of trades) {
    const k = (t as any)[key] ?? "(none)";
    (groups[k] ||= []).push(t);
  }
  const out: Record<string, any> = {};
  for (const [k, list] of Object.entries(groups)) out[k] = computeStats(list);
  return out;
}

async function buildContextBlock(supabase: any, userId: string): Promise<string> {
  const { data: profile } = await supabase.from("profiles").select("active_account_id").eq("id", userId).maybeSingle();
  const activeId = (profile as any)?.active_account_id as string | null;

  const [{ data: trades }, { data: allTrades }, { data: checklists }, { data: reviews }, { data: account }, { data: rules }, { data: settings }] = await Promise.all([
    (activeId
      ? supabase.from("trades").select("*").eq("account_id", activeId).order("date", { ascending: false }).order("time", { ascending: false }).limit(40)
      : supabase.from("trades").select("*").order("date", { ascending: false }).order("time", { ascending: false }).limit(40)),
    (activeId
      ? supabase.from("trades").select("date,time,session,instrument,direction,setup_type,po3_phase,htf_bias,outcome,pnl,r_multiple,risk_pct,planned_rr,rule_broken,followed_plan,emotion_before,mistakes").eq("account_id", activeId).order("date", { ascending: false }).limit(500)
      : supabase.from("trades").select("date,time,session,instrument,direction,setup_type,po3_phase,htf_bias,outcome,pnl,r_multiple,risk_pct,planned_rr,rule_broken,followed_plan,emotion_before,mistakes").order("date", { ascending: false }).limit(500)),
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

  const latestChecklist = Array.isArray(checklists) && checklists.length ? checklists[0] : null;
  const activeStrategy = (latestChecklist as any)?.strategy_model || (settings as any)?.preferred_strategy || null;
  const activeSession = (latestChecklist as any)?.session || (settings as any)?.preferred_session || null;
  const activeInstrument = (latestChecklist as any)?.instrument || null;
  const activeBias = (latestChecklist as any)?.htf_bias || (latestChecklist as any)?.daily_bias || null;
  const activePlan = (latestChecklist as any)?.plan_notes || null;

  const allList = (allTrades ?? []) as any[];
  const overall = computeStats(allList);
  const last20 = computeStats(allList.slice(0, 20));
  const bySession = groupStats(allList, "session");
  const byInstrument = groupStats(allList, "instrument");
  const bySetup = groupStats(allList, "setup_type");
  const byDirection = groupStats(allList, "direction");
  const byEmotion = groupStats(allList, "emotion_before");

  return [
    "# TRADER CONTEXT (reference only - do not summarize unless asked)",
    "",
    "## ACTIVE STRATEGY FRAMEWORK (use THIS to frame all analysis)",
    "- Strategy / Model: " + (activeStrategy ?? "(not set - infer from user message)"),
    "- Session: " + (activeSession ?? "(unknown)"),
    "- Instrument focus: " + (activeInstrument ?? "(unknown)"),
    "- Current bias: " + (activeBias ?? "(unknown)"),
    "- Today's plan notes: " + (activePlan ?? "(none)"),
    "",
    "When critiquing trades, judge them WITHIN the active strategy's rules. Adapt your checklist to the chosen model.",
    "",
    "## AGGREGATED PERFORMANCE (computed across up to last 500 trades)",
    "### Overall",
    JSON.stringify(overall, null, 2),
    "### Last 20 trades",
    JSON.stringify(last20, null, 2),
    "### By session",
    JSON.stringify(bySession, null, 2),
    "### By instrument",
    JSON.stringify(byInstrument, null, 2),
    "### By setup_type",
    JSON.stringify(bySetup, null, 2),
    "### By direction",
    JSON.stringify(byDirection, null, 2),
    "### By emotion_before",
    JSON.stringify(byEmotion, null, 2),
    "",
    "## ACCOUNT",
    JSON.stringify(account, null, 2),
    "",
    "## PROP-FIRM RULES",
    JSON.stringify(rules, null, 2),
    "",
    "## USER SETTINGS",
    JSON.stringify(settings, null, 2),
    "",
    "## LAST 40 TRADES (full detail)",
    JSON.stringify(trades, null, 2),
    "",
    "## LAST 7 CHECKLISTS (most recent first - strategy_model field is authoritative)",
    JSON.stringify(checklists, null, 2),
    "",
    "## LAST 7 REVIEWS",
    JSON.stringify(reviews, null, 2),
  ].join("\n");
}

function buildUserContent(text: string, attachments: { name: string; mimeType: string; dataBase64: string }[]) {
  if (!attachments.length) return text;
  const parts: any[] = [{ type: "text", text }];
  for (const a of attachments) {
    parts.push({
      type: "image_url",
      image_url: { url: `data:${a.mimeType};base64,${a.dataBase64}` },
    });
  }
  return parts;
}

// ============ List conversations ============
export const listConversations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ kind: z.enum(["chat", "pre_trade"]) }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: rows } = await supabase
      .from("coach_conversations")
      .select("id,title,kind,created_at,updated_at")
      .eq("user_id", userId)
      .eq("kind", data.kind)
      .order("updated_at", { ascending: false })
      .limit(50);
    return { conversations: rows ?? [] };
  });

// ============ Get messages in a conversation ============
export const getConversation = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ conversationId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: convo } = await supabase
      .from("coach_conversations")
      .select("*")
      .eq("id", data.conversationId)
      .eq("user_id", userId)
      .maybeSingle();
    if (!convo) throw new Error("Conversation not found");
    const { data: messages } = await supabase
      .from("coach_messages")
      .select("id,role,content,attachments,created_at")
      .eq("conversation_id", data.conversationId)
      .order("created_at", { ascending: true });
    return { conversation: convo, messages: messages ?? [] };
  });

// ============ Delete conversation ============
export const deleteConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ conversationId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await supabase.from("coach_conversations").delete().eq("id", data.conversationId).eq("user_id", userId);
    return { ok: true };
  });

// ============ Send a message (creates conversation if needed) ============
export const sendCoachMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({
      conversationId: z.string().uuid().optional(),
      kind: z.enum(["chat", "pre_trade"]),
      message: z.string().min(1).max(8000),
      attachments: z.array(z.object({ name: z.string(), mimeType: z.string(), dataBase64: z.string() })).max(6).optional(),
      quickAction: z.string().optional(), // for chat mode quick-action buttons
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const apiKey = process.env.LOVABLE_API_KEY;
    if (!apiKey) throw new Error("AI not configured. LOVABLE_API_KEY missing.");

    const attachments = data.attachments ?? [];

    // Get or create conversation
    let conversationId = data.conversationId;
    if (!conversationId) {
      const title = data.message.slice(0, 60).replace(/\s+/g, " ").trim() || (data.kind === "pre_trade" ? "Pre-trade analysis" : "New conversation");
      const { data: created, error } = await supabase
        .from("coach_conversations")
        .insert({ user_id: userId, kind: data.kind, title })
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      conversationId = created!.id;
    } else {
      // Verify ownership
      const { data: owned } = await supabase.from("coach_conversations").select("id").eq("id", conversationId).eq("user_id", userId).maybeSingle();
      if (!owned) throw new Error("Conversation not found");
    }

    // Load prior messages
    const { data: priorRows } = await supabase
      .from("coach_messages")
      .select("role,content")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true });
    const prior = priorRows ?? [];

    // Build system + context. Context only injected on first message of the conversation.
    const systemPrompt = data.kind === "pre_trade" ? PRETRADE_SYSTEM : CHAT_SYSTEM;
    const messages: any[] = [{ role: "system", content: systemPrompt }];

    if (prior.length === 0) {
      const ctx = await buildContextBlock(supabase, userId);
      messages.push({ role: "system", content: ctx });
    }

    for (const m of prior) {
      messages.push({ role: m.role, content: m.content });
    }

    // User's new message - prepend quick-action instruction if used
    const quickPrefix = data.quickAction && QUICK_PROMPTS[data.quickAction] ? `[QUICK ACTION: ${QUICK_PROMPTS[data.quickAction]}]\n\n` : "";
    const userText = `${quickPrefix}${data.message}`.trim();
    const userContent = buildUserContent(userText, attachments);
    messages.push({ role: "user", content: userContent });

    // Persist user message
    await supabase.from("coach_messages").insert({
      conversation_id: conversationId,
      user_id: userId,
      role: "user",
      content: userText,
      attachments: attachments.length ? attachments.map((a) => ({ name: a.name, mimeType: a.mimeType })) : null,
    });

    const hasImages = attachments.some((a) => a.mimeType.startsWith("image/") || a.mimeType === "application/pdf");

    // Use fast flash model by default to avoid upstream timeouts on the Worker runtime.
    // Pro is only worth the latency hit when we're truly doing multimodal reasoning on charts.
    const model = hasImages ? "google/gemini-2.5-flash" : "google/gemini-3-flash-preview";
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 55_000);
    let res: Response;
    try {
      res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model, messages }),
        signal: controller.signal,
      });
    } catch (e: any) {
      if (e?.name === "AbortError") throw new Error("AI took too long to respond. Try a shorter question or fewer attachments.");
      throw e;
    } finally {
      clearTimeout(timeoutId);
    }

    if (res.status === 429) throw new Error("Rate limit reached. Try again in a minute.");
    if (res.status === 402) throw new Error("AI credits exhausted. Add credits in Workspace Settings.");
    if (res.status === 504 || res.status === 408) throw new Error("AI upstream timeout. Try again with a shorter question.");
    if (!res.ok) throw new Error(`AI request failed: ${res.status}`);


    const json = await res.json();
    const reply: string = json.choices?.[0]?.message?.content ?? "(no response)";

    await supabase.from("coach_messages").insert({
      conversation_id: conversationId,
      user_id: userId,
      role: "assistant",
      content: reply,
    });

    // Touch conversation updated_at
    await supabase.from("coach_conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId);

    return { conversationId, reply };
  });
