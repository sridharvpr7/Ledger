# Expensa preflight audit — 2026-12-28

## Scope and evidence boundary

This report audits the GitHub-hosted repository snapshot only. The local Windows checkout, local Git index/worktree, Figma live preview, and Supabase Test/Production consoles were not accessible in this run. Therefore no claim is made that local changes are clean, that the live database matches migrations, or that secrets are absent from every commit.

## Verified GitHub state

- Repository: https://github.com/sridharvpr7/Ledger
- Default branch: `main`
- Snapshot commit: `75bbf496508e39c8cb96c3db076816e880cb4106`
- Commit: merge PR #6, `fix(db): secure challenge deletion authorization`
- Pushed: 2026-12-28 06:25:53 UTC
- Repository visibility: public
- Default branch protection: disabled
- Snapshot backup branch created: `backup/pre-audit-20261228`, pointing to the exact commit above.
- No application files, migrations, database records, or production settings were changed by this audit.

## Design reference and feature inventory

- Read-only Figma reference documented at https://www.figma.com/make/JiVTA4BlV1NTPBECXk1tRY/Redesign-Ledger-App
- Existing design audit: `reference/design-audit.md`
- Existing screen inventory: `reference/screen-inventory.md`
- Design identity recorded: LEDGER / “Take control of your money”; purple accent, dark/light themes, Inter Variable, desktop sidebar, mobile drawer + bottom navigation, responsive sheets/modals.
- Source architecture: React + TypeScript + Vite; `src/App.tsx`; `src/store/LedgerContext.tsx`; `src/lib/`; `src/pages/`; `src/components/`; Supabase migrations/functions; PWA service worker.
- Page modules present: Overview, Transactions, Calendar, Statistics, Wallets, Budgets, Goals, Saving Challenges, Net Worth, Investments, Subscriptions, Bills, Reminders, Loans, Categories, More, Settings, AI Insights, Design System.
- Exact pixel/interaction comparison against the current live Figma preview was not re-run; the existing design documents are the available evidence.

## Repository inventory

- Recursive Git tree: 273 entries; 217 file entries.
- Client pages/components/store/lib and 20+ test modules are present.
- Supabase migration history includes 0001–0024, plus two historical backup/incomplete migration copies.
- A legacy `phase2-backup-20261225-133348/` tree is committed.
- `tsconfig.tsbuildinfo` and `supabase/.temp/cli-latest` are present in the repository tree and should be reviewed as generated artifacts.
- `.env.example` contains duplicate `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` entries. Consolidate only after validating all deployment consumers.
- `.gitignore` excludes `.env` and `.env.*` while allowing `.env.example`.

## TODOs, mocks, duplicate/unused code

- GitHub code search is not indexed for this repository; searches for TODO/FIXME, placeholders, disabled handlers, mocks, and credential patterns returned no indexed matches. This is inconclusive, not a clean scan.
- Mock market provider exists at `server/market-data/providers/mock/MockMarketProvider.ts`; confirm it is development/test-only and cannot be selected in production.
- Historical migration copies and the phase-2 backup tree are intentional historical artifacts unless proven otherwise. Do not delete during this preflight.
- No definitive unused-code or dead-route determination was possible from the remote tree listing alone.

## Existing known gaps (from committed reports)

- Atomic financial writes, timeout-after-commit idempotency, concurrent-device reconciliation, and legacy queue reconciliation remain open.
- Some non-transaction/non-wallet write paths may bypass the offline queue.
- Comprehensive feature-by-feature persistence/ownership tests remain incomplete.
- Live Supabase, Telegram, OCR, market-data and two-user isolation checks remain unverified.
- Independent security review, full RLS/grants/RPC/Edge Function review, dependency advisory scan, responsive/accessibility/device QA remain outstanding.
- No Android/Capacitior native project or signed APK/AAB is recorded.
- Prior reports mark the product NOT READY. Their test counts are historical and are not a fresh run against this exact commit.

## Environment and secrets

