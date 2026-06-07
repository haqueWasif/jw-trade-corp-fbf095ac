import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

async function buildSnapshot(token: string) {
  const { data: share, error: shareErr } = await supabaseAdmin
    .from("account_shares")
    .select("account_id, user_id, is_active, label")
    .eq("share_token", token)
    .eq("is_active", true)
    .maybeSingle();
  if (shareErr || !share) return null;

  const [{ data: account }, { data: rules }, { data: trades }, { data: reviews }] = await Promise.all([
    supabaseAdmin.from("trading_accounts").select("id, name, prop_firm, challenge_type, phase, account_size, starting_balance, current_balance, current_equity").eq("id", share.account_id).maybeSingle(),
    supabaseAdmin.from("prop_firm_rules").select("*").eq("account_id", share.account_id).maybeSingle(),
    supabaseAdmin.from("trades").select("id, date, time, session, instrument, direction, setup_type, po3_phase, htf_bias, entry_reason, entry_price, stop_loss, take_profit, position_size, risk_pct, risk_amount, planned_rr, exit_price, pnl, r_multiple, outcome, grade, rule_broken, which_rule, followed_plan, lesson, mistakes, emotion_before, emotion_during, emotion_after, screenshot_before, screenshot_after").eq("account_id", share.account_id).order("date", { ascending: false }).order("time", { ascending: false }).limit(500),
    supabaseAdmin.from("daily_reviews").select("id, date, discipline_score, followed_plan, followed_po3, ny_only, respected_risk, respected_max_trades, biggest_mistake, best_decision, lesson_tomorrow").eq("user_id", share.user_id).order("date", { ascending: false }).limit(120),
  ]);
  if (!account) return null;

  const tradesWithUrls = await Promise.all((trades ?? []).map(async (t: any) => {
    const out: any = { ...t };
    for (const key of ["screenshot_before", "screenshot_after"] as const) {
      const path = t[key];
      if (path) {
        const { data: signed } = await supabaseAdmin.storage.from("trade-screenshots").createSignedUrl(path, 60 * 60 * 24 * 7);
        out[`${key}_url`] = signed?.signedUrl ?? null;
      }
    }
    return out;
  }));

  const totalPnl = tradesWithUrls.reduce((s: number, t: any) => s + (Number(t.pnl) || 0), 0);
  const wins = tradesWithUrls.filter((t: any) => Number(t.pnl) > 0);
  const losses = tradesWithUrls.filter((t: any) => Number(t.pnl) < 0);
  const winRate = (wins.length + losses.length) ? wins.length / (wins.length + losses.length) : 0;
  const avgWin = wins.length ? wins.reduce((s, t: any) => s + Number(t.pnl), 0) / wins.length : 0;
  const avgLoss = losses.length ? losses.reduce((s, t: any) => s + Number(t.pnl), 0) / losses.length : 0;
  const profitFactor = losses.length && avgLoss ? Math.abs((avgWin * wins.length) / (avgLoss * losses.length)) : 0;
  const ruleBreaks = tradesWithUrls.filter((t: any) => t.rule_broken).length;
  const derivedBalance = Number(account.starting_balance) + totalPnl;

  return {
    label: share.label,
    account: { ...account, derived_balance: derivedBalance, derived_equity: derivedBalance },
    rules,
    stats: {
      total_trades: tradesWithUrls.length,
      total_pnl: Number(totalPnl.toFixed(2)),
      win_rate_pct: Number((winRate * 100).toFixed(1)),
      avg_win: Number(avgWin.toFixed(2)),
      avg_loss: Number(avgLoss.toFixed(2)),
      profit_factor: Number(profitFactor.toFixed(2)),
      rule_breaks: ruleBreaks,
      derived_balance: derivedBalance,
    },
    trades: tradesWithUrls,
    reviews: reviews ?? [],
  };
}

export const Route = createFileRoute("/api/public/shared/$token")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const snap = await buildSnapshot(params.token);
        if (!snap) return new Response(JSON.stringify({ error: "Share link invalid or revoked." }), { status: 404, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" } });
        return new Response(JSON.stringify(snap, null, 2), {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "public, max-age=60",
          },
        });
      },
      OPTIONS: async () => new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" } }),
    },
  },
});
