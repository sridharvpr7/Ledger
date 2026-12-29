# Phase 1 Production Readiness — Read-Only Gap Assessment

Assessment date: 2026-12-28  
Scope: Expensa-Test (`regakrllhpzmoqcpkild`) compared with Production (`mjtibponumrybuddbtph`).  
Safety: This document records inspection only. No Production schema, data, auth settings, storage objects, or migrations were changed.

## Executive result

Production is **not ready for a blind migration replay or `db push`**.

- Test: 33 public tables / 352 columns; Production: 31 public tables / 306 columns.
- Test migration history: 42 entries, including the Phase 1 hardening sequence and a re-baselined set of timestamped versions.
- Production migration history: only legacy versions `0001`–`0011`.
- The migration histories are not directly interchangeable. Applying the Test history wholesale to Production risks replaying already-existing DDL under new version identifiers.
- Test has additional financial, challenge, and payment protections that must be reconciled with Production's existing data and objects before rollout.

## Observed schema deltas

### Tables present in Test but absent from Production

- `goal_transactions`
- `loan_transactions`

These are not safe to create in Production until the corresponding migration definitions, foreign keys, policies, indexes, triggers, and application dependencies have been reviewed together.

### Additional Test columns absent from Production

| Table | Test-only columns observed |
|---|---|
| `budgets` | `is_overall` (boolean NOT NULL DEFAULT false), `start_date` (date NULL), `end_date` (date NULL) |
| `loans` | `interest_rate` (numeric), `interest_rate_period` (text), `calculation_method` (text), `duration_months` (integer), `start_date` (date), `description` (text), `next_payment_date` (date) |
| `goals` | `contribution_receipts` (jsonb NOT NULL DEFAULT `{}`), `challenge_data` (jsonb NULL), `challenge_wallet_id` (uuid NULL), `image_url` (text NULL), `description` (text NULL) |
| `notifications` | `dedupe_key` (text NULL), `entity_id` (text NULL) |
| `subscriptions` | `color` (text NOT NULL DEFAULT `'#A791FF'`) |
| `transactions` | `financial_record_id` (uuid NULL), `financial_record_kind` (text NULL) |
| `wallets` | `credit_limit` (numeric NULL), `statement_day` (integer NULL), `due_day` (integer NULL) |

The Test catalog comparison also found one shared-column nullability difference: `budgets.category_id` is nullable in Test but NOT NULL in Production. No Production-only columns or tables were found in this comparison. The Test definitions, defaults, constraints, indexes, and backfill semantics must be reviewed from exact migration files before preparing any Production DDL. This is a catalog delta, not a ready-to-run migration.

## Constraints, indexes, policies, and trigger differences

A read-only live catalog comparison found:

| Object class | Expensa-Test | Production |
|---|---:|---:|
| Constraints | 162 | 132 |
| Indexes | 101 | 65 |
| RLS policies | 36 | 34 |
| Non-internal triggers | 20 | 16 |
| Foreign keys | 48 | 41 |

Important interpretation:

- Test replaces 14 legacy single-column foreign keys with owner-scoped composite foreign keys that include `user_id` (for example, transaction-to-wallet/category and bill-to-wallet/category relationships). Production still has the corresponding single-column references. This is a tenant-isolation hardening delta, not just a constraint rename.
- Test also has the new goal/loan history relationships and related owner-scoped constraints. Each FK replacement must be checked against existing Production orphan/cross-owner data before rollout.
- The four Test-only financial guard triggers are `guard_financial_payment_bill_writes`, `reject_paid_bill_insert`, `guard_financial_payment_transaction_writes`, and `keep_financial_payment_intact`. Production does not currently have these protections.
- The shared RLS policy expressions are semantically the same owner checks, but Test wraps `auth.uid()` in scalar SELECTs to avoid repeated per-row evaluation. Test has two additional owner policies for the new history tables.
- Index differences include the new history-table indexes, composite-FK coverage, and other Phase 1 indexes. Do not apply an index-only delta without first reconciling its owning constraint and table migration.

These catalog counts are evidence for planning only. They do not authorize applying the Test schema wholesale to Production.

