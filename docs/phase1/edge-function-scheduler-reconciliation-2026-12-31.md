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
| `amfi-nav-sync` | 9 | Disabled; handler requires dedicated cron bearer secret |
| `telegram-disconnect` | 4 | Required |
| `telegram-link` | 4 | Required |

The environments are materially different: Production has ten active functions while Test has two. In particular, the repository contains Telegram link/disconnect/webhook flows, but Test currently has no deployed `telegram-link`, `telegram-disconnect`, or `telegram-webhook`. Do not infer deployment from source presence.

## Source-level authorization review

- Production `telegram-webhook` v10 rejects non-POST requests and calls the shared webhook-secret validator before parsing or processing updates. The validator fails closed unless both the configured `TELEGRAM_WEBHOOK_SECRET` and the incoming Telegram secret header exist and match. No secret values were inspected.
- Production `amfi-nav-sync` v9 fails closed if `CRON_SECRET` is absent and requires the exact `Authorization: Bearer <CRON_SECRET>` value. It does not accept the service-role key as a fallback cron credential. No secret values were inspected.
- Both functions have gateway JWT verification disabled in Production and in the tracked `supabase/config.toml`, which is consistent with their respective custom authentication contracts.
- Production and Test `delete-account` implementations use gateway-verified authenticated JWT subjects, confirm the Auth user exists, preflight Storage listing, delete the Auth user before media cleanup, re-list to catch in-flight uploads, and report pending cleanup. Test is on v8 and Production v3; runtime E2E remains a separate gate.
- The Test security advisor flags seven authenticated-callable public SECURITY DEFINER RPC entry points. Read-only source review found caller/owner checks in the financial/goal/challenge operations; the financial-payment wrapper delegates to a private implementation that checks `auth.uid()`. Anonymous EXECUTE is false for the seven public entry points. The private financial-payment implementation is not executable by anon or authenticated. The advisor warnings are therefore not evidence of anonymous exposure, but authenticated runtime authorization and cross-account tests remain required.

## Scheduler evidence and limitation

- Neither database reports `pg_cron` or `pg_net` installed.
- Neither database exposes `cron.job` or `net.http_request_queue`.
- The `amfi_sync_status` query returned no rows in either environment.
- Consequently, this database inspection cannot establish an in-database AMFI schedule or prove that an external scheduler is invoking the Production endpoint. Verify the external scheduler/provider and its configured secret without revealing secret values before marking scheduled NAV sync complete.

## Remaining gates

1. Deploy and E2E-test the required Telegram functions in Test only after confirming required Test secrets exist, without displaying secret values.
2. Verify the actual AMFI scheduler/caller and a successful sync status record.
3. Run authenticated two-user Storage isolation and signed-URL expiry/refresh E2E with a verified disposable Test identity and actual uploaded-object proof.
4. Recover the exact original SQL for Test migration `20261229082733`; this document is not a substitute and must not be used to reconstruct or replay it.
5. Complete isolated Production backup restore and the approved Production schema/function rollout plan.

## Explicit non-actions

- No Production migrations, SQL writes, Auth changes, Storage changes, secret changes, function deployments, or scheduled-job changes.
- No Test Auth/Storage destructive tests.
- No PR merges, deployments, or releases.
