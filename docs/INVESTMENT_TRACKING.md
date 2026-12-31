# EXPENSA Investment & Market Tracking Architecture

## Overview
EXPENSA separates **private user portfolio data** (stored per-user in Supabase with Row-Level Security) from **market data feeds**:
- **Mutual Funds**: Uses official AMFI NAV data (`https://portal.amfiindia.com/spages/NAVAll.txt`) via the `amfi-nav` Supabase Edge Function (`supabase/functions/amfi-nav/index.ts`) and `parseAmfiNavText` (`src/features/investments/services/amfiParser.ts`). Works independently of NSE/BSE settings.
- **NSE & BSE Equities**: Uses a provider-independent backend adapter (`server/market-data/`) designed for TrueData, gated by explicit API authorization and licensing flags.

## Required Environment Variables (Backend Only)
Never prefix TrueData or Supabase service-role credentials with `VITE_`:

```env
MARKET_DATA_PROVIDER=truedata
TRUEDATA_USER_ID=
TRUEDATA_PASSWORD=
TRUEDATA_API_ENABLED=false
TRUEDATA_LICENSE_APPROVED=false
MARKET_DATA_MODE=delayed
MARKET_DATA_DELAY_MINUTES=15
MARKET_DATA_PORT=3001
NODE_ENV=production
```

## Database migrations and Production safety

**Do not run `supabase db push`, replay the Test migration chain, or paste the legacy migration SQL into Production based on this document.**

Expensa-Test and Production have environment-specific migration histories. As of 2026-12-31, Test records 66 migrations and Production records 54. Production's schema has been reconciled to 33 public tables and 354 columns, but remaining trigger/constraint and routine differences require object-by-object review. A matching table/column count is not a Production rollout plan.

Before any Production DDL:
1. Create a secure Production backup and verify a restore into a separate isolated disposable target.
2. Compare exact migration SQL with current Production objects, grants, data and dependencies.
3. Run data preflight and define an abort/rollback or forward-repair plan.
4. Apply only the specifically reviewed Production migration sequence, then verify catalog and runtime behavior.

Never use Production for a restore test. Do not place database URLs, passwords, service-role keys, or signing secrets in this repository or in chat.

## AMFI NAV synchronization

The Production `amfi-nav-sync` Edge Function currently has gateway JWT verification disabled and performs its own fail-closed authentication: it requires the exact `Authorization: Bearer <CRON_SECRET>` header. It returns an error if `CRON_SECRET` is missing and does **not** accept the Supabase service-role key as a substitute. Do not use the old placeholder `YOUR_SERVICE_ROLE_OR_CRON_KEY` in the historical `0006_amfi_nav_cron.sql` template.

Production's live database currently has no `pg_cron` or `pg_net` extension, no `cron.job` table, and no AMFI sync status row. The actual scheduler/caller and successful invocation are therefore **not verified**. The following is documentation of the desired cadence, not evidence that a job exists:
- Weekdays at 18:00 UTC (23:30 IST).
- Caller must send the dedicated `CRON_SECRET` bearer token.
- Verify a successful `amfi_sync_status` row after the scheduler is configured.

Use an approved external scheduler or explicitly provision and review the in-database scheduler. Do not enable extensions, store secrets in cron SQL, or create a scheduled job until the caller, secret storage, retry policy, timezone, and operational owner are confirmed. Never print or commit secret values.

## TrueData Authorization & Licensing Notes
- TrueData Workspace access does **not** automatically grant programmatic API or multi-user redistribution rights.
- Keep `TRUEDATA_API_ENABLED=false` and `TRUEDATA_LICENSE_APPROVED=false` until written authorization and API credentials are confirmed.
- Delayed data (15-min) must always be labeled `15-min delayed` and never labeled as live.

## Deployment & Testing
- Existing Render static/frontend deployment remains unchanged.
- Run `npm run build` (`tsc -b && vite build`) and `npm test` (`vitest run`) to verify TypeScript, bundling, and investment unit/integration tests.
