# Expensa completion status

## Completed locally
- Final verification passed 13 test files and 97 tests. TypeScript and the production build passed.
- The JavaScript entry fell from 809.73 kB to 768.74 kB. The build still reports a large-chunk warning.
- No lint script is configured.
- Recorded the baseline and implemented the functional fixes in the fix log.
- Added regression tests for queue acknowledgement, pending refresh and storage failures.
- Added route-level loading for selected pages.

## Remaining
- Financial writes across transactions and wallets still need a database-level atomic reconciliation design for concurrent devices and interrupted requests.
- Broader feature-by-feature end-to-end verification remains incomplete.
- Some write paths outside transactions and wallets still bypass the offline queue.
- Queue retry and record overlays do not resolve concurrent edits from separate devices.

## External access
- Live Supabase migration history, deployed database behavior, Telegram, OCR and market data have not been verified.
- Security audit and security-focused changes were not performed.

## Production readiness
- [ ] Verify deployed migrations and live integrations.
- [ ] Verify interrupted and concurrent financial writes against a disposable database.
- [ ] Complete independent security review.
- [ ] Verify responsive layouts on target devices.

No production deployment or production data changes were performed.

## Follow-up verification
13 test files and 98 tests passed. TypeScript and production build passed. Entry bundle 768.78 kB with a chunk-size warning. Live integrations and security review remain unverified. Final classification: NOT READY.

## 2026-12-29 Phase 1 continuation update
- GitHub PR #27 (financial form native validation) was merged. Main commit: `4b06b575272d94f3c28af5e6be42fe9fa936ed35`.
- GitHub Actions main workflow run #126 (`52457630042`) completed successfully: `npm ci`, `npm test`, `npm run build`, high-severity npm audit, and repository secret scan all passed.
- Expensa-Test project is ACTIVE_HEALTHY. Live migration inventory currently contains 43 entries, aligned with the 43 executable migration files previously audited.
- Latest Test advisor checks completed. Outstanding findings: leaked-password protection disabled; two authenticated SECURITY DEFINER RPCs intentionally callable and ownership-checked; one service-only RLS table with no policies; two unused-index informational notices. No index or Auth setting was changed in this pass.
- The above does not close authenticated Storage API E2E, financial concurrency/retry E2E, backup/restore, or Production-specific reconciliation gates.
- Production remains read-only. No Production migrations, SQL writes, data cleanup, or Auth/Storage setting changes were performed.

**Current Phase 1 classification: NOT COMPLETE — release gates remain open.**


## 2026-12-29 follow-up — current Test advisor and deployment safety

- Rechecked the live Expensa-Test project: it is `ACTIVE_HEALTHY`; its migration inventory still contains 43 records.
- Latest Test advisor checks completed. Current findings are: leaked-password protection disabled; two intentionally authenticated-callable SECURITY DEFINER RPCs (`apply_financial_payment` and `delete_saving_challenge`); the service-only `telegram_processed_updates` table has RLS but no policies; and two unused-index informational notices. No Auth setting, grant, policy, or index was changed.
- Rechecked Production advisors read-only. The anonymous-executable SECURITY DEFINER `transfer_between_wallets` remains a security warning; leaked-password protection remains disabled; 30 RLS init-plan warnings and 17 unindexed-FK notices remain; `handle_updated_at` has mutable search_path. Production remains unchanged.
- Test Edge Function inventory currently lists only `delete-account` v5 with `verify_jwt=true`. Aggregate last-24-hour logs show 2 HTTP 200 and 5 HTTP 401 responses for that route. These status codes do not by themselves prove full account cascade or Storage lifecycle correctness. Two requests to `/functions/v1/telegram-link` returned 404; caller tracing is required.
- CLI target reconciliation: tracked `supabase/config.toml` has a Production-looking `project_id`, but the previously tracked `.temp/project-ref` and `linked-project.json` identified Expensa-Test. Supabase docs clarify `.temp/` is machine-local link state and should not be committed; the prior claim that config.toml alone proved remote commands would target Production was corrected. Added `.temp/` and `.branches/` to `.gitignore` and removed all nine tracked `.temp` files from GitHub. New checkouts are unlinked; all remote operations must explicitly link/target the intended project ref.
- Added `docs/phase1/test-edge-function-and-cli-target-audit-2026-12-29.md` with evidence and follow-up actions.

