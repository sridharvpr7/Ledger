-- Optional pg_cron schedule for scheduled reminder processing.
-- Enable pg_cron and pg_net extensions in Supabase Dashboard -> Database -> Extensions first,
-- then replace <YOUR_PROJECT_REF> and <YOUR_CRON_SECRET_OR_ANON_KEY> before running in SQL Editor.

/*
select
  cron.schedule(
    'expensa-process-reminders-every-5m',
    '*/5 * * * *',
    $$
    select
      net.http_post(
        url := 'https://<YOUR_PROJECT_REF>.supabase.co/functions/v1/process-reminders',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer <YOUR_SERVICE_ROLE_OR_CRON_KEY>'
        ),
        body := '{}'::jsonb
      ) as request_id;
    $$
  );
*/
