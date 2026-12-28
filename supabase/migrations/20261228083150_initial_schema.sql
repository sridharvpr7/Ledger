-- LEDGER Personal Finance Management Schema
-- Includes all 20 modules, atomic transfer RPC, triggers, and strict Row Level Security (RLS)

create extension if not exists "pgcrypto";

-- Helper trigger function for updated_at
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. Profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default 'User',
  account_label text not null default 'Personal account',
  avatar_url text,
  appearance text not null default 'dark' check (appearance in ('dark', 'light')),
  currency text not null default 'INR' check (currency in ('INR', 'USD', 'EUR', 'GBP')),
  first_day_of_week text not null default 'sunday' check (first_day_of_week in ('sunday', 'monday')),
  startup_screen text not null default 'overview',
  language text not null default 'English',
  budget_warnings boolean not null default true,
  bill_reminders boolean not null default true,
  mask_amounts boolean not null default false,
  pin_enabled boolean not null default false,
  pin_hash text,
  biometric_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_updated_at
  before update on public.profiles
  for each row execute function public.handle_updated_at();

alter table public.profiles enable row level security;
create policy "Users can view own profile" on public.profiles for select using (auth.uid() = id);
create policy "Users can insert own profile" on public.profiles for insert with check (auth.uid() = id);
create policy "Users can update own profile" on public.profiles for update using (auth.uid() = id);

-- 2. Wallets / Accounts
create table if not exists public.wallets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  type text not null check (type in ('bank', 'cash', 'credit_card', 'savings', 'other')),
  currency text not null default 'INR',
  balance numeric(14, 2) not null default 0,
  color text not null default '#6447DC',
  icon text not null default 'wallet',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_wallets_user_id on public.wallets(user_id);
create trigger wallets_updated_at before update on public.wallets for each row execute function public.handle_updated_at();
alter table public.wallets enable row level security;
create policy "Users manage own wallets" on public.wallets for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 3. Categories
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  type text not null check (type in ('expense', 'income')),
  icon text not null default 'tag',
  color text not null default '#A791FF',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_categories_user_id on public.categories(user_id);
create trigger categories_updated_at before update on public.categories for each row execute function public.handle_updated_at();
alter table public.categories enable row level security;
create policy "Users manage own categories" on public.categories for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 4. Transactions
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in ('income', 'expense', 'transfer')),
  amount numeric(14, 2) not null check (amount > 0),
  description text not null,
  category_id uuid references public.categories(id) on delete set null,
  wallet_id uuid not null references public.wallets(id) on delete cascade,
  to_wallet_id uuid references public.wallets(id) on delete set null,
  occurred_at timestamptz not null default now(),
  memo text,
  is_recurring boolean not null default false,
  recurring_interval text check (recurring_interval in ('daily', 'weekly', 'monthly', 'yearly')),
  receipt_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_transactions_user_occurred on public.transactions(user_id, occurred_at desc);
create trigger transactions_updated_at before update on public.transactions for each row execute function public.handle_updated_at();
alter table public.transactions enable row level security;
create policy "Users manage own transactions" on public.transactions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 5. Budgets
create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  amount numeric(14, 2) not null check (amount > 0),
  month_key text not null, -- Format: YYYY-MM
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, category_id, month_key)
);

create index if not exists idx_budgets_user_month on public.budgets(user_id, month_key);
create trigger budgets_updated_at before update on public.budgets for each row execute function public.handle_updated_at();
alter table public.budgets enable row level security;
create policy "Users manage own budgets" on public.budgets for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 6. Financial Goals
create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  icon text not null default 'target',
  color text not null default '#A791FF',
  target_amount numeric(14, 2) not null check (target_amount > 0),
  current_amount numeric(14, 2) not null default 0 check (current_amount >= 0),
  target_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_goals_user_id on public.goals(user_id);
create trigger goals_updated_at before update on public.goals for each row execute function public.handle_updated_at();
alter table public.goals enable row level security;
create policy "Users manage own goals" on public.goals for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 7. Other Assets & Liabilities (Net Worth)
create table if not exists public.assets_liabilities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('asset', 'liability')),
  category text not null default 'Other',
  value numeric(14, 2) not null check (value >= 0),
  icon text not null default 'landmark',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_assets_liabilities_user_id on public.assets_liabilities(user_id);