**Phase 1 remains IN PROGRESS / NOT COMPLETE.** Authenticated app E2E, Storage two-user E2E, financial concurrency/retry E2E, verified backup/restore, and Production-specific review remain open. No Production changes were made.


## 2026-12-29 follow-up — Telegram deployment gap

- Confirmed in `src/store/LedgerContext.tsx` that the live app invokes `telegram-link` for link-token creation and connection tests, and `telegram-disconnect` for disconnect.
- Expensa-Test's deployed Edge Function inventory still lists only `delete-account` v5. The repository contains source for the Telegram functions, but Git-tracked source does not mean a function is deployed. The two logged `telegram-link` 404 responses are consistent with a missing Test deployment.
- Did not deploy partial Telegram functions because the connected toolset cannot safely verify required secret configuration. The webhook explicitly requires `TELEGRAM_WEBHOOK_SECRET` and `TELEGRAM_BOT_TOKEN`; partial deployment would leave the workflow incomplete. No secret values were accessed or exposed.
- Corrected the CLI link-state interpretation and removed tracked Supabase CLI machine-local state from GitHub. Details are in `docs/phase1/test-edge-function-and-cli-target-audit-2026-12-29.md`.

**Phase 1 remains IN PROGRESS / NOT COMPLETE.** Telegram deployment and E2E, authenticated app E2E, Storage two-user E2E, financial concurrency/retry E2E, verified backup/restore, and Production-specific review remain open. No Production Supabase changes were made.


## 2026-12-29 Edge Function authorization hardening

- Fixed repository `amfi-nav-sync` authorization to fail closed if `CRON_SECRET` is absent, require the dedicated cron bearer token, and reject service-role-key fallback. Added focused unit tests.
- Fixed repository `send-push` so authenticated callers can only target their own push subscriptions; only service-role requests can choose a different target. Added focused unit tests.
- Read-only Production inventory confirms deployed `amfi-nav-sync` v6 has `verify_jwt=false` and still runs the old permissive source. The repository fix is **not deployed to Production**; no Production functions or secrets were changed.
- `send-push` is not deployed in either Test or Production at the time of inventory.
- Evidence and exact follow-up: [Edge Function authorization follow-up](phase1/edge-function-authorization-follow-up-2026-12-29.md).
- CI run #155 (`52458970680`) for source SHA `146ecc0683e1ff6368bd014694bc5525a423a6dc` completed successfully: npm ci, npm test (including the new push and cron authorization tests), build, high-severity npm audit, secret scan, and CLI state guard passed.

**Phase 1 remains NOT COMPLETE.**

## 2026-12-29 authoritative continuation status (supersedes earlier baseline notes)

Earlier sections above preserve the original project baseline and should not be read as the current security/deployment status where later findings supersede them.

### Newly verified repository security work
- `amfi-nav-sync` now fails closed when `CRON_SECRET` is absent and accepts only the dedicated cron bearer credential; the service-role key is not a cron fallback.
- `send-push` now resolves normal authenticated callers to their own user ID and reserves cross-user targeting for an exact service-role request.
- Focused tests cover the cron authorization and push target-resolution cases.
- GitHub Actions run #155 (ID `52458970680`, source SHA `146ecc0683e1ff6368bd014694bc5525a423a6dc`) completed successfully: dependency install, full unit suite, production build, high-severity npm audit, secret scan, and Supabase CLI machine-state guard.

### Latest live Test and deployment checks
- Expensa-Test advisor checks for security, performance, and health all completed. Findings: leaked-password protection disabled; two authenticated SECURITY DEFINER RPCs intentionally callable and ownership-checked; service-only `telegram_processed_updates` has RLS and no policies; two unused-index informational notices.
- Expensa-Test currently has only `delete-account` v5 deployed with gateway JWT verification enabled. Repository Telegram function source does not establish deployment; Telegram functions remain unavailable in Test.
- Retrieved the deployed Test `delete-account` source and compared it to repository source. Both verify the gateway-authenticated subject, confirm the Auth user, remove only that user's media objects from the private bucket, then delete that Auth user. No live account or object was changed.
- Production remains read-only. Production still has `amfi-nav-sync` v6 with `verify_jwt=false` and its old permissive authorization logic; the repository fix is not deployed there.

