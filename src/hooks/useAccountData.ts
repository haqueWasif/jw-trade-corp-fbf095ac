import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Account, Rules, Settings, Trade } from "@/lib/trading";

export function useAccountData() {
  return useQuery({
    queryKey: ["account-data"],
    queryFn: async () => {
      const [{ data: accounts }, { data: settings }] = await Promise.all([
        supabase.from("trading_accounts").select("*").order("created_at").limit(1),
        supabase.from("user_settings").select("*").maybeSingle(),
      ]);
      const account = (accounts?.[0] ?? null) as Account | null;
      let rules: Rules | null = null;
      if (account) {
        const { data: r } = await supabase
          .from("prop_firm_rules").select("*").eq("account_id", account.id).maybeSingle();
        rules = r as Rules | null;
      }
      return { account, rules, settings: (settings ?? null) as Settings | null };
    },
  });
}

export function useTrades(accountId?: string) {
  return useQuery({
    queryKey: ["trades", accountId],
    queryFn: async () => {
      let q = supabase.from("trades").select("*").order("date", { ascending: false }).order("time", { ascending: false });
      if (accountId) q = q.eq("account_id", accountId);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as Trade[];
    },
    enabled: !!accountId,
  });
}
