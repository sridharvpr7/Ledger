-- 0005_investment_tracking.sql
-- Multi-user investment tracking settings, AMFI mutual fund catalog, and user-isolated transactions/watchlists

create table if not exists public.investment_tracking_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  mutual_funds_enabled boolean not null default true,
  nse_enabled boolean not null default false,
  bse_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.investment_tracking_settings enable row level security;

create policy "Users manage own investment tracking settings"
  on public.investment_tracking_settings
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Publicly readable AMFI Mutual Fund Scheme Catalog
create table if not exists public.mutual_fund_schemes (
  scheme_code text primary key,
  scheme_name text not null,
  amc text not null default 'Unknown AMC',
  category text not null default 'Other',
  isin_growth text,
  isin_reinvestment text,
  latest_nav numeric(14, 4),
  latest_nav_date date,
  updated_at timestamptz not null default now()
);

alter table public.mutual_fund_schemes enable row level security;

create policy "Authenticated users can read mutual fund schemes"
  on public.mutual_fund_schemes
  for select
  to authenticated
  using (true);

create table if not exists public.mutual_fund_nav_history (
  id uuid primary key default gen_random_uuid(),
  scheme_code text not null references public.mutual_fund_schemes(scheme_code) on delete cascade,
  nav numeric(14, 4) not null check (nav > 0),
  nav_date date not null,
  created_at timestamptz not null default now(),
  unique (scheme_code, nav_date)
);

alter table public.mutual_fund_nav_history enable row level security;

create policy "Authenticated users can read mutual fund NAV history"
  on public.mutual_fund_nav_history
  for select
  to authenticated
  using (true);

-- User-isolated Mutual Fund Transactions
create table if not exists public.user_mutual_fund_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scheme_code text not null,
  scheme_name text not null,
  tx_kind text not null check (tx_kind in ('purchase', 'sip', 'additional_purchase', 'redemption')),
  units numeric(16, 4) not null check (units > 0),
  nav numeric(14, 4) not null check (nav >= 0),
  fees numeric(14, 2) not null default 0,
  total_amount numeric(14, 2) not null,
  tx_date date not null,
  notes text,
  created_at timestamptz not null default now()
);

alter table public.user_mutual_fund_transactions enable row level security;

create policy "Users manage own mutual fund transactions"
  on public.user_mutual_fund_transactions
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Publicly readable Market Symbols (populated only by authorized backend)
create table if not exists public.market_symbols (
  id uuid primary key default gen_random_uuid(),
  symbol text not null,
  name text not null,
  exchange text not null check (exchange in ('NSE', 'BSE')),
  isin text,
  updated_at timestamptz not null default now(),
  unique (symbol, exchange)
);

alter table public.market_symbols enable row level security;

create policy "Authenticated users can read market symbols"
  on public.market_symbols
  for select
  to authenticated
  using (true);

-- User-isolated Stock Transactions
create table if not exists public.user_stock_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  symbol text not null,
  company_name text not null,
  exchange text not null check (exchange in ('NSE', 'BSE')),
  tx_kind text not null check (tx_kind in ('buy', 'sell')),
  quantity numeric(16, 4) not null check (quantity > 0),
  price numeric(14, 2) not null check (price >= 0),
  fees numeric(14, 2) not null default 0,
  total_amount numeric(14, 2) not null,
  tx_date date not null,
  notes text,
  created_at timestamptz not null default now()
);

alter table public.user_stock_transactions enable row level security;

create policy "Users manage own stock transactions"
  on public.user_stock_transactions
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- User-isolated Stock Watchlists
create table if not exists public.user_stock_watchlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  symbol text not null,
  company_name text not null,
  exchange text not null check (exchange in ('NSE', 'BSE')),
  created_at timestamptz not null default now(),
  unique (user_id, symbol, exchange)
);

alter table public.user_stock_watchlists enable row level security;

create policy "Users manage own stock watchlists"
  on public.user_stock_watchlists
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
