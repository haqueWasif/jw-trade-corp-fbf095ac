import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

function fmt(v: any) { return v == null || v === "" ? "—" : String(v); }
function money(v: any) { const n = Number(v) || 0; return (n < 0 ? "-$" : "$") + Math.abs(n).toFixed(2); }

export const Route = createFileRoute("/api/public/shared/$token/md")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const { data: share } = await supabaseAdmin
          .from("account_shares")
          .select("account_id, user_id, is_active, label")
          .eq("share_token", params.token)
          .eq("is_active", true)
          .maybeSingle();
        if (!share) return new Response("# Share link invalid or revoked", { status: 404, headers: { "Content-Type": "text/markdown; charset=utf-8" } });

        const [{ data: account }, { data: rules }, { data: trades }, { data: reviews }] = await Promise.all([
          supabaseAdmin.from("trading_accounts").select("*").eq("id", share.account_id).maybeSingle(),
          supabaseAdmin.from("prop_firm_rules").select("*").eq("account_id", share.account_id).maybeSingle(),
          supabaseAdmin.from("trades").select("*").eq("account_id", share.account_id).order("date", { ascending: false }).order("time", { ascending: false }).limit(500),
          supabaseAdmin.from("daily_reviews").select("*").eq("user_id", share.user_id).order("date", { ascending: false }).limit(120),
        ]);
        if (!account) return new Response("# Account not found", { status: 404, headers: { "Content-Type": "text/markdown; charset=utf-8" } });

        const tradeRows = await Promise.all((trades ?? []).map(async (t: any) => {
          const urls: Record<string, string | null> = {};
          for (const key of ["screenshot_before", "screenshot_after"] as const) {
            if (t[key]) {
              const { data: signed } = await supabaseAdmin.storage.from("trade-screenshots").createSignedUrl(t[key], 60 * 60 * 24 * 7);
              urls[key] = signed?.signedUrl ?? null;
            } else urls[key] = null;
          }
          return { ...t, ...urls };
        }));

        const totalPnl = tradeRows.reduce((s, t: any) => s + (Number(t.pnl) || 0), 0);
        const wins = tradeRows.filter((t: any) => Number(t.pnl) > 0);
        const losses = tradeRows.filter((t: any) => Number(t.pnl) < 0);
        const winRate = (wins.length + losses.length) ? (wins.length / (wins.length + losses.length)) * 100 : 0;
        const derivedBalance = Number(account.starting_balance) + totalPnl;

        let md = `# ${account.name} — Shared Trading Journal\n\n`;
        md += `> Read-only export for AI analysis. Token: \`${params.token}\`\n\n`;
        md += `## Account\n\n`;
        md += `- **Prop firm:** ${fmt(account.prop_firm)}\n- **Challenge:** ${fmt(account.challenge_type)} · ${fmt(account.phase)}\n- **Account size:** ${money(account.account_size)}\n- **Starting balance:** ${money(account.starting_balance)}\n- **Current balance (derived):** ${money(derivedBalance)}\n- **Net P/L:** ${money(totalPnl)}\n- **Trades:** ${tradeRows.length} · **Win rate:** ${winRate.toFixed(1)}%\n\n`;

        if (rules) {
          md += `## Prop Firm Rules\n\n`;
          md += `- Daily loss: ${rules.daily_loss_pct}% · Max loss: ${rules.max_loss_pct}%\n`;
          md += `- Phase 1 target: ${rules.phase1_target_pct}% · Phase 2 target: ${rules.phase2_target_pct}%\n`;
          md += `- Min trading days: ${rules.min_trading_days} · Inactivity: ${rules.inactivity_days}d\n`;
          if (rules.notes) md += `- Notes: ${rules.notes}\n`;
          md += `\n`;
        }

        md += `## Trades (${tradeRows.length})\n\n`;
        for (const t of tradeRows as any[]) {
          md += `### ${t.date} ${t.time ?? ""} · ${t.instrument} · ${t.direction} · ${money(t.pnl)}\n\n`;
          md += `- **Session:** ${fmt(t.session)} · **Setup:** ${fmt(t.setup_type)} · **PO3:** ${fmt(t.po3_phase)} · **HTF bias:** ${fmt(t.htf_bias)}\n`;
          md += `- **Entry:** ${fmt(t.entry_price)} · **SL:** ${fmt(t.stop_loss)} · **TP:** ${fmt(t.take_profit)} · **Exit:** ${fmt(t.exit_price)}\n`;
          md += `- **Size:** ${fmt(t.position_size)} · **Risk:** ${money(t.risk_amount)} (${fmt(t.risk_pct)}%) · **Planned RR:** ${fmt(t.planned_rr)} · **R:** ${t.r_multiple != null ? Number(t.r_multiple).toFixed(2) : "—"}\n`;
          md += `- **Grade:** ${fmt(t.grade)} · **Outcome:** ${fmt(t.outcome)} · **Followed plan:** ${t.followed_plan ? "yes" : "no"} · **Rule broken:** ${t.rule_broken ? `yes (${fmt(t.which_rule)})` : "no"}\n`;
          if (t.entry_reason) md += `- **Entry reason:** ${t.entry_reason}\n`;
          if (t.mistakes) md += `- **Mistakes:** ${t.mistakes}\n`;
          if (t.lesson) md += `- **Lesson:** ${t.lesson}\n`;
          if (t.emotion_before || t.emotion_during || t.emotion_after) md += `- **Emotions:** ${[t.emotion_before, t.emotion_during, t.emotion_after].filter(Boolean).join(" → ")}\n`;
          if (t.screenshot_before_url) md += `- **Before screenshot:** ![before](${t.screenshot_before_url})\n`;
          if (t.screenshot_after_url) md += `- **After screenshot:** ![after](${t.screenshot_after_url})\n`;
          md += `\n`;
        }

        md += `## Daily Reviews (${reviews?.length ?? 0})\n\n`;
        for (const r of (reviews ?? []) as any[]) {
          md += `### ${r.date} · Discipline ${fmt(r.discipline_score)}/10\n\n`;
          md += `- Plan: ${r.followed_plan ? "✓" : "✗"} · PO3: ${r.followed_po3 ? "✓" : "✗"} · NY only: ${r.ny_only ? "✓" : "✗"} · Risk: ${r.respected_risk ? "✓" : "✗"} · Max trades: ${r.respected_max_trades ? "✓" : "✗"}\n`;
          if (r.best_decision) md += `- **Best decision:** ${r.best_decision}\n`;
          if (r.biggest_mistake) md += `- **Biggest mistake:** ${r.biggest_mistake}\n`;
          if (r.lesson_tomorrow) md += `- **Lesson for tomorrow:** ${r.lesson_tomorrow}\n`;
          md += `\n`;
        }

        return new Response(md, {
          status: 200,
          headers: {
            "Content-Type": "text/markdown; charset=utf-8",
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "public, max-age=60",
          },
        });
      },
      OPTIONS: async () => new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS" } }),
    },
  },
});
