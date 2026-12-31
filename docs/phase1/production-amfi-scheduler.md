# Production AMFI NAV scheduler

## Caller contract

Production `amfi-nav-sync` is active with gateway JWT verification disabled. Its handler requires the exact `Authorization: Bearer <CRON_SECRET>` value and fails closed when the secret is absent or mismatched. It does not accept the Supabase service-role key as a substitute.

## Proposed external scheduler

The companion workflow `.github/workflows/production-amfi-nav-sync.yml` invokes the Production function:
- Schedule: weekdays at 18:00 UTC (23:30 India Standard Time).
- Manual trigger: GitHub Actions `workflow_dispatch`.
- Concurrency: one invocation at a time.
- Retries: up to two retries for transient curl failures.
- Response acceptance: the JSON response must contain `ok: true`.

This workflow becomes active only after it is merged into the repository's default branch. It cannot successfully call the function until the owner configures the GitHub Actions repository secret `EXPENSA_AMFI_CRON_SECRET` with the exact same value as the Supabase Production `CRON_SECRET`. Configure the value directly in GitHub Settings → Secrets and variables → Actions. Never paste it into ChatGPT, commit it, or print it in workflow logs.

## Verification still required

1. Confirm the Production Supabase `CRON_SECRET` exists without revealing its value.
2. Configure the matching GitHub Actions secret.
3. Merge the workflow only after review and confirm the scheduled/manual caller runs.
4. Confirm `public.amfi_sync_status.last_success_at`, `latest_nav_date`, and `schemes_processed` update after a successful run.
5. Monitor failure responses and retries; do not mark the scheduler complete from the workflow file alone.

## Scope

This workflow only invokes the existing AMFI sync endpoint. It does not deploy Edge Functions, alter secrets, enable database extensions, change the database schema, or publish an app release. It does not configure a caller for `telegram-budget-alerts`; that function's owner and schedule remain to be identified separately.
