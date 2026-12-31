# Expensa v1.0.0 release status

Updated: 2026-12-29

**Current verdict: NOT READY. Phase 1 is not complete.** This record separates verified repository/Test evidence from remaining live, operational, and Production gates. Production remains read-only.

## Verified progress

### Repository and CI

- PRs #19, #20, and #22–#27 have been merged. PR #21 was closed as superseded by #27 because its branch was outdated/conflicted.
- PR #27 hardened native validation for transaction and bill forms.
- GitHub Actions main run #126 (`52457630042`) completed successfully: `npm ci`, `npm test`, `npm run build`, `npm audit --audit-level=high`, and repository secret scan.
- No open GitHub issues were returned by the current repository issue search.
- The latest documentation-only audit commit is `2aeefb55a9c47e63ab33a8b52f78be1186e46137`. Documentation commits are not represented as application CI evidence.

### Expensa-Test database

- Test project `regakrllhpzmoqcpkild` is ACTIVE_HEALTHY.
- 43 executable migration files were matched to 43 applied Test migration records: 43/43 exact versions, zero missing, zero extra, zero duplicates.
- 33/33 public tables have RLS enabled.
- Previously recorded financial constraints, owner-scoped relationships, financial-link integrity checks, and negative RPC paths passed their stated checks.
- Test health advisor returned no health issues in the latest check.
- Two authenticated SECURITY DEFINER RPCs remain intentionally callable and have explicit ownership checks. The service-only `telegram_processed_updates` table has no policies; its effective grants deny anon/authenticated access.
- The Test advisor still reports leaked-password protection disabled and two unused-index informational notices. No Auth setting or index was changed.

### Storage static audit

- Test `expensa-media` bucket is private, limited to 5 MiB, and accepts JPEG/JPG/PNG/WebP.
- Four authenticated Storage policies scope SELECT, INSERT, UPDATE, and DELETE to the first object-folder segment matching `auth.uid()`.
- One existing object remains an orphan candidate from a deleted/nonexistent Test Auth identity. It was not deleted.
- Static policy inspection is not live Storage API evidence. Authenticated upload/download, signed URL expiry/refresh, and cross-user denial remain unverified.
- Audit: [Test Storage policy audit](phase1/test-storage-policy-audit-2026-12-29.md).

### Production — read-only assessment

- Production project `mjtibponumrybuddbtph` was not modified.
- Production has 31 public tables and 11 legacy migration records; Test has 33 public tables and 43 aligned migration records.
- Test-only tables, columns, constraints, indexes, policies, and triggers create material schema drift. A blind Test migration replay is unsafe.
- Production security findings include an anon-executable `transfer_between_wallets` SECURITY DEFINER RPC, six legacy functions containing deprecated `auth.role()` checks, mutable search_path on `handle_updated_at`, disabled leaked-password protection, and performance advisor findings.
- A Production-specific forward-only migration and rollback/restore plan have not been approved or applied.

## Remaining Phase 1 / release gates

1. **Authenticated Test browser E2E:** Obtain the exact deployed Expensa-Test app URL. The previously smoke-tested public URL was not proven to target the Test project. Complete registration/session refresh and feature flows using isolated Test identities; no credentials are to be shared in chat.
2. **Storage API E2E:** Use two active Test identities to verify owner upload/read/update/delete, cross-user denial, signed URL expiry/refresh, and public URL denial. Establish retention for the orphan object; do not delete it without confirming its disposable ownership.
3. **Financial adversarial E2E:** Verify valid payment flows, retry/idempotency after interrupted responses, concurrent writes, transfer rollback, reversals/deletions, and challenge trigger-bypass behavior against disposable Test data.
4. **Backup and restore:** The Supabase organization is on Free tier. No real database dump or isolated restore drill has been verified. Export securely on the user's machine, retain encrypted/off-site, restore to a separate disposable project/local instance, compare schema/data/security metadata, and separately back up Storage object bytes. Do not enable paid PITR or create a billable project without explicit cost approval.
5. **Production reconciliation:** Prepare and independently review a Production-specific forward-only migration, data preflight, privilege/policy assertions, and rollback/restore plan. Production changes require separate explicit approval; none are authorized by this status update.
6. **Product and privacy:** Finish feature-by-feature persistence/ownership coverage, account deletion/export/cascade E2E, privacy/retention decisions, and independent security review.
7. **Operational and platform readiness:** Verify monitoring, incident/support procedures, accessibility, responsive/device behavior, representative performance, and Android packaging/signing/device tests if Android is in v1.0.0 scope.
8. **Release authorization:** Confirm truthful privacy/terms disclosures, build artifacts, release notes, deployment/rollback process, and explicit publication approval. No public release is claimed.

