-- 0006_amfi_nav_cron.sql
-- Tracks scheduled AMFI NAV sync status and provides a pg_cron schedule template.

create table if not exists public.amfi_sync_status (
  id text primary key default 'default',
  last_success_at timestamptz,
  latest_nav_date date,
  schemes_processed integer not null default 0,
  last_error text,
  updated_at timestamptz not null default now()
);

alter table public.amfi_sync_status enable row level security;

create policy "Authenticated users can read AMFI sync status"
  on public.amfi_sync_status
  for select
  to authenticated
  using (true);

-- Optional pg_cron schedule for daily automatic AMFI NAV refresh (Mon-Fri 18:00 UTC / 23:30 IST).
-- Enable pg_cron and pg_net extensions in Supabase Dashboard before uncommenting.
--
-- select
--   cron.schedule(
--     'expensa-amfi-nav-sync-daily',
--     '0 18 * * 1-5',
--     $$
--     select
--       net.http_post(
--         url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/amfi-nav-sync',
--         headers := jsonb_build_object(
--           'Content-Type', 'application/json',
--           'Authorization', 'Bearer YOUR_SERVICE_ROLE_OR_CRON_KEY'
--         ),
--         body := '{}'::jsonb
--       ) as request_id;
--     $$
--   );
