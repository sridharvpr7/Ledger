# Expensa production readiness

**Verdict: Not ready for production**

## Changes in this iteration

- Added migration 0012 for atomic transaction and wallet balance changes.
  It locks affected wallets in a consistent order and uses stable transaction IDs
  for repeated writes. Edits and deletes compare the previous transaction
  details and stop on a conflicting change.
- Routed new transaction adds, edits, deletes and transfers through the
  persistent offline queue and atomic operation. Pending transaction changes
  are reflected in balances when merging a cloud refresh.
- Prevented failed cloud reads from being treated as empty accounts.
- Added transaction amount and wallet validation and rounded loan repayment
  arithmetic to cents.
- Deferred the receipt scanner and separated React and Supabase into
  independently cached build chunks.

## Verification

- Production build passed. The application entry is approximately 201 kB
  (51 kB gzip), with separate React and Supabase chunks of approximately
  223 kB and 233 kB. These dependencies are still needed at startup.
- Local automated tests cover queue retries and pending balance reconciliation.
  Final regression passed all 102 tests across 13 files.
- Browser verification could not be completed. The local preview timed out
  in the in-app browser, and the Chrome window could not be inspected.

## Remaining release work

- Migration 0012 has not been applied or tested against PostgreSQL. Verify
  concurrent writes, transfer rollback, retries after commit, and conflicts in
  a disposable database before deployment.
- Legacy queued writes and bill and loan flows still use separate writes.
  Their atomicity and offline recovery remain incomplete.
- Conflicting changes stop the queue. A user-facing reconciliation workflow
  is still needed. Cross-tab queue coordination and storage failure recovery
  also need verification.
- Live registration, session refresh, Telegram delivery, category sync,
  backup restoration and desktop/mobile end-to-end checks remain unverified.
- Independent security assessment and release approval remain outstanding.
- No deployment or live data changes were made.

## 2026-12-29 Phase 1 continuation update

- PR #27 (transaction and bill form native validation) merged successfully. Main commit: `4b06b575272d94f3c28af5e6be42fe9fa936ed35`.
- Main GitHub Actions run #126 (`52457630042`) completed successfully. Dependency install, automated tests, production build, high-severity dependency audit, and repository secret scan all passed.
- Expensa-Test is ACTIVE_HEALTHY and reports 43 applied migration records. The audited source inventory contains 43 executable SQL migrations.
- Test database checks continue to show 33/33 public tables with RLS enabled. Existing financial constraint, ownership, and negative-path checks remain documented in the Phase 1 gap assessment.
- Latest Test advisor findings remain: leaked-password protection disabled; two authenticated SECURITY DEFINER RPC warnings; one service-only RLS table with no policies; and two informational unused-index notices. No remediation that could alter Auth behavior or drop indexes was performed here.
- Still open: live authenticated Storage API lifecycle/cross-user tests; financial concurrency, retry/idempotency and adversarial E2E; a real database dump and isolated restore drill; representative performance testing; and a Production-specific forward-only schema/security reconciliation plan.
- Production remains read-only. No Production schema, data, Auth, Storage, or migration changes were performed.

**Current verdict remains NOT READY FOR PRODUCTION. Phase 1 is not complete until the remaining evidence-based gates are closed.**

## 2026-12-29 continuation verification

- Public desktop smoke test against the confirmed Expensa-Test Render deployment passed for landing, sign-in/sign-up panel, tab switching, and visible form validation attributes. OAuth was not activated; no credentials or forms were submitted.
- Test API telemetry shows successful authenticated resource reads and successful profile/wallet/category inserts, profile updates, and financial RPC calls. Treat as supporting telemetry only; controlled authenticated browser E2E and cross-user isolation are still unverified.
- Profile POST HTTP 409 and some Auth 400/401/403 plus admin collation-check 404 events remain unclassified; no matching duplicate-key PostgreSQL log was found. No speculative fix was applied.
- Test currently deploys only `delete-account` v5 with gateway JWT verification. Telegram functions remain undeployed pending secure confirmation of required secrets.
- GitHub open issue and PR searches returned zero results.
- No Production resources were modified.

