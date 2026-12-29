# Expensa-Test Storage and RPC Privilege Audit — 2026-12-29

## Scope and safety

Read-only catalog inspection of the Expensa-Test project only (`regakrllhpzmoqcpkild`). No policies, buckets, objects, users, grants, functions, migrations, or secrets were changed. Production was not accessed for this audit.

## Private media bucket

Live catalog result for `storage.buckets`:

- Bucket: `expensa-media`
- `public = false` (private bucket)
- File size limit: 5,242,880 bytes (5 MiB)
- Allowed MIME types: `image/jpeg`, `image/jpg`, `image/png`, `image/webp`

This matches the source-level upload contract in `src/lib/mediaStorage.ts` (supported image types and 5 MiB client limit). The bucket is not publicly readable.

## Storage object policies

Four policies were present on `storage.objects`, each scoped to role `authenticated` and bucket `expensa-media`:

| Policy | Command | Predicate |
|---|---|---|
| Users can upload own media | INSERT | WITH CHECK requires bucket ID and first folder component equal to `auth.uid()` |
| Users can read own media | SELECT | USING requires bucket ID and first folder component equal to `auth.uid()` |
| Users can update own media | UPDATE | USING requires bucket ID and first folder component equal to `auth.uid()` |
| Users can delete own media | DELETE | USING requires bucket ID and first folder component equal to `auth.uid()` |

The UPDATE policy has no separately declared `WITH CHECK`; PostgreSQL uses the USING expression as the implicit WITH CHECK expression for UPDATE policies. Thus the owner-folder predicate also constrains the resulting row.

These findings support the intended per-user folder isolation at the policy-definition level. They do not replace a two-user API test. Cross-user read, list, upload, update and delete denial must still be exercised with two authenticated Test identities.

## Sensitive RPC grants

Catalog privilege checks confirmed:

- `public.apply_financial_payment`: anon EXECUTE false; authenticated true; service_role true.
- `public.delete_saving_challenge`: anon EXECUTE false; authenticated true; service_role true.

Both are SECURITY DEFINER RPCs intentionally callable by authenticated users and already flagged by the Supabase advisor. The audit did not alter their definitions or grants. Their ownership checks and behavior require separate functional/security tests; the grant result alone is not proof of correct authorization.

## Remaining Storage release gates

1. Execute a two-user authenticated Storage API test using explicitly selected Test identities.
2. Verify cross-user denial for all CRUD/list operations, not only policy text.
3. Exercise account deletion against a disposable identity and verify recursive object cleanup and failure handling.
4. Confirm cleanup failures are visible in application telemetry (the best-effort client cleanup error-reporting fix is tracked in PR #35 and merged after CI passed).
5. Define and verify an orphan-object reconciliation/retention process.

## Verdict

The live Test catalog configuration is private and has owner-folder scoped policies. Storage authorization is **not yet E2E-verified**, and Phase 1 remains incomplete. No Production changes were made.
