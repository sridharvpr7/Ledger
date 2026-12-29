# Expensa completion status

## Completed locally
- Final verification passed 13 test files and 97 tests. TypeScript and the production build passed.
- The JavaScript entry fell from 809.73 kB to 768.74 kB. The build still reports a large-chunk warning.
- No lint script is configured.
- Recorded the baseline and implemented the functional fixes in the fix log.
- Added regression tests for queue acknowledgement, pending refresh and storage failures.
- Added route-level loading for selected pages.

## Remaining
- Financial writes across transactions and wallets still need a database-level atomic reconciliation design for concurrent devices and interrupted requests.
- Broader feature-by-feature end-to-end verification remains incomplete.
- Some write paths outside transactions and wallets still bypass the offline queue.
- Queue retry and record overlays do not resolve concurrent edits from separate devices.

## External access
- Live Supabase migration history, deployed database behavior, Telegram, OCR and market data have not been verified.
- Security audit and security-focused changes were not performed.

## Production readiness
- [ ] Verify deployed migrations and live integrations.
- [ ] Verify interrupted and concurrent financial writes against a disposable database.
- [ ] Complete independent security review.
- [ ] Verify responsive layouts on target devices.

No production deployment or production data changes were performed.

## Follow-up verification
13 test files and 98 tests passed. TypeScript and production build passed. Entry bundle 768.78 kB with a chunk-size warning. Live integrations and security review remain unverified. Final classification: NOT READY.

## 2026-12-29 Phase 1 continuation update
- GitHub PR #27 (financial form native validation) was merged. Main commit: `4b06b575272d94f3c28af5e6be42fe9fa936ed35`.
- GitHub Actions main workflow run #126 (`52457630042`) completed successfully: `npm ci`, `npm test`, `npm run build`, high-severity npm audit, and repository secret scan all passed.
- Expensa-Test project is ACTIVE_HEALTHY. Live migration inventory currently contains 43 entries, aligned with the 43 executable migration files previously audited.
- Latest Test advisor checks completed. Outstanding findings: leaked-password protection disabled; two authenticated SECURITY DEFINER RPCs intentionally callable and ownership-checked; one service-only RLS table with no policies; two unused-index informational notices. No index or Auth setting was changed in this pass.
- The above does not close authenticated Storage API E2E, financial concurrency/retry E2E, backup/restore, or Production-specific reconciliation gates.
- Production remains read-only. No Production migrations, SQL writes, data cleanup, or Auth/Storage setting changes were performed.

**Current Phase 1 classification: NOT COMPLETE — release gates remain open.**


## 2026-12-29 follow-up — current Test advisor and deployment safety

- Rechecked the live Expensa-Test project: it is `ACTIVE_HEALTHY`; its migration inventory still contains 43 records.
- Latest Test advisor checks completed. Current findings are: leaked-password protection disabled; two intentionally authenticated-callable SECURITY DEFINER RPCs (`apply_financial_payment` and `delete_saving_challenge`); the service-only `telegram_processed_updates` table has RLS but no policies; and two unused-index informational notices. No Auth setting, grant, policy, or index was changed.
- Rechecked Production advisors read-only. The anonymous-executable SECURITY DEFINER `transfer_between_wallets` remains a security warning; leaked-password protection remains disabled; 30 RLS init-plan warnings and 17 unindexed-FK notices remain; `handle_updated_at` has mutable search_path. Production remains unchanged.
- Test Edge Function inventory currently lists only `delete-account` v5 with `verify_jwt=true`. Aggregate last-24-hour logs show 2 HTTP 200 and 5 HTTP 401 responses for that route. These status codes do not by themselves prove full account cascade or Storage lifecycle correctness. Two requests to `/functions/v1/telegram-link` returned 404; caller tracing is required.
- Critical deployment safety finding: tracked `supabase/config.toml` still declares the Production project ref `mjtibponumrybuddbtph`, not Test. Do not use bare Supabase CLI deployment/migration commands from this checkout. Any future Test operation must explicitly target `regakrllhpzmoqcpkild` and verify the project ref before execution. The config was not changed in this audit because deployment automation dependencies have not yet been fully reviewed.
- Added `docs/phase1/test-edge-function-and-cli-target-audit-2026-12-29.md` with evidence and follow-up actions.

**Phase 1 remains IN PROGRESS / NOT COMPLETE.** Authenticated app E2E, Storage two-user E2E, financial concurrency/retry E2E, verified backup/restore, and Production-specific review remain open. No Production changes were made.