## Safety and scope

- Expensa-Test is the only target for database changes and testing.
- Production remains strictly read-only unless separately approved.
- No account deletion, orphan Storage cleanup, destructive reset, or production migration is performed as part of this status update.
- Never treat a unit test, static catalog check, or unauthenticated public-page smoke test as proof of authenticated end-to-end behavior.

**Phase 1 status: IN PROGRESS — NOT COMPLETE.**
**v1.0.0 release status: NOT READY.**


## Latest 2026-12-29 operational safety addendum

- Rechecked Expensa-Test advisors: leaked-password protection disabled; two authenticated SECURITY DEFINER RPCs remain intentional and ownership-checked; the service-only `telegram_processed_updates` table has no policies; two unused-index notices remain informational. All advisor categories completed.
- Rechecked Production read-only: anonymous-executable SECURITY DEFINER `transfer_between_wallets`, leaked-password protection disabled, 30 RLS init-plan warnings, 17 unindexed-FK notices, and mutable search_path on `handle_updated_at` remain. No Production changes were made.
- Test currently lists only the active `delete-account` Edge Function (v5, JWT verification enabled). Aggregate last-24-hour logs show 2 HTTP 200 and 5 HTTP 401 responses for that route, plus 2 HTTP 404 responses for `/functions/v1/telegram-link`. These are request-level observations, not proof of complete account-deletion or Telegram E2E.
- **CLI target reconciliation:** tracked `supabase/config.toml` has a Production-looking `project_id`, but the former tracked `.temp/project-ref` and `linked-project.json` identified Expensa-Test. Current Supabase docs specify `.temp/` is machine-local link state and must not be committed; the earlier assertion that `config.toml` alone proved remote CLI commands would target Production was corrected. Added `.temp/` and `.branches/` to `.gitignore` and removed all nine tracked `.temp` files from GitHub. New checkouts are unlinked; remote operations must explicitly link/target the intended ref.
- Detailed evidence: [Test Edge Function and CLI target audit](phase1/test-edge-function-and-cli-target-audit-2026-12-29.md).

This addendum does not close any live E2E, backup/restore, or Production reconciliation gate. **Phase 1 remains NOT COMPLETE; v1.0.0 remains NOT READY.**


## 2026-12-29 Telegram deployment follow-up

- Frontend code invokes `telegram-link` and `telegram-disconnect`, but the current Expensa-Test deployed-function inventory lists only `delete-account` v5. The two logged `telegram-link` 404 responses align with the missing deployment. Source files in Git do not establish deployment.
- The full Telegram flow was not partially deployed because required secrets cannot be safely verified through the connected tools. The webhook requires `TELEGRAM_WEBHOOK_SECRET` and `TELEGRAM_BOT_TOKEN`; deployment and end-to-end validation remain blocked pending secure secret verification.
- Supabase CLI machine-local state cleanup and corrected target interpretation are documented in [Test Edge Function and CLI target audit](phase1/test-edge-function-and-cli-target-audit-2026-12-29.md).

**Phase 1 remains NOT COMPLETE; v1.0.0 remains NOT READY.**


## 2026-12-29 Edge Function authorization hardening

