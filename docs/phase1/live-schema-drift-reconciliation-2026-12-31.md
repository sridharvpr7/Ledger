# Live Test / Production schema drift addendum — 2026-12-31

## Scope and method

Read-only catalog comparison of Expensa-Test (`regakrllhpzmoqcpkild`) and Expensa Production (`mjtibponumrybuddbtph`) on 2026-12-31. No SQL writes, Auth/Storage operations, migration replay, or configuration changes were performed.

The comparison uses PostgreSQL catalogs and `information_schema`; it does not prove application-level behavioral parity or validate a Production rollout.

## Current structural baseline

| Catalog item | Test | Production | Result |
|---|---:|---:|---|
| Public base tables | 33 | 33 | Same count |
| Public columns | 354 | 354 | Exact sorted column-set hash match: `cd813de95590fb7649a5c34e4f43dcfd` |
| Public foreign keys | 48 | 48 | Same count |
| Public policies | 36 | 36 | Same count |
| Public RLS-enabled tables | 33 | 33 | Same count |
| Public user triggers | 25 | 23 | Two Test-only history guards |
| Public constraints | 199 | 199 | Investment amount guards now present in both environments |
| Public indexes | 100 | 118 | Counts differ; Production indexes are all valid/ready; definitions need separate comparison |
| Public constraints | 199 | 195 | Four Test-only investment constraints |
| Visible public routines | 29 | 24 | Namespace/privilege differences; see below |

The matching public column-set hash supersedes the earlier 2026-12-29 observation that Production lacked 46 current-app columns. That older finding is stale as of this catalog snapshot. Matching column names/counts do not prove type, default, generated expression, privilege, trigger, or behavior parity.

## Exact trigger differences

Test has two additional user triggers:

- `goals.keep_goal_history_intact` → `public.keep_goal_history_intact()`
- `loans.keep_loan_history_intact` → `public.keep_loan_history_intact()`

The corresponding trigger functions and triggers were not found in Production. These protect funded goal contribution history and loan repayment/adjustment history from deletion while the owning Auth user still exists; account-erasure cascades are deliberately allowed by the Test implementations.

The linked-financial-record trigger behavior exists in both environments, but the function is namespaced differently: Test references `public.keep_linked_financial_record()`, while Production references `expensa_private.keep_linked_financial_record()`. Do not treat this namespace difference as a missing trigger or move the Production function without reviewing its grants, body, and dependencies.

## Investment constraint rollout — 2026-12-31

The four non-negative fee/total constraints from PR #71 were initially Test-only. Following the user's explicit Production-change authorization, a Production-specific additive migration was applied:

- Migration name: `prod_phase1_investment_amount_guards`
- Recorded Production version: `20261231083422`
- Repository migration: `supabase/migrations/20261231083422_prod_phase1_investment_amount_guards.sql`
- Preflight: both Production investment transaction tables had zero rows; negative/NaN fees and totals were all zero.
- Postflight: all four constraints exist and report `convalidated = true`.
- No application rows were inserted, updated, or deleted.

The same four constraint names are now present in Test and Production. PR #71 remains open/unmerged for the Test-side code/migration review; do not treat this Production-specific migration as permission to merge or replay its Test migration blindly.

## Routine differences relevant to the current PR chain

The Test public routine set includes:

- `apply_loan_adjustment(uuid, uuid, text, numeric, text)`, an authenticated/service-role SECURITY DEFINER atomic loan-adjustment RPC, supplied by PR #67 migration `20261231001500_phase1_persist_loan_adjustments.sql`.
- `apply_saving_challenge_impl(uuid, jsonb)`, a private implementation renamed by PR #70 migration `20261231051836_phase1_protect_goal_balances_and_delete_history.sql`; the migration replaces the former public write path with an owner-checked wrapper. Production retains its earlier routine state and does not have this renamed helper.
- `public.keep_goal_history_intact()` and `public.keep_loan_history_intact()`, the two Test-only history-trigger functions described above.

The linked-record function is not absent from Production: its implementation is in `expensa_private`, not `public`. The routine counts alone therefore must not be interpreted as a list of five missing features.

Relevant PRs #67, #69, #70, and #71 are still open/unmerged in this audit snapshot. Their Test-only migrations and CI evidence do not authorize Production rollout. The loan-history trigger is defined in PR #69 migration `20261231005500_phase1_lock_loan_balance_and_history_deletion.sql`; the goal-history trigger and saving-challenge wrapper/helper are in PR #70.

