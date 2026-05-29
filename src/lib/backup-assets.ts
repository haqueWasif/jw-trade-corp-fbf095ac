// Static schema SQL — mirrors current public schema for recovery purposes.
// Kept in sync manually with migrations.
export const SCHEMA_SQL = `-- JW Trade Corp — Database Schema
-- Generated for recovery. Run after creating a fresh Supabase project.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE public.app_role AS ENUM ('admin', 'user');

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY,
  email text,
  display_name text,
  active_account_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.user_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  timezone text NOT NULL DEFAULT 'America/New_York',
  preferred_session text NOT NULL DEFAULT 'NY AM',
  default_pairs text[] NOT NULL DEFAULT ARRAY['EURUSD','GBPUSD','XAUUSD','US30','NAS100'],
  risk_per_trade_pct numeric NOT NULL DEFAULT 0.5,
  personal_daily_stop_pct numeric NOT NULL DEFAULT 2,
  max_trades_per_day int NOT NULL DEFAULT 2,
  stop_after_losses int NOT NULL DEFAULT 2,
  min_rr numeric NOT NULL DEFAULT 2,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.trading_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  name text NOT NULL DEFAULT 'FundingPips $2,500 Standard',
  prop_firm text NOT NULL DEFAULT 'FundingPips',
  challenge_type text NOT NULL DEFAULT 'Standard 2-Step',
  account_size numeric NOT NULL DEFAULT 2500,
  starting_balance numeric NOT NULL DEFAULT 2500,
  current_balance numeric NOT NULL DEFAULT 2500,
  current_equity numeric NOT NULL DEFAULT 2500,
  phase text NOT NULL DEFAULT 'Phase 1',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.account_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  account_id uuid NOT NULL,
  share_token text NOT NULL,
  label text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.prop_firm_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  account_id uuid NOT NULL,
  daily_loss_pct numeric NOT NULL DEFAULT 5,
  max_loss_pct numeric NOT NULL DEFAULT 10,
  phase1_target_pct numeric NOT NULL DEFAULT 8,
  phase2_target_pct numeric NOT NULL DEFAULT 5,
  phase1_max_days int,
  phase2_max_days int,
  min_trading_days int NOT NULL DEFAULT 3,
  inactivity_days int NOT NULL DEFAULT 30,
  weekend_holding_allowed boolean DEFAULT true,
  news_trading_allowed boolean DEFAULT true,
  consistency_rule_pct numeric,
  profit_split_pct numeric,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.daily_checklists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  account_id uuid,
  date date NOT NULL DEFAULT CURRENT_DATE,
  session text NOT NULL DEFAULT 'NY AM',
  instrument text,
  htf_bias text,
  daily_bias text,
  strategy_model text,
  news_checked boolean DEFAULT false,
  red_news_avoided boolean DEFAULT false,
  liquidity_marked boolean DEFAULT false,
  asia_range_marked boolean DEFAULT false,
  london_manipulation_checked boolean DEFAULT false,
  po3_model_present boolean DEFAULT false,
  accumulation_identified boolean DEFAULT false,
  manipulation_identified boolean DEFAULT false,
  distribution_confirmed boolean DEFAULT false,
  entry_model_valid boolean DEFAULT false,
  risk_calculated boolean DEFAULT false,
  max_trades_not_exceeded boolean DEFAULT true,
  emotional_state text,
  sleep_quality text,
  confidence_level int,
  plan_notes text,
  trade_allowed boolean DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.daily_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  date date NOT NULL DEFAULT CURRENT_DATE,
  followed_plan boolean,
  ny_only boolean,
  respected_risk boolean,
  respected_max_trades boolean,
  followed_po3 boolean,
  discipline_score int,
  biggest_mistake text,
  best_decision text,
  lesson_tomorrow text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  account_id uuid,
  date date NOT NULL DEFAULT CURRENT_DATE,
  time time,
  session text,
  instrument text NOT NULL,
  direction text NOT NULL,
  setup_type text,
  po3_phase text,
  htf_bias text,
  entry_price numeric,
  stop_loss numeric,
  take_profit numeric,
  exit_price numeric,
  position_size numeric,
  risk_pct numeric,
  risk_amount numeric,
  reward_amount numeric,
  planned_rr numeric,
  pnl numeric DEFAULT 0,
  r_multiple numeric,
  outcome text,
  entry_reason text,
  screenshot_before text,
  screenshot_after text,
  emotion_before text,
  emotion_during text,
  emotion_after text,
  mistakes text,
  rule_broken boolean DEFAULT false,
  which_rule text,
  lesson text,
  grade text,
  followed_plan boolean DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.coach_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  title text NOT NULL DEFAULT 'New conversation',
  kind text NOT NULL DEFAULT 'chat',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.coach_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  conversation_id uuid NOT NULL,
  role text NOT NULL,
  content text NOT NULL,
  attachments jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
`;

