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

## Database Migrations & AMFI Scheduled Sync
Apply the migrations in order against the linked Supabase project (`mjtibponumrybuddbtph`):
1. `supabase/migrations/0005_investment_tracking.sql`
2. `supabase/migrations/0006_amfi_nav_cron.sql`

### Safe Application Instructions
```bash
npx supabase link --project-ref mjtibponumrybuddbtph
npx supabase db push
```
*(Or paste the SQL from `0005_investment_tracking.sql` and `0006_amfi_nav_cron.sql` into the Supabase Dashboard SQL Editor — both use `create table if not exists` and preserve all existing tables and RLS policies.)*

### Deploy AMFI Edge Functions & Enable Daily Cron
```bash
npx supabase functions deploy amfi-nav
npx supabase functions deploy amfi-nav-sync
npx supabase secrets set CRON_SECRET=your-random-cron-secret
```
Then enable `pg_cron` and `pg_net` in the Supabase Dashboard and run the `cron.schedule(...)` block from `0006_amfi_nav_cron.sql` (`0 18 * * 1-5` UTC / 23:30 IST weekdays). Sync status is recorded in `public.amfi_sync_status` (`last_success_at`, `latest_nav_date`, `schemes_processed`, `last_error`), and `amfi-nav-sync` never overwrites newer NAV dates with older data.

## TrueData Authorization & Licensing Notes
- TrueData Workspace access does **not** automatically grant programmatic API or multi-user redistribution rights.
- Keep `TRUEDATA_API_ENABLED=false` and `TRUEDATA_LICENSE_APPROVED=false` until written authorization and API credentials are confirmed.
- Delayed data (15-min) must always be labeled `15-min delayed` and never labeled as live.

## Deployment & Testing
- Existing Render static/frontend deployment remains unchanged.
- Run `npm run build` (`tsc -b && vite build`) and `npm test` (`vitest run`) to verify TypeScript, bundling, and investment unit/integration tests.
