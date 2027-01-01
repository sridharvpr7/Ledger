# Expensa Phase 0 / Phase 1 closeout snapshot — 2027-01-01

## Scope and evidence boundary

This is a read-only source/catalog audit snapshot plus the user's report that all manually executed Phase 1 E2E checks passed. The user's manual result is recorded as user-reported evidence; no independent browser-session recording or test-run log was supplied in this session. No Supabase database writes, migrations, Auth mutations, Storage mutations, or Production changes were performed.

Repository: https://github.com/sridharvpr7/Ledger
Default branch snapshot: `main` at `fabbe93d94de3470a4c7d06e90217a2d34ae0019`.
Source snapshot branch created: `backup/phase0-phase1-closeout-20270101`, pointing to that exact commit. This is a GitHub source snapshot only, not a local working-tree backup or a database/Storage backup.

## Phase 0 findings

- GitHub default branch is `main`; snapshot commit is `fabbe93d94de3470a4c7d06e90217a2d34ae0019`.
- Repository default branch protection is disabled. This is a governance/release safety gap.
- Local Windows checkout branch, remote tracking state, uncommitted changes, and local backup cannot be verified from this remote-only audit.
- The recursive Git tree contains 391 entries (including directories); the tree includes application source, tests, Supabase functions/migrations, docs, and workflow definitions.
- Existing preflight/design inventory documentation exists, but an exact current live-Figma pixel/interaction comparison was not performed in this session.
- `.env.example` contains placeholders and explicitly documents backend-only secrets; it repeats `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. No complete history-aware secret scan was run, so secret-free status is not certified.
- The checked-in `supabase/config.toml` originally pointed to Production project ref `mjtibponumrybuddbtph`. A separate PR changes the default project ref to Test `regakrllhpzmoqcpkild`, preserving `verify_jwt = false` for the two webhook/scheduler functions. Do not merge until its CI passes and the config diff is reviewed.
- Backup branch created at the exact current `main` commit. This does not back up local uncommitted files, database contents, Storage objects, secrets, or provider configuration.
- Main branch is unprotected; enable suitable branch protection/rules and required CI checks before launch.

## Phase 1 — live Expensa-Test catalog snapshot

Project: `regakrllhpzmoqcpkild`. All queries in this section were read-only.

- 35 public base tables; RLS enabled on all 35.
- 36 public policies across 32 tables.
- Three service-managed tables (`telegram_pending_voice_transactions`, `telegram_processed_updates`, `telegram_voice_rate_limits`) have no client policies and no anon/authenticated table privileges in the inspected grants; this is consistent with service-only access.
- 51 public foreign keys; all validated. A catalog check found a covering index for every FK.
- 104 public CHECK constraints; all validated.
- 27 public SECURITY DEFINER functions; all have pinned search_path configuration.
- No public RLS policies using deprecated `auth.role()` were found.
- The four mutual-fund/stock fee and total non-negative constraints are present and validated.
- Supabase Test default ACLs still show broad future table/sequence/function grants for role `supabase_admin` to anon/authenticated. This is an unresolved privilege-hardening item; do not claim the grants/default-privileges checklist is fully closed. A separate postgres-owned default ACL is more restrictive, but it does not erase the supabase_admin defaults.
- User reports that all manually performed Phase 1 E2E scenarios passed. Record as user-reported PASS; independent logs/screenshots/request traces were not attached in this audit session.

## Migration source/history reconciliation blockers

- Test and Production migration histories are environment-specific and differ. Do not replay one environment's history into the other.
- Repository tree contains two SQL files with the same migration version prefix `20261229190000`: `market_chart_provider_preferences` and `revoke_browser_truncate_public_tables`. This is a duplicate version-prefix defect that must be resolved before a clean migration-chain replay.
- Test migration history contains two separate entries named `telegram_transaction_local_datetime` (versions `20270101075012` and `20270101075043`), while the current repository tree exposes one differently timestamped source file `20270101140000_telegram_transaction_local_datetime.sql`. Reconcile the exact SQL/source lineage before claiming deterministic replay.
- Historical backup/incomplete migration files are present in the repository tree; retain them until their provenance and references are reviewed. Do not execute backup files.
- A repository source file `supabase/config.toml` was pointed at Production at the time of inspection; PR changes the default to Test.

## Recovery / rollback

The repository contains a detailed Test backup/restore runbook, but the runbook explicitly records actual database dump, Storage object export, isolated restore, and restore verification as NOT VERIFIED / BLOCKED. The source snapshot branch is not a database recovery point. Phase 1 recovery/idempotency/rollback cannot be marked fully complete until a protected Test DB + Storage backup and isolated restore drill are evidenced.

## Status

- Phase 0: PARTIAL / NOT CLOSED. Remaining: local git status, verified local backup, current Figma comparison, history-aware secret scan, branch protection, full source TODO/mock/dead-code audit, and provider backup/restore proof.
- Phase 1: PARTIAL / NOT CLOSED. Strong catalog evidence exists and user reports manual E2E PASS. Remaining: resolve duplicate/mismatched migration source lineage, remediate or formally accept the `supabase_admin` default ACL issue, capture reproducible manual E2E evidence, and complete verified backup/restore recovery.
- Production: read-only throughout this audit. No Production DB writes or deployments performed.
