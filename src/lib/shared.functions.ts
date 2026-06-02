import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

async function resolveToken(token: string) {
  const { data, error } = await supabaseAdmin
    .from("account_shares")
    .select("account_id, user_id, is_active, label")
    .eq("share_token", token)
    .eq("is_active", true)
    .maybeSingle();
  if (error || !data) throw new Error("Share link invalid or revoked.");
  return data;
}

export const getSharedSnapshot = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ token: z.string().min(8).max(64) }).parse(input))
  .handler(async ({ data }) => {
    const share = await resolveToken(data.token);
    const [{ data: account }, { data: rules }, { data: trades }, { data: reviews }] = await Promise.all([
      supabaseAdmin.from("trading_accounts").select("id, name, prop_firm, challenge_type, phase, account_size, starting_balance, current_balance, current_equity").eq("id", share.account_id).maybeSingle(),
      supabaseAdmin.from("prop_firm_rules").select("*").eq("account_id", share.account_id).maybeSingle(),
      supabaseAdmin.from("trades").select("id, date, time, session, instrument, direction, setup_type, po3_phase, htf_bias, entry_reason, entry_price, stop_loss, take_profit, position_size, risk_pct, risk_amount, planned_rr, exit_price, pnl, r_multiple, outcome, grade, rule_broken, which_rule, followed_plan, lesson, mistakes, emotion_before, emotion_during, emotion_after, screenshot_before, screenshot_after").eq("account_id", share.account_id).order("date", { ascending: false }).order("time", { ascending: false }).limit(500),
      supabaseAdmin.from("daily_reviews").select("id, date, discipline_score, followed_plan, followed_po3, ny_only, respected_risk, respected_max_trades, biggest_mistake, best_decision, lesson_tomorrow").eq("user_id", share.user_id).order("date", { ascending: false }).limit(120),
    ]);
    if (!account) throw new Error("Account not found.");

    // Sign screenshots (private bucket) so the shared viewer can render them.
    const tradesWithUrls = await Promise.all((trades ?? []).map(async (t: any) => {
      const out = { ...t };
      for (const key of ["screenshot_before", "screenshot_after"] as const) {
        const path = t[key];
        if (path) {
          const { data: signed } = await supabaseAdmin.storage.from("trade-screenshots").createSignedUrl(path, 60 * 60 * 6);
          out[`${key}_url`] = signed?.signedUrl ?? null;
        }
      }
      return out;
    }));

    return {
      label: share.label,
      account,
      rules,
      trades: tradesWithUrls,
      reviews: reviews ?? [],
    };
  });

