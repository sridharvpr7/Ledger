# Expensa-Test profile POST HTTP 409 diagnosis

Date: 2026-12-29  
Target: Expensa-Test `regakrllhpzmoqcpkild`  
Method: read-only correlation of Supabase Edge API logs and PostgreSQL error logs

## Finding

The seven previously observed `POST /rest/v1/profiles?select=*` HTTP 409 responses were correlated with PostgreSQL errors in the same 12-minute window.

- Edge API logs: 7 profile POST requests with HTTP 409.
- All 7 were authenticated requests.
- All 7 requests shared one distinct authenticated subject (the identifier is intentionally omitted from this report).
- PostgreSQL logs: 7 matching errors at the same timestamps, each:
  - SQLSTATE `23503` (foreign-key violation).
  - `insert or update on table "profiles" violates foreign key constraint "profiles_id_fkey"`.
- No duplicate-key `23505` error was found for these requests.

## Interpretation

This is **not evidence of a normal duplicate-profile race**. The profiles table has a foreign key from `profiles.id` to `auth.users.id`; the attempted profile upsert was rejected because the referenced Auth user row was absent at the time of the write.

A stale/invalid session referring to an already-deleted Auth identity is a plausible explanation, but the log evidence alone does not prove why the Auth parent row was absent. The repeated requests came from one subject over the observed window. Do not attribute the cause to a specific user, browser, or account-deletion action without a controlled reproduction.

## Code-path review

- `fetchOrSeedUserDataset` checks for an existing profile and uses `upsert(...).select().single()` when absent.
- It throws on the returned error; it does not continue to seed wallets/categories after the failed profile write.
- Auth hydration checks the active identity after a successful remote dataset fetch. When the fetch fails, it attempts to validate the current session before applying cached data; an absent/invalid identity leads to a generic sync/offline error rather than applying that user's cache.
- A same-user in-flight hydration guard exists in the repository, and a regression test is being added separately. It cannot prevent an Auth user deletion or stale JWT from reaching the database.

## Decision / follow-up

- Do not change the profile foreign key, remove constraints, or silently create an Auth user from the profile path.
- Do not change account-deletion semantics based only on these logs.
- Add/retain a targeted client regression test for same-user in-flight hydration deduplication.
- For a safe end-to-end reproduction, use a disposable Test identity with explicit lifecycle control; verify current Auth identity before attempting profile creation and confirm a deleted identity cannot repopulate profile data.
- If a controlled reproduction shows a stale session remains after Auth deletion, implement and test a narrow sign-out/re-auth recovery path. Do not infer that fix from the aggregate logs alone.

No database rows, Auth users, schema, constraints, policies, functions, or Storage objects were changed during this investigation. Production was not accessed.
