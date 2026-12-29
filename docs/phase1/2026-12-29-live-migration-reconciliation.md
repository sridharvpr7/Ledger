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
