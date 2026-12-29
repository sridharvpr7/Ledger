# Telegram database error handling — 2026-12-29

## Changes in PR #32

- Added shared helpers that convert Supabase query errors into contextual failures.
- Telegram link-token replacement now invalidates existing unused tokens successfully before inserting a replacement. If invalidation fails, insertion is not attempted.
- Telegram link test mode now checks the connection lookup error rather than treating a failed lookup as an unlinked account.
- Telegram disconnect checks its connection lookup and each cleanup mutation.
- Disconnect cleanup runs in a stable sequence. Each delete is idempotent, so a retry after a partial failure can repeat completed steps and finish the remaining cleanup.
- Telegram disconnect notification is best-effort after database cleanup. A Telegram API outage does not turn a completed database disconnect into a misleading failure.
- Added regression tests for database error propagation, link-token ordering, failure short-circuiting, cleanup order, and retry behavior.

## Verification

- GitHub Actions PR run #224 (ID `52462324724`) was observed in progress during this update. Its final result must be checked before merge.
- The branch received follow-up commits after that run started; ensure CI is associated with the latest PR head before merging.
- No Edge Functions were deployed.
- No Supabase project, database rows, secrets, Auth users, or Storage objects were changed.
- Production remains read-only.

## Remaining Telegram release gate

After CI and merge, the functions still require secure verification of the presence of Test secrets (never share values in chat), Test deployment, and controlled authenticated Telegram E2E. Source-level tests do not establish that the live bot is configured or working.