## Phase 1 security and integrity evidence in Test

Previously verified on Test:

- 33/33 public tables have RLS enabled.
- 48/48 public foreign keys are indexed.
- 101/101 public indexes are valid.
- 162/162 constraints are validated.
- SECURITY DEFINER functions have pinned search paths.
- No anon EXECUTE grants remain on public functions.
- Deprecated `auth.role()` checks were removed from the reviewed public functions.
- Owner-scoped Storage policies exist for SELECT, INSERT, UPDATE, and DELETE in the private `expensa-media` bucket.

Latest read-only financial consistency checks returned zero anomalies for:
- Paid bills missing a payment transaction or having duplicate payment transactions.
- Unpaid bills with linked payment transactions.
- Bill payment amount mismatches and missing bill/loan parent references.
- Negative loan remaining balances, loan history/remaining-balance mismatches, and repayment amount-part mismatches.
- Nonpositive/invalid transactions, malformed transfers, reversal timestamp inconsistencies, and malformed financial-reference pairs.

These are data-state checks, not substitutes for authenticated negative-path, concurrency, or cross-user E2E tests.

## Function and EXECUTE-grant differences

A read-only public-function audit found:

| Metric | Expensa-Test | Production |
|---|---:|---:|
| Public functions | 24 | 8 |
| SECURITY DEFINER functions | 13 | 7 |
| SECURITY DEFINER without pinned search_path | 0 | 0 |
| Functions still using deprecated `auth.role()` | 0 | 6 |
| Functions executable by `anon` | 0 | 2 |

Production's six deprecated-role functions are five Telegram RPCs plus `create_ai_category_safe`. The Test migration that replaces Telegram role checks asserts exactly seven matching functions before changing them; Production currently has only five Telegram functions, so that Test migration must **not** be replayed unchanged there. The Production rollout needs an object-by-object replacement plan based on the functions that actually exist.

Production's two anon-executable functions are:
- `transfer_between_wallets`: SECURITY DEFINER and currently granted to anon/authenticated. Its body checks `auth.uid()` and raises for anonymous callers, but the anon EXECUTE grant is still unnecessary and must be revoked in a reviewed Production security stage.
- `handle_updated_at`: a non-definer trigger function with default anon/authenticated EXECUTE. It is intended to run only as a trigger and should not be exposed as an RPC.

Test has no anon-executable public functions; `transfer_between_wallets` remains intentionally callable by authenticated users/service role only. Although Production's SECURITY DEFINER functions all have pinned search_path settings, its Telegram functions still use `search_path=public, pg_temp` in several cases; compare and harden those exact functions rather than assuming Test's final state is already present.

## Production data and Storage preflight (read-only)

The current Production dataset is small, but it is not empty:

| Table | Rows | Preflight observation |
|---|---:|---|
| `goals` | 2 | No negative current amounts |
| `loans` | 1 | No negative remaining amount; wallet reference present |
| `transactions` | 4 | No nonpositive amount; no reversed row missing `reversed_at` |
| `bills` | 0 | No rows to backfill |
| `budgets` | 0 | No rows to backfill |

For all 14 existing Production relationships targeted by the owner-scoped FK migration (bills, budgets, subscriptions, transactions, loans, reminder logs, and Telegram-linked records), the read-only preflight found **zero orphan references and zero cross-owner references**. This is a favorable preflight result, not proof that future writes are safe; the composite constraints are still needed.

Storage differs materially: Production currently has **no** `expensa-media` bucket and no related `storage.objects` policies. Test has the bucket private, 5 MiB limit, JPEG/JPG/PNG/WebP allowlist, and four owner-folder policies (SELECT/INSERT/UPDATE/DELETE). The migration sequence must create the bucket and policies in the correct order, then ensure it is private; do not stop after the earlier migration that initially creates it public.

## Production rollout sequence (planning only; not executed)

