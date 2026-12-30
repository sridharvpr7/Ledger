# Expensa Phase 1 — Test security validation update (2026-12-30)

## Scope

Read-only verification and one forward-only hardening migration were performed against Expensa-Test (regakrllhpzmoqcpkild) only. Production (mjtibponumrybuddbtph) was not changed.

## Database policy hardening

The Test catalog showed one UPDATE policy without an explicit WITH CHECK expression: public.profiles / Users can update own profile. PostgreSQL uses the USING expression as the default check when WITH CHECK is omitted, but the policy is now explicit for auditability and defense in depth.

- Migration: 20261230161648_phase1_explicit_profiles_update_with_check
- Tracked SQL: supabase/migrations/20261230161648_phase1_explicit_profiles_update_with_check.sql
- Verification: 1 UPDATE policy, 0 UPDATE policies missing WITH CHECK.

Additional current Test catalog checks:
- Public tables with RLS: 33/33.
- Public FK constraints missing a supporting leading-column index: 0 (previous verified state; re-run the full FK-index audit before release).
- Public NaN guard CHECK constraints: 33.
- Unvalidated public constraints: 0.
- Security advisor findings remain: three intentional RLS-enabled/no-policy internal tables, two intentional authenticated SECURITY DEFINER RPC wrappers, and leaked-password protection (deferred by the user/current plan).

## Storage policy-level isolation

The private expensa-media bucket has four authenticated owner-folder policies:
- SELECT: authenticated owner folder + existing Auth user.
- INSERT: authenticated owner folder + existing Auth user.
- UPDATE: same owner predicate in USING and WITH CHECK.
- DELETE: authenticated owner folder + existing Auth user.

A read-only SQL simulation using authenticated role and JWT subject claims confirmed:
- Account B sees 0 rows for Account A's existing avatar object.
- Account A sees 1 row for its own avatar object.

This is a database RLS simulation only. It is not a direct Storage REST API 403 test and does not close the real cross-account REST E2E item.

## Account deletion Edge Function

The deployed Test delete-account function was version 6 and did not match the current repository's safer lifecycle helper. Version 7 has now been deployed to Test only, with verify_jwt=true.

The new flow:
1. Verifies the gateway-authenticated JWT subject and confirms the Auth user exists.
2. Lists the user's Storage objects before deleting Auth; if listing fails, Auth deletion is not attempted.
3. Deletes the Auth user.
4. Re-lists the user's Storage prefix to catch in-flight uploads.
5. Removes Storage objects in batches and returns storageCleanupPending if cleanup remains incomplete.

The deployed function source was re-read and confirmed to contain the preflight and cleanup-pending logic. No account was deleted and no Storage object was removed during this deployment/verification.

## Still open

- Real account-deletion E2E with a disposable Test identity.
- Direct authenticated Storage REST cross-account denial test.
- Signed URL expiry/refresh E2E in a real browser session.
- Data API exposed-schema dashboard verification for expensa_private.
- Recovery of the original SQL for Test migration 20261229082733; do not reconstruct or replay it.
- Verified isolated restore drill for the Production backup.
- Test/Production schema, RPC, trigger, and Edge Function parity.
- Current PR #60 CI result and mergeability; latest GitHub connector query returned no workflow run for the current head. PR remains draft and unmerged.

## Safety

Production remained read-only. No destructive Test account operation was performed. No Test user data or Storage objects were changed by the work recorded here.
