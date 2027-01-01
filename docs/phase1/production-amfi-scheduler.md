# Production AMFI NAV scheduler

## Caller contract

Production `amfi-nav-sync` is active with gateway JWT verification disabled. Its handler requires the exact `Authorization: Bearer <CRON_SECRET>` value and fails closed when the secret is absent or mismatched. It does not accept the Supabase service-role key as a substitute.

The owner confirmed on 2027-01-01 that the same dedicated high-entropy value was saved directly in:
- Production Supabase Edge Function secret `CRON_SECRET`.
- GitHub Actions repository secret `EXPENSA_AMFI_CRON_SECRET`.

Secret values are intentionally not recorded in source, logs, or this document.

## Active external scheduler

The workflow `.github/workflows/production-amfi-nav-sync.yml` is merged into `main` (PR #89) and enabled:
- Schedule: weekdays at 18:00 UTC (23:30 India Standard Time).
- Manual trigger: GitHub Actions `workflow_dispatch`.
- Concurrency: one invocation at a time.
- Retries: up to two retries for transient curl failures.
- Response acceptance: the JSON response must contain `ok: true`.

## Verified invocation — 2027-01-01

A manual dispatch on `main` completed successfully:
- Workflow run: [#53090211774](https://github.com/sridharvpr7/Ledger/actions/runs/53090211774).
- Job: `Invoke authenticated Production AMFI sync`.
- Result: success in 53 seconds.

Production database postflight after the run:
- `amfi_sync_status.last_success_at`: `2027-01-01 04:45:38.51+00`.
- `latest_nav_date`: `2026-12-31`.
- `schemes_processed`: `14335`.
- `last_error`: `NULL`.
- `mutual_fund_schemes` rows: `14335`.
- `mutual_fund_nav_history` rows: `14419`.
- Latest persisted NAV date: `2026-12-31`.

This confirms the authenticated caller and the Production upsert/persistence path. Continue monitoring scheduled runs; one successful manual dispatch does not prove every future scheduled invocation will succeed.

## Related Telegram schedulers

Production separately has active `pg_cron` jobs:
- `process-reminders`: every minute.
- `telegram-budget-alerts`: every five minutes.

Both invoke their Edge Functions using the Vault-held `expensa_service_role_key` as the service-role JWT. This is separate from the dedicated AMFI `CRON_SECRET` contract. No secret values are included here.

## Scope

The AMFI workflow only invokes the existing sync endpoint. It does not deploy Edge Functions, alter secrets, change the database schema, or publish an app release. The sync is an idempotent/upsert refresh of scheme and NAV data.
