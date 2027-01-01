-- Per-device delivery audit for non-reminder in-app notifications sent through Web Push.
create table if not exists public.notification_delivery_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  notification_id uuid not null,
  subscription_id uuid not null,
  status text not null check (status in ('sent','failed','skipped')),
  error_message text,
  attempt_count integer not null default 1 check (attempt_count > 0),
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notification_delivery_logs_notification_subscription_unique
    unique (notification_id, subscription_id)
);

create index if not exists idx_notification_delivery_logs_user_created
  on public.notification_delivery_logs(user_id, created_at desc);
create index if not exists idx_notification_delivery_logs_notification
  on public.notification_delivery_logs(notification_id, status);

drop trigger if exists notification_delivery_logs_updated_at on public.notification_delivery_logs;
create trigger notification_delivery_logs_updated_at
  before update on public.notification_delivery_logs
  for each row execute function public.handle_updated_at();

alter table public.notification_delivery_logs enable row level security;
drop policy if exists "Users view own notification delivery logs" on public.notification_delivery_logs;
create policy "Users view own notification delivery logs"
  on public.notification_delivery_logs for select
  using ((select auth.uid()) = user_id);

revoke all on public.notification_delivery_logs from anon, authenticated;
grant select on public.notification_delivery_logs to authenticated;
