import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const TABLES = [
  "profiles",
  "user_settings",
  "trading_accounts",
  "account_shares",
  "prop_firm_rules",
  "daily_checklists",
  "daily_reviews",
  "trades",
  "coach_conversations",
  "coach_messages",
  "user_roles",
] as const;

function sqlEscape(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (v instanceof Date) return `'${v.toISOString()}'`;
  if (typeof v === "object") return `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
  return `'${String(v).replace(/'/g, "''")}'`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

function buildInsertSQL(table: string, rows: Row[]): string {
  if (!rows.length) return `-- No rows for ${table}\n`;
  const cols = Object.keys(rows[0]);
  const lines = rows.map(
    (r) => `INSERT INTO public.${table} (${cols.map((c) => `"${c}"`).join(", ")}) VALUES (${cols.map((c) => sqlEscape(r[c])).join(", ")});`,
  );
  return lines.join("\n") + "\n";
}

export type BackupPayload = {
  generatedAt: string;
  tables: Record<string, Row[]>;
  inserts: Record<string, string>;
  storageBuckets: { id: string; name: string; public: boolean }[];
  rowCounts: Record<string, number>;
  warnings: string[];
};

export const exportFullBackup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<BackupPayload> => {
    const { userId } = context;

    // Admin gate via service-role check
    const { data: roleRow, error: roleErr } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", userId)
      .eq("role", "admin")
      .maybeSingle();
    if (roleErr) throw new Error(`Role check failed: ${roleErr.message}`);
    if (!roleRow) throw new Error("Forbidden: admin role required");

    const tables: Record<string, Record<string, unknown>[]> = {};
    const inserts: Record<string, string> = {};
    const rowCounts: Record<string, number> = {};
    const warnings: string[] = [];

    for (const t of TABLES) {
      const { data, error } = await supabaseAdmin.from(t).select("*");
      if (error) {
        warnings.push(`Table ${t}: ${error.message}`);
        tables[t] = [];
        inserts[t] = `-- Error exporting ${t}: ${error.message}\n`;
        rowCounts[t] = 0;
        continue;
      }
      tables[t] = data ?? [];
      rowCounts[t] = data?.length ?? 0;
      inserts[t] = buildInsertSQL(t, data ?? []);
    }

    let storageBuckets: { id: string; name: string; public: boolean }[] = [];
    try {
      const { data: buckets } = await supabaseAdmin.storage.listBuckets();
      storageBuckets = (buckets ?? []).map((b) => ({ id: b.id, name: b.name, public: b.public }));
    } catch (e) {
      warnings.push(`Storage buckets: ${(e as Error).message}`);
    }

    return {
      generatedAt: new Date().toISOString(),
      tables,
      inserts,
      storageBuckets,
      rowCounts,
      warnings,
    };
  });

export const checkAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ isAdmin: boolean }> => {
    const { userId } = context;
    const { data } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", userId)
      .eq("role", "admin")
      .maybeSingle();
    return { isAdmin: !!data };
  });