- Fixed repository `amfi-nav-sync` authorization to fail closed if `CRON_SECRET` is absent, require the dedicated cron bearer token, and reject service-role-key fallback. Added focused unit tests.
- Fixed repository `send-push` so authenticated callers can only target their own push subscriptions; only service-role requests can choose a different target. Added focused unit tests.
- Read-only Production inventory confirms deployed `amfi-nav-sync` v6 has `verify_jwt=false` and still runs the old permissive source. The repository fix is **not deployed to Production**; no Production functions or secrets were changed.
- `send-push` is not deployed in either Test or Production at the time of inventory.
- Evidence and exact follow-up: [Edge Function authorization follow-up](phase1/edge-function-authorization-follow-up-2026-12-29.md).
- CI run #155 (`52458970680`) for source SHA `146ecc0683e1ff6368bd014694bc5525a423a6dc` completed successfully: npm ci, npm test (including the new push and cron authorization tests), build, high-severity npm audit, secret scan, and CLI state guard passed.

**Phase 1 remains NOT COMPLETE.**

## 2026-12-29 latest verification pass

- GitHub Actions run #155 (run ID `52458970680`, source SHA `146ecc0683e1ff6368bd014694bc5525a423a6dc`) was re-polled and every step completed successfully: checkout, Supabase CLI machine-state guard, `npm ci`, `npm test`, production build, high-severity npm audit, and secret scan.
- Re-ran all Expensa-Test advisor categories. Security, performance, and health checks all completed. Findings remain: leaked-password protection disabled; two authenticated SECURITY DEFINER RPCs flagged (both previously reviewed as ownership-checked intentional entry points); one service-only table with RLS and no policies; two unused-index notices. No database or Auth setting was changed.
- Rechecked Edge Function inventories. Expensa-Test still has only `delete-account` v5 with `verify_jwt=true`; Production has nine active functions, including `amfi-nav-sync` v6 with `verify_jwt=false` and `telegram-webhook` v7 with `verify_jwt=false`.
- Retrieved the deployed Test `delete-account` source and compared its behavior with the current repository source. Both validate the gateway-verified authenticated subject, confirm the Auth user exists, remove only that user's `expensa-media` objects, then delete that Auth user. The deployed version is an older self-contained copy; repository source now imports shared helpers. No account or Storage object was touched, and no redeployment was necessary for this read-only comparison.
- Supabase's current Edge Function guidance confirms that disabling gateway JWT verification is appropriate only when the function performs its own authentication (for example, a webhook or dedicated service credential), and that secrets are managed separately in the project Dashboard or CLI. See [Securing Edge Functions](https://supabase.com/docs/guides/functions/auth), [Function secrets](https://supabase.com/docs/guides/functions/secrets), and [Authorization headers](https://supabase.com/docs/guides/functions/auth-headers).
- The repository AMFI cron fail-closed fix is still not deployed to Production; no Production function, secret, schema, Auth setting, or data was changed. Test Telegram functions remain undeployed. The existing live E2E and backup/restore gates listed above remain open.

**This verification pass adds evidence only; it does not close the authenticated E2E, Telegram, Storage API, financial concurrency, backup/restore, or Production approval gates. Phase 1 remains IN PROGRESS — NOT COMPLETE. v1.0.0 remains NOT READY.**

## 2026-12-29 — Expensa-Test deployment URL and public browser smoke test

- Supabase Test edge logs explicitly show OAuth redirect and authenticated REST traffic from `https://ledger-c88p.onrender.com` targeting project `regakrllhpzmoqcpkild`. This confirms the Render URL is connected to Expensa-Test (rather than relying on an assumption from its hostname).
- Read-only desktop browser run `052e6ba1-cd12-4ead-9afd-a69d239e8bfa` completed on 2026-12-29. Landing page, sign-in panel, sign-up panel, required/email/password-minimum HTML attributes, and Login/Sign Up tab switching all passed visual/functional inspection.
- Google OAuth entry point was visible on both auth tabs but was not clicked. No credentials were entered; no form was submitted; no accounts, records, or messages were created.
- Authenticated/private journeys remain blocked pending a saved Test account browser profile. No deployment commit/version was visible on the page. Desktop only; mobile, authenticated workflows, financial writes, Storage, Telegram, and end-to-end security remain untested.
- No cleanup was required because the run was read-only.

**This closes only the public desktop smoke-test gate. Phase 1 remains IN PROGRESS / NOT COMPLETE; v1.0.0 remains NOT READY.**

## 2026-12-29 — Expensa-Test authenticated API telemetry review (read-only)

