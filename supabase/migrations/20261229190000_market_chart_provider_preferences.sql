-- Persist per-user choices for embedded TradingView charts and licensed market API access.
-- Safe additive change: existing investment tracking preferences and user data are preserved.
alter table public.investment_tracking_settings
  add column if not exists tradingview_enabled boolean not null default true,
  add column if not exists market_api_enabled boolean not null default false;

comment on column public.investment_tracking_settings.tradingview_enabled is
  'Whether hosted TradingView NSE/BSE index charts are shown on the user dashboard.';
comment on column public.investment_tracking_settings.market_api_enabled is
  'User preference for an authorized market-data API. This does not bypass provider credentials or licensing approval.';
