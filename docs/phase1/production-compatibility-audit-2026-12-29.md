# Expensa Production compatibility audit — 2026-12-29

## Scope and safety

This is a read-only inventory of the Expensa-Test and Production Supabase projects, compared with the repository's `main` branch. No Production or Test database, Auth, Storage, Edge Function, secret, or configuration writes were performed. This document is evidence for planning only; it is not an instruction to apply migrations.

Projects:
- Test: `regakrllhpzmoqcpkild`
- Production: `mjtibponumrybuddbtph`

## Findings

### 1. Migration history is materially behind

Production has 13 recorded migrations: the legacy versions `0001`–`0011` and two narrowly scoped Production security migrations. Test has 50 recorded migrations, including the Phase 1 integrity/security changes and one unrecovered version `20261229082733`.

The current repository contains the later application migrations, but Production's recorded history does not show them. Do not resolve this by editing migration history or applying a bulk migration chain: the live schema has drift, and the missing Test migration source remains unrecovered.

### 2. Public schema drift

Direct `information_schema.columns` comparison found:
- Production: 31 public tables and 306 columns.
- Test: 33 public tables and 354 columns.
- 48 Test columns are absent from Production; no Production-only public columns were found in this comparison.

The absent items include:
- Entire `goal_transactions` and `loan_transactions` tables (11 and 12 columns respectively).
- `goals`: `contribution_receipts`, `challenge_data`, `challenge_wallet_id`, `image_url`, `description`.
- `loans`: interest rate/calculation fields, duration, start/next-payment dates and description.
- `budgets`: overall flag and date range.
- `transactions`: financial-record linkage fields.
- `wallets`: credit limit, statement day and due day.
- Additional notification deduplication and subscription color fields.

This is a compatibility blocker for current application features that rely on these columns/tables.

### 3. Current application RPCs are absent in Production

The following 10 required RPC names/signatures are present in Test but absent in Production:
- `apply_ledger_transaction`
- `apply_financial_payment`
- `create_financial_record`
- `edit_financial_record`
- `delete_financial_record`
- `apply_goal_contribution` (three overloads in Test)
- `create_goal_record`
- `delete_empty_goal`
- `apply_saving_challenge`
- `delete_saving_challenge`

The repository's current transaction-write path calls `apply_ledger_transaction`. Therefore, Production compatibility for current financial write flows is not established. Do not infer safety from the existence of legacy tables or RPCs.

### 4. Trigger drift

The catalog comparison found 25 public triggers in Test and 16 in Production. Test-only triggers include financial-payment write guards, paid-bill insert rejection, linked financial-record deletion protection, and linked payment transaction protection. These are integrity controls, not optional cosmetic drift.

### 5. Numeric integrity and foreign-key index drift

- Production has zero check constraints with the `_not_nan` suffix; Test has 33 validated NaN-rejection checks. Production's existing ordinary range checks do not reliably reject PostgreSQL numeric `NaN`, so this is a financial-data integrity gap.
- Production has 41 public foreign keys, of which 17 lack a matching leading-column index in the inspected catalog. Test has 48 public foreign keys and zero uncovered foreign keys.
- These gaps should be addressed only through a reviewed, staged migration plan after backup/restore verification. Do not blindly apply Test-only constraint or index DDL to Production.

### 6. Edge Function deployment inventory differs

Observed active Production Edge Functions:
- `amfi-nav-sync`, `telegram-budget-alerts`, `telegram-link`, `telegram-webhook`, `telegram-report`, `amfi-nav`, `telegram-receipt-confirm`, `telegram-disconnect`, `telegram-receipt-analyze`.

Observed active Test Edge Functions:
- `delete-account` only.

Repository `main` also contains `delete-account`, `process-reminders`, and `send-push` function directories, among others. The live inventory therefore does not establish a complete, aligned deployment in either environment. Production does not currently list `delete-account`; Test does not list the Production Telegram/AMFI functions. Before any deployment, reconcile each function's source, secrets, schedules/webhooks, JWT setting, and runtime dependencies. Never blindly deploy or disable functions based only on directory names.

### 7. RLS status

All 31 Production public tables observed have RLS enabled. Test additionally has the two missing transaction-history tables with RLS enabled and owner-scoped policies. Existing Production policy names broadly match the shared-table baseline, but this inventory did not simulate authenticated cross-user access and does not prove policy behavior.

## Required safe next steps

1. Obtain and verify a full Production backup plus a successful isolated restore before any broad schema or data migration.
2. Build a reviewed, ordered Production migration plan from the actual Production catalog and current repository source; do not apply the Test migration history as a blind batch.
3. Reconcile and test each current-app RPC and its grants, ownership checks, search_path, triggers, and constraints in an isolated environment first.
4. Reconcile Edge Function source and configuration (JWT verification, secrets, schedules, webhooks, and dependencies) separately from SQL migrations.
5. Complete real two-account Storage isolation and signed-URL expiry/refresh tests in Test when a fresh disposable test identity is available.
6. Recover the original source for Test migration `20261229082733`; do not fabricate a replacement or alter migration history.

## Conclusion

Production is **not demonstrated to be compatible with the current repository application**. The observed gaps include missing current RPCs, 48 missing public columns, two missing tables, integrity-trigger drift, 33 absent NaN guards, and 17 uncovered foreign keys. No Production changes are recommended until backup/restore and a staged migration/deployment plan are verified.