- Reviewed the latest 24-hour Test unified logs for project `regakrllhpzmoqcpkild`; no request payloads, user identifiers, tokens, or secrets were copied into this report.
- Authenticated client traffic recorded successful HTTP 200 reads across 24 application REST resources, including transactions, wallets, categories, budgets, goals, bills, loans, investments, reminders, Telegram preferences/connections, and notification data.
- Test logs also recorded successful HTTP 201 inserts for profiles, wallets, and categories; HTTP 204 profile updates; and HTTP 204 calls to `create_financial_record` and `apply_financial_payment`. This is supporting backend telemetry only, not a controlled repeatable end-to-end test or proof of cross-user isolation.
- Observed non-2xx telemetry requiring careful interpretation: 7 POST /profiles responses with HTTP 409; Auth endpoints returned 400/401/403 in some requests; and 18 requests to an admin collation-check endpoint returned 404. These events are not enough to attribute a product defect: response bodies and request context were not inspected, and no matching duplicate-key PostgreSQL log was found. Do not suppress or change these responses without reproducing them under a known Test account and tracing their cause.
- No database rows, Auth users, Storage objects, policies, functions, or secrets were changed during this review. Production was not accessed or modified.

**Assessment:** Test has evidence of real authenticated API activity and successful financial RPC calls, but controlled authenticated browser E2E, multi-user isolation, and failure-path diagnosis remain open. Phase 1 remains IN PROGRESS / NOT COMPLETE; v1.0.0 remains NOT READY.

## 2026-12-29 — Phase 1 continuation reconciliation

- Reconciled `docs/EXPENSA_COMPLETION_STATUS.md` and `docs/EXPENSA_RELEASE_VERIFICATION.md` with the public browser smoke-test evidence and latest Test API telemetry.
- Rechecked GitHub open issues and pull requests: none currently open.
- Current Test Edge Function inventory: `delete-account` v5 only. Telegram functions remain undeployed; do not deploy until required secrets are confirmed securely in the Test project.
- The previously observed profile POST 409 responses and Auth/admin 4xx responses remain unclassified. Latest sampled profile events were successful GET 200; no duplicate-key PostgreSQL log was found. No speculative application change was made.
- No Production or Supabase resources were changed. Documentation-only commits are not represented as passing application CI.

**Phase 1 remains IN PROGRESS / NOT COMPLETE. v1.0.0 remains NOT READY.** Remaining gates are controlled authenticated E2E, Telegram, Storage API two-user lifecycle, financial concurrency/retry, backup and isolated restore, Production-specific review/approval, and outstanding operational/privacy/accessibility/performance checks.

## 2026-12-29 — Telegram Test deployment readiness runbook

- Inspected the current Telegram function source and shared security helper. `telegram-link` and `telegram-disconnect` authenticate the bearer JWT with Supabase `auth.getUser`; `telegram-webhook` rejects non-POST requests and fails closed unless the Telegram secret header matches `TELEGRAM_WEBHOOK_SECRET`.
- Identified the required Test-side secret names: `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET`; `TELEGRAM_BOT_USERNAME` is optional for deep links. Platform-provided Supabase URL/service-role environment values are used by the shared helper.
- Important deployment hazard: tracked `supabase/config.toml` currently names the Production project ID. The runbook therefore requires explicit `--project-ref regakrllhpzmoqcpkild` on every deployment command and explicitly prohibits relying on the config default. The webhook alone uses `--no-verify-jwt`, because it validates Telegram's secret header itself.
- Added `docs/phase1/test-telegram-deployment-runbook-2026-12-29.md` with secret-presence gate, safe deployment sequence, webhook registration, and post-deployment security/E2E checks.
- The connected Supabase tools do not expose a safe secret-presence check. No secret values were read or changed; no function was deployed. Test currently remains with `delete-account` v5 only. Telegram deployment is blocked until an authorized administrator verifies required secret names/presence in the Expensa-Test Dashboard.
- Production remains read-only; no Production functions, secrets, database, Auth, or Storage resources were changed.

**Phase 1 remains NOT COMPLETE; v1.0.0 remains NOT READY.**

