# Phase 1 Edge Function and scheduler reconciliation — 2026-12-31

## Scope and safety

Read-only inventory and source inspection of Expensa-Test and Expensa Production on 2026-12-31. No Edge Function was deployed or changed, no secrets were read or changed, and no database or Storage writes were performed.

## Deployed Edge Function inventory

### Expensa-Test

| Function | Active version | Gateway JWT |
|---|---:|---|
| `delete-account` | 8 | Required |
| `telegram-receipt-confirm` | 2 | Required |

### Expensa Production

| Function | Active version | Gateway JWT |
|---|---:|---|
| `telegram-webhook` | 10 | Disabled; handler verifies Telegram secret header |
| `delete-account` | 3 | Required |
| `telegram-receipt-confirm` | 4 | Required |
| `amfi-nav` | 6 | Required |
| `telegram-budget-alerts` | 4 | Required |
| `telegram-report` | 3 | Required |
| `telegram-receipt-analyze` | 5 | Required |
| `amfi-nav-sync` | 9 | Disabled; handler requires dedicated CRON_SECRET bearer |
| `telegram-disconnect` | 4 | Required |
| `telegram-link` | 4 | Required |

Production has ten active functions while Test has two. In particular, the repository contains Telegram link/disconnect/webhook flows, but Test currently has no deployed `telegram-link`, `telegram-disconnect`, or `telegram-webhook`. Do not infer deployment from source presence.

## Source-level authorization review

- Production `telegram-webhook` v10 rejects non-POST requests and validates the Telegram secret header before parsing or processing updates. Validation fails closed unless both the configured `TELEGRAM_WEBHOOK_SECRET` and incoming header exist and match. No secret values were inspected.
- Production `amfi-nav-sync` v9 fails closed if `CRON_SECRET` is absent and requires the exact `Authorization: Bearer <CRON_SECRET>` value. It does not accept the service-role key as a fallback cron credential. No secret values were inspected.
- Production `telegram-budget-alerts` v4 requires gateway JWT verification and independently parses the JWT role, accepting only `service_role`. An ordinary authenticated user cannot trigger the all-users alert fan-out through this handler.
- Both `telegram-webhook` and `amfi-nav-sync` have gateway JWT verification disabled in Production, consistent with their custom authentication contracts.
- Production and Test `delete-account` implementations use gateway-verified authenticated JWT subjects, confirm the Auth user exists, preflight Storage listing, delete the Auth user before media cleanup, re-list to catch in-flight uploads, and report pending cleanup. Test is on v8 and Production v3; runtime E2E remains a separate gate.

## Scheduler evidence and limitation

A fresh Production read-only check on 2026-12-31 confirmed:
- `pg_cron` and `pg_net` are not installed.
- `cron.job` and `net.http_request_queue` do not exist.
- `public.amfi_sync_status` has zero rows.
- The last-24-hour Production Edge log query returned no matching AMFI/Telegram budget scheduler invocation records.
- Repository search found no configured scheduled GitHub Actions workflow for these jobs.

Therefore, no in-database scheduler is configured and no external scheduler/caller has been identified or verified. Empty logs do not prove an external provider does not exist; its dashboard/configuration and invocation history must be inspected. The expected AMFI cadence is weekdays at 18:00 UTC (23:30 IST), but this is a documented target, not a verified active schedule.

**Important credential mismatch:** the historical `0006_amfi_nav_cron.sql` commented template still uses the placeholder `YOUR_SERVICE_ROLE_OR_CRON_KEY`. That is incompatible with the current Production `amfi-nav-sync` implementation, which requires the dedicated `CRON_SECRET` and explicitly rejects the service-role key as a substitute. Do not execute that historical template unchanged. `docs/INVESTMENT_TRACKING.md` has been corrected to explain this and to remove the unsafe generic Production `db push` instructions.

## Remaining gates

1. Identify the external scheduler/provider (or explicitly approve a reviewed in-database scheduler), verify its secret is configured without exposing the value, and prove a successful AMFI sync record.
2. Identify the caller for `telegram-budget-alerts` and verify its service-role invocation path, schedule, and retry behavior.
3. Run authenticated two-user Storage isolation and signed-URL expiry/refresh E2E with a verified disposable Test identity and actual uploaded-object proof.
4. Recover the exact original SQL for Test migration `20261229082733`; this document is not a substitute and must not be used to reconstruct or replay it.
5. Complete isolated Production backup restore and the reviewed Production schema/function rollout plan.

## Explicit non-actions

- No Production migrations, SQL writes, Auth changes, Storage changes, secret changes, function deployments, or scheduled-job changes.
- No Test Auth/Storage destructive tests.
- No PR merges, deployments, or releases.
