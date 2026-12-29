# Expensa Phase 1 continuation status — 2026-12-29

## Scope and safety

This is a point-in-time status snapshot for repository `sridharvpr7/Ledger`, Expensa-Test project `regakrllhpzmoqcpkild`, and read-only Production project `mjtibponumrybuddbtph`.

- Expensa-Test was queried for project health, migration history, deployed Edge Functions, and current security/performance/health findings.
- Production was queried only for project health, migration history, and public table inventory.
- No Production SQL, DDL, Auth, Storage, secrets, grants, policies, function deployments, or data writes were performed.
- No backup dump, restore, Storage object export, or account cleanup was performed.

## Repository and CI

- PR #32, Telegram database error handling and disconnect retry safety, is merged.
- PRs #33–#40 are also merged; PR #40 adds PostgreSQL financial concurrency/retry checks to CI and fixes the migration-path, libpq discovery, and temporary socket-directory issues in the harness.
- Main commit at this snapshot: `a393b008cc2172a5f5a4d20036be7784bcf149aa`.
- Main CI run #249 (ID `52473360418`) completed successfully on that exact commit:
  - `npm ci`
  - `npm test`
  - `npm run build`
  - `npm audit --audit-level=high`
  - Repository secret scan
  - Supabase CLI machine-state guard
  - Financial PostgreSQL concurrency/retry checks
- GitHub open pull request search returned zero.
- GitHub open issue search returned zero.

## Expensa-Test live state

- Project status: `ACTIVE_HEALTHY`.
- Migration inventory: 44 applied migrations. Earlier exact parity audit confirmed 44/44 executable repository migrations matched the Test history at that point.
- Deployed Edge Functions: only `delete-account` v5, with `verify_jwt=true`.
- Telegram functions `telegram-link`, `telegram-disconnect`, and `telegram-webhook` are still not deployed.
- Security, performance, and health advisor checks completed.
- Current findings:
  - Leaked password protection disabled.
  - Two authenticated-callable SECURITY DEFINER RPC warnings: `apply_financial_payment` and `delete_saving_challenge`; these are intentional ownership-checked RPC entry points but remain advisor warnings.
  - Three RLS-enabled/no-policy informational notices: two `expensa_private` authorization tables and service-only `telegram_processed_updates`.
  - Two unused-index informational notices: `idx_telegram_connections_tg_user` and `idx_transactions_category_owner_fk`.
- No health findings were returned in the previously completed Test advisor audit. The latest check reports health status complete; no new health issue was returned.

## Production read-only state

- Project status: `ACTIVE_HEALTHY`.
- Migration inventory: 11 legacy migration records.
- Public table inventory: 31 tables, all 31 with RLS enabled.
- Previously verified schema drift remains unresolved: Test has 33 public tables and Production has 31; Test-only tables include `goal_transactions` and `loan_transactions`, with additional column/constraint differences.
- Production-specific SECURITY DEFINER grant/search_path and broader migration reconciliation remain release blockers.
- Production remains strictly read-only.

## Phase 1 gates still open

1. **Real Test backup and isolated restore:** run a secure local database export, verify encrypted off-site retention, restore into a separate disposable/local target, compare schema/data/integrity, and separately export Storage object bytes. The runbook is not an actual backup.
2. **Telegram live readiness:** verify only the presence (not values) of `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET` in Expensa-Test; then deploy the three functions to Test and complete authenticated link, webhook, message, and disconnect E2E. Source tests and merged PR do not prove live bot configuration.
3. **Storage API isolation:** two active Test identities, positive owner upload/read/update/delete, signed URL behavior, public URL denial, cross-user denial, and documented orphan cleanup/retention behavior. No orphan object was deleted.
4. **Authenticated browser E2E:** use an explicitly selected saved Test browser profile/account. Public desktop smoke test alone is insufficient.
5. **Financial concurrency/retry E2E:** controlled valid and adversarial payment, idempotency, concurrent request, rollback, reversal/deletion and balance reconciliation checks.
6. **Profile HTTP 409 follow-up:** reproduce under a known disposable Test identity; the prior SQLSTATE 23503 correlation is evidence, but the precise stale/deleted Auth lifecycle cause remains unproven.
7. **Auth security setting:** decide and verify leaked-password protection in Test; Production setting remains unchanged pending separate review/approval.
8. **Production reconciliation:** create a Production-specific forward-only migration and security plan from exact live object definitions, with tested backup/rollback and post-change assertions. Any Production mutation requires separate explicit approval.
9. **Remaining release assurance:** privacy/retention, account deletion/export cascade, accessibility, responsive devices, performance, monitoring/incident readiness, and final release authorization.

## Verdict

**PHASE 1: NOT COMPLETE.**  
**EXPENSA v1.0.0: NOT READY.**

Repository and CI work is progressing, but the remaining gates require live operational evidence and, for Production, separate authorization. No gate is marked complete based only on source code or documentation.