**Verdict remains NOT READY FOR PRODUCTION. Phase 1 is not complete.**

## 2026-12-29 continuation — backup/restore readiness

- A Test-only backup/restore procedure is documented, including Supabase CLI v3 target verification and the separate treatment required for Auth/Storage-managed content.
- No dump or restore has been executed. The backup/restore acceptance checklist is therefore still open.
- Production was not modified.

**Verdict: NOT READY FOR PRODUCTION. Phase 1 is not complete.**

## 2026-12-29 continuation — Test private-table privilege check

- Test all-schema inventory reported two RLS-disabled private authorization tables. Follow-up catalog checks verified no anon/authenticated schema USAGE or table CRUD grants; only postgres owner privileges exist. No SQL changes were applied.
- Optional defense-in-depth RLS statements are documented for owner review in `docs/phase1/test-private-authorization-table-rls-review-2026-12-29.md`.
- This does not close backup/restore, Telegram deployment, Storage API E2E, authenticated browser E2E, or financial concurrency/retry gates.

**Verdict remains NOT READY FOR PRODUCTION.**

## 2026-12-29 continuation — private authorization-table RLS hardening

- Test-only migration `20261229055754_enable_rls_private_authorization_tables` is applied and recorded in merged PR #28 (main commit `7b0348964f9d68213b3f822e363e4908136c61e8`).
- Both private authorization tables now have RLS enabled, FORCE RLS disabled, and no client schema/table privileges. The privileged SECURITY DEFINER owner is postgres with BYPASSRLS and pinned search_path.
- Backup/restore runbook updated to the current CLI v3 and documented `psql` restore workflow; actual dump/restore still unverified.
- Production remains read-only.

**Verdict remains NOT READY FOR PRODUCTION.**

### Post-migration verification — 2026-12-29

- Test now records 44 migrations; 33/33 public tables have RLS enabled.
- Private authorization-table RLS is enabled without FORCE RLS; no anon/authenticated schema/table privileges were granted.
- Health advisor clean; two informational unused-index notices remain; security advisor findings are documented in `docs/RELEASE_STATUS.md`.
- Test Telegram functions remain undeployed; actual backup and isolated restore remain unverified.
- CI run #186 (ID `52460572168`) completed successfully: npm ci, tests, build, high-severity npm audit, and secret scan passed.

**Release verdict remains NOT READY.**

### Migration parity recheck — 2026-12-29

- GitHub main contains 44 executable migration SQL files; Expensa-Test contains 44 applied migration versions.
- Exact version comparison passed 44/44 with zero missing, extra, or duplicate versions.
- No migration history repair was performed.

## 2026-12-29 continuation — Production security review

- Confirmed exact current Production transfer function grants/search_path and the mutable `handle_updated_at` trigger function (16 dependent triggers).
- Confirmed six legacy Telegram SECURITY DEFINER functions are service_role-only with pinned search_paths.
- Prepared `docs/phase1/production-security-remediation-review-2026-12-29.sql` as a guarded Production-only draft outside `supabase/migrations`. Not executed.
- Production remains unchanged; the security findings remain open until separately approved and post-change verified.

## 2026-12-29 continuation — profile conflict diagnosis

- Seven Test profile POST HTTP 409 responses correlate with seven PostgreSQL foreign-key violations (`profiles_id_fkey`, SQLSTATE 23503), not duplicate-key errors. Stale/deleted Auth identity is plausible but not conclusively proven.
- Diagnosis documented in `docs/phase1/test-profile-conflict-409-diagnosis-2026-12-29.md`; no Auth or database data changed.
- PR #29 test rerun is pending after correcting an invalid Promise-identity assertion.

## 2026-12-29 continuation — PR #29 verification

- PR #29 hydration deduplication regression merged: `3cb7b8e07848d62c1ed497f870381720d78fe4e3`.
- PR CI Run #214 passed all checks; main CI Run #215 also passed all checks, including secret scan.
