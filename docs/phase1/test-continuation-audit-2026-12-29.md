# Expensa-Test continuation audit — 2026-12-29

## Main branch CI after PR #30

- PR #30 was merged as `b6e29586f02c5c22ae1940f404e31e6e54626f4a`.
- Main-branch CI run #220 (ID `52461837648`) completed successfully.
- Verified every job step: checkout, Supabase CLI machine-state guard, dependency installation, unit tests, production build, high-severity npm audit, and repository secret scan.
- The PR CI run (ID `52461593074`) also completed successfully with the same required checks.

## Fresh Expensa-Test read-only verification

Project: `regakrllhpzmoqcpkild` (Expensa-Test).

- Project status: `ACTIVE_HEALTHY`.
- Migration inventory: 44 applied migration records.
- Public table inventory: 33 tables; every listed table has RLS enabled.
- Deployed Edge Function inventory: `delete-account` v5 only, with gateway JWT verification enabled. No Telegram function is currently deployed.
- Security, performance, and health advisor categories all completed.

### Current advisor findings

- Warning: leaked-password protection is disabled.
- Warning: two authenticated-callable SECURITY DEFINER RPCs remain flagged:
  - `public.apply_financial_payment(text, uuid, jsonb, jsonb)`
  - `public.delete_saving_challenge(uuid, uuid)`
  These were previously reviewed as intentional ownership-checked RPC entry points; the advisor warning remains visible and should not be hidden.
- Informational: three RLS-enabled/no-policy tables:
  - `expensa_private.challenge_deletion_authorizations`
  - `expensa_private.financial_payment_authorizations`
  - `public.telegram_processed_updates`
  The private authorization tables have no anon/authenticated schema or table privileges. `telegram_processed_updates` is service-only.
- Informational: two unused-index notices:
  - `idx_telegram_connections_tg_user`
  - `idx_transactions_category_owner_fk`
  No index was removed.

## Safety and interpretation

- These checks were read-only. No Test data, Auth configuration, secrets, Storage objects, policies, functions, or migrations were changed.
- Production was not accessed or modified in this pass.
- Advisor findings are not equivalent to a clean security sign-off. In particular, leaked-password protection remains a configuration decision and the two SECURITY DEFINER warnings require continued documented review.
- The function inventory confirms Telegram is not deployed; repository source and passing unit tests do not establish live Telegram behavior.

## Phase 1 gate status

**Phase 1 remains IN PROGRESS — NOT COMPLETE.** The following gates remain open:

1. Actual encrypted Test database export and isolated restore drill; separate Storage object byte backup.
2. Secure confirmation that `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET` exist in Expensa-Test, then deploy and E2E-test `telegram-link`, `telegram-disconnect`, and `telegram-webhook`.
3. Two-user Storage API lifecycle, ownership denial, signed URL expiry/refresh, and orphan-object retention decision.
4. Authenticated browser E2E with a specifically selected Test browser identity.
5. Financial concurrency, retry/idempotency, and rollback E2E.
6. Controlled reproduction of the profile foreign-key SQLSTATE 23503 issue with a known disposable Test identity.
7. Production-specific reconciliation and security remediation review. Production changes require separate explicit approval and remain prohibited by this pass.
8. Remaining privacy/retention, account deletion/export, accessibility, responsive/device, performance, operational and release authorization checks.

No credentials, tokens, cookies, or secret values are requested or recorded in this report.
