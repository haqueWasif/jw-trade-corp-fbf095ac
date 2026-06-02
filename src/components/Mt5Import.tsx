import { useState } from "react";
import * as XLSX from "xlsx";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Upload, Check, Loader2, AlertCircle, Activity } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAccountData } from "@/hooks/useAccountData";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";

type Mt5Row = {
  mt5_ticket: string;
  date: string;
  time: string | null;
  instrument: string;
  direction: "Buy" | "Sell";
  position_size: number | null;
  entry_price: number | null;
  stop_loss: number | null;
  take_profit: number | null;
  exit_price: number | null;
  commission: number;
  swap: number;
  pnl: number;
  outcome: "Win" | "Loss" | "Breakeven";
};

function toNum(v: any): number | null {
  if (v == null || v === "") return null;
  // MT5 numbers can have spaces as thousand separators
  const s = String(v).replace(/\s/g, "").replace(",", ".");
  const n = Number(s);
  return isNaN(n) ? null : n;
}

// MT5 server time is typically GMT+3 (broker). Bangladesh is GMT+6 → shift +3h.
const MT5_TO_BD_SHIFT_HOURS = 3;

function shiftToBangladesh(date: string, time: string | null): { date: string; time: string | null } {
  if (!date) return { date, time };
  const iso = `${date}T${time ?? "00:00:00"}Z`;
  const d = new Date(iso);
  if (isNaN(+d)) return { date, time };
  d.setUTCHours(d.getUTCHours() + MT5_TO_BD_SHIFT_HOURS);
  return {
    date: d.toISOString().slice(0, 10),
    time: time ? d.toISOString().slice(11, 19) : null,
  };
}

