# LEDGER — Test Results

## 1. Production Build (`npm run build`)
- **Command:** `npm run build` (`tsc -b && vite build`)
- **Result:** **PASSED** (`exit code 0`, built in `15.52s`)
- **Output:** `dist/index.html` (`0.71 kB`), `dist/assets/index-*.css` (`32.96 kB`), `dist/assets/index-*.js` (`675.55 kB`, gzip `176.00 kB`).

## 2. Automated Test Suite (`npx vitest run`)
- **Command:** `npx vitest run`
- **Test Files:** **3 passed (3)**
  - `src/test/finance.test.ts` — **10 passed (10)** (`58ms`–`74ms`)
  - `src/test/app.test.tsx` — **2 passed (2)** (`5356ms`)
  - `src/test/critical.test.tsx` — **4 passed (4)** (`7089ms`)
- **Total Tests:** **16 passed (16)**
- **Note on Sandbox Exit Code:** Inside the Windows terminal sandbox, Vitest's pre-run coverage/dependency probe logs `EPERM: operation not permitted, open 'C:\Users\sridh\package.json'` (a parent directory outside the workspace) and exits with `1` even though all 3 test files and 16/16 tests execute and pass.

### Test Coverage Summary
- **Finance Calculations (`finance.test.ts`):** Total balance, monthly income/expense/net cash flow, spending breakdown, budget progress (`healthy`, `near_limit`, `over`), net worth, investments, subscriptions, bills, and 6-month cash flow series.
- **App Integration (`app.test.tsx`):** Welcome screen, demo mode entry, navigation across all modules, transaction search filter, dark/light theme toggle, and adding an expense transaction updating total balance.
- **Critical Flows (`critical.test.tsx`):** Local signup/signout/login, income addition + transaction editing + transaction deletion with wallet balance recalculation, wallet-to-wallet transfer, amount masking toggle, bill payment (`markBillPaid`), loan repayment (`recordLoanRepayment`), JSON/CSV export, and backup restoration (full, partial normalization, and malformed rejection).

## 3. Browser & Responsive Layout Verification (`http://localhost:5173`)
- **Desktop (`1280x800`):** Verified Overview, Transactions, Wallets, Budgets, and Settings. Dark/light theme toggle verified with crisp contrast and zero horizontal overflow.
- **Mobile (`375x812`):** Verified Overview, Transactions, Wallets, and Budgets. Top header, mobile drawer, bottom navigation bar, and floating `+` button render cleanly with zero horizontal overflow.

## 4. Live Supabase Verification
- **Result:** **NOT EXECUTED (BLOCKED — NO CONFIGURED PROJECT)**
- `.env` / `.env.local` is not present in the workspace (only `.env.example` with placeholder values) and `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` are unset.
