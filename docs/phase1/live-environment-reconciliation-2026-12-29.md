# Phase 1 continuation: live environment reconciliation — 2026-12-29

## Scope and safety

This is a read-only reconciliation record for Expensa-Test (`regakrllhpzmoqcpkild`) and Expensa Production (`mjtibponumrybuddbtph`). No database rows, Auth users, Storage objects, secrets, Edge Functions, or Production resources were changed during this pass.

## GitHub CI

- Main commit `6e0ec0e481f3beb355b0297cc42c729e8c2d0aaa` completed CI run `52478172738` successfully.
- The main run included dependency installation, PostgreSQL-backed financial concurrency/retry verification, Vitest, production build, high-severity npm audit, and Gitleaks secret scanning.
- PR #43 introduces Storage cleanup failure reporting and is undergoing its own CI run. Do not treat it as passed until all jobs complete successfully.

## Test migration-history drift

- Current GitHub `main` contains 55 executable SQL migration files (two backup/incomplete SQL artifacts are excluded).
- Expensa-Test migration history currently contains 45 applied records.
- The extra Test history record is version `20261229082733`, name `phase1_integrity_nan_linked_delete_storage_session`.
- No matching SQL file exists in the current GitHub `main` migration directory.
- The migration's original SQL has not been recovered in this pass. Do not fabricate a replacement, alter migration history, or run a repair migration until its actual effects are reconstructed from catalog state and reviewed.
- This is a repository/database migration-source parity failure. It is not safe to report 44/44 parity anymore.

## Test Storage

- The `expensa-media` bucket exists, is private, has a 5 MiB limit, and allows JPEG, JPG, PNG, and WebP.
- Four authenticated Storage object policies are present: SELECT, INSERT, UPDATE, and DELETE. Each scopes the first path segment to `auth.uid()` and checks that the Auth user still exists.
- Exactly one object is present in the bucket at the time of this check.
- A read-only join found that object's first path segment does not match an existing Auth user. This is an orphan candidate, not permission to delete it. Its path and owner identifier are intentionally omitted.
- Do not remove the object until its provenance and a confirmed disposable Test identity are established. No destructive Storage/account E2E was attempted.

## Production compatibility (read-only)

- Production has 31 public tables. `goal_transactions` and `loan_transactions` are absent.
- All 10 required current-app financial/goal/challenge RPC names checked in this pass are absent: `apply_ledger_transaction`, `apply_financial_payment`, `create_financial_record`, `edit_financial_record`, `delete_financial_record`, `apply_goal_contribution`, `create_goal_record`, `delete_empty_goal`, `apply_saving_challenge`, and `delete_saving_challenge`.
- Production has 17 foreign keys without a matching leading-column index in the current catalog check.
- Production currently has no Storage buckets or objects.
- These gaps are a material source/schema compatibility risk. They do not prove the currently deployed frontend is broken because its exact deployed commit and environment binding must be confirmed.
- Production remains read-only. No migration or function deployment was attempted.

## Follow-up order

1. Recover and review the exact SQL/effects for Test migration `20261229082733`, then restore repository/history parity without editing applied history.
2. Complete PR #43 CI and review its Storage cleanup contract.
3. Resolve the orphan-object provenance and disposable Test identity gate before any destructive Storage/account tests.
4. Build a versioned Production migration plan from source migrations and live catalog differences. Production DDL remains blocked until a verified backup and isolated restore exist.
5. Keep current Production compatibility findings open until the exact deployed app version and RPC/table contract are matched.

## Additional read-only catalog and advisor verification

A follow-up read-only query on both projects confirmed:

- Production: 31/31 public tables have RLS enabled; Test: 33/33.
- Production's current public schema still has none of the 10 required current-app financial/goal/challenge RPC names.
- Test has the expected private `expensa-media` bucket (5 MiB). The same bucket lookup returns no row in Production.
- The two Test-only public SECURITY DEFINER RPC advisor findings are `apply_financial_payment` and `delete_saving_challenge`; both are intentional authenticated entry points with ownership validation and pinned search paths, but their grant/body contracts remain part of the security review.
- The leaked-password-protection warning is present in both projects. This setting is unavailable on the current Free organization plan.
- Production has 30 `auth_rls_initplan` performance warnings on policies that re-evaluate auth context per row. Test's equivalent warnings are absent after its scalar SELECT policy hardening.
- No database or Storage writes were performed during these checks.

The missing Production bucket and RPC/table contract are now confirmed blockers for deploying the current app against Production. Keep Production read-only until a backup plus isolated restore is verified and a reviewed migration plan is approved.