function splitDateTime(v: any): { date: string; time: string | null } {
  if (!v) return { date: new Date().toISOString().slice(0, 10), time: null };
  if (v instanceof Date) {
    return { date: v.toISOString().slice(0, 10), time: v.toISOString().slice(11, 19) };
  }
  if (typeof v === "number") {
    const d = XLSX.SSF.parse_date_code(v);
    if (d) {
      const date = `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;
      const time = `${String(d.H).padStart(2, "0")}:${String(d.M).padStart(2, "0")}:${String(Math.floor(d.S)).padStart(2, "0")}`;
      return { date, time };
    }
  }
  const s = String(v).trim();
  // MT5 typical: "2024.05.21 14:32:10" or "2024-05-21 14:32:10"
  const m = s.match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})[ T]?(\d{1,2}:\d{2}(?::\d{2})?)?/);
  if (m) {
    const date = `${m[1]}-${String(m[2]).padStart(2, "0")}-${String(m[3]).padStart(2, "0")}`;
    return { date, time: m[4] ?? null };
  }
  const d = new Date(s);
  if (!isNaN(+d)) return { date: d.toISOString().slice(0, 10), time: d.toISOString().slice(11, 19) };
  return { date: new Date().toISOString().slice(0, 10), time: null };
}

// Parse the MT5 "Positions" table out of any sheet that contains it.
function parseMt5(rows: any[][]): Mt5Row[] {
  // Find the "Positions" header row (cell text === "Positions" or starts with it)
  let headerIdx = -1;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] ?? [];
    if (r.some((c) => typeof c === "string" && /^positions\b/i.test(c.trim()))) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx < 0) return [];

  // The next non-empty row is the column header.
  let colIdx = headerIdx + 1;
  while (colIdx < rows.length && (!rows[colIdx] || rows[colIdx].every((c) => c == null || c === ""))) colIdx++;
  const headers = (rows[colIdx] ?? []).map((c) => String(c ?? "").trim().toLowerCase());

  // Locate column indices. MT5 has two "Time" and two "Price" cols (open/close).
  const idxs: Record<string, number> = {};
  const seen: Record<string, number> = {};
  headers.forEach((h, i) => {
    const key = h.replace(/\s+/g, " ");
    const n = (seen[key] = (seen[key] ?? 0) + 1);
    idxs[`${key}#${n}`] = i;
    if (n === 1) idxs[key] = i;
  });

  const get = (row: any[], ...keys: string[]) => {
    for (const k of keys) {
      const i = idxs[k];
      if (i != null && row[i] !== undefined) return row[i];
    }
    return undefined;
  };

  const out: Mt5Row[] = [];
  for (let i = colIdx + 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    if (!r.length || r.every((c) => c == null || c === "")) break; // end of Positions block
    const first = r[0];
    // Stop if we hit the next section like "Orders" / "Deals" / summary
    if (typeof first === "string" && /^(orders|deals|results|summary)\b/i.test(first.trim())) break;

    const openRaw = get(r, "time", "time#1");
    const closeRaw = get(r, "time#2");
    const ticket = get(r, "position", "position id", "ticket");
    const symbol = get(r, "symbol");
    const type = get(r, "type");
    const volume = get(r, "volume", "size", "lots");
    const openPx = get(r, "price", "price#1", "open price");
    const closePx = get(r, "price#2", "close price");
    const commission = toNum(get(r, "commission")) ?? 0;
    const swap = toNum(get(r, "swap")) ?? 0;
    const profit = toNum(get(r, "profit")) ?? 0;

    if (!ticket || !symbol || !type) continue;
    const dirStr = String(type).trim().toLowerCase();
    const direction: "Buy" | "Sell" = /sell|short/.test(dirStr) ? "Sell" : "Buy";
    const raw = splitDateTime(openRaw);
    const { date, time } = shiftToBangladesh(raw.date, raw.time);

    const pnl = profit + commission + swap;
    const outcome: Mt5Row["outcome"] =
      Math.abs(pnl) < 1e-6 ? "Breakeven" : pnl > 0 ? "Win" : "Loss";

    out.push({
      mt5_ticket: String(ticket).trim(),
      date,
      time,
      instrument: String(symbol).toUpperCase().trim(),
      direction,
      position_size: toNum(volume),
      entry_price: toNum(openPx),
      // SL/TP are intentionally left blank — they get derived from entry,
      // position size and planned RR in the journal (SL is often trailed).
      stop_loss: null,
      take_profit: null,
      exit_price: toNum(closePx),
      commission,
      swap,
      pnl,
      outcome,
    });
  }
  return out;
}