1. **Freeze the target baseline.** Export and retain a Production schema snapshot, migration history, relevant object definitions, extension/version inventory, and backup/restore evidence. Confirm the exact deployed application commit and environment variables without exposing secrets.
2. **Build an explicit reconciliation map.** For every Test migration after the shared legacy baseline, classify each operation as already present in Production, safely additive, data-backfill dependent, privilege/policy change, function replacement, or destructive/behavior-changing. Do not infer equivalence from object names alone.
3. **Resolve migration history deliberately.** Choose a documented baseline/repair strategy for Production's legacy `0001`–`0011` history. Do not insert synthetic migration-history rows or mark migrations applied until the live object state is independently verified and the strategy is reviewed.
4. **Prepare data preflight queries.** Measure existing rows, nulls, duplicates, invalid enum/status values, orphan references, balance/payment inconsistencies, and backfill volume for every affected table. Define abort thresholds and rollback/forward-repair procedures.
5. **Stage additive schema first.** Add only reviewed columns/tables/indexes/constraints in dependency order. Backfill in bounded batches where required; validate before adding NOT NULL or unique constraints. Avoid long blocking index builds on live traffic.
6. **Stage security changes separately.** Review RLS policies, table grants, default privileges, function EXECUTE grants, SECURITY DEFINER ownership/search_path, and Storage policies. Test both allowed and denied requests with two real authenticated users before release.
7. **Deploy compatible application code.** Ensure the deployed app can operate safely across the transition window. Keep database and app rollout order explicit for any renamed/replaced RPC or changed write path.
8. **Verify and monitor.** Run schema assertions, payment/loan reconciliation, authenticated CRUD and negative tests, Storage lifecycle tests, Edge Function checks, and query-plan/performance checks. Monitor errors and financial consistency before considering cleanup.
9. **Rollback/restore gate.** Require a tested restore point and an operator-approved rollback or forward-fix plan before any Production DDL. A migration marked transactional is not a substitute for a verified backup.

## Release blockers still open

- Authenticated Test Storage upload under the current account, signed URL refresh/expiry, public URL denial, and cross-user isolation E2E.
- Authenticated payment authorization, direct-write denial, retry/idempotency, concurrency, transaction deletion/reversal, and challenge trigger-bypass E2E. The Test RPC now enforces the post-payment remaining-balance invariant; authenticated adversarial E2E is still required.
- Recovery/restore validation (currently constrained by Test plan capabilities).
- Representative production-like dataset and query-plan/performance assessment.
- Final per-migration Production reconciliation and approved execution/rollback plan.
- PR review and explicit merge authorization. PR #19 and PR #20 remain draft; this assessment does not authorize merging or deploying them.

## Hard safety boundary

Production remains read-only during this assessment. No Production migration, SQL write, data cleanup, account deletion, or deployment is authorized by this document.


## 2026-12-29 verification addendum

This addendum supersedes the earlier 42-entry Test migration count above. The earlier count was accurate at the time of that snapshot; the current Phase 1 branch and Test database now contain 43 timestamped migrations.

### Migration inventory and source alignment

- Enumerated the complete `supabase/migrations` directory on `phase1-migration-history-alignment`: 43 executable `.sql` files.
- Expensa-Test reports 43 applied migration records.
- Compared the 14-digit source filename versions against Test's recorded migration versions: 43/43 exact matches, zero missing versions, zero extra versions, and zero duplicate versions on either side.
- Two backup/incomplete files have non-`.sql` suffixes and are excluded from the executable migration set.
- Migration execution order is determined by the timestamp version, not the human-readable numeric prefix. In particular, the `0026` Telegram restriction file has a later timestamp than `0031`; this is not a duplicate version.
- The complete migration branch is still PR #19, open and draft. It has not been merged. GitHub Actions run #77 passed for the migration-code head before this documentation-only addendum; the addendum commit itself has not yet been validated by a new CI run. This does not authorize a merge or Production deployment.

### Additional Expensa-Test access-control verification

