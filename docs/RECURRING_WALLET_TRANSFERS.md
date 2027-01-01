# Recurring wallet transfer scheduler

The recurring-transfer migration installs `pg_cron` and creates a trusted database job named `expensa-process-recurring-wallet-transfers`. It runs every five minutes and calls the service-role-only `process_due_recurring_wallet_transfers()` function. No service-role secret is stored in source control or Vault for this database-native schedule.

## Verify the scheduler

Run in the target Supabase SQL editor:

```sql
select jobid, jobname, schedule, active
from cron.job
where jobname = 'expensa-process-recurring-wallet-transfers';
```

Inspect execution history:

```sql
select jobid, status, return_message, start_time, end_time
from cron.job_run_details
where jobid = (
  select jobid from cron.job
  where jobname = 'expensa-process-recurring-wallet-transfers'
)
order by start_time desc
limit 20;
```

The scheduled function is only executable by the database scheduler/service role. Authenticated clients can execute an individual due occurrence only for a schedule they own; anonymous users cannot execute either RPC.

## Project refs

- Expensa-Test: `regakrllhpzmoqcpkild`
- Expensa Production: `mjtibponumrybuddbtph`

Production scheduling is enabled by applying the recurring-transfer migration chain after CI passes. Manual E2E must verify wallet balances, retries, pause/resume/cancel, timezone behavior, and cross-device history.
