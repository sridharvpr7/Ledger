# Expensa Phase 1 — Production Advisor Snapshot (Read-only)

Assessment date: 2026-12-29
Project: Expensa Production (`mjtibponumrybuddbtph`)
Safety boundary: read-only inspection only. No Production schema, data, Auth, Storage, grants, policies, or migrations were changed.

## Result

Supabase advisor checks completed. Production is not release-ready. The current advisor response reports:

### Security findings

| Finding | Count | Assessment |
|---|---:|---|
| Anonymous-executable SECURITY DEFINER | 1 | Release blocker: `public.transfer_between_wallets(uuid, uuid, numeric, text, timestamptz)` is executable by anon and authenticated. |
| Leaked password protection disabled | 1 | Auth configuration warning; changing it requires a separate compatibility/UX review. |
| Authenticated-executable SECURITY DEFINER | 1 | Same transfer RPC is executable by authenticated. Review whether the app still requires this RPC. |
| Mutable function search_path | 1 | `public.handle_updated_at` has no pinned search_path and is a trigger helper. |
| RLS enabled without policies | 1 | `public.telegram_processed_updates`; service-only table. Confirm grants continue to deny anon/authenticated access. |

The six deprecated `auth.role()` function definitions and exact grants were separately inventoried in the Phase 1 gap assessment. They are service-role-only and not exposed to anon/authenticated according to effective privilege checks. They still require a carefully reviewed compatibility replacement if the deprecation lint is to be cleared.

### Performance findings

| Finding | Count |
|---|---:|
| RLS auth init-plan warnings | 30 |
| Unindexed foreign keys | 17 |
| Unused index | 1 |

The RLS init-plan findings recommend wrapping applicable `auth.*()` or `current_setting()` policy expressions in scalar SELECTs. Do not bulk-rewrite without inspecting exact policy expressions and validating semantics.

The unindexed-FK findings include legacy relationships on bills, budgets, loans, subscriptions, transactions, Telegram tables, and investment transaction tables. Reconcile with the existing Test composite-FK/index strategy and production data before adding indexes. The unused index is `idx_user_reminders_next_trigger`; do not remove it solely because it is currently unused on a small dataset.

## Test comparison

- Expensa-Test health advisor completed with no health issues.
- Test security/performance findings remain separately documented in `docs/EXPENSA_COMPLETION_STATUS.md` and `docs/phase1/production-readiness-gap-assessment.md`.
- Production schema is materially behind Test; do not replay the 43-migration Test history wholesale.

## Required next actions before any Production change

1. Prepare a Production-specific forward-only migration from exact current definitions and object inventory.
2. Decide and test whether `transfer_between_wallets` is still needed by the deployed app; if so, retain authenticated EXECUTE only and revoke anon EXECUTE.
3. Pin `handle_updated_at` search_path and remove unnecessary direct EXECUTE grants only after confirming trigger dependencies and app usage.
4. Review each RLS policy and FK individually; add indexes only after checking query plans, existing composite coverage, and lock impact.
5. Resolve leaked-password protection as an Auth configuration change with a user-facing compatibility review.
6. Require a verified backup/restore path and authenticated two-user negative tests before Production DDL.

**No Production remediation was applied. These findings are a current audit snapshot, not authorization to deploy.**


## Edge Function authorization follow-up — 2026-12-29

Read-only inspection of deployed Production Edge Functions found `amfi-nav-sync` ACTIVE v6 with gateway JWT verification disabled. Its deployed source only rejects a request when `CRON_SECRET` is truthy and the bearer does not match; if the secret is absent, the check is skipped. The endpoint then uses service-role credentials to upsert NAV data. Production function logs query for the inspected window returned no matching rows; this does not establish endpoint safety. No secret values were inspected and no Production function was changed. Repository source was hardened to fail closed when the dedicated cron secret is absent and to reject service-role-key bearer use as a cron credential. Production remediation remains a separately approved deployment gate.

## Follow-up read-only function and ACL verification

A second catalog review retrieved exact definitions, owners, security modes, per-role EXECUTE privileges, and search_path settings for the current Production findings.

### `transfer_between_wallets(uuid,uuid,numeric,text,timestamptz)`

- Owner: `postgres`; SECURITY DEFINER.
- Current search_path: `public` (not sufficiently pinned).
- EXECUTE is granted to PUBLIC, anon, authenticated, and service_role.
- Body calls schema-qualified `auth.uid()`, rejects null identity, validates positive amount and distinct wallets, and scopes both wallet updates to `auth.uid()`. The anonymous EXECUTE grant is nevertheless unnecessary and causes the advisor warning.
- Reviewed remediation: revoke EXECUTE from PUBLIC and anon while preserving authenticated and service_role; pin search_path to `pg_catalog, public, auth`. The function body need not be replaced.

### `handle_updated_at()`

- Trigger function, owner `postgres`, SECURITY INVOKER.
- No function-level search_path is set.
- It is attached to 16 Production tables. Its body only assigns `NEW.updated_at := now()`.
- Reviewed remediation: pin search_path to `pg_catalog, public`; do not replace the function body or recreate the 16 triggers.

### Six Telegram SECURITY DEFINER functions

All six are owned by postgres, have pinned search paths, and have EXECUTE granted only to service_role (no anon/authenticated execution). Their current bodies and signatures were retrieved read-only. They do not need to be replaced merely to address the current advisor findings.

### Prepared artifact

Added `docs/phase1/production-security-remediation-review-2026-12-29.sql`. It is a Production-specific reviewed draft kept outside `supabase/migrations` to prevent accidental replay on Test. It contains preflight assertions, the minimal transfer ACL/search_path change, the trigger search_path change, and post-change assertions.

**The SQL has NOT been executed. Production remains unchanged.** Before applying, review the exact current function definitions/grants again, confirm the target project ref, and execute only under a separate explicit Production-change approval. Then verify transfer still works for an authenticated user, anon execution is denied, and all 16 updated_at triggers continue working.
