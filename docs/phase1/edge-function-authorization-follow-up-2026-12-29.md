# Expensa Edge Function Authorization Follow-up

Assessment date: 2026-12-29
Scope: repository source review and read-only Supabase Edge Function inventory/source inspection.
Safety: No Edge Function was deployed. No Supabase project, secret, database row, or Storage object was modified.

## Finding 1 — AMFI sync endpoint could fail open when its cron secret is absent

The repository config disables gateway JWT verification for `amfi-nav-sync`. The previous handler accepted requests whenever `CRON_SECRET` was unset because its authorization rejection was conditional on the secret being truthy. It also accepted the service-role key as an alternative bearer credential. The handler uses the service-role client to upsert mutual-fund NAV data, so a missing dedicated cron secret could leave a privileged write endpoint publicly callable.

Read-only Production inspection confirms that Production currently has `amfi-nav-sync` ACTIVE at version 6 with `verify_jwt=false`. Its deployed source contains the permissive conditional described above. Production Edge Function logs query returned no matching records for the inspected log window; this is not evidence that the endpoint is or was unreachable, and secret configuration was not inspected.

Repository fix:
- Require `CRON_SECRET` to be present; if absent, return HTTP 503 and fail closed.
- Require the exact `Authorization: Bearer <CRON_SECRET>` header.
- Stop accepting the service-role key as a cron credential.
- Add pure authorization helper and tests for missing secret, valid secret, wrong secret, service-role-key rejection, and missing header.

**Production remains unchanged.** The deployed Production function still requires a separately reviewed and approved Production deployment to receive this fix. Do not deploy from the Test workflow or run a remote CLI command against Production.

## Finding 2 — send-push allowed authenticated callers to select another user's target

Repository source review found that `send-push` accepted `payload.userId` as the target even for a normal authenticated caller. The handler uses a service-role Supabase client to read push subscriptions and deliver notifications, so a signed-in user could attempt to send arbitrary notification content to another user's devices by supplying their ID.

Repository fix:
- Verified non-service-role callers are now restricted to their own authenticated user ID; any client-supplied `userId` is ignored for them.
- Only an exact service-role bearer request may specify a different target user for trusted server jobs.
- Added a pure target-resolution helper and tests covering cross-user override rejection, service-role targeting, blank target rejection, and unauthenticated rejection.

The `send-push` function is not present in the current Test or Production deployed Edge Function inventories, so the repository fix is preventive and has not yet been exercised against a live deployed endpoint.

## Current deployment observations

- Expensa-Test currently lists only `delete-account` v5 (`verify_jwt=true`).
- Production currently lists 9 Edge Functions, including `amfi-nav-sync` v6 (`verify_jwt=false`) and `telegram-webhook` v7 (`verify_jwt=false`).
- Test/Production Edge Function inventories are not interchangeable; source presence in Git does not prove deployment.
- No secret values were retrieved, displayed, or changed.

## Verification status

- Added `src/test/cronAuthorization.test.ts` and `src/test/pushAuthorization.test.ts`.
- GitHub Actions CI run #149 (run ID `52458970680`) for source SHA `146ecc0683e1ff6368bd014694bc5525a423a6dc` completed successfully: npm ci, npm test (including both new authorization test files), production build, high-severity npm audit, secret scan, and Supabase CLI state guard all passed.
- Authenticated browser E2E, Telegram E2E, real Storage API E2E, financial concurrency/retry E2E, backup/restore, and Production-specific remediation remain release gates.

**Result:** Two Edge Function authorization weaknesses were corrected in repository source with focused unit tests. No remote function deployment occurred. Phase 1 remains NOT COMPLETE; v1.0.0 remains NOT READY.