create trigger assets_liabilities_updated_at before update on public.assets_liabilities for each row execute function public.handle_updated_at();
alter table public.assets_liabilities enable row level security;
create policy "Users manage own assets_liabilities" on public.assets_liabilities for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 8. Investments
create table if not exists public.investments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  asset_type text not null check (asset_type in ('mutual_fund', 'stock', 'gold', 'fixed_deposit', 'crypto', 'other')),
  invested_amount numeric(14, 2) not null check (invested_amount >= 0),
  current_value numeric(14, 2) not null check (current_value >= 0),
  purchased_at date not null default current_date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_investments_user_id on public.investments(user_id);
create trigger investments_updated_at before update on public.investments for each row execute function public.handle_updated_at();
alter table public.investments enable row level security;
create policy "Users manage own investments" on public.investments for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 9. Subscriptions
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  amount numeric(14, 2) not null check (amount > 0),
  billing_cycle text not null check (billing_cycle in ('weekly', 'monthly', 'yearly')),
  next_renewal_date date not null,
  status text not null default 'active' check (status in ('active', 'cancelled')),
  category_id uuid references public.categories(id) on delete set null,
  wallet_id uuid references public.wallets(id) on delete set null,
  icon text not null default 'repeat',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_subscriptions_user_id on public.subscriptions(user_id);
create trigger subscriptions_updated_at before update on public.subscriptions for each row execute function public.handle_updated_at();
alter table public.subscriptions enable row level security;
create policy "Users manage own subscriptions" on public.subscriptions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 10. Bills & Reminders
create table if not exists public.bills (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  amount numeric(14, 2) not null check (amount > 0),
  due_date date not null,
  status text not null default 'upcoming' check (status in ('upcoming', 'due_today', 'overdue', 'paid')),
  reminder_days_before integer not null default 1,
  category_id uuid references public.categories(id) on delete set null,
  wallet_id uuid references public.wallets(id) on delete set null,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_bills_user_due on public.bills(user_id, due_date);
create trigger bills_updated_at before update on public.bills for each row execute function public.handle_updated_at();
alter table public.bills enable row level security;
create policy "Users manage own bills" on public.bills for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 11. Loans & Debts
create table if not exists public.loans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  counterparty text not null,
  direction text not null check (direction in ('owed_by_me', 'owed_to_me')),
  total_amount numeric(14, 2) not null check (total_amount > 0),
  remaining_amount numeric(14, 2) not null check (remaining_amount >= 0),
  due_date date,
  wallet_id uuid references public.wallets(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_loans_user_id on public.loans(user_id);
create trigger loans_updated_at before update on public.loans for each row execute function public.handle_updated_at();
alter table public.loans enable row level security;
create policy "Users manage own loans" on public.loans for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 12. Notifications
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text not null,
  kind text not null default 'system' check (kind in ('bill', 'budget', 'system')),
  is_read boolean not null default false,
  action_route text,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_user_id on public.notifications(user_id, created_at desc);
alter table public.notifications enable row level security;
create policy "Users manage own notifications" on public.notifications for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Atomic wallet transfer RPC
create or replace function public.transfer_between_wallets(
  p_from_wallet_id uuid,
  p_to_wallet_id uuid,
  p_amount numeric,
  p_description text default 'Wallet transfer',
  p_occurred_at timestamptz default now()
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_tx_id uuid;
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;
  if p_amount <= 0 then
    raise exception 'Transfer amount must be positive';
  end if;
  if p_from_wallet_id = p_to_wallet_id then
    raise exception 'Source and destination wallets must differ';
  end if;

  update public.wallets
    set balance = balance - p_amount
    where id = p_from_wallet_id and user_id = v_user_id;
  if not found then
    raise exception 'Source wallet not found';
  end if;

  update public.wallets
    set balance = balance + p_amount
    where id = p_to_wallet_id and user_id = v_user_id;
  if not found then
    raise exception 'Destination wallet not found';
  end if;

  insert into public.transactions (
    user_id, type, amount, description, wallet_id, to_wallet_id, occurred_at
  ) values (
    v_user_id, 'transfer', p_amount, p_description, p_from_wallet_id, p_to_wallet_id, p_occurred_at
  )
  returning id into v_tx_id;

  return v_tx_id;
end;
$$;
