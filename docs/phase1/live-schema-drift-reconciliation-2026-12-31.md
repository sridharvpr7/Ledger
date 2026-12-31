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
| Public user triggers | 25 | 25 | Both history guards now present in Production |
| Public constraints | 199 | 199 | Investment amount guards now present in both environments |
| Public indexes | 100 | 118 | Counts differ; Production indexes are all valid/ready; definitions need separate comparison |
| Visible public routines | 29 | 24 | Namespace/privilege differences; see below |

The matching public column-set hash supersedes the earlier 2026-12-29 observation that Production lacked 46 current-app columns. That older finding is stale as of this catalog snapshot. Matching column names/counts do not prove type, default, generated expression, privilege, trigger, or behavior parity.

## Goal and loan history trigger rollout — 2026-12-31

At the original comparison snapshot, Test had two additional history guards. Following the user's explicit Production-change authorization, a Production-specific additive migration was applied:

- Migration name: `prod_phase1_preserve_goal_loan_history`
- Recorded Production version: `20261231083616`
- Repository migration: `supabase/migrations/20261231083616_prod_phase1_preserve_goal_loan_history.sql`
- Preflight: `goal_transactions` and `loan_transactions` each had zero rows.
- Postflight: both BEFORE DELETE triggers are enabled; both trigger functions are SECURITY DEFINER with pinned `search_path = pg_catalog, public, auth`; direct EXECUTE is revoked from PUBLIC, anon and authenticated.
- No application rows were inserted, updated, or deleted.

Production and Test now both have 25 public user triggers. The linked-financial-record behavior exists in both environments, but its helper is namespaced differently: Test references `public.keep_linked_financial_record()`, while Production references `expensa_private.keep_linked_financial_record()`. Preserve this distinction; do not move the Production function without reviewing its grants, body and dependencies.

The new guards block ordinary deletion of a goal/loan with history while the owning Auth user still exists. They deliberately allow Auth-user deletion cascades after the Auth row is removed. They do **not** yet revoke authenticated direct writes to the history tables or direct parent updates/deletes; those require coordinated application/RPC hardening and runtime tests.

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

A fresh routine-definition comparison after the history-trigger rollout shows:

- Production and Test both now have the goal/loan history trigger functions.
- Test has `apply_loan_adjustment(uuid, uuid, text, numeric, text)`. A Production-specific counterpart was added in migration `20261231084250`; it is SECURITY DEFINER with pinned `search_path`, EXECUTE granted to authenticated only, and a rollback-only runtime probe verified interest addition, retry idempotency, negative principal adjustment, conflicting operation-ID rejection, and below-zero balance rejection.
- Both environments now have `apply_saving_challenge_impl(uuid, jsonb)` plus an owner-checked SECURITY DEFINER `apply_saving_challenge(uuid, jsonb)` wrapper. Production migration `20261231084450` applied the private-implementation/wrapper split and challenge transaction authorization.
- The linked-record helper exists in Production under `expensa_private` and in Test under `public`; this is a namespace difference, not an absent behavior.
- Production now matches Test for the primary goal contribution and delete RPC security posture. Production `edit_financial_record` was updated in migration `20261231084726` to SECURITY DEFINER with explicit owner checks, row locking, optimistic concurrency, and pinned search_path. The linked-record helper remains the one public-routine namespace difference.

Production and Test now have matching authenticated grants for `goals` and `goal_transactions`: goals SELECT/INSERT plus metadata-only UPDATE; goal_transactions SELECT only. For loans, Production now grants SELECT/INSERT/DELETE on `loans` and SELECT/INSERT on `loan_transactions`; Test grants SELECT/INSERT/DELETE on loans and SELECT only on loan_transactions. The remaining Production-only direct INSERT on loan_transactions is intentionally transitional because current main still writes interest/adjustment history directly; PR #67 changes the client to `apply_loan_adjustment`. Revoke INSERT only after that client change is merged/deployed and verified.

PRs #67, #69, #70, and #71 remain open/unmerged. Production-specific counterparts have now been applied and recorded separately in PRs #77, #78, #80, #81, #82, and #83. These Production migrations are not a substitute for merging the coordinated application changes or running full browser/device E2E.

## Safe next actions

1. The user has explicitly authorized scoped Production changes. Continue with additive, preflighted hardening where data-preservation risk is low; keep destructive account/Storage tests and irreversible migrations gated on a verified isolated restore and recovery path.
2. Before any Production migration, review the complete ordered migration chain and current Production data against each exact SQL migration; do not replay the Test migration history as a linear sequence.
3. PR #67/#69/#70/#71 and the Production-specific migration PRs remain open/unmerged. Their Production counterparts have been applied under the user's authorization, but merge/deploy remains a separate approval gate. Passing CI and rollback-only probes do not prove browser/device E2E.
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


## Latest trigger-definition comparison — 2026-12-31

After Production migration `20261231083616`, both environments have 25 enabled public user triggers. The two history guards are now present in both:

- `goals.keep_goal_history_intact` — BEFORE DELETE, SECURITY DEFINER, pinned `search_path = pg_catalog, public, auth`.
- `loans.keep_loan_history_intact` — BEFORE DELETE, SECURITY DEFINER, pinned `search_path = pg_catalog, public, auth`.

