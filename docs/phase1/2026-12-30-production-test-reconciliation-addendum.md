# Expensa Phase 1 — Production/Test reconciliation addendum

Date: 2026-12-30
Scope: Read-only audit of Expensa-Test and Expensa Production. No production DDL, migration replay, account deletion, or Storage object mutation was performed.

## Storage RLS policy parity

Queried `pg_policies` for `storage.objects` independently in both environments.

Both environments have the same four policies for authenticated users:

- SELECT: bucket `expensa-media`, first folder segment must equal `auth.uid()`, and the Auth user must still exist.
- INSERT: same ownership and live-user checks in `WITH CHECK`.
- UPDATE: same ownership and live-user checks in both `USING` and `WITH CHECK`.
- DELETE: same ownership and live-user checks in `USING`.

No policy change was needed. This is policy-definition parity, not direct authenticated Storage REST cross-account E2E.

## Privileged Telegram RPC drift

Rechecked SECURITY DEFINER functions in `public` and `expensa_private`:

- Test has zero remaining `auth.role()` checks among the audited functions.
- Production still has seven service-only Telegram RPCs using the deprecated `auth.role()` check:
  - `apply_telegram_transaction_action(uuid,uuid,bigint)`
  - `confirm_telegram_receipt(uuid,uuid,bigint,uuid,uuid,text,numeric,date,text,boolean)`
  - `confirm_telegram_receipt(uuid,uuid,bigint,uuid,uuid,text,numeric,date,text)`
  - `confirm_telegram_transaction(uuid,uuid,bigint)`
  - `create_ai_category_safe(uuid,text,text,text,text)`
  - `save_telegram_transaction_instant(uuid,uuid,bigint)`
  - `undo_telegram_transaction(text,uuid,bigint)`
- All seven are executable by service_role/postgres, not anon/authenticated.
- Test records migration `20261228165146_phase1_replace_deprecated_auth_role_telegram_functions`; Production does not.
- Production function definitions differ from Test beyond the role check, including a differing search_path on at least one function. Do not copy Test function bodies or perform blind text replacements in Production.
- Production changes remain gated on source-backed reconciliation and an isolated backup restore.

## Supabase advisors

Fresh security and health advisor checks:

| Advisor | Test | Production |
|---|---:|---:|
| RLS enabled with no policy (INFO) | 3 | 3 |
| Authenticated SECURITY DEFINER wrapper (WARN) | 2 | 2 |
| Leaked-password protection disabled (WARN) | 1 | 1 |
| Health findings | 0 | 0 |

The three RLS/no-policy findings refer to two private authorization tables and the service-managed `public.telegram_processed_updates` table. The two authenticated SECURITY DEFINER warnings refer to the intended public wrappers `apply_financial_payment` and `delete_saving_challenge`. Leaked-password protection remains deferred by the user/current plan.

Performance advisor reports 31 unused-index notices in Test and 35 in Production. No indexes were dropped: unused counters on these projects do not prove redundancy, and several indexes support foreign keys.

## Migration history

Current history counts:

- Expensa-Test: 52 entries; first version `20261228083150`; latest `20261230161648`.
- Production: 50 entries; first version `0001`; latest `20261230063903`.

The environments have separate version namespaces and environment-specific migration chains. They are not a safe linear replay sequence. The missing source for Test migration `20261229082733_phase1_integrity_nan_linked_delete_storage_session` remains unrecovered; do not reconstruct or replay it.

## Data API exposed schema

SQL inspection of database settings did not return PostgREST exposed-schema configuration. This does not prove whether `expensa_private` is excluded from the Data API. Dashboard/API configuration verification remains pending.

## Remaining E2E and release gates

- Direct authenticated Storage REST cross-account denial.
- Signed URL expiry/refresh in a real authenticated browser session.
- Account deletion E2E using a verified disposable Test identity and uploaded-file proof.
- Isolated restore drill for the Production backup.
- Data API exposed-schema dashboard verification.
- Current PR-head CI and branch divergence/mergeability.
- Highcharts licence and approved market-data OHLCV feed.

Production remained unchanged during this audit.