export const RLS_SQL = `-- Row-Level Security policies
-- All user-data tables: owner-only access via auth.uid() = user_id.

GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles, public.user_settings,
  public.trading_accounts, public.account_shares, public.prop_firm_rules,
  public.daily_checklists, public.daily_reviews, public.trades,
  public.coach_conversations, public.coach_messages TO authenticated;
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY p_select_own ON public.profiles FOR SELECT TO authenticated USING (auth.uid() = id);
CREATE POLICY p_insert_own ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);
CREATE POLICY p_update_own ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id);

ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY us_all_own ON public.user_settings FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.trading_accounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY ta_all_own ON public.trading_accounts FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.account_shares ENABLE ROW LEVEL SECURITY;
CREATE POLICY shares_owner_all ON public.account_shares FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.prop_firm_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY pfr_all_own ON public.prop_firm_rules FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.daily_checklists ENABLE ROW LEVEL SECURITY;
CREATE POLICY dc_all_own ON public.daily_checklists FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.daily_reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY dr_all_own ON public.daily_reviews FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.trades ENABLE ROW LEVEL SECURITY;
CREATE POLICY tr_all_own ON public.trades FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.coach_conversations ENABLE ROW LEVEL SECURITY;
CREATE POLICY cc_all_own ON public.coach_conversations FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.coach_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY cm_all_own ON public.coach_messages FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY ur_select_own ON public.user_roles FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role);
$$;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO service_role;
`;

export const README_MD = `# JW Trade Corp — Trading Journal

A full-featured prop-firm trading journal built with TanStack Start, React,
Tailwind, and Lovable Cloud (Supabase). Includes trade logging, AI coach,
analytics, PO3 framework support, and prop-firm rule tracking.

## Stack
- TanStack Start v1 (React 19, Vite 7)
- Tailwind CSS v4
- Supabase (Postgres, Auth, Storage)
- Lovable AI Gateway

## Quick start
\`\`\`bash
bun install
cp .env.example .env   # fill in Supabase keys
bun dev
\`\`\`

See RECOVERY_GUIDE.txt for a full rebuild walkthrough.
`;

export const ENV_EXAMPLE = `# Copy to .env and fill in. NEVER commit real values.
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
VITE_SUPABASE_PROJECT_ID=YOUR_PROJECT_ID

# Server-only (set in deploy environment, not in client bundle)
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
LOVABLE_API_KEY=YOUR_LOVABLE_AI_GATEWAY_KEY
`;

