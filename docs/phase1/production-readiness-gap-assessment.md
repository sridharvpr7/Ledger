# Phase 1 Production Readiness — Read-Only Gap Assessment

Assessment date: 2026-12-28  
Scope: Expensa-Test (`regakrllhpzmoqcpkild`) compared with Production (`mjtibponumrybuddbtph`).  
Safety: This document records inspection only. No Production schema, data, auth settings, storage objects, or migrations were changed.

## Executive result

Production is **not ready for a blind migration replay or `db push`**.

- Test: 33 public tables; Production: 31 public tables.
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
| `budgets` | `is_overall`, `start_date`, `end_date` |
| `goals` | `contribution_receipts`, `challenge_data`, `challenge_wallet_id`, `image_url`, `description` |
| `notifications` | `dedupe_key`, `entity_id` |
| `subscriptions` | `color` |
| `transactions` | `financial_record_id`, `financial_record_kind` |
| `wallets` | `credit_limit`, `statement_day`, `due_day` |

The Test definitions, defaults, nullability, constraints, indexes, and backfill semantics must be read from the exact migration files before preparing any Production DDL. The table above is a detected column-name delta, not a ready-to-run migration.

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
