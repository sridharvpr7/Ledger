-- EXPENSA Migration 0004: Telegram AI Expense Assistant & Cross-Platform Receipt Scanner
-- Safe, idempotent, and additive. Preserves all existing tables, RLS policies, and data.

-- 1. Telegram Account Connections (1:1 user_id and immutable telegram_user_id)
create table if not exists public.telegram_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  telegram_user_id bigint not null unique,
  telegram_username text,
  telegram_first_name text,
  is_active boolean not null default true,
  connected_at timestamptz not null default now(),
  last_interaction_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_telegram_connections_tg_user
  on public.telegram_connections(telegram_user_id);

drop trigger if exists telegram_connections_updated_at on public.telegram_connections;
create trigger telegram_connections_updated_at
  before update on public.telegram_connections
  for each row execute function public.handle_updated_at();

alter table public.telegram_connections enable row level security;

drop policy if exists "Users view own telegram_connections" on public.telegram_connections;
create policy "Users view own telegram_connections"
  on public.telegram_connections
  for select
  using (auth.uid() = user_id);

drop policy if exists "Users delete own telegram_connections" on public.telegram_connections;
create policy "Users delete own telegram_connections"
  on public.telegram_connections
  for delete
  using (auth.uid() = user_id);

-- 2. Short-lived Single-Use Linking Tokens (SHA-256 hashed)
create table if not exists public.telegram_link_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_telegram_link_tokens_user
  on public.telegram_link_tokens(user_id, expires_at desc);

alter table public.telegram_link_tokens enable row level security;

drop policy if exists "Users manage own telegram_link_tokens" on public.telegram_link_tokens;
create policy "Users manage own telegram_link_tokens"
  on public.telegram_link_tokens
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 3. Shared Cross-Platform Receipt Scans & Pending Confirmations (Web, Android, Telegram)
create table if not exists public.telegram_pending_receipts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  telegram_user_id bigint,
  source text not null default 'telegram' check (source in ('telegram', 'web', 'android')),
  extracted_data jsonb not null,
  uncertain_fields text[] not null default '{}',
  image_reference text,
  status text not null default 'pending' check (
    status in ('pending', 'editing', 'confirmed', 'cancelled', 'expired', 'failed')
  ),
  editing_field text,
  idempotency_key text not null unique,
  transaction_id uuid references public.transactions(id) on delete set null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_telegram_pending_receipts_user
  on public.telegram_pending_receipts(user_id, created_at desc);

drop trigger if exists telegram_pending_receipts_updated_at on public.telegram_pending_receipts;
create trigger telegram_pending_receipts_updated_at
  before update on public.telegram_pending_receipts
  for each row execute function public.handle_updated_at();

alter table public.telegram_pending_receipts enable row level security;

drop policy if exists "Users manage own telegram_pending_receipts" on public.telegram_pending_receipts;
create policy "Users manage own telegram_pending_receipts"
  on public.telegram_pending_receipts
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 4. Telegram Notification & Feature Preferences
create table if not exists public.telegram_notification_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  receipt_enabled boolean not null default true,
  daily_report_enabled boolean not null default true,
  monthly_report_enabled boolean not null default true,
  budget_alerts_enabled boolean not null default true,
  transaction_editing_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists telegram_notification_preferences_updated_at on public.telegram_notification_preferences;
create trigger telegram_notification_preferences_updated_at
  before update on public.telegram_notification_preferences
  for each row execute function public.handle_updated_at();

alter table public.telegram_notification_preferences enable row level security;

drop policy if exists "Users manage own telegram_notification_preferences" on public.telegram_notification_preferences;
create policy "Users manage own telegram_notification_preferences"
  on public.telegram_notification_preferences
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 5. Budget Alert Logs (Deduplication per user, budget, threshold, period)
create table if not exists public.telegram_alert_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  budget_id uuid not null references public.budgets(id) on delete cascade,
  threshold integer not null check (threshold in (50, 75, 90, 100, 101)),
  budget_period text not null,
  sent_at timestamptz not null default now(),
  unique(user_id, budget_id, threshold, budget_period)
);

alter table public.telegram_alert_logs enable row level security;

drop policy if exists "Users view own telegram_alert_logs" on public.telegram_alert_logs;
create policy "Users view own telegram_alert_logs"
  on public.telegram_alert_logs
  for select
  using (auth.uid() = user_id);

-- 6. Webhook Replay Protection & Pending Command Flows (Service-Role Managed)
create table if not exists public.telegram_processed_updates (
  update_id bigint primary key,
  telegram_user_id bigint,
  processed_at timestamptz not null default now()
);

alter table public.telegram_processed_updates enable row level security;

create table if not exists public.telegram_pending_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  telegram_user_id bigint not null,
  action_type text not null check (action_type in ('add', 'edit', 'delete', 'disconnect')),
  payload jsonb not null default '{}'::jsonb,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.telegram_pending_actions enable row level security;

drop policy if exists "Users manage own telegram_pending_actions" on public.telegram_pending_actions;
create policy "Users manage own telegram_pending_actions"
  on public.telegram_pending_actions
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 7. Add Telegram & Receipt tables to Supabase Realtime safely
do $$
declare
  t text;
  tables text[] := array[
    'telegram_connections',
    'telegram_pending_receipts',
    'telegram_notification_preferences'
  ];
begin
  foreach t in array tables loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
