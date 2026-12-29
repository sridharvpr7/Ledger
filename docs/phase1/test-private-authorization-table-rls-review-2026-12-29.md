# Expensa-Test private authorization-table RLS review

Date: 2026-12-29  
Target: Expensa-Test `regakrllhpzmoqcpkild` only  
Scope: read-only catalog, ACL, and advisor review

## Finding

The latest Supabase all-schema inventory reports RLS disabled on two tables in the non-public `expensa_private` schema:

- `expensa_private.challenge_deletion_authorizations`
- `expensa_private.financial_payment_authorizations`

The security advisor classifies this as a critical `rls_disabled` finding. Its generic message says such tables may be exposed to `anon` and `authenticated`; that assumption was checked against live Test privileges before classifying the actual exposure.

## Live privilege verification

Read-only catalog checks confirmed for **both** tables:

- `has_schema_privilege('anon', 'expensa_private', 'USAGE') = false`
- `has_schema_privilege('authenticated', 'expensa_private', 'USAGE') = false`
- `has_table_privilege` for SELECT/INSERT/UPDATE/DELETE is false for both roles.
- ACL expansion shows only the `postgres` owner has table privileges; no PUBLIC, anon, authenticated, or service_role grants were present in the table ACL.
- The two authorization tables currently contain zero rows.

Therefore, the specific claim that the anon/authenticated API roles can currently read or mutate these tables is **not supported by the live privilege state**. The schema is not usable by those roles, and the table privileges are not granted to them. This reduces the immediate exposure risk, but the advisor finding remains a defense-in-depth issue.

## Safe remediation option — not executed

If the project owner approves a defense-in-depth change, the minimal RLS toggle is:

```sql
ALTER TABLE expensa_private.challenge_deletion_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE expensa_private.financial_payment_authorizations ENABLE ROW LEVEL SECURITY;
```

No client-facing policies should be added. These are internal one-transaction authorization records used by privileged SECURITY DEFINER flows; granting anon/authenticated policies would be inappropriate. Before applying, re-verify the function owner and execution path, then test both authorization RPCs on Test. Do not use `FORCE ROW LEVEL SECURITY` without a separate function-owner/bypass review, because it can change the privileged function behaviour.

The SQL above was **not run**. No schema, ACL, function, or data changed during this review.

## Other current Test advisor findings

- Leaked-password protection disabled (Auth setting; separate configuration decision).
- Two authenticated-callable SECURITY DEFINER RPC notices: `apply_financial_payment` and `delete_saving_challenge`; prior source review found explicit ownership checks.
- One informational RLS-enabled/no-policy notice on `telegram_processed_updates`, intentionally service-only.
- Two unused-index notices; no index removed.

All security, performance, and health advisor checks completed. The Test project currently has only `delete-account` v5 deployed with `verify_jwt=true`; Telegram functions remain undeployed.

## Decision

No immediate anon/authenticated table access was found for the two private authorization tables, but the advisor finding remains open pending owner decision on enabling RLS as defense in depth and validating the privileged function path. This review does not close authenticated E2E or backup/restore gates. Production was not accessed or changed.

## Resolution applied on Expensa-Test

After confirming both SECURITY DEFINER functions are owned by `postgres` with `BYPASSRLS`, pinned search paths, and no anon EXECUTE grant, the Test-only migration was applied:

```sql
ALTER TABLE expensa_private.challenge_deletion_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE expensa_private.financial_payment_authorizations ENABLE ROW LEVEL SECURITY;
```

Post-change catalog verification passed:

- Both tables: `relrowsecurity=true`.
- Both tables: `relforcerowsecurity=false`.
- `anon` and `authenticated`: no `expensa_private` schema USAGE and no table CRUD privileges.
- No policies added; no rows changed.
- Test migration history now includes version `20261229055754`, name `enable_rls_private_authorization_tables`.

The advisor no longer reports these as RLS-disabled findings. It reports three informational RLS-enabled/no-policy findings: these two private authorization tables and the intentionally service-only `public.telegram_processed_updates`. This is expected for the private tables: no client policies are intended. The two SECURITY DEFINER warnings remain because signed-in users are deliberately allowed to invoke those ownership-checked RPCs.

The matching migration was merged through [PR #28](https://github.com/sridharvpr7/Ledger/pull/28), commit `7b0348964f9d68213b3f822e363e4908136c61e8`. GitHub Actions CI run #186 passed all steps: npm ci, npm test, production build, high-severity npm audit, and secret scan. Run: https://github.com/sridharvpr7/Ledger/actions/runs/52460572168

No Production resources were changed.