## Authentication and Storage follow-up

- Read-only Test catalog inspection confirms four `storage.objects` policies for `expensa-media`, all restricted to the `authenticated` role. SELECT, INSERT, UPDATE, and DELETE each require the first folder segment to equal `auth.uid()` and require `expensa_private.current_auth_user_exists()`. UPDATE applies the same condition in both USING and WITH CHECK.
- Test SECURITY DEFINER entry points `apply_financial_payment` and `delete_saving_challenge` are not executable by anon, are executable by authenticated and service_role, and have pinned search_path including `expensa_private`. Their bodies check `auth.uid()` against the requested owner before any mutation. A non-owner negative-path SQL check was run with synthetic JWT claims and returned without error; this is not a substitute for two-real-user PostgREST E2E.
- Client auth hydration already has generation guards and active-user rechecks to prevent stale account data from overwriting a newer session. The new sign-out fallback attempts local session removal when global revocation returns/throws an error, clears the in-memory workspace, and reports that server-side revocation could not be confirmed.
- A regression test was added for offline sign-out fallback. An initial assertion incorrectly expected an empty ID, while the app's blank workspace intentionally uses the `local-user` ID; the assertion was corrected. CI must pass on the final head before this auth change is accepted.
- Signed private media refresh is implemented through `PrivateMediaImage` and wired to Settings avatars, sidebar avatars, and goal image views. The initial image-refresh test suite passed (31 files / 211 tests) on commit `f061117ccfd6ef874a4c1338d8a21442bc47d062`; later auth changes had one test assertion failure, now corrected on the current PR head. Await the rerun before treating the combined PR as validated.

No live database, Storage, Auth, or Production writes were performed during these follow-up checks.

## Read-only refresh — 2026-12-31

This section supersedes older migration-count and advisor summaries above where the live catalog has changed.

### Migration inventory

- Expensa-Test currently records **66 applied migrations**.
- Expensa Production currently records **54 applied migrations**.
- The current GitHub `main` tree contains **56 timestamped SQL migration files**.
- A filename-to-record-name comparison found **15 Test migration records without a matching current source filename** and **6 current source filenames without a matching Test record name**. Some source-only files are explicitly Production-targeted; these counts are not a migration replay plan and do not prove which migrations should be applied where.
- Test version `20261229082733` (`phase1_integrity_nan_linked_delete_storage_session`) remains unrecovered. Its effects are documented separately, but the exact SQL must not be reconstructed from observed catalog state or replayed from guesses.
- Do not edit applied migration history or bulk-apply migrations to force counts to match.

### Supabase advisor review

The latest read-only advisor scan reported:

- **Test security:** three RLS-enabled/no-policy findings. They are the two private authorization tables and the service-managed `telegram_processed_updates` table; they have no client grants and are intentionally inaccessible directly.
- **Test security:** seven authenticated-callable SECURITY DEFINER entry points. Source review confirmed explicit owner checks or delegation to a private implementation that checks `auth.uid()`; the reviewed functions have pinned search paths and no anon EXECUTE grant. These are intentional RPC entry points, not grounds for blanket revocation. This source review does not replace authenticated multi-user runtime tests.
- **Production security:** the same three RLS-enabled/no-policy findings and two SECURITY DEFINER RPC wrappers. Their private implementations check the caller against the requested owner and are not directly executable by anon.
- **Both projects:** leaked-password protection remains unavailable on the current Supabase plan.
- **Performance:** advisor reported 21 unused indexes in Test and 35 in Production. These are usage-statistics observations, not proof that an index is safe to drop; no index was removed.

### CI and open pull requests

- PR #43 latest head `f46a0d0259d5e5dad8bbe1398c61fb35686f22fb` has successful Web CI run #317. The PR is still 66 commits ahead and 18 behind current `main`; its documentation includes older inventory counts. Do not merge the branch wholesale without reconciling its code and docs against current `main`.
- PR #73 fixes the BSE SENSEX chart interval. Its first Web CI run failed because the regression test had the NIFTY and SENSEX interval expectations reversed. The test was corrected on head `30d7fb0f60d909e6f3f3029f06016ff7099f7fdf`. Replacement Web CI #431 passed all checks, including Vitest, both production build targets, npm audit, and Gitleaks. Android run #75 has completed the web build and Android project setup and is still building the APK; PR #73 is not fully CI-verified until that job finishes successfully.

No database, Auth, Storage, Edge Function, Production, or deployment writes were performed for this refresh.
