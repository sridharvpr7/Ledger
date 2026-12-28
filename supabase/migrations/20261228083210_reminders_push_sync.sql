-- EXPENSA Migration 0002: Reminders, Push Subscriptions, Delivery Logs, Profile Preferences & Realtime
-- Safe and repeatable (idempotent). Does not drop or overwrite existing production data.

-- 1. Extend profiles with reminder, timezone, and push preferences
alter table public.profiles
  add column if not exists timezone text not null default 'Asia/Kolkata',
  add column if not exists reminders_enabled boolean not null default true,
  add column if not exists reminder_sound text not null default 'default',
  add column if not exists push_notifications_enabled boolean not null default false;

-- 2. User Reminders
create table if not exists public.user_reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text,
  category text not null check (
    category in (
      'electricity_bill',
      'water_bill',
      'credit_card_payment',
      'emi',
      'subscription_renewal',
      'budget_alert',
      'savings_goal',
      'custom'
    )
  ),
  amount numeric(14, 2) check (amount is null or amount >= 0),
  due_date date not null,
  reminder_time text not null default '09:00',
  timezone text not null default 'Asia/Kolkata',
  repeat_frequency text not null default 'none' check (
    repeat_frequency in ('none', 'daily', 'weekly', 'monthly', 'yearly')
  ),
  notify_push boolean not null default true,
  notify_in_app boolean not null default true,
  is_active boolean not null default true,
  status text not null default 'pending' check (
    status in ('pending', 'completed', 'snoozed', 'dismissed', 'overdue')
  ),
  snoozed_until timestamptz,
  last_notified_at timestamptz,
  next_trigger_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_reminders_user_due
  on public.user_reminders(user_id, due_date);
create index if not exists idx_user_reminders_next_trigger
  on public.user_reminders(is_active, next_trigger_at)
  where is_active = true;

drop trigger if exists user_reminders_updated_at on public.user_reminders;
create trigger user_reminders_updated_at
  before update on public.user_reminders
  for each row execute function public.handle_updated_at();

alter table public.user_reminders enable row level security;

drop policy if exists "Users manage own user_reminders" on public.user_reminders;
create policy "Users manage own user_reminders"
  on public.user_reminders
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 3. Push Subscriptions (Multi-device Web Push endpoints)
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  device_label text not null default 'Web Browser',
  user_agent text,
  is_active boolean not null default true,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, endpoint)
);

create index if not exists idx_push_subscriptions_user_active
  on public.push_subscriptions(user_id, is_active);

drop trigger if exists push_subscriptions_updated_at on public.push_subscriptions;
create trigger push_subscriptions_updated_at
  before update on public.push_subscriptions
  for each row execute function public.handle_updated_at();

alter table public.push_subscriptions enable row level security;

drop policy if exists "Users manage own push_subscriptions" on public.push_subscriptions;
create policy "Users manage own push_subscriptions"
  on public.push_subscriptions
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 4. Reminder Delivery Logs (Deduplication + Audit History)
create table if not exists public.reminder_delivery_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  reminder_id uuid not null references public.user_reminders(id) on delete cascade,
  scheduled_for timestamptz not null,
  channel text not null check (channel in ('push', 'in_app')),
  status text not null check (status in ('sent', 'failed', 'skipped')),
  error_message text,
  delivered_at timestamptz not null default now(),
  unique(reminder_id, scheduled_for, channel)
);

create index if not exists idx_reminder_delivery_logs_user_id
  on public.reminder_delivery_logs(user_id, delivered_at desc);

alter table public.reminder_delivery_logs enable row level security;

drop policy if exists "Users view own reminder_delivery_logs" on public.reminder_delivery_logs;
create policy "Users view own reminder_delivery_logs"
  on public.reminder_delivery_logs
  for select
  using (auth.uid() = user_id);

drop policy if exists "Users insert own reminder_delivery_logs" on public.reminder_delivery_logs;
create policy "Users insert own reminder_delivery_logs"
  on public.reminder_delivery_logs
  for insert
  with check (auth.uid() = user_id);

-- 5. Enable Supabase Realtime safely for multi-device synchronization
do $$
declare
  t text;
  tables text[] := array[
    'profiles',
    'wallets',
    'categories',
    'transactions',
    'budgets',
    'goals',
    'assets_liabilities',
    'investments',
    'subscriptions',
    'bills',
    'loans',
    'notifications',
    'user_reminders',
    'push_subscriptions'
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