export function Mt5Import() {
  const { data: acc } = useAccountData();
  const qc = useQueryClient();
  const [rows, setRows] = useState<Mt5Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [fileName, setFileName] = useState("");

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    const buf = await file.arrayBuffer();
    let allRows: any[][] = [];
    try {
      if (/\.html?$/i.test(file.name)) {
        // MT5 HTML report — parse tables to a 2D array
        const html = new TextDecoder("utf-16le").decode(new Uint8Array(buf)).includes("<")
          ? new TextDecoder("utf-16le").decode(new Uint8Array(buf))
          : new TextDecoder("utf-8").decode(new Uint8Array(buf));
        const doc = new DOMParser().parseFromString(html, "text/html");
        const trs = Array.from(doc.querySelectorAll("tr"));
        allRows = trs.map((tr) =>
          Array.from(tr.querySelectorAll("td,th")).map((td) => (td.textContent ?? "").trim()),
        );
      } else {
        const wb = XLSX.read(buf, { type: "array", cellDates: true });
        for (const name of wb.SheetNames) {
          const sheet = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[name], { header: 1, defval: null });
          allRows = allRows.concat(sheet as any[][]);
        }
      }
    } catch (err: any) {
      toast.error(`Failed to read file: ${err.message}`);
      return;
    }

    const parsed = parseMt5(allRows);
    if (!parsed.length) {
      toast.error('No "Positions" table found. In MT5: History → right-click → Report → save as XLSX or HTML.');
      return;
    }
    setRows(parsed);
    toast.success(`Parsed ${parsed.length} closed positions from MT5 report`);
  }

  async function importAll() {
    if (!acc?.account || !rows.length) return;
    setBusy(true);
    const accountId = acc.account.id;
    const userId = acc.account.user_id;

    // Only these fields are touched. Journaling fields (setup_type, htf_bias,
    // po3_phase, entry_reason, emotion_*, mistakes, lesson, grade, rule_broken,
    // which_rule, followed_plan, screenshots, session, planned_rr, risk_*, sl, tp)
    // are NEVER overwritten on an existing row.
    const NUMERIC_FIELDS = (r: Mt5Row) => ({
      date: r.date,
      time: r.time,
      instrument: r.instrument,
      direction: r.direction,
      position_size: r.position_size,
      entry_price: r.entry_price,
      exit_price: r.exit_price,
      commission: r.commission,
      swap: r.swap,
      pnl: r.pnl,
      outcome: r.outcome,
      mt5_ticket: r.mt5_ticket,
      source: "mt5",
    });

    // 1) Match by mt5_ticket (already-imported MT5 trades)
    const tickets = rows.map((r) => r.mt5_ticket);
    const { data: byTicket } = await supabase
      .from("trades")
      .select("id, mt5_ticket")
      .eq("account_id", accountId)
      .in("mt5_ticket", tickets);
    const ticketMap = new Map((byTicket ?? []).map((t: any) => [t.mt5_ticket, t.id]));

    // 2) For the rest, try to match existing manual rows by date + instrument + direction
    //    (so your existing journaled trades get the MT5 numbers attached without
    //     touching your analysis / psychology fields).
    const unmatched = rows.filter((r) => !ticketMap.has(r.mt5_ticket));
    const dates = Array.from(new Set(unmatched.map((r) => r.date)));
    const instruments = Array.from(new Set(unmatched.map((r) => r.instrument)));
    let manualCandidates: any[] = [];
    if (unmatched.length) {
      const { data } = await supabase
        .from("trades")
        .select("id, date, instrument, direction, position_size, entry_price, mt5_ticket")
        .eq("account_id", accountId)
        .in("date", dates)
        .in("instrument", instruments)
        .is("mt5_ticket", null);
      manualCandidates = data ?? [];
    }
    const usedManualIds = new Set<string>();
    const manualMatch = new Map<string, string>(); // mt5_ticket -> trade.id
    for (const r of unmatched) {
      // pick the closest manual row: same date+instrument+direction, smallest size diff, not yet claimed
      const pool = manualCandidates.filter(
        (t) =>
          !usedManualIds.has(t.id) &&
          t.date === r.date &&
          t.instrument === r.instrument &&
          t.direction === r.direction,
      );
      if (!pool.length) continue;
      pool.sort((a, b) => {
        const da = Math.abs((a.position_size ?? 0) - (r.position_size ?? 0));
        const db = Math.abs((b.position_size ?? 0) - (r.position_size ?? 0));
        return da - db;
      });
      const pick = pool[0];
      usedManualIds.add(pick.id);
      manualMatch.set(r.mt5_ticket, pick.id);
    }

    // Build update + insert sets
    const toUpdate: { id: string; patch: any }[] = [];
    const toInsert: any[] = [];
    for (const r of rows) {
      const id = ticketMap.get(r.mt5_ticket) ?? manualMatch.get(r.mt5_ticket);
      if (id) {
        toUpdate.push({ id, patch: NUMERIC_FIELDS(r) });
      } else {
        toInsert.push({ ...NUMERIC_FIELDS(r), account_id: accountId, user_id: userId });
      }
    }

    let updated = 0;
    for (const u of toUpdate) {
      const { error } = await supabase.from("trades").update(u.patch).eq("id", u.id);
      if (error) {
        toast.error(error.message);
        setBusy(false);
        return;
      }
      updated++;
    }

    let inserted = 0;
    const chunkSize = 200;
    for (let i = 0; i < toInsert.length; i += chunkSize) {
      const { error } = await supabase.from("trades").insert(toInsert.slice(i, i + chunkSize));
      if (error) {
        toast.error(error.message);
        setBusy(false);
        return;
      }
      inserted += Math.min(chunkSize, toInsert.length - i);
    }

    setBusy(false);
    setRows([]);
    setFileName("");
    qc.invalidateQueries({ queryKey: ["trades"] });
    toast.success(
      `MT5 sync done — ${updated} existing trades updated (journaling preserved), ${inserted} new trades added.`,
    );
  }

  return (
    <Card className="p-6 space-y-4">
      <div className="flex items-center gap-3">
        <div className="size-10 rounded-md bg-primary/10 grid place-items-center">
          <Activity className="size-5 text-primary" />
        </div>
        <div>
          <div className="font-semibold">Import from MT5</div>
          <div className="text-xs text-muted-foreground">
            In MT5: <span className="font-mono">History → right-click → Report → XLSX</span> (or HTML). Matches existing journal entries by MT5 ticket, then by date + instrument + direction — only numerical fields (entry, exit, size, commission, swap, PnL, time) are updated. Your setup, bias, emotions, lesson and grade are never touched.
          </div>
        </div>
      </div>

      <label className="block">
        <input type="file" accept=".xlsx,.xls,.htm,.html" className="hidden" onChange={onFile} />
        <Button asChild variant="outline">
          <span><Upload className="size-4 mr-2" /> Select MT5 report</span>
        </Button>
      </label>
      {fileName && <div className="text-xs text-muted-foreground font-mono">{fileName}</div>}

      {rows.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm">
              <span className="font-semibold">{rows.length}</span> positions ready · duplicates by MT5 ticket are skipped automatically
            </div>
            <Button onClick={importAll} disabled={busy}>
              {busy ? <Loader2 className="size-4 mr-2 animate-spin" /> : <Check className="size-4 mr-2" />}
              Import {rows.length} trades
            </Button>
          </div>
          <div className="overflow-x-auto max-h-80 border border-border rounded-md">
            <table className="w-full text-xs">
              <thead className="bg-muted/30 font-mono uppercase tracking-widest sticky top-0">
                <tr>
                  {["Ticket","Date","Symbol","Dir","Size","Entry","Exit","Comm","Swap","PnL","Out"].map((h) => (
                    <th key={h} className="text-left px-2 py-1.5 whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 50).map((r) => (
                  <tr key={r.mt5_ticket} className="border-t border-border font-mono">
                    <td className="px-2 py-1">{r.mt5_ticket}</td>
                    <td className="px-2 py-1">{r.date}</td>
                    <td className="px-2 py-1">{r.instrument}</td>
                    <td className="px-2 py-1">{r.direction}</td>
                    <td className="px-2 py-1">{r.position_size}</td>
                    <td className="px-2 py-1">{r.entry_price}</td>
                    <td className="px-2 py-1">{r.exit_price}</td>
                    <td className="px-2 py-1">{r.commission}</td>
                    <td className="px-2 py-1">{r.swap}</td>
                    <td className={`px-2 py-1 ${r.pnl >= 0 ? "text-success" : "text-destructive"}`}>{r.pnl.toFixed(2)}</td>
                    <td className="px-2 py-1">{r.outcome}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 50 && <div className="text-xs text-muted-foreground">Showing first 50 of {rows.length}.</div>}
        </div>
      )}

      <div className="flex items-start gap-2 text-xs text-muted-foreground border-t border-border pt-3">
        <AlertCircle className="size-4 mt-0.5 shrink-0" />
        <div>
          Net PnL = MT5 Profit + Commission + Swap. Duplicate imports are prevented by MT5 position ticket per account.
        </div>
      </div>
    </Card>
  );
}
