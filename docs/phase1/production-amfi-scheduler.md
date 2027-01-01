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

The workflow is intentionally not merged/activated until the repository owner configures the GitHub Actions repository secret `EXPENSA_AMFI_CRON_SECRET` with the exact same value as the Production Supabase `CRON_SECRET`. Configure it directly in GitHub Settings → Secrets and variables → Actions. Never paste the value into ChatGPT, commit it, or print it in workflow logs. Once configured, verify it with a manual workflow dispatch and confirm that `public.amfi_sync_status.last_success_at`, `latest_nav_date`, and `schemes_processed` update.

## Verification still required

1. Confirm the Production Supabase `CRON_SECRET` exists without revealing its value.
2. Configure the matching GitHub Actions secret.
3. Merge the workflow only after the secret is configured and the branch CI passes.
4. Confirm the manual caller succeeds and the AMFI status row updates.
5. Monitor scheduled runs and failures; do not mark the scheduler complete from the workflow file alone.

## Scope

This workflow only invokes the existing AMFI sync endpoint. It does not deploy Edge Functions, alter secrets, enable database extensions, change the database schema, or publish an app release. It does not configure a caller for `telegram-budget-alerts`; that function's owner and schedule remain to be identified separately.
