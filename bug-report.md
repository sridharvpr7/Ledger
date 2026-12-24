# LEDGER — Bug Report

| ID | Severity | Area | Description | Status | Location |
|---|---|---|---|---|---|
| BUG-01 | **Critical** | Supabase Sync | CRUD mutations for wallets, budgets, goals, assets/liabilities, investments, subscriptions, bills, loans, categories, notifications, and profiles never synced to Supabase; `addTransaction`/`deleteTransaction` did not update `wallets.balance` in Supabase; `updateTransaction` did not sync at all; `transferBetweenWallets` had local/remote UUID mismatch. | **Fixed** | `src/store/LedgerContext.tsx`, `src/lib/supabaseRepo.ts` |
| BUG-02 | **Critical** | Auth / Session | Missing `supabase.auth.onAuthStateChange` listener; `signOut()` did not reset `isLocked` to `false`. | **Fixed** | `src/store/LedgerContext.tsx` |
| BUG-03 | **High** | Bills / Supabase | `markBillPaid` used hardcoded `'cat-exp-4'` instead of a UUID category ID, failing Postgres UUID FK constraints. | **Fixed** | `src/store/LedgerContext.tsx` |
| BUG-04 | **High** | Security / PIN | `unlockWithBiometrics()` unlocked unconditionally even when `PublicKeyCredential` was unavailable. | **Fixed** | `src/store/LedgerContext.tsx` |
| BUG-05 | **High** | Backup Restore | `parseLedgerBackupJSON` did not default missing optional arrays (`budgets`, `goals`, etc.) to `[]`. | **Fixed** | `src/lib/backup.ts` |
| BUG-06 | **High** | Auth / Navigation | Local fallback `signIn()` and `signUp()` did not reset `route` to `startupScreen` after signing out from another page. | **Fixed** | `src/store/LedgerContext.tsx` |
| BUG-07 | **High** | Transactions Modal | `AddTransactionModal` used hardcoded `'2026-12-23'` / `'13:34'` for new entries and `toISOString().slice(0, 10)` (UTC shift) when editing. | **Fixed** | `src/components/modals/AddTransactionModal.tsx` |
| BUG-08 | **Medium** | UI / CSS | Unlayered `.ledger-field` padding overrode Tailwind `pl-10`/`pr-11`, causing search icon overlap in `TransactionsPage` and password eye overlap in `AuthFlow`. | **Fixed** | `src/index.css` |
| BUG-09 | **Medium** | Browser Console | Missing `/favicon.ico` produced a 404 console error on page load. | **Fixed** | `index.html` |
| BUG-10 | **Medium** | PIN Validation | `SecurityModal` allowed non-numeric PINs (only checked `length < 4`). | **Fixed** | `src/components/modals/SecurityModal.tsx` |
| BUG-11 | **Low** | Overview / Charts | `OverviewPage` displays hardcoded `+23.7% vs last month`; `NetWorthPage` and `InvestmentsPage` render synthetic 6-month trend curves; `AppShell` and `InvestmentsPage` have hardcoded `2026-12-23` dates. | **Open (Low)** | `src/pages/OverviewPage.tsx`, `src/pages/NetWorthPage.tsx`, `src/pages/InvestmentsPage.tsx`, `src/components/layout/AppShell.tsx` |
| BUG-12 | **Low** | Bundle Size | Vite production bundle `dist/assets/index-*.js` is `675.55 kB` (>500 kB chunk warning). | **Open (Low)** | `vite.config.ts` |