- All 33 public tables remain RLS-enabled.
- Under a simulated `authenticated` database role with a Test user's JWT subject, the visible wallet and category rows were exclusively that user's rows: 1 wallet and 16 categories visible; 0 foreign rows visible.
- The same authenticated-context query returned 0 foreign rows across 21 user-owned tables. Some tables have sparse or no records, so empty-table results are not treated as meaningful adversarial coverage.
- Four Test auth users and four distinct wallet owners and category owners exist, providing multiple tenant identities in the Test dataset.
- Effective function privilege inspection found 13 SECURITY DEFINER functions, all with pinned search paths; zero are executable by `anon` or `PUBLIC`. Two authenticated-callable SECURITY DEFINER RPCs remain intentional and have already passed the previously recorded negative ownership checks.
- The security advisor still reports the intentional service-role-only `telegram_processed_updates` table with RLS but no policy, the two authenticated SECURITY DEFINER RPCs, and disabled leaked-password protection. The password-protection setting was not changed.
- The performance advisor reports two unused indexes. No index was removed because the Test dataset is too small to establish that they are unnecessary.

### Latest Production security blockers

A fresh read-only Production security-advisor check still reports:
- Six public functions using deprecated `auth.role()` checks.
- `transfer_between_wallets` remains SECURITY DEFINER and executable by both `anon` and `authenticated`.
- `handle_updated_at` remains executable by `anon` and has a mutable search path; it is intended to be a trigger helper, not a public RPC.
- Production has seven SECURITY DEFINER functions; none lacks a configured search path, but several Telegram functions use a broader `public, pg_temp` search path.

The Test migration that replaces Telegram `auth.role()` checks has a hard precondition requiring exactly seven matching functions. Production currently has six, so this migration must not be applied unchanged. The legacy transfer RPC revocation also needs Production-specific review because the Test migration only revokes authenticated EXECUTE while Production currently exposes it to anon as well.

### Remaining gates — unchanged

- Authenticated Storage upload/download, signed URL expiry/refresh, public URL denial, and cross-user Storage isolation have not been exercised through the Storage API.
- Full authenticated financial retry/idempotency, concurrency, deletion/reversal, and challenge-trigger-bypass E2E remain open.
- Server backup configuration and a disposable restore drill remain unverified.
- Production migration reconciliation, reviewed forward-only migration plan, and approved execution/rollback plan remain open.
- PR #19 and the dependent app/security PRs remain unmerged. No Production changes were made.


### 2026-12-29 follow-up verification — Storage test coverage and public smoke test

- Added `src/test/mediaStorage.test.ts` with six focused unit tests covering allowed MIME types and the 5 MB limit, path extraction, signed URL generation, user-folder upload path and options, cleanup when signing fails, and object deletion path extraction.
- GitHub Actions run #110 passed on commit `5bcaff0ecd3732dca73cb84ddde20782953f32c2`. The run completed `npm ci`, `npm test`, `npm run build`, `npm audit --audit-level=high`, and the repository secret scan successfully. This is repository CI evidence, not live Storage API evidence.
- Read-only public browser smoke test on `https://ledger-c88p.onrender.com` completed at `2026-12-29T05:21:00Z`. Landing page rendered after an approximately 15-second Render cold start; the login/sign-up panel, Sign Up tab switch, and Google OAuth entry point rendered and navigated as expected. No credentials were entered, no forms submitted, and no test records created. Desktop only; deployed commit was not established.
- The public smoke test does not establish authenticated app behavior, database write/read correctness, Storage isolation, Telegram delivery, or Production readiness.

### Phase 1 gates that remain open

- Live authenticated Test Storage API lifecycle and cross-user denial, including upload/download, signed URL expiry/refresh, and public URL denial.
- Authenticated financial adversarial E2E for payment authorization, direct-write denial, retries/idempotency, concurrency, reversals/deletions, and challenge trigger-bypass behavior.
- Verified server backup configuration and disposable restore drill.
- Representative production-like data and query-plan/performance verification.
- Production-specific, forward-only migration reconciliation and reviewed rollback/restore plan. No Production changes are authorized.
- Final PR review and explicit user merge approval. PR #19 remains draft and unmerged.


### 2026-12-29 Test Storage policy inspection

