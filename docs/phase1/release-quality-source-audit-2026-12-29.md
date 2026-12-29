# Expensa Phase 1 release-quality source audit — 2026-12-29

Repository: `sridharvpr7/Ledger`
Base reviewed: main after PR #33 squash merge (`9cac426c41f2035e33ff392935915a754a42d374`)
Scope: source/documentation review only. No database, Auth, Storage, account, production, or user data was changed.

## Verified source observations

### CSV export

- PR #33 adds formula neutralization for text cells beginning with spreadsheet formula markers, including values preceded by ASCII whitespace/control characters.
- CSV text fields remain quoted and embedded quotes are escaped.
- Amounts remain emitted as numeric cells.
- A regression test covers formula-like description and memo values.
- PR CI run #232 completed successfully before merge.
- Main CI run #233 was still in progress at the time of this report; do not treat post-merge CI as passed until its final conclusion is checked.

### Private media behavior

- `expensa-media` is referenced as the private media bucket in `src/lib/mediaStorage.ts`.
- Client upload validation allows JPEG/JPG/PNG/WebP and enforces a 5 MiB limit.
- Stored media is represented by user-folder paths; the client requests 24-hour signed URLs when resolving a stored path.
- Upload creates a signed URL after upload and attempts to remove the newly uploaded object if signing fails.
- `deleteUserMedia` currently treats cleanup as best-effort: it catches thrown errors and does not inspect/report the Storage remove result's returned `error`. This can hide a failed object cleanup from callers. Whether this produces persistent orphan files depends on call sites and must be verified before changing its contract.
- The existing unit tests mock Storage operations. They prove helper behavior under mocked responses, not live two-user authorization or signed URL expiry.

### Account deletion

- `supabase/functions/delete-account/index.ts` validates the bearer token subject, verifies the Auth user exists, recursively lists objects beneath the user's UUID prefix in `expensa-media`, removes files in batches, and only then deletes the Auth user.
- Storage list/remove errors abort the handler before Auth deletion and return a generic failure.
- The handler uses a bounded recursion depth and paginated listing.
- This source inspection does not prove the live deployed function version, real storage deletion behavior, database cascade completeness, or user-visible deletion confirmation flow. Those need controlled Test E2E.

### Backup/export and privacy documentation

- JSON export explicitly removes `pinHash` and disables PIN/biometric flags in the exported profile object.
- CSV export and JSON import/export helper unit tests are source-level checks; no actual full database dump or isolated PostgreSQL restore was performed.
- `docs/PRIVACY_POLICY.md` explicitly labels itself a draft and says it is not approved for publication. It states that actual data flows, subprocessors, retention, regional hosting, and deletion behavior have not been verified.
- Therefore privacy/retention approval and final policy publication remain release blockers. Do not describe the current draft as a complete or legally reviewed policy.

## Release gates not proven by this audit

1. Two-user Storage API E2E: owner read/write/update/delete and cross-user denial.
2. Signed URL expiry and actual object cleanup behavior.
3. Account deletion E2E, including all user-owned DB rows, Storage objects, Auth identity, and failure/retry paths.
4. Full database backup and isolated restore with integrity comparisons.
5. Telegram secrets, deployment, and live E2E.
6. Authenticated browser and financial concurrency/retry E2E.
7. Accessibility and responsive device testing with recorded results.
8. Privacy data inventory, retention schedule, subprocessors, consent, deletion/export behavior, support contact, and qualified legal review.

## Verdict

This is a source/documentation audit, not a live acceptance test. It identifies a best-effort client Storage cleanup behavior for follow-up and confirms the privacy notice is intentionally unfinished. No release gate is closed solely by this report.

**Phase 1 remains NOT COMPLETE. Expensa v1.0.0 remains NOT READY.**