The linked bill/goal/loan triggers exist in both environments. Their helper schema differs: Test calls `public.keep_linked_financial_record()`; Production calls `expensa_private.keep_linked_financial_record()`. Do not move the Production helper without reviewing its grants, body and dependencies.

The earlier 25-vs-23 trigger snapshot is superseded by the verified Production migration and postflight above.


## Post-history-trigger catalog verification — 2026-12-31

A fresh read-only catalog check after Production migrations `20261231083422` and `20261231083616` confirms Test and Production now both have 33 public tables, 354 columns, 48 foreign keys, 36 policies, 33 RLS-enabled tables, 25 public user triggers, and 199 public constraints. Production has 118 valid/ready public indexes versus 100 in Test; index names/definitions and workload suitability remain a separate review.

Production migration history now contains 56 records; Test contains 66. The histories remain environment-specific. The two additive Production migrations changed schema objects only and did not change application data.


### Rollback-only Production behavior probe — 2026-12-31

A synthetic PostgreSQL transaction inserted one disposable goal plus contribution-history row and one disposable loan plus repayment-history row under an existing Auth identity. Direct parent DELETE attempts were each rejected with the expected history-guard exception. The enclosing transaction was rolled back. A follow-up query confirmed zero probe goal, loan, or history rows remain.

This verifies the two parent-delete guards at the PostgreSQL runtime boundary. It does not test the Auth-user deletion cascade branch, authenticated REST authorization, or the still-open direct history-table write privileges.


### Rollback-only Production investment constraint behavior probe — 2026-12-31

A synthetic transaction attempted negative fees and negative total amounts independently for both mutual-fund and stock transaction tables. Each insert was rejected by its exact named non-negative CHECK constraint. The outer transaction was rolled back, and a follow-up query confirmed zero probe rows remain. This validates the four new constraints at the PostgreSQL runtime boundary without changing application data.


## Production atomic loan adjustment rollout — 2026-12-31

- Migration name: `prod_phase1_persist_loan_adjustments`
- Recorded Production version: `20261231084250`
- Repository migration: `supabase/migrations/20261231084250_prod_phase1_persist_loan_adjustments.sql`
- Preflight: `loan_transactions` had zero rows.
- The principal amount constraint now permits a negative principal component only when `tx_type = 'adjustment'`; it is validated.
- `apply_loan_adjustment(uuid,uuid,text,numeric,text)` is SECURITY DEFINER with `search_path = pg_catalog, public, auth`; EXECUTE is granted to authenticated only (not anon, PUBLIC or service_role).
- Rollback-only SQL probe verified interest addition, idempotent retry, negative principal adjustment, conflicting operation-ID reuse rejection, and below-zero balance rejection. The transaction was rolled back and zero probe rows remained.

This adds the Production RPC but does not revoke direct INSERT on `loan_transactions` or direct UPDATE/DELETE on `loans`. Current main still writes loan adjustment rows directly; PR #67 updates the client to call the RPC. Revoke those direct privileges only after the matching client change is merged/deployed and runtime E2E passes.


## Latest Production goal/challenge/loan security reconciliation — 2026-12-31

Following Production migrations `20261231084450`, `20261231084522`, `20261231084726`, and `20261231084910`:

- Authenticated grants for goals and goal_transactions now match Test. Goal balance/history writes are behind owner-checked RPCs; only metadata columns remain directly updateable.
- `apply_goal_contribution` primary overload is SECURITY DEFINER, owner checked, pinned search_path, and writes wallet balance, goal balance, receipt and history atomically.
- `apply_saving_challenge` is an owner-checked SECURITY DEFINER wrapper around a non-client-executable implementation. The private payment-authorization contract now permits `challenge`.
- `delete_empty_goal` is SECURITY DEFINER and rejects funded goals.
- `edit_financial_record` is SECURITY DEFINER, owner checked, row-locked, optimistic-concurrency protected, and validates loan balance consistency.
- Production loan table grants are reduced to the minimum needed by current main. The only remaining intentional difference is direct authenticated INSERT on `loan_transactions`, pending PR #67's client update to the new RPC.
- Rollback-only authenticated-role SQL probes verified goal contribution atomicity/idempotency, negative-balance confirmation and credit-card exception; saving-challenge create/save/undo and idempotent retries; loan edit owner/concurrency/balance checks; and direct-write denials. All probes were rolled back and follow-up queries confirmed zero probe rows.
- Production migration history now contains 61 records; Test has 66. Public function counts are 28 in Production and 29 in Test, primarily due to the linked-record helper namespace difference.

These are PostgreSQL-level rollback probes, not real PostgREST/browser tests. Two-user REST isolation, actual UI flows, Auth account deletion cascade, and cross-device synchronization remain separate release gates.


### Authenticated goal deletion behavior probe — 2026-12-31

A rollback-only authenticated-role probe verified `delete_empty_goal` successfully deletes an empty goal and rejects a funded goal with the expected `Funded goals cannot be deleted` exception. The enclosing transaction was rolled back; follow-up confirmed zero probe goals remain.