- Confirmed the Test `expensa-media` bucket is private, has a 5,242,880-byte (5 MiB) upload limit, and allows only JPEG/JPG/PNG/WebP.
- Confirmed four `authenticated` Storage policies: SELECT, INSERT, UPDATE, and DELETE are scoped to the first folder matching `auth.uid()`; INSERT uses the same owner-folder check.
- A read-only inventory found one object in the bucket whose `owner_id` no longer matches any current `auth.users` row. Its object path is under that absent UUID's `avatars` folder. This is an orphaned Storage object candidate, not evidence of a cross-user policy leak. It was not deleted or modified.
- Authenticated-role SQL visibility probes for two current Test identities each returned zero visible objects. Because the only existing object belongs to a deleted/nonexistent auth identity, these probes do not prove positive owner-read or owner-write behavior, nor do they replace Storage API tests.
- Follow-up required: establish the intended retention/cleanup behavior for Storage objects after account deletion; safely remove the orphan only through the Storage API after confirming it is the disposable account's object; then create controlled media under two active Test accounts and verify owner access and cross-user denial through the real Storage API.


### 2026-12-29 financial schema and negative-path follow-up

- Re-inspected CHECK, UNIQUE, PRIMARY KEY, and FOREIGN KEY constraints for `transactions`, `bills`, `loans`, `loan_transactions`, `goal_transactions`, `goals`, and `wallets`. All returned constraints are validated. Positive amount, supported type/status/direction, nonnegative loan-history components, and same-owner composite references are enforced by the inspected constraints.
- Read-only financial-link integrity checks returned zero for: linked transactions missing kind or record ID, orphan bill/loan/challenge links, paid bills without a linked transaction, loan remaining balances above total, and loan-history balances above loan total.
- Additional negative-path checks against Expensa-Test, under an authenticated Test JWT subject, confirmed `apply_financial_payment` rejects a zero-amount payment as `Invalid payment`, a nonexistent bill as `Bill not found`, and an unsupported payment kind as `Unknown payment type`. Each rejection occurs before the function reaches its write path. No financial records were created or changed.
- Rechecked public table RLS inventory: 33/33 tables have RLS enabled. `telegram_processed_updates` is the only table with zero policies; it is intentionally restricted to service-role access, and prior effective-privilege checks confirmed anon/authenticated cannot read or insert. The other 32 tables have one or more policies.
- This is catalog and negative-path evidence only. It does not replace valid authenticated payment E2E, concurrent payment/retry tests, or two-user API-level isolation tests.


### 2026-12-29 backup capability verification — account plan

