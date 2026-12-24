# LEDGER — Production Readiness Audit

**Date:** 2026-12-23  
**Scope:** Complete 10-area audit of LEDGER (`expense-tracker`)  
**Overall Verdict:** **NOT READY** for live Supabase production deployment until environment variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) are configured and live Supabase integration/RLS tests are executed against the target project. Local/demo mode and static build are verified and passing.

---

## Executive Summary

All 10 audit areas were inspected across source code, database schema (`supabase/migrations/0001_initial_schema.sql`), unit/integration tests, production build (`npm run build`), and live browser rendering (desktop `1280x800` and mobile `375x812`).

During the audit, **12 issues** were identified (**2 Critical**, **4 High**, **3 Medium**, **3 Low**). All Critical, High, and key Medium issues have been fixed and verified with `npm run build` and `npx vitest run` (3 test files, 16 tests passing).

---

## Area-by-Area Audit Findings

### 1. Authentication (Signup, Login, Logout, Session Restore)
- **Status:** Fixed (Local verified; Live Supabase unverified due to missing `.env`)
- **Findings:**
  - **Critical:** No `supabase.auth.onAuthStateChange` listener existed, so token refresh or external sign-out did not update app state.
  - **Critical:** `signOut()` did not reset `isLocked` to `false`, risking lock-screen leakage across sessions.
  - **High:** Local fallback `signIn()` and `signUp()` did not reset `route` to `startupScreen` (e.g. signing out from Settings and logging back in left the user on Settings).
- **Fixes Applied:** Added `onAuthStateChange` subscription in `src/store/LedgerContext.tsx`, reset `isLocked` on `signOut()`, and reset `route` on local `signIn`/`signUp`.

### 2. Supabase (CRUD for Every Module, RLS, UUIDs, Data Isolation)
- **Status:** Code Fixed; Live Verification Blocked (No `.env` configured)
- **Findings:**
  - **Critical:** Only `transactions` (insert/delete) and `transfer_between_wallets` RPC had Supabase calls; `wallets.balance` was never updated on transaction add/edit/delete, `updateTransaction` never synced, `transfer_between_wallets` had a local/remote UUID mismatch, and 10 modules (`wallets`, `budgets`, `goals`, `assets_liabilities`, `investments`, `subscriptions`, `bills`, `loans`, `categories`, `notifications`, `profiles`) did not sync mutations to Supabase at all.
  - **High:** `markBillPaid` used hardcoded `'cat-exp-4'` instead of a UUID category ID, which would fail Postgres UUID foreign-key validation.
  - **Environment Limitation:** `.env` / `.env.local` is absent (only `.env.example` exists), so `isSupabaseConfigured` is `false` and live Supabase CRUD/RLS could not be executed against a live project.
- **Fixes Applied:** Added `runSupabaseSync`, `syncWalletBalance`, and `syncProfilePatch` in `src/lib/supabaseRepo.ts`, wired Supabase CRUD + wallet balance sync across all modules in `src/store/LedgerContext.tsx`, reconciled `transfer_between_wallets` returned UUID, and replaced `'cat-exp-4'` with dynamic category lookup.

### 3. Transactions (Income, Expense, Transfers, Editing, Deletion)
- **Status:** Passed
- **Findings:** Local state balance math on add/edit/delete/transfer is accurate. Fixed `AddTransactionModal.tsx` UTC date shift and hardcoded default date (`2026-12-23`), and wired Supabase balance/row sync.

### 4. Wallets, Categories, Budgets & Savings Goals
- **Status:** Passed
- **Findings:** Wallet deletion guard (`wallets.length > 1`), budget upsert/progress (`healthy`, `near_limit`, `over`), goal contributions with optional wallet deduction, and category reordering all work properly. Added Supabase sync for all four modules.

### 5. Net Worth, Investments & Subscriptions
- **Status:** Passed
- **Findings:** `computeNetWorth`, `computeInvestmentSummary`, and `computeSubscriptionCosts` are accurate. Added Supabase sync for `assets_liabilities`, `investments`, and `subscriptions`.
- **Low:** `InvestmentsPage.tsx` defaults new holding `purchasedAt` to hardcoded `'2026-12-23'`; `NetWorthPage.tsx` and `InvestmentsPage.tsx` use synthetic historical multipliers for 6-month trend charts.

### 6. Bills, Loans & Notifications
- **Status:** Passed
- **Findings:** `markBillPaid` creates an expense transaction and deducts from the wallet; `recordLoanRepayment` updates remaining balance and wallet balance; notifications mark read individually and in bulk. Added Supabase sync for all three.

### 7. PIN Lock & Application Startup
- **Status:** Fixed
- **Findings:**
  - **High:** `unlockWithBiometrics()` unconditionally unlocked even when `PublicKeyCredential` was unavailable in the browser.
  - **Medium:** `SecurityModal` allowed non-numeric PINs.
- **Fixes Applied:** `unlockWithBiometrics()` now rejects and prompts for PIN when `PublicKeyCredential` is unavailable; `SecurityModal.tsx` enforces 4–6 numeric digits (`/^\d{4,6}$/`).

### 8. Search, Filters, Exports & Backup Restoration
- **Status:** Fixed
- **Findings:**
  - **High:** `parseLedgerBackupJSON` did not normalize missing optional arrays (`budgets`, `goals`, etc.), risking runtime crashes on partial backups.
  - **Medium:** In `TransactionsPage.tsx`, `.ledger-field` CSS padding overrode Tailwind `pl-10`, causing the search icon to overlap `"Search transactions"`.
- **Fixes Applied:** Hardened `parseLedgerBackupJSON` in `src/lib/backup.ts` and moved `.ledger-*` utility classes into `@layer components` in `src/index.css`.

### 9. Dark/Light Themes & Responsive Mobile Layouts
- **Status:** Passed
- **Findings:** Verified in Chrome at `1280x800` (desktop) and `375x812` (mobile). Dark/light theme toggle updates all surfaces cleanly with zero horizontal overflow. Mobile drawer and bottom navigation bar work without clipping.

### 10. Offline Handling, Loading States & Error Recovery
- **Status:** Improved
- **Findings:**
  - **Medium:** Missing `/favicon.ico` caused a 404 console error on every load.
  - **Medium:** `hydrateUser` silently swallowed offline/fetch errors without notifying the user.
- **Fixes Applied:** Added inline SVG favicon in `index.html` and surfaced an info toast when remote hydration fails.
