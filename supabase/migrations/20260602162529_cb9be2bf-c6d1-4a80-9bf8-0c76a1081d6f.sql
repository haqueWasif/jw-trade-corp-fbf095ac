ALTER TABLE public.trades
  ADD COLUMN IF NOT EXISTS commission numeric,
  ADD COLUMN IF NOT EXISTS swap numeric,
  ADD COLUMN IF NOT EXISTS mt5_ticket text,
  ADD COLUMN IF NOT EXISTS source text DEFAULT 'manual';

CREATE UNIQUE INDEX IF NOT EXISTS trades_account_mt5_ticket_uniq
  ON public.trades (account_id, mt5_ticket)
  WHERE mt5_ticket IS NOT NULL;