- `.env.example` documents public frontend variables and backend-only secrets; service-role, Telegram bot, AI provider and VAPID private keys are explicitly backend-only.
- `supabase/config.toml` contains a project identifier, but this does not establish whether it targets Test or Production.
- No secret-free conclusion can be made: repository is public and a complete history-aware secret scan was not run. Run Gitleaks (including all refs/history) and review any alerts before launch. Rotate any credential found in Git history; removing a value from the current tree is insufficient.
- Compare the exact required variables in application/server/Edge Function code against .env.example and each environment's secret store before deployment.

## Data protection and environment boundaries

- No user transaction or financial data was accessed or changed.
- Preserve current financial data; do not reseed, truncate, reset, or run destructive migrations against Production.
- Use a separate Supabase Test project and isolated test accounts. Verify project URL/ref and auth users before every migration or integration test.
- Production is read-only for this audit. Any Production migration/deployment requires a separately reviewed migration plan, verified backup, and explicit approval.

## Backup and recovery

- GitHub source snapshot: `backup/pre-audit-20261228` at `75bbf496508e39c8cb96c3db076816e880cb4106`.
- This is a source-code backup only; it is not a database backup and does not capture local uncommitted files or secrets.
- Before relying on it, fetch the branch and verify its commit SHA locally.
- Database recovery remains unverified. Configure provider backups/PITR and retention; export a protected pre-migration backup; perform a restore drill only in a disposable project; record RPO/RTO and responsible owner.
- Rollback: stop rollout; restore the prior app build/hosting release; revert forward-compatible application changes; for schema changes prefer a reviewed compensating migration. Do not blindly down-migrate or restore a database over live transactions. Restore database backups only under an incident plan after preserving a forensic snapshot and confirming data-loss window.

## Checklist disposition

| Item | Status | Evidence / blocker |
|---|---|---|
| Verify current Git branch, commit and remote status | PARTIAL | GitHub default branch/head verified; local branch/upstream/ahead-behind unavailable. |
| Confirm clean working tree or document changes | BLOCKED | Local Windows worktree inaccessible; prior committed report documented extensive pre-existing changes. |
| Create verified backup | PARTIAL | Remote backup branch created at exact SHA; local files and database not included. |
| Audit features against current Figma | PARTIAL | Existing Figma audit + screen inventory read; live visual regression not re-run. |
| Complete feature inventory | PARTIAL | Route/page and architecture inventory established; full per-action data-path audit remains. |
| TODO/FIXME/placeholders/disabled/mock audit | BLOCKED | Code search index unavailable; no conclusive full-source scan. |
| Duplicate/legacy/unused code | PARTIAL | Historical migration copies, backup tree and generated artifacts identified; dead-code proof remains. |
| Incomplete workflows and known bugs | PARTIAL | Committed functional, sync, security and readiness reports reviewed; latest full E2E not run. |
| Verify environment variables and .env.example | PARTIAL | Example reviewed; duplicate backend keys found; runtime/deployment parity not verified. |
| Confirm no committed secrets | BLOCKED | No history-aware secret scan or rotation review performed. |
| Preserve financial data | PASS for this audit | No database/data mutation performed. |
| Preserve Figma design | PASS for this audit | No design/source changes made; design reference retained. |
| Establish Test/Production boundaries | PARTIAL | Policy documented; actual Supabase project mapping not verified. |
| Define rollback and recovery | PARTIAL | Source rollback and DB recovery approach documented; provider backup/PITR/restore drill unverified. |

## Required local verification before release

Run in the Windows checkout:
```powershell
Set-Location "C:\Users\sridh\OneDrive\documents\git-hub\Ledger"
git status --short --branch
git branch --show-current
git rev-parse HEAD
git remote -v
git fetch --all --prune
git status -sb
git diff --check
git diff --stat
git ls-files --others --exclude-standard
```

Then create a local archive of the entire checkout (including uncommitted work, excluding node_modules and secrets only after confirming they are backed up separately), verify its hash, and compare local HEAD with the snapshot SHA. Do not reset, clean, stash, rebase, or overwrite any local changes as part of this verification.