export const RECOVERY_GUIDE = `JW TRADE CORP — RECOVERY GUIDE
================================

This ZIP contains everything required to rebuild the project from scratch
without GitHub, Drive, or any third-party backup service.

CONTENTS
--------
  /database/schemas.sql         CREATE TABLE statements
  /database/rls-policies.sql    Row-Level Security policies + grants
  /database/data-inserts.sql    INSERT statements for every row
  /database/data.json           All table data as JSON
  /database/storage-buckets.json Storage bucket metadata
  /docs/README.md               Project overview
  /docs/PROMPTS.md              AI / system prompts used
  /docs/DEPLOYMENT_GUIDE.txt    How to deploy
  /.env.example                 Placeholder environment variables
  /BACKUP_MANIFEST.json         List of every file + timestamp

STEP 1 — RECREATE THE SOURCE CODE
---------------------------------
The runtime cannot read its own bundled source files. To recover the
codebase:
  a) Open the original Lovable project (lovable.dev) and use "Download
     source code" / GitHub export, OR
  b) Re-clone from your version control (if connected), OR
  c) Re-create the project shell using the documented stack
     (TanStack Start v1 + React 19 + Tailwind v4 + Supabase) and paste
     the route/component files from your editor history.

STEP 2 — INSTALL DEPENDENCIES
-----------------------------
  bun install        # or: npm install / yarn install

STEP 3 — CREATE A NEW SUPABASE PROJECT
--------------------------------------
  1. Go to https://supabase.com and create a new project.
  2. Copy the Project URL, anon/publishable key, and service-role key.
  3. In the SQL Editor, run files in this order:
       a. database/schemas.sql
       b. database/rls-policies.sql
       c. database/data-inserts.sql   (or import data.json via your tool)

STEP 4 — CONFIGURE ENVIRONMENT
------------------------------
  cp .env.example .env
  # Fill in the values from Step 3.

STEP 5 — RESTORE STORAGE BUCKETS
--------------------------------
For each bucket listed in storage-buckets.json:
  - Create it in Supabase → Storage with the same name + public flag.
  - Re-upload files manually (file blobs are NOT included in this backup).

STEP 6 — RUN LOCALLY
--------------------
  bun dev
  # Open http://localhost:5173

STEP 7 — RE-GRANT ADMIN
-----------------------
The first row in user_roles will refer to the OLD user UUID. After
signing up your new admin account, run:
  INSERT INTO public.user_roles (user_id, role)
  VALUES ('<your-new-auth-user-id>', 'admin');

STEP 8 — DEPLOY
---------------
See DEPLOYMENT_GUIDE.txt.

NOTES
-----
- No real secrets are included in this backup.
- AI coach requires LOVABLE_API_KEY (or equivalent) set server-side.
- Trade screenshot files in the 'trade-screenshots' bucket are NOT
  included; re-upload from your local copies if you have them.
`;

export const DEPLOYMENT_GUIDE = `JW TRADE CORP — DEPLOYMENT GUIDE
==================================

LOCAL DEV
---------
  bun install
  bun dev

PRODUCTION BUILD
----------------
  bun run build
  bun run preview   # smoke test the build

DEPLOY TARGETS
--------------
This project targets a Cloudflare Worker via @cloudflare/vite-plugin.
Any platform that runs the produced wrangler-compatible build will work:

  - Lovable Hosting:  click "Publish" in Lovable.
  - Cloudflare:       wrangler deploy
  - Self-hosted Node: adapt src/server.ts to a Node adapter.

REQUIRED RUNTIME SECRETS
------------------------
  SUPABASE_URL
  SUPABASE_PUBLISHABLE_KEY
  SUPABASE_SERVICE_ROLE_KEY   (server-only; never expose to client)
  LOVABLE_API_KEY             (AI coach)

POST-DEPLOY CHECKLIST
---------------------
  [ ] Sign up with the admin email.
  [ ] Insert an admin row into public.user_roles for that user.
  [ ] Verify /dashboard loads.
  [ ] Verify /coach can call the AI gateway.
  [ ] Verify storage upload works (trade screenshots).
`;

export const PROMPTS_MD = `# AI Prompts & System Instructions

This file captures the AI coach configuration used by the app. The exact
runtime system prompt is assembled at request time inside
\`src/lib/coach.functions.ts\` from:

1. A static persona (elite ICT / Smart Money trading coach for prop-firm
   accounts; emphasises PO3 — Accumulation, Manipulation, Distribution).
2. A live trader-context block built from the user's:
   - active trading account + phase + balance
   - prop-firm rule set (daily/max loss, targets, etc.)
   - recent trades and their outcomes
   - recent daily checklists and reviews
3. The user's chat message + any attached screenshots.

## Models
- Primary chat: google/gemini-3-flash-preview (fast, 55s abort guard)
- Multimodal (when images attached): google/gemini-2.5-flash
- Deep analysis: google/gemini-2.5-pro (optional)

## Output conventions
- Markdown with optional LaTeX (\\(...\\) inline, \\[...\\] block).
- Concrete, numeric, prop-firm-aware advice. No generic platitudes.

## Pre-trade analysis prompt
Located in src/routes/_authenticated/pre-trade.tsx. Sends current setup,
HTF bias, PO3 phase, risk parameters, and any chart screenshot.

## Recovery note
If you are rebuilding the project, the exact wording of these prompts
lives in the source files above. Re-derive them from the codebase after
restoring source in Step 1 of RECOVERY_GUIDE.txt.
`;
