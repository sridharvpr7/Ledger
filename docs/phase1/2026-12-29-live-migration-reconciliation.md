# Expensa live migration reconciliation — 2026-12-29

## Scope and safety

Read-only comparison of GitHub `main` migration filenames with live Supabase migration histories. No SQL, migration history, Auth users, Storage objects, project settings, or Production resources were changed.

## Current counts

| Source | Count |
|---|---:|
| GitHub `main` executable `.sql` migration files | 55 |
| Non-executable migration-directory backup artifacts | 2 |
| Expensa-Test recorded migrations | 50 |
| Expensa Production recorded migrations | 13 |

The two non-executable artifacts are the `0009...before-hardening` file and the `0010...incomplete...bak` file. They must not be treated as migrations.

## Test history reconciliation

Test records migration version `20261229082733`, name `phase1_integrity_nan_linked_delete_storage_session`, but no file with that version exists in the inspected `main` migration directory. Its effects were previously catalog-reconstructed in the existing audit note; that reconstruction is not the original SQL and must not be replayed as a substitute.

Three further Test history/source timestamp discrepancies need explicit mapping before parity can be claimed:

- Test `20261229125132_upgrade_atomic_telegram_receipt_rpc`; repository source currently names the corresponding file `20261229133000_upgrade_atomic_telegram_receipt_rpc.sql`.
- Test `20261229125222_normalize_telegram_rpc_role_checks_and_search_path`; repository source currently names the corresponding file `20261229140000_normalize_telegram_rpc_role_checks_and_search_path.sql`.
- Test `20261229130759_market_chart_provider_preferences`; repository source currently names the corresponding file `20261229190000_market_chart_provider_preferences.sql`.

These may represent applied SQL whose filenames were subsequently renamed/re-timestamped, but that cannot be assumed without comparing file contents and catalog effects. Do not use `migration repair`, edit `supabase_migrations.schema_migrations`, or reapply any of these files merely to make the lists look aligned.

## Production history reconciliation

Production records legacy versions `0001`–`0011` plus two timestamped security migrations (`20261229083634` and `20261229083645`). Its history does not establish application of the later current-app schema, financial integrity, RPC, Storage, RLS, or privilege migrations present in the repository.

The current repository also contains explicitly Production-oriented migration files for RLS initplan optimization, numeric NaN guards, FK index coverage, table privilege hardening, browser TRUNCATE revocation, and challenge-delete JWT role checking. Their presence in Git is not evidence that they have been applied to Production.

## Required next actions

1. Compare the three renamed Test migration SQL files against their applied-history names and catalog effects; preserve original applied history.
2. Recover the exact source of `20261229082733` from Git history, local backups, or authoring records. Do not fabricate SQL.
3. Build a migration dependency graph and a Production-only ordered plan from actual catalog state; explicitly map the legacy `0001`–`0011` baseline to the timestamped source files.
4. Reconcile data-preserving DDL and RPC/function grants in an isolated restore before any Production rollout.
5. Keep Production read-only until a full backup and successful isolated restore are verified.

## Conclusion

Migration parity is **not established**. The latest inventory is 55 executable repository SQL files, 50 Test history records, and 13 Production history records. Counts alone are not a safe basis for replay: the legacy baseline, renamed Test migrations, missing Test source, and live schema drift require content-level reconciliation.


## Content-level reconciliation of the three timestamp mismatches

The source files were compared with the merged PRs that introduced them and the current Test catalog. The migration history records the applied versions below; the source filenames were later timestamped differently. The evidence supports a content mapping, but Supabase migration history stores no SQL checksum, so this is not a byte-for-byte proof of the SQL originally submitted to the database.