export const askSharedCoach = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    z.object({
      token: z.string().min(8).max(64),
      prompt: z.string().min(2).max(800),
    }).parse(input),
  )
  .handler(async ({ data }) => {
    const apiKey = process.env.LOVABLE_API_KEY;
    if (!apiKey) throw new Error("AI not configured.");
    const share = await resolveToken(data.token);

    const [{ data: account }, { data: rules }, { data: trades }, { data: reviews }] = await Promise.all([
      supabaseAdmin.from("trading_accounts").select("name, prop_firm, challenge_type, phase, account_size, starting_balance, current_balance, current_equity").eq("id", share.account_id).maybeSingle(),
      supabaseAdmin.from("prop_firm_rules").select("*").eq("account_id", share.account_id).maybeSingle(),
      supabaseAdmin.from("trades").select("date, time, session, instrument, direction, setup_type, po3_phase, htf_bias, entry_reason, entry_price, stop_loss, take_profit, exit_price, position_size, planned_rr, risk_pct, risk_amount, pnl, r_multiple, outcome, grade, rule_broken, which_rule, followed_plan, mistakes, lesson, emotion_before, emotion_during, emotion_after").eq("account_id", share.account_id).order("date", { ascending: false }).limit(150),
      supabaseAdmin.from("daily_reviews").select("date, discipline_score, followed_plan, followed_po3, ny_only, respected_risk, respected_max_trades, biggest_mistake, best_decision, lesson_tomorrow").eq("user_id", share.user_id).order("date", { ascending: false }).limit(60),
    ]);

    const totalPnl = (trades ?? []).reduce((s, t: any) => s + (Number(t.pnl) || 0), 0);
    const wins = (trades ?? []).filter((t: any) => Number(t.pnl) > 0);
    const losses = (trades ?? []).filter((t: any) => Number(t.pnl) < 0);
    const winRate = (wins.length + losses.length) ? wins.length / (wins.length + losses.length) : 0;
    const avgWin = wins.length ? wins.reduce((s, t: any) => s + Number(t.pnl), 0) / wins.length : 0;
    const avgLoss = losses.length ? losses.reduce((s, t: any) => s + Number(t.pnl), 0) / losses.length : 0;
    const profitFactor = losses.length && avgLoss ? Math.abs((avgWin * wins.length) / (avgLoss * losses.length)) : 0;
    const ruleBreaks = (trades ?? []).filter((t: any) => t.rule_broken).length;
    const stats = { totalTrades: trades?.length ?? 0, winRate: Number((winRate * 100).toFixed(1)), avgWin: Number(avgWin.toFixed(2)), avgLoss: Number(avgLoss.toFixed(2)), profitFactor: Number(profitFactor.toFixed(2)), totalPnl: Number(totalPnl.toFixed(2)), ruleBreaks };

    const system = `You are an elite trading performance coach reviewing THIS TRADER'S journal in read-only mode. Your job is to find hidden edge, expose leaks, and give actionable guidance the trader can apply tomorrow.

DEEP ANALYSIS YOU MUST PERFORM (when relevant to the question):
- Edge discovery: best/worst sessions, pairs, setups, PO3 phases, directions, days-of-week, times-of-day, RR buckets. Quote concrete win rate / expectancy numbers.
- Leak detection: rule breaks, oversized losers, revenge trades (clusters of losses same day), late-session entries, trades against HTF bias, low-grade setups taken anyway.
- Discipline vs P&L correlation: do high-discipline days outperform? Did followed_plan=true outperform followed_plan=false?
- Emotional patterns: tie emotion_before/during/after to outcome.
- PO3 execution quality: accumulation/manipulation/distribution adherence vs outcome.
- Risk management: actual risk % vs planned, RR distribution, distance from prop-firm daily/max loss limits.
- Pattern mining: any repeated mistake across reviews? Any best_decision pattern worth doubling down on?

OUTPUT STYLE:
- Open with the single most important finding (1 sentence).
- Then 3-6 markdown bullets with specifics — cite trades by date + instrument, quote numbers.
- End with "Next 3 actions:" — 3 concrete things to do/stop doing tomorrow.
- Be direct. No fluff. Under 350 words.
- Refuse anything unrelated to this journal (personal info, other accounts, generic trading advice not grounded in this data).`;

    const payload = `# QUESTION\n${data.prompt}\n\n# ACCOUNT\n${JSON.stringify(account)}\n\n# PROP FIRM RULES\n${JSON.stringify(rules)}\n\n# AGGREGATE STATS\n${JSON.stringify(stats)}\n\n# TRADES (last 150, newest first)\n${JSON.stringify(trades)}\n\n# DAILY REVIEWS (last 60)\n${JSON.stringify(reviews)}`;

    const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-2.5-pro",
        messages: [
          { role: "system", content: system },
          { role: "user", content: payload },
        ],
      }),
    });
    if (res.status === 429) throw new Error("Rate limit. Try again shortly.");
    if (res.status === 402) throw new Error("AI credits exhausted.");
    if (!res.ok) throw new Error(`AI request failed: ${res.status}`);
    const json = await res.json();
    return { reply: json.choices?.[0]?.message?.content ?? "(no response)" };
  });
