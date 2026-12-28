-- Restrict authenticated writes to tables whose RLS policy intentionally exposes read-only or limited operations.
revoke insert, update, delete on table
  public.amfi_sync_status,
  public.market_symbols,
  public.mutual_fund_nav_history,
  public.mutual_fund_schemes,
  public.telegram_alert_logs,
  public.telegram_undo_tokens
from anon, authenticated;

-- Profiles are user-managed but must not be directly deleted; auth-user deletion handles the cascade.
revoke delete on table public.profiles from anon, authenticated;

-- Delivery logs are append-only for the owning user.
revoke update, delete on table public.reminder_delivery_logs from anon, authenticated;

-- Telegram connections are read/deleted by the owner; link creation and updates are server-controlled.
revoke insert, update on table public.telegram_connections from anon, authenticated;