- Queried Supabase organization metadata for the organization containing both Expensa projects. The organization is on the **Free** tier; both Expensa-Test and Expensa are in this same organization.
- Supabase's current Database Backups documentation states scheduled daily backups are provided for Pro, Team, and Enterprise projects; Free-tier projects should regularly export data with Supabase CLI `db dump` and maintain off-site backups. The Production Checklist also states downloadable database backups are not available for Free Plan projects. Therefore, no scheduled/downloadable platform backup or restore drill can be claimed for these projects from the current plan.
- No backup export was run in this session: it requires an authorized local CLI/connection workflow and secure handling of database credentials, which must not be supplied in chat. No restore was attempted. The connected Supabase tool's `restore_project` action is not an acceptable substitute because it targets a project directly and would be destructive.
- Safe recovery gate: obtain a secure local `supabase db dump` export using credentials held only on the user's machine; store encrypted/off-site with restricted access; restore into a separate disposable project or local Supabase instance using the documented CLI restore flow; compare schema, key table counts, constraints, functions, RLS and Storage metadata; separately export Storage objects because database backups do not include Storage API object bytes.
- **Backup/restore remains a release blocker** until a real dump and isolated restore verification are recorded. Do not enable paid PITR or create a new billable project without explicit cost approval.
- References: [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups), [Supabase Production Checklist](https://supabase.com/docs/guides/deployment/going-into-prod), [Restore a downloaded backup locally](https://supabase.com/docs/guides/local-development/restoring-downloaded-backup).

### 2026-12-29 current advisor snapshot

- Expensa-Test advisor checks are complete. Remaining warnings include leaked-password protection disabled and two authenticated SECURITY DEFINER RPCs that are intentionally callable and have already been reviewed for pinned search_path and explicit ownership checks. Two unused-index notices are informational; no index was removed.
- Production advisor checks are complete but not clean: the anonymous-executable `transfer_between_wallets` SECURITY DEFINER RPC remains a security blocker, the same leaked-password protection warning remains, and multiple RLS init-plan performance warnings remain. Production was inspected read-only only; no advisor remediation or migration was applied.
- The Production security remediation must be tailored to its actual six deprecated `auth.role()` functions (not the seven-function Test migration precondition), and must explicitly revoke the anonymous transfer RPC grant. Prepare and review a forward-only Production-specific migration before any separately approved deployment.


### 2026-12-29 Production SECURITY DEFINER inventory — read-only

- Requeried Production function definitions and effective grants. Exactly six public functions still contain `auth.role()`: `apply_telegram_transaction_action`, `confirm_telegram_receipt`, `confirm_telegram_transaction`, `create_ai_category_safe`, `save_telegram_transaction_instant`, and `undo_telegram_transaction`.
- All six are SECURITY DEFINER. The current effective privilege check returned `anon_execute=false` and `authenticated_execute=false` for each. Their configured search_path values vary: two still use `public, pg_temp`; the others use `pg_catalog, public`.
- Separately inspected the Production `transfer_between_wallets` definition. It is SECURITY DEFINER with `search_path=public`, and effective privileges currently show `anon_execute=true` and `authenticated_execute=true`. The body rejects a null `auth.uid()` and scopes both wallet updates to that user, but anonymous EXECUTE is still an unnecessary exposed grant and the function's search_path should be pinned more narrowly.
- Production-specific migration design must account for the six-function count and exact signatures, update only the six verified function definitions while preserving their current behavior, pin safe search paths, and revoke `EXECUTE` on `transfer_between_wallets(uuid,uuid,numeric,text,timestamptz)` from `anon`. Keep authenticated EXECUTE only if the app requires it. Add post-migration privilege and negative authorization assertions.
- No Production SQL changes were made. This is a migration-design input, not a completed remediation.


### 2026-12-29 Production vs Expensa-Test table/column schema comparison

A fresh read-only comparison of the Supabase verbose table inventories found 33 public tables in Expensa-Test and 31 in Production. The following differences are confirmed. This comparison covers table presence and column name/type/nullability/default/check metadata; it does not claim complete index, policy, trigger, function, or constraint equivalence.

**Tables present in Test but absent in Production**
- `public.goal_transactions`
- `public.loan_transactions`

**Column-level differences (Test has the listed additions unless noted)**
- `public.budgets`: Test adds `end_date`, `is_overall`, and `start_date`; `category_id` is nullable in Test but NOT NULL in Production.
- `public.goals`: Test adds `challenge_data`, `challenge_wallet_id`, `contribution_receipts`, `description`, and `image_url`.
- `public.loans`: Test adds `calculation_method`, `description`, `duration_months`, `interest_rate`, `interest_rate_period`, `next_payment_date`, and `start_date`.
- `public.notifications`: Test adds `dedupe_key` and `entity_id`; Test's `kind` CHECK permits `goal`, `loan`, `debt`, and `transaction` in addition to Production's `bill`, `budget`, and `system`.
- `public.subscriptions`: Test adds `color`.
- `public.transactions`: Test adds `financial_record_id` and `financial_record_kind`.
- `public.wallets`: Test adds `credit_limit`, `due_day`, and `statement_day`.

These are not safe to apply blindly to Production. In particular, the nullable budget category change and new transaction/loan/goal relations need data impact, application compatibility, FK/index/RLS/policy/trigger and migration-order review. Production still has only 11 legacy migration-history entries while Test has 43 aligned executable migrations. A complete forward-only Production reconciliation plan remains a release gate; no Production DDL was executed.

### 2026-12-29 CI follow-up

- GitHub Actions run #115 for commit `e8d7aec5ecb6e118d267278f896b649bd58d7905` completed successfully: dependency install, tests, build, audit and secret scan all passed.
- Run #116 for the next documentation commit `4001456682259d5d97ebc6989e212e9ace9824f3` is in progress; at the latest check, `npm ci` passed and `npm test` was running. No outcome is claimed yet.
