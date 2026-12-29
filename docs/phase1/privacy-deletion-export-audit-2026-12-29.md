# Phase 1 privacy, account-deletion, and export source audit — 2026-12-29

## Scope and method

Read-only source inspection of the current `main` versions of:
- `docs/PRIVACY_POLICY.md`
- `supabase/functions/delete-account/index.ts`
- `src/lib/backup.ts`

This is a source review, not legal advice, a live privacy assessment, or proof that the deployed Edge Function matches repository source.

## Findings

### Privacy notice is not release-ready

The repository privacy notice explicitly labels itself a draft, not approved for publication, and says actual data flows, subprocessors, retention, deletion behavior, and regional hosting have not been verified. It also says the security report assessment is NOT ASSESSED.

Release gate: document actual collection and purposes, service providers/subprocessors, data locations, retention/deletion schedules, user rights/contact details, consent flows, breach handling, and all platform disclosures. Obtain qualified review against applicable Indian requirements and current distribution-platform requirements. Do not publish the current draft as the final policy or store listing privacy URL.

### Account deletion source behavior

The source:
- Accepts POST only (plus CORS preflight).
- Relies on gateway JWT verification being enabled, then validates token claims and confirms the Auth user exists.
- Lists files under the user's UUID prefix in the private `expensa-media` bucket recursively, with a nesting limit and paginated batches.
- Removes Storage objects in batches before deleting the Auth user.
- Stops and returns a generic failure if Storage cleanup or Auth deletion fails; it does not report success when those operations return errors.

Limitations / required live checks:
- Source inspection does not prove the deployed `delete-account` function version matches this file.
- Verify user-facing confirmation, re-authentication/step-up expectations, in-progress/failure recovery, and successful deletion of Auth, relational records, and all owned Storage objects using a disposable Test identity.
- Verify pagination/deep-folder behavior and retry after partial Storage cleanup failure.
- Define and test retention exceptions, backups/log retention, and whether any non-Storage external data remains after account deletion.
- Confirm the application handles deletion failure without falsely clearing local state or telling the user deletion completed.

### Export/import scope

The JSON backup exports the client `LedgerDataset`, strips `pinHash`, and disables PIN/biometric flags in the exported profile. The CSV export is transaction-only and formula-neutralizes text cells.

These exports are not a full database backup, not an Auth/Storage backup, and not proof of recoverability of server-side records or media. The JSON parser performs structural checks and supplies defaults for optional collections; a live restore/round-trip test is still needed to prove compatibility and integrity.

## Required acceptance evidence

1. Approved privacy notice and accurate in-app/store disclosures.
2. Data inventory with purpose, lawful basis/consent where applicable, processors, region, retention, deletion, and user-rights handling.
3. Test-only account deletion E2E with disposable identity, including Storage objects and retry/failure paths.
4. Export/import round-trip tests covering all supported client collections, sensitive fields, malformed files, and version compatibility.
5. Separate actual database dump plus isolated restore drill; do not substitute client JSON export for DB backup.
6. Production review remains read-only until separate explicit approval.

## Safety

No database, Auth, Storage objects, Edge Functions, secrets, policies, or Production resources were changed during this audit. No user data was exported or deleted.

## Verdict

Phase 1 remains **NOT COMPLETE**. This report records source-level findings only; it does not close any live operational, legal, or E2E release gate.