### Remaining release gates — not complete
- Exact Expensa-Test app URL and authenticated browser E2E.
- Deploy and test the complete Telegram function set after securely confirming required project secrets.
- Two-user Storage API lifecycle and isolation E2E.
- Financial concurrency, retry/idempotency, and rollback E2E.
- Secure database export and isolated restore drill, plus separate Storage object backup.
- Production-specific migration/security plan and separate explicit approval before any Production change.
- Product privacy/retention, account deletion/export cascade, device/accessibility/performance, operational readiness, and release authorization.

**Current authoritative classification: Phase 1 NOT COMPLETE. v1.0.0 NOT READY.** No Production change, account deletion, orphan-object cleanup, or backup/restore operation was performed in this pass.

## 2026-12-29 continuation — public smoke test and Test API telemetry

- Confirmed the public Render URL `https://ledger-c88p.onrender.com` is connected to Expensa-Test project `regakrllhpzmoqcpkild` using Test project logs, then completed a read-only desktop public browser smoke test. Landing, sign-in/sign-up panel, tab switching, and visible HTML validation attributes passed. No credentials or forms were submitted; no test records were created. Google OAuth was visible but not activated.
- Reviewed the latest 24-hour Test API telemetry. Successful reads across 24 application resources, profile/wallet/category inserts, profile updates, and financial RPC calls were observed. This is supporting activity evidence, not a controlled E2E test or proof of tenant isolation.
- Historical non-2xx observations include profile POST 409, Auth 400/401/403, and admin collation-check 404. Current sample of latest profile events contains GET 200 responses; no duplicate-key PostgreSQL event was found. These responses remain unclassified until reproduced with safe test fixtures and contextual response details.
- Rechecked GitHub: zero open issues and zero open pull requests.
- Test Edge Function inventory remains only `delete-account` v5 with `verify_jwt=true`; Telegram functions are not deployed.
- No Supabase records, Auth users, Storage objects, policies, secrets, functions, or Production resources were modified in this pass.

**Phase 1 remains NOT COMPLETE; v1.0.0 remains NOT READY.** Outstanding gates: controlled authenticated browser E2E, profile 409 diagnosis, complete Telegram deployment and E2E after safe secret verification, two-user Storage API lifecycle/isolation, financial concurrency/retry E2E, verified database export and isolated restore (plus Storage object backup), Production-specific migration/security plan and separately approved change window, and remaining privacy/retention/accessibility/performance/operational readiness.

## 2026-12-29 continuation — backup/restore procedure prepared

- Added a Windows-specific, Test-only backup/restore runbook at `docs/phase1/test-backup-restore-runbook-2026-12-29.md`.
- The procedure covers separate roles/schema/data logical dumps, explicit project-ref validation, encrypted off-repository retention, independent Storage object export, and isolated restore acceptance checks.
- No database credentials were accessed; no database dump, restore, Storage export, or project provisioning was performed. The runbook is not evidence of an actual backup.
- Production remains read-only.

**Backup/restore is still an open release gate. Phase 1 remains NOT COMPLETE; v1.0.0 remains NOT READY.**

## 2026-12-29 continuation — private authorization-table ACL verification

- Full Test inventory flagged two `expensa_private` authorization tables as RLS-disabled. Read-only ACL checks confirmed anon/authenticated have neither schema USAGE nor table CRUD privileges; only postgres owner privileges were present. Both tables were empty.
- Added `docs/phase1/test-private-authorization-table-rls-review-2026-12-29.md` with evidence and optional ENABLE RLS statements. No remediation SQL was run; FORCE RLS and client policies are not recommended without separate review of privileged SECURITY DEFINER execution.
- Test advisors still report leaked-password protection disabled and the two intentionally authenticated-callable SECURITY DEFINER RPCs. Telegram functions remain undeployed.
- Production unchanged.