## Safe next actions

1. Keep Production read-only until the user explicitly approves a specific rollout after a verified isolated restore and recovery path.
2. Before any Production migration, review the complete ordered migration chain and current Production data against each exact SQL migration; do not replay the Test migration history as a linear sequence.
3. For PR #67/#69/#70/#71, preserve their current draft/open state until the required review and user authorization. Passing CI and Test-only probes are not Production approval.
4. Continue runtime E2E in Test for loan adjustments, goal history protection, challenge save/undo, and investment amount validation. Do not substitute catalog checks for behavioral tests.
5. Keep unresolved Test migration-source parity for `20261229082733` separate; this addendum does not recover or repair its missing original SQL.

## Safety record

- Read-only SQL catalog queries only.
- No Production or Test database writes.
- No Auth users, Storage objects, or application data changed.
- No PR merged, deployment performed, or release created.


## Production investment-table data preflight — 2026-12-31

A separate read-only query of Production returned zero rows in both `public.user_mutual_fund_transactions` and `public.user_stock_transactions` at the time of inspection. Negative-fee, NaN-fee, negative-total, and NaN-total counts were all zero because both tables were empty.

This is a point-in-time observation, not a guarantee that the tables will remain empty. It does not authorize applying PR #71's constraints to Production; the rollout still requires explicit approval and a verified recovery path.


## Column-definition parity check — 2026-12-31

A second read-only comparison hashed the sorted full public column definitions, including data type, underlying PostgreSQL type, nullability, defaults, identity metadata, and generated-column metadata. Test and Production both returned 354 columns and the same full-definition hash: `904c7704700f1e49340fb63cc5317090`.

This is stronger evidence than matching column names alone. It still does not establish parity for constraints, indexes, policies, triggers, function bodies, grants/default privileges, extensions, Edge Functions, secrets, or runtime behavior; those remain separate audit dimensions.


## Trigger-definition comparison — 2026-12-31

A read-only comparison of every non-internal trigger on `public` tables confirmed that all listed triggers are enabled in both environments. The two Test-only history-protection triggers are specifically:

- `goals.keep_goal_history_intact` — BEFORE DELETE, invokes `public.keep_goal_history_intact()`, SECURITY DEFINER.
- `loans.keep_loan_history_intact` — BEFORE DELETE, invokes `public.keep_loan_history_intact()`, SECURITY DEFINER.

They are absent from Production. This corroborates the 25-vs-23 trigger count and the corresponding Test-only functions; it is not merely a naming/count artifact.

The `keep_linked_bill`, `keep_linked_goal`, and `keep_linked_loan` triggers exist in both environments and are enabled. Their only observed definition difference is the helper schema: Test calls `public.keep_linked_financial_record()`; Production calls `expensa_private.keep_linked_financial_record()`. Preserve this distinction in rollout review rather than treating these three triggers as missing in Production.

No trigger, function, migration, or data was changed by this comparison.


## Fresh Production reconciliation addendum — 2026-12-31

A fresh read-only catalog pass after the additive investment migration confirms:

- Production and Test each have 33 public tables, 354 public columns, 48 public foreign keys, 36 public policies, and 33 RLS-enabled public tables.
- Public constraint counts are now 199 in both environments.
- Public user-trigger counts remain 25 in Test and 23 in Production; the two missing Production triggers are still `goals.keep_goal_history_intact` and `loans.keep_loan_history_intact`.
- Public index counts are 100 in Test and 118 in Production. Production reports 118 valid and ready indexes; count parity is not a correctness target, and definitions/usage must be compared before index changes.
- The `expensa-media` bucket exists in both environments. Production currently has zero objects; Test has one object. Do not delete the Test object without confirming its owner/provenance.
- Production migration history now has 55 records; Test has 66. These are environment-specific chains, not a linear replay list.
- Production `user_mutual_fund_transactions`, `user_stock_transactions`, `goal_transactions`, and `loan_transactions` were empty at the read-only preflight point. This lowers data-backfill risk for additive guards/triggers but does not replace a restore drill or behavioral tests.

The two history-protection triggers remain the next Production schema delta requiring a dedicated review of the current Production function/trigger dependencies, privilege changes, account-erasure cascade semantics, and a recovery plan. No trigger or RPC was changed in this pass.