## 2026-12-29 — Expensa-Test backup/restore preparation

- Reviewed current Supabase backup guidance and CLI v3 `db dump` semantics. Free projects should export logical backups; default dumps exclude Supabase-managed schemas (including Auth and Storage) and do not include data/custom roles unless separately requested. Storage object bytes require a separate export.
- Added `docs/phase1/test-backup-restore-runbook-2026-12-29.md` with Windows PowerShell secure-prompt handling, explicit Test target identity check, separate roles/schema/data dumps, encrypted off-repository storage, Storage object export, isolated restore procedure, and acceptance criteria.
- Runbook explicitly stops if target identity is ambiguous or CLI flags differ, and prohibits restore into Production or source Test. No database URL/password was accessed, no dump was run, no restore was attempted, and no project was provisioned.
- Official guidance: [Database Backups](https://supabase.com/docs/guides/platform/backups), [CLI db dump](https://supabase.com/docs/reference/cli/supabase-config), [Backup and Restore using the CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore).

**Backup/restore remains BLOCKED / NOT VERIFIED. Phase 1 remains NOT COMPLETE; v1.0.0 remains NOT READY.**

## 2026-12-29 — Test private authorization-table RLS review

- Re-ran the full Test advisor set and an all-schema inventory. The inventory surfaces RLS disabled on `expensa_private.challenge_deletion_authorizations` and `expensa_private.financial_payment_authorizations`; Supabase emits a critical generic RLS-disabled advisory.
- Follow-up read-only ACL checks confirmed neither `anon` nor `authenticated` has USAGE on `expensa_private`, nor SELECT/INSERT/UPDATE/DELETE on either table. ACL expansion showed only the `postgres` owner grants; both tables currently contain zero rows. The generic advisor's assumption of anon/authenticated access is not supported by the live ACL state.
- Recorded evidence and the optional defense-in-depth SQL in `docs/phase1/test-private-authorization-table-rls-review-2026-12-29.md`. No SQL was executed. Do not FORCE RLS or add client policies without reviewing the SECURITY DEFINER function owner/execution path and testing the two privileged flows.
- Other Test findings remain: leaked-password protection disabled; two intentional authenticated SECURITY DEFINER RPC notices; service-only `telegram_processed_updates` with RLS/no policies; two unused-index notices. No setting, policy, ACL, index, or data was changed.
- Test still deploys only `delete-account` v5. Telegram functions are not deployed. Production was not accessed or changed.

## 2026-12-29 — Test private authorization-table RLS hardening applied

- Applied Test-only migration `20261229055754_enable_rls_private_authorization_tables` to Expensa-Test (`regakrllhpzmoqcpkild`) for `expensa_private.challenge_deletion_authorizations` and `expensa_private.financial_payment_authorizations`.
- Verified both now have RLS enabled and FORCE RLS disabled. Neither anon nor authenticated has schema USAGE or table CRUD privileges. No client policies were added. Both tables were empty before the change.
- Verified the two SECURITY DEFINER functions are owned by `postgres` with BYPASSRLS and pinned search_path; anon EXECUTE remains false. This preserves the privileged function execution model without exposing these internal tables to client roles.
- Migration source merged through [PR #28](https://github.com/sridharvpr7/Ledger/pull/28), main commit `7b0348964f9d68213b3f822e363e4908136c61e8`. CI run #186 was queued at the time of this update; do not claim it passed until completion is checked.
- Updated the backup runbook against Supabase CLI v3 and the current official manual restore procedure: explicit `--remote=<URL>`, separate roles/schema/data plus migration-history dumps, and `psql` restore (there is no `supabase db restore` command). Actual backup/restore remains unperformed.
- Test security advisor now has informational RLS-enabled/no-policy findings for the two private authorization tables and the intentionally private Telegram processed-updates table. Remaining warnings include leaked-password protection disabled and two authenticated SECURITY DEFINER RPC notices.
- Production remains read-only. No Production changes.

**Phase 1 remains NOT COMPLETE; v1.0.0 remains NOT READY.**

### Post-migration verification — 2026-12-29

- Expensa-Test migration inventory is now **44**; the new RLS migration is present as version `20261229055754`.
- All **33/33 public tables** still report RLS enabled.
- Both internal `expensa_private` authorization tables report RLS enabled, FORCE RLS disabled, and no anon/authenticated schema usage or table CRUD privileges.
- Test performance advisor reports two informational unused-index notices; no indexes removed. Health advisor returned no findings.
- Security advisor now reports three RLS-enabled/no-policy informational notices (the two private internal tables plus service-only `telegram_processed_updates`), two authenticated SECURITY DEFINER warnings, and leaked-password protection disabled.
- Test Edge Functions remain limited to `delete-account` v5; Telegram functions are still not deployed.
- GitHub Actions CI run #186 (ID `52460572168`) for the RLS migration commit completed successfully: npm ci, npm test, npm run build, high-severity npm audit, and secret scan all passed. Run: https://github.com/sridharvpr7/Ledger/actions/runs/52460572168.
- Production remains read-only.

### Migration parity recheck — 2026-12-29

- Re-enumerated the GitHub `main` migration directory: **44 executable `.sql` migrations**; two non-executable backup/incomplete files remain excluded.
- Re-read Expensa-Test migration history: **44 applied versions**.
- Compared all timestamp versions: **44/44 exact match**, zero missing in either direction, zero duplicate versions.
- No migration repair or history manipulation was performed.

## 2026-12-29 — Production security follow-up (read-only)

- Rechecked exact Production function definitions, ownership, search_path, and EXECUTE ACLs for current security advisor findings.
- `transfer_between_wallets(uuid,uuid,numeric,text,timestamptz)`: postgres-owned SECURITY DEFINER; search_path only `public`; EXECUTE granted to PUBLIC, anon, authenticated, service_role. Its body uses `auth.uid()` and scopes wallet updates to the caller, but anon access is unnecessary.
- `handle_updated_at()`: SECURITY INVOKER trigger function with no pinned search_path, attached to 16 tables.
- Six Telegram SECURITY DEFINER functions remain service_role-only with pinned search_paths and no anon/authenticated EXECUTE.
- Prepared minimal Production-only SQL draft at `docs/phase1/production-security-remediation-review-2026-12-29.sql`: revoke transfer EXECUTE from PUBLIC/anon, preserve authenticated/service_role, pin transfer search_path, and pin `handle_updated_at` search_path. Draft is outside `supabase/migrations`.
- No Production SQL was executed. Production remains read-only; explicit approval is required before any Production change.

## 2026-12-29 — Test profile HTTP 409 root-cause correlation

- Correlated all seven `POST /rest/v1/profiles` HTTP 409 Edge API entries in the observed 12-minute window with seven PostgreSQL errors at matching timestamps.
- Every database error was SQLSTATE `23503`: `profiles_id_fkey` violation. No duplicate-key `23505` was found. All seven requests were authenticated and shared one distinct Auth subject (identifier omitted from documentation).
- This establishes a missing Auth parent row at write time, not a normal duplicate-profile conflict. A stale/invalid session referencing a deleted Auth identity is plausible but not proven by logs alone.
- Added `docs/phase1/test-profile-conflict-409-diagnosis-2026-12-29.md`. No Auth user, profile, schema, constraint, policy, or Storage data was changed.
- A same-user hydration deduplication regression test is in PR #29; its first CI run failed because the test asserted Promise object identity even though the async wrapper returns a distinct promise. The assertion was corrected to check a single underlying 24-table read fan-out; rerun CI is pending.

## 2026-12-29 — PR #29 merged and main CI passed

- Merged PR #29 (concurrent dataset hydration deduplication regression test): `3cb7b8e07848d62c1ed497f870381720d78fe4e3`.
- PR CI Run #214 passed: npm ci, tests, build, high-severity npm audit, and secret scan.
- Main push CI Run #215 passed the same checks.
- The test asserts one underlying 24-table read fan-out for concurrent same-user hydration; it does not claim to solve stale/deleted Auth identity failures behind the separately diagnosed profile FK conflicts.


## 2026-12-31 — latest Phase 1 execution reconciliation

**Current verdict remains NOT READY.** The following later evidence supersedes older status paragraphs in this historical log where they conflict.

### Production changes explicitly authorized by the owner

- Production now has 33 public tables, 354 public columns, 48 foreign keys, 36 public policies, 33 RLS-enabled public tables, 25 public user triggers, and 199 public constraints. Test has the same counts for those catalog dimensions.
- Production migration `20261231083422_prod_phase1_investment_amount_guards` added four non-negative mutual-fund/stock fee and total constraints. Both target tables were empty at preflight; all four constraints are validated after migration.
- Production migration `20261231083616_prod_phase1_preserve_goal_loan_history` added goal and loan BEFORE DELETE history guards. Both history tables were empty at preflight; postflight confirms both triggers enabled with SECURITY DEFINER and pinned search paths. Account-erasure cascades are allowed after the Auth row is removed.
- No application rows were inserted, updated, or deleted by either migration. Production migration history now contains 56 records; Test contains 66. The histories remain environment-specific and must not be replayed wholesale.
- Production still has more permissive direct table grants on `goals`, `loans`, `goal_transactions`, and `loan_transactions` than Test. Do not revoke these until the matching app/RPC updates and E2E are coordinated. Production loan-adjustment RPC and saving-challenge wrapper/helper architecture still need reconciliation.

### Scheduler and Edge Functions

- Production has ten active Edge Functions; Test has two. Production `amfi-nav-sync` v9 requires the dedicated `CRON_SECRET`; `telegram-budget-alerts` v4 requires a service-role JWT.
- No Production `pg_cron`/`pg_net`, cron job relation, AMFI status row, or matching last-24-hour scheduler invocation log was found. The external caller remains unverified.
- PR #79 proposes a weekday GitHub Actions AMFI caller; it is not merged or active and requires the owner to configure repository secret `EXPENSA_AMFI_CRON_SECRET`. The Telegram budget-alert caller/schedule remains unknown.
- PR #75 documentation now corrects the historical AMFI template credential mismatch and removes unsafe direct Production `db push` guidance from the investment tracking instructions.

### Storage/Auth, offline, shared account and release

- Production `expensa-media` bucket exists and currently has zero objects. Test has one object whose ownership/provenance must be established before cleanup.
- Real avatar upload/removal, signed-URL expiry/refresh, cross-user Storage REST denial, account deletion and cleanup-failure recovery remain unverified pending a fresh disposable Test identity and actual uploaded-object proof.
- Offline queue unit tests and PostgreSQL financial concurrency/retry CI pass, but real offline restart/reconnect, conflict resolution, and Web↔Android shared-account E2E remain partial.
- PR #76 proposes a signed Android release workflow. It requires four GitHub Actions signing secrets and a valid owner-controlled keystore; no keystore or secret was created or shared. Physical-device testing remains pending.
- Latest relevant CI evidence includes Web CI #439 / Android APK CI #83 for PR #75 (both passed). Debug APK artifacts are not signed release APKs.
- No Web deployment, Android release, GitHub v1.0.0 release, or final publication approval has occurred.

### Current safety record

- Seven scoped Production migrations were applied after the owner's explicit authorization: investment guards, goal/loan history guards, atomic loan adjustments, goal/challenge RPC hardening, minimal goal grants, owner-checked financial edits, and minimized loan table grants.
- No Production user/financial rows were changed.
- No Auth users or Storage objects were deleted.
- No Edge Function or secret was changed; no scheduler was activated.
- No PR merged and no release published.

**Phase 1 remains IN PROGRESS; v1.0.0 remains NOT READY.**


### Additional feature and legal readiness findings — 2026-12-31

- The committed `docs/FEATURE_VERIFICATION_MATRIX.md` still marks all listed feature groups Partial or Live unverified. The current offline queue tests cover retry/merge/storage failure behavior, but the atomic sync audit explicitly leaves real database idempotency after commit, concurrent-device conflicts, and transfer rollback incomplete.
- Current `PrivateMediaImage` source retries one signed-URL refresh after image load failure, with unit tests for refresh and fallback. No live signed-URL expiry/refresh browser E2E has been recorded.
- Backend mock market quotes are selected only when `NODE_ENV !== production`; the frontend defaults to an unavailable provider. TrueData API and licensing flags remain disabled, so live/delayed equity market data is not a verified v1.0.0 feature.
- `docs/TERMS_OF_SERVICE.md` and `docs/PRIVACY_POLICY.md` explicitly identify themselves as drafts, not approved or legally reviewed documents. They must not be published as final terms/privacy URLs. Operator/legal review and accurate Play Store disclosures remain release gates.
- Repository-wide TODO/FIXME/placeholder scan remains inconclusive: GitHub code search indexing is unavailable for this repository. Search results cannot be treated as proof that there are no unresolved TODOs, disabled handlers, or mocks.


### Production loan adjustment follow-up — 2026-12-31

- Applied Production migration `20261231084250_prod_phase1_persist_loan_adjustments`.
- Added the owner-scoped `apply_loan_adjustment` SECURITY DEFINER RPC with pinned search_path and authenticated-only EXECUTE, plus a validated constraint allowing negative principal amounts only for explicit adjustment rows.
- A rollback-only SQL probe verified interest addition, idempotent retry, negative principal adjustment, conflicting operation-ID rejection, and below-zero balance rejection. All probe writes were rolled back; follow-up confirmed zero probe rows remain.
- Production migration history now has 57 records; Test has 66.
- The RPC is available in Production, but the current main client still inserts loan adjustment history directly. PR #67 must be merged/deployed before direct loan-history INSERT and loan UPDATE/DELETE privileges are revoked.


### Production goal/challenge/loan hardening follow-up — 2026-12-31

- Applied Production migrations `20261231084450` (goal contribution/challenge wrapper and authorization), `20261231084522` (minimal goal grants), `20261231084726` (owner-checked financial edit RPC), and `20261231084910` (minimal loan grants).
- Production goal and goal-history authenticated grants now match Test. The main goal contribution RPC, challenge wrapper, and delete-empty-goal RPC are SECURITY DEFINER with owner checks and pinned search paths; the challenge implementation is no longer directly executable by authenticated/service_role.
- Production edit_financial_record is SECURITY DEFINER with owner validation, row locking, optimistic concurrency and loan balance checks.
- Production loans now retain SELECT/INSERT/DELETE; loan_transactions retains SELECT/INSERT. Direct loan_transactions INSERT is temporarily retained because current main still uses it for interest/adjustment entries. PR #67 changes the client to the atomic RPC; revoke INSERT only after the client update is merged/deployed and verified.
- Rollback-only authenticated-role SQL probes verified goal contribution atomicity/idempotency, negative wallet confirmation and credit-card exception, challenge create/save/undo/idempotent retries, loan edit owner/concurrency/balance checks, and direct goal-history/balance write denials. All probe rows were rolled back.
- Production migration history now has 61 records; Test has 66. Public function counts are 28 vs 29, with the linked-record helper namespace difference accounting for the remaining visible routine discrepancy.


### Latest Production advisor snapshot — 2026-12-31

- Security advisor: 3 INFO findings for RLS-enabled private/service-managed tables with no direct client policies (`expensa_private.challenge_deletion_authorizations`, `expensa_private.financial_payment_authorizations`, and `public.telegram_processed_updates`). These are intentional deny-by-default/service-managed tables; confirm no direct client grants.
- Security advisor: 7 WARN findings for authenticated-callable SECURITY DEFINER RPCs (`apply_financial_payment`, `apply_goal_contribution`, `apply_loan_adjustment`, `apply_saving_challenge`, `delete_empty_goal`, `delete_saving_challenge`, `edit_financial_record`). These are intentional application RPCs; each has owner/authorization checks and pinned search_path, but each still requires continued function-body and grant review. They are not blanket-cleared solely because the advisor warning is expected.
- Security advisor: leaked-password protection remains disabled on the current Supabase plan; owner previously deferred the paid-plan feature. It remains a documented accepted risk/pending plan upgrade, not a completed security control.
- Performance advisor: 35 unused-index INFO findings. Do not drop indexes solely from current usage counters; the workload is still small and indexes include FK/owner-query coverage.
- Health advisor: no findings at this snapshot.