**Phase 1 remains NOT COMPLETE; v1.0.0 remains NOT READY.**

## 2026-12-29 continuation — private authorization tables secured

- Applied Test migration `20261229055754_enable_rls_private_authorization_tables` to enable RLS on the two `expensa_private` authorization tables. No policies were added, FORCE RLS remains off, and anon/authenticated schema/table privileges remain absent.
- Verified the SECURITY DEFINER function owner is `postgres` with BYPASSRLS and pinned search_path, so the internal privileged function paths retain owner-level access. Both authorization tables were empty before the change.
- Recorded the migration in GitHub through merged PR #28 (main commit `7b0348964f9d68213b3f822e363e4908136c61e8`). CI run #186 was queued; outcome must be checked separately.
- Corrected the Test backup/restore runbook to match current Supabase CLI v3 and official `psql` restore instructions. No dump or restore has been performed.
- Production unchanged.

**Phase 1 remains NOT COMPLETE; v1.0.0 remains NOT READY.**

### Post-migration verification — 2026-12-29

- Test migration history now contains 44 entries, including the private authorization-table RLS migration.
- All 33/33 public tables retain RLS enabled.
- Both private authorization tables have RLS enabled (not forced), and client roles still have no schema/table access.
- Test health advisor returned no findings; performance advisor has two informational unused-index notices. Security advisor has three informational RLS-enabled/no-policy notices, two authenticated SECURITY DEFINER warnings, and leaked-password protection disabled.
- Only `delete-account` v5 is deployed in Test; Telegram deployment remains blocked on secure secret verification.
- GitHub Actions CI run #186 (ID `52460572168`) completed successfully: npm ci, tests, build, high-severity npm audit, and secret scan passed.

**Phase 1 remains NOT COMPLETE; v1.0.0 remains NOT READY.**

### Migration parity recheck — 2026-12-29

- Confirmed 44 executable SQL migration files on GitHub main and 44 applied migration records on Expensa-Test.
- Exact timestamp-version comparison: 44/44 match; zero missing, extra, or duplicate versions. The two backup/incomplete non-SQL files are excluded from the executable set.
- No migration history repair was needed.

## 2026-12-29 continuation — Production security remediation prepared, not applied

- Read-only review confirmed the Production transfer RPC is SECURITY DEFINER with mutable search_path and EXECUTE granted to PUBLIC/anon/authenticated/service_role; its body does enforce `auth.uid()` and caller-owned wallet scope.
- Production `handle_updated_at()` has no pinned search_path and is used by 16 triggers.
- Six Telegram SECURITY DEFINER functions remain pinned and service_role-only.
- Prepared a minimal, precondition-checked Production-only SQL draft outside the normal migration directory. It revokes PUBLIC/anon transfer access while preserving authenticated/service_role, and pins both affected search_paths.
- **No Production changes were applied.** The SQL draft is not deployment evidence and still requires explicit Production-change approval plus post-change functional verification.

## 2026-12-29 continuation — profile 409 diagnosis

- Correlated seven Test profile POST HTTP 409 responses with seven matching PostgreSQL SQLSTATE 23503 violations of `profiles_id_fkey`; no duplicate-key SQLSTATE 23505 was found.
- Requests were authenticated and shared one distinct subject. A stale/deleted Auth identity is plausible, but the precise lifecycle cause remains unproven.
- Added `docs/phase1/test-profile-conflict-409-diagnosis-2026-12-29.md`. No user/account/database changes were made.
- PR #29 adds a same-user hydration deduplication regression test. Its first CI run failed on an incorrect Promise-identity assertion; the test was corrected to assert one read fan-out, and rerun CI is pending.

## 2026-12-29 continuation — hydration deduplication regression merged

- PR #29 merged as `3cb7b8e07848d62c1ed497f870381720d78fe4e3`.
- PR CI Run #214 and main CI Run #215 both passed tests, build, npm audit (high severity), and secret scan.
- Regression coverage confirms concurrent same-user hydration starts only one underlying 24-table read fan-out. This is separate from the profile FK 23503 stale/missing Auth parent issue.