| Test history version | Recorded name | Current source file | Corroborating PR / live evidence |
|---|---|---|---|
| `20261229125132` | `upgrade_atomic_telegram_receipt_rpc` | `20261229133000_upgrade_atomic_telegram_receipt_rpc.sql` | [PR #44](https://github.com/sridharvpr7/Ledger/pull/44) contains both the atomic 10-argument implementation and safe 9-argument compatibility wrapper. Current Test catalog has both overloads, both SECURITY DEFINER with pinned `pg_catalog, public` search_path, EXECUTE denied to anon/authenticated and allowed to service_role. |
| `20261229125222` | `normalize_telegram_rpc_role_checks_and_search_path` | `20261229140000_normalize_telegram_rpc_role_checks_and_search_path.sql` | [PR #45](https://github.com/sridharvpr7/Ledger/pull/45) documents the guarded migration and Test no-op validation. Current Test catalog reports zero remaining `auth.role()` references across the six target RPC names. |
| `20261229130759` | `market_chart_provider_preferences` | `20261229190000_market_chart_provider_preferences.sql` | [PR #47](https://github.com/sridharvpr7/Ledger/pull/47) includes the additive two-column migration. Current Test catalog confirms both `tradingview_enabled` and `market_api_enabled` columns. |

**Decision:** classify these three as *reconciled by PR/source/catalog evidence*, not as exact checksum-verified historical source. Preserve the original applied version strings; do not rename or repair migration history.

## Unrecovered Test migration `20261229082733`

The source recovery search covered the current repository branch, searchable GitHub commit/PR history, and available Library files. No trusted original SQL artifact was found. The existing recovery note is only a catalog-derived description of effects and must not be converted into a replacement migration.

**Decision:** remains source-missing. This item cannot be honestly marked complete until the original SQL is supplied from a trusted local backup, deployment artifact, or authoring environment. No migration history edits or speculative SQL replay.

## Production reconciliation plan (read-only preparation)

Production remains untouched. The current inventory establishes material differences (two missing public tables, 46 missing Test-side columns, ten required current-app RPC names absent in the checked set, trigger/constraint/index drift, and no `expensa-media` bucket). The following is the safe deployment sequence, not authorization to execute it:

1. **Recovery gate:** create a fresh full Production backup including database, Storage metadata/objects, Auth/configuration, Edge Function source/configuration, secrets inventory, schedules and webhooks; verify archive integrity and perform an isolated restore. The existing archive without a successful restore does not satisfy this gate.
2. **Compatibility inventory:** freeze the exact production frontend commit and environment binding; capture full table/column/type/default/nullability, constraint, index, trigger, policy, function signature/body/owner/grant/search_path, extension, bucket and Edge Function inventories.
3. **Migration design:** map legacy Production versions `0001`–`0011` to source files by SQL/catalog evidence; create new forward-only, additive migrations for confirmed missing objects. Do not replay the entire Test migration chain or edit applied history.
4. **Isolated rehearsal:** restore Production into an isolated project, apply the proposed sequence there, verify preservation of existing rows and Telegram/AMFI runtime contracts, run financial negative-path/idempotency tests, two-user RLS CRUD, Storage owner isolation, signed URL expiry/refresh, and Edge Function integration tests.
5. **Staged cutover:** only after rehearsal passes and explicit rollout authorization, apply the reviewed migrations in dependency order, then deploy coordinated Edge Functions and frontend. Run smoke tests and keep a tested rollback/restore path ready.
6. **Post-deploy verification:** re-run schema/RPC/grant/RLS/Storage/advisor inventories and confirm existing Production records remain unchanged except for explicitly intended writes.

No step above has been run against Production. The current Production schema must not be changed until the recovery and isolated-restore gates pass.


## PR #59 integration and CI status — latest head

At the time of this update, the current PR head is `396fb3e6324d75deca8452939d735685052be906`. GitHub comparison against `main` reports the branch is **diverged: 70 commits ahead and 13 behind**, with merge base `6e0ec0e481f3beb355b0297cc42c729e8c2d0aaa`. The PR remains draft and GitHub reports it is not mergeable.

The merged changes after that merge base overlap the PR's files. In particular:
- PR #47 overlaps `src/lib/supabaseRepo.ts`, `src/pages/SettingsPage.tsx`, and `src/store/LedgerContext.tsx`.
- PR #50 overlaps `src/test/authHydrationRace.test.tsx`.
- PR #56 overlaps `src/lib/avatarRemoval.ts`, `src/lib/mediaStorage.ts`, `src/pages/GoalsPage.tsx`, `src/pages/SettingsPage.tsx`, `src/test/avatarRemoval.test.ts`, and `src/test/mediaStorage.test.ts`.

These are functional overlaps, not safe candidates for force-push or blind file replacement. A proper three-way integration must preserve the already-merged PR #47/#50/#56 fixes while retaining the new PR #59 behavior. No force update or merge was attempted.

The CI workflow is configured for all pull-request events. However, GitHub returned no workflow runs for the latest head for either the `pull_request` or `push` event, and the commit's combined status has no checks. CI is therefore **not verified**. Do not merge or deploy until a run is visible and all required jobs pass.
