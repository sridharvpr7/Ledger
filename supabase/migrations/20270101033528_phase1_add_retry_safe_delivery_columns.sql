-- Add retry/claim state required by the retry-safe delivery RPCs.
-- Existing delivery history is preserved: legacy Telegram alert rows remain 'sent'.
alter table public.reminder_delivery_logs
  add column if not exists attempt_count integer not null default 0,
  add column if not exists claim_token uuid,
  add column if not exists claimed_at timestamptz,
  add column if not exists next_attempt_at timestamptz,
  add column if not exists finalized_at timestamptz;

alter table public.telegram_alert_logs
  add column if not exists status text not null default 'sent',
  add column if not exists attempt_count integer not null default 0,
  add column if not exists claim_token uuid,
  add column if not exists claimed_at timestamptz,
  add column if not exists next_attempt_at timestamptz,
  add column if not exists error_message text,
  add column if not exists finalized_at timestamptz;

alter table public.reminder_delivery_logs
  drop constraint if exists reminder_delivery_logs_status_check;
alter table public.reminder_delivery_logs
  add constraint reminder_delivery_logs_status_check
  check (status in ('processing','sent','failed','skipped'));
alter table public.reminder_delivery_logs
  drop constraint if exists reminder_delivery_logs_attempt_count_check;
alter table public.reminder_delivery_logs
  add constraint reminder_delivery_logs_attempt_count_check
  check (attempt_count >= 0);

alter table public.telegram_alert_logs
  drop constraint if exists telegram_alert_logs_status_check;
alter table public.telegram_alert_logs
  add constraint telegram_alert_logs_status_check
  check (status in ('processing','sent','failed','skipped'));
alter table public.telegram_alert_logs
  drop constraint if exists telegram_alert_logs_attempt_count_check;
alter table public.telegram_alert_logs
  add constraint telegram_alert_logs_attempt_count_check
  check (attempt_count >= 0);

create index if not exists idx_reminder_delivery_retry_due
  on public.reminder_delivery_logs (next_attempt_at, claimed_at)
  where status in ('processing','failed');
create index if not exists idx_telegram_alert_retry_due
  on public.telegram_alert_logs (next_attempt_at, claimed_at)
  where status in ('processing','failed');
