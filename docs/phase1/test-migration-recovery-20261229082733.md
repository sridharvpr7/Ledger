# Test migration recovery notes — 2026-12-29

## Scope and confidence

The Test project `regakrllhpzmoqcpkild` records migration version
`20261229082733` as `phase1_integrity_nan_linked_delete_storage_session`,
but the exact SQL source is absent from the inspected GitHub branch. The
following is a **catalog-derived reconstruction of observable effects**, not
the original migration text. It must not be used to fabricate or replay the
missing migration.

All observations below are read-only catalog checks against Expensa-Test.
No rows, Storage objects, Auth users, or migration-history records were changed.

## Observable database effects

### Numeric NaN guards

The public schema currently has 33 check constraints whose names end in
`_not_nan`. They reject PostgreSQL numeric `NaN` values on financial and
investment values including transaction amounts, wallet balances/credit
limits, budget amounts, goal balances/targets, bills, loans, loan history,
mutual-fund and stock transactions, NAV values, reminders, and Telegram undo
amounts.

The catalog currently reports 195 public constraints, all 195 validated and
zero marked NOT VALID. This is a current-state observation; it does not prove
that all 33 NaN guards were introduced by this one migration.

### Private authorization tables

The private schema `expensa_private` contains:

- `challenge_deletion_authorizations`
- `financial_payment_authorizations`

Both tables have RLS enabled, are owned by `postgres`, have no RLS policies,
and have no direct SELECT/INSERT/UPDATE/DELETE grants for `anon`,
`authenticated`, or `service_role`. Their primary keys include transaction
identity plus backend PID and transaction XID, supporting short-lived,
transaction-scoped authorization markers used by trusted database functions.

### Linked financial-record deletion protection

The public trigger function `keep_linked_financial_record()` is
SECURITY DEFINER with `search_path = pg_catalog, public`. It raises an error
when a bill, loan, or goal is directly deleted while a linked payment
transaction remains. The observed BEFORE DELETE triggers are:

- `keep_linked_bill` on `bills`
- `keep_linked_loan` on `loans`
- `keep_linked_goal` on `goals`

### Storage owner-session guard

The private helper `expensa_private.current_auth_user_exists()` is a
STABLE SECURITY DEFINER SQL function with an empty search_path. It returns
whether the current `auth.uid()` still exists in `auth.users`. It is
executable by `authenticated` and not by `anon` or `service_role`.

All four `expensa-media` Storage object policies (SELECT, INSERT, UPDATE,
DELETE) require both the authenticated user's UUID as the first path segment
and a positive result from this helper. The bucket remains private, has a
5 MiB file limit, and allows JPEG/JPG/PNG/WEBP.

The client stores the object path in `profiles.avatar_url` (rather than the
signed URL) and resolves it to a 24-hour signed URL during dataset hydration.
This refreshes links on a later hydration, but the inspected client has no
explicit in-session expiry timer or image-error refresh path. A tab left open
beyond the signed URL lifetime may therefore keep an expired image URL until
its next hydration. Treat this as an outstanding signed-URL lifecycle issue;
it is not proven fixed by the current code review.

## Related account-deletion implementation (separate evidence)

The active Test `delete-account` Edge Function is version 5 with
`verify_jwt=true`. Its current source validates the Bearer token subject
against the expected Supabase issuer and authenticated role, confirms the
Auth user exists through the Admin API, removes files under that user's
Storage prefix in batches, then deletes the Auth user. This ordering means a
failure during Auth deletion can occur after that user's Storage files have
already been removed; the function returns a generic failure and does not
attempt to restore those files. Do not use a real account for destructive E2E.

## Migration parity decision

- Keep `20261229082733` flagged as source-missing / parity-unresolved.
- Do not insert, delete, repair, or rename migration-history rows.
- Do not generate a replacement SQL file from this summary.
- Recover the original SQL from a trusted backup, deployment artifact, or
  original authoring environment before claiming source parity.
