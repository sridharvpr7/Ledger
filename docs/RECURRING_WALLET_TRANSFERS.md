# Recurring wallet transfer scheduler

The recurring-transfer UI and atomic RPC are safe to use, but background execution requires a trusted scheduler. The Edge Function `process-recurring-transfers` is deployed to Expensa-Test with JWT verification enabled and rejects every non-service-role JWT.

## Configure scheduled execution

1. In the target Supabase project, enable the `pg_cron`, `pg_net`, and `supabase_vault` extensions from Database → Extensions.
2. Store the project's service-role key in Vault. Do not commit it or paste it into GitHub:
   ```sql
   select vault.create_secret('PASTE_SERVICE_ROLE_KEY_HERE', 'expensa_service_role_key');
   ```
3. Schedule the Edge Function every five minutes. Replace `PROJECT_REF` with the project ref:
   ```sql
   select cron.schedule(
     'expensa-process-recurring-transfers-every-5m',
     '*/5 * * * *',
     $$
     select net.http_post(
       url := 'https://PROJECT_REF.supabase.co/functions/v1/process-recurring-transfers',
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'Authorization', 'Bearer ' || (
           select decrypted_secret
           from vault.decrypted_secrets
           where name = 'expensa_service_role_key'
           limit 1
         )
       ),
       body := '{}'::jsonb
     );
     $$
   );
   ```
4. Confirm the schedule exists:
   ```sql
   select jobid, jobname, schedule, active
   from cron.job
   where jobname = 'expensa-process-recurring-transfers-every-5m';
   ```
5. Inspect execution results:
   ```sql
   select jobid, status, return_message, start_time, end_time
   from cron.job_run_details
   order by start_time desc
   limit 20;
   ```

## Project refs

- Expensa-Test: `regakrllhpzmoqcpkild`
- Expensa Production: `mjtibponumrybuddbtph`

Do not schedule Production until its recurring-transfer migration and Edge Function have both been deployed and verified. Manual E2E must also verify wallet balances, retry behavior, pause/resume/cancel, and cross-device history.