- A separately reviewed forward migration may be prepared only after the
  complete desired state and current Git history are reconciled.

## Next safe verification

1. Add non-destructive tests for direct linked-record delete rejection and
   authenticated Storage owner-path policy behavior.
2. Keep account deletion, Storage object removal, and signed-URL lifecycle
   tests blocked until a disposable Test identity and uploaded-file proof are
   explicitly established.
3. Preserve Production as read-only until a verified backup and isolated
   restore drill are available.


## Follow-up code hardening — 2026-12-29

A separate review found that avatar upload checked the active Supabase user in
the Settings UI, but goal-image upload relied only on the profile ID passed by
the caller. RLS would reject a cross-user object path, but the shared upload
helper itself did not enforce that the requested owner matched the current
authenticated identity.

The PR branch now checks `supabase.auth.getUser()` inside
`uploadUserMedia()` before attempting any Storage write. It rejects a
missing/mismatched identity and auth lookup failures without calling Storage.
This centralizes the ownership precondition for both avatar and goal uploads.

Regression tests now cover:
- active user differs from the requested folder owner: no upload/sign request;
- active-user lookup throws: no upload;
- matching active user: existing upload and signed-URL flow continues.

This is a client-side safety/UX guard in addition to the authoritative
Storage RLS policies; it does not replace server-side ownership enforcement.
GitHub Actions for the updated head is still running, so the new code is not
yet CI-verified. No Test or Production Storage object was changed by this fix.


## Cross-environment observable-effect reconciliation — 2026-12-31

The original SQL is still not recoverable from the searched GitHub commit history, open/closed PR search, or the historical branches inspected. The source-missing flag must remain; no replacement migration has been fabricated.

However, a fresh read-only comparison shows that the principal observable effects documented above are present in both Test and Production:

- All 33 named public `_not_nan` constraints match exactly by name.
- Both private authorization tables (`challenge_deletion_authorizations` and `financial_payment_authorizations`) have RLS enabled and owner-only `postgres` table grants; no anon/authenticated/service_role table grants were found.
- Both environments have the same `expensa_private.current_auth_user_exists()` helper semantics: STABLE SECURITY DEFINER, empty search_path, checks `auth.users` for `auth.uid()`, and executable by authenticated but not anon/service_role.
- All four `expensa-media` Storage object policies match exactly, including owner-folder checks and the live-auth-user helper.
- The `expensa-media` bucket metadata matches exactly: private, 5 MiB limit, JPEG/JPG/PNG/WebP allowlist.
- The three linked bill/goal/loan triggers exist in both. Their helper has the same observable logic and exception behavior, but Test stores it in `public` while Production stores it in `expensa_private`; Production's helper has the additional `auth` schema in its pinned search_path.

This materially narrows the current known cross-environment drift for the migration's documented effects. It does **not** recover the original SQL or prove that every statement in the missing migration has an equivalent Production effect. Keep the migration source-parity item open until the exact original is recovered from a trusted backup, deployment artifact, or original authoring environment.


## Signed-media and account-deletion source refresh — 2026-12-31

The earlier note that the client had no image-error refresh path is superseded by current `main` source:

- `src/components/ui/PrivateMediaImage.tsx` now detects an image load failure, extracts the stored object path, requests a fresh signed URL once, and falls back if refresh fails.
- `src/test/PrivateMediaImage.test.tsx` covers one-time re-signing after an expired URL, fallback after refresh failure, and refusing to sign non-Storage URLs.
- This is source/unit-test evidence only. There is still no live browser E2E proving signed URL expiry, refresh, and image rendering against real Test Storage.

Current deployed account-deletion function versions differ: Test v8 and Production v3. Production v3 source performs Storage listing preflight before deleting the Auth user, then re-lists and attempts batched cleanup, returning a pending-cleanup outcome on failure. Runtime account deletion, partial cleanup retry, and cross-user object isolation remain unverified; no real account was deleted in this pass.
