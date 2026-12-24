# LEDGER — Complete Screen & Modal Inventory

All screens, sub-views, and modals observed in the `Redesign-Ledger-App` Figma Make prototype.

## A. Authentication & Onboarding
1. **Welcome (`/welcome`)** — Split two-card layout: left purple gradient brand card (`LEDGER` + *"Take control of your money."*), right auth card (`Log in`, `Create an account`, `Explore demo`).
2. **Log in (`/login`)** — Email/password form, `Forgot password?` link, `Sign in` CTA, switch to Sign up.
3. **Create an account (`/signup`)** — Full name, email, password, currency selection, create account CTA.
4. **Forgot password (`/forgot-password`)** — Email input + reset link flow.

## B. Core Application Screens (Sidebar — Main Menu)
5. **Overview (`/`)**
   - Greeting header + date + theme toggle + notifications bell + month selector + `+ Add transaction`
   - Hero Total Balance card (mask toggle, `% vs last month`, `Income`, `Expenses`, `Net cash flow`)
   - Quick Actions (`Add income`, `Add expense`, `Transfer`, `Add wallet`)
   - `My wallets` card (top wallets + `View all ->`)
   - `Cash flow` dual-line area chart (`Last 3/6/12 months`)
   - `Spending breakdown` donut chart (`Details ->`)
   - `Recent transactions` list (`View all ->`)
   - `Upcoming bills` list (status badges: `Overdue`, `Due today`, `Upcoming`)
   - `AI insights` summary card (`Explore ->`)
   - `Net worth` summary card
   - `Budgets` progress overview
   - `Savings goals` progress overview
6. **Transactions (`/transactions`)**
   - Search bar + `Filters` button (type, category, wallet, date range) + `+ Add transaction`
   - Date-grouped transaction list (`23 Dec 2026`, `22 Dec 2026`, etc.) with edit/delete/detail interaction
   - Mobile floating `+` FAB
7. **Calendar (`/calendar`)**
   - Monthly KPI strip (`Income`, `Expenses`, `Net cash flow`)
   - Interactive month calendar grid with `+`/`-` transaction dots and purple scheduled payment dots
   - Selected date detail panel (`23 Dec 2026` net cash flow, bills due, transactions)
   - `Scheduled payments` list below
8. **Statistics (`/statistics`)**
   - Period tabs (`Day`, `Week`, `Month`, `Year`, `Custom`) + Month selector
   - KPI strip (`Income`, `Expenses`, `Net cash flow`)
   - `Financial health` banner (`% of income retained`, comparison delta)
   - `Cash flow` chart (`Area` / `Bar` selector) + 6-month `Cash flow` chart
   - `Spending breakdown` donut + `Wallet distribution` donut + `Activity history`
9. **Wallets (`/wallets`)**
   - `Total balance` card
   - Wallet cards grid (`HDFC Bank`, `Cash`, `Credit Card`, etc.) with account type & currency
   - `Transfer between wallets` button/modal
   - `Management` quick links (`Budgets`, `Goals`, `Loans & debts`, `Recurring`, `Categories`)

## C. Planning & Wealth Modules (Sidebar — Planning)
10. **Budgets (`/budgets`)** — Month selector, `+ Add budget`, KPI strip (`Monthly budget`, `Spent`, `Remaining`), category budget cards with progress bars & `Near limit` / `Over budget` warnings, `Monthly budget history`.
11. **Goals (`/goals`)** — `+ Add goal`, goal cards with icon, progress %, saved vs target, target date, and `+ Add money` button.
12. **Net worth (`/net-worth`)** — `+ Add asset`, KPI strip (`Net worth`, `Total assets`, `Liabilities`), `Net worth history` 6-month chart, `Asset allocation` donut, `Other assets & liabilities` (`+ Liability`), `Liabilities breakdown`.
13. **Investments (`/investments`)** — `+ Add investment`, KPI strip (`Current value`, `Invested`, `Profit / loss`), `Portfolio value` chart, `Asset allocation` donut, `Holdings` list (with gain/loss), `Investment history`.
14. **Subscriptions (`/subscriptions`)** — `+ Add subscription`, KPI strip (`Monthly cost`, `Annual cost`), `Active` / `Cancelled` tabs, `Renewal calendar`, `Payment history`.
15. **Bills & reminders (`/bills`)** — `+ Add bill`, KPI strip (`Upcoming`, `Due today`, `Overdue`), filter tabs (`All`, `Upcoming`, `Due today`, `Overdue`, `Paid`), `Payment calendar`, `Payment history` (with empty state).
16. **Loans & debts (`/loans`)** — `+ Add debt`, KPI strip (`Total debt`, `Receivable`, `Net owed`), loan/receivable cards with `Record repayment` CTA.
17. **Categories (`/categories`)** — `+ Add category`, `Expense` / `Income` segmented toggle, reorderable category cards (`↑` / `↓` + edit/delete).

## D. Intelligence, Settings & Modals
18. **AI financial insights (`/insights`)** — `Ledger insights` monthly summary card + `View financial report` modal/view, `Ask Ledger` interactive chat with suggested prompts, `Spending patterns`, `Budget check`, `Upcoming obligations`, `Savings outlook`, `30-day cash forecast`.
19. **Settings (`/settings`)** — Profile card (`Sridhar · Personal account`), `Welcome & sign-in preview`, `Design system`, `Notifications` toggles (`Budget warnings`, `Bill reminders`), `Management` links, `Preferences` (`Appearance`, `Currency`, `First day of week`, `Startup screen`, `Language`), `Data & privacy` (`Export backup (JSON)`, `Import backup`, `Security`, `About Ledger`).
20. **Design system (`/design-system`)** — `Tokens`, `Components`, `Page index` tabs.
21. **Mobile More (`/more`) & Drawer** — Grouped directory of all modules not in the 5-tab bottom bar.
22. **Modals / Bottom Sheets:**
    - `Add / Edit Transaction` (Income / Expense / Transfer tabs, amount, description, category, wallet, date, time, memo, recurring toggle, receipt upload)
    - `Transfer between wallets`
    - `Add / Edit Wallet`, `Budget`, `Goal` (+ `Add money`), `Asset / Liability`, `Investment`, `Subscription`, `Bill`, `Loan / Debt` (+ `Record repayment`), `Category`
    - `Notifications` modal (`Mark all as read`, clickable alerts)
    - `Security` modal (`PIN lock`, `Biometrics / passkey`, `Mask amounts`)
    - `Financial Report` modal/printable summary (linked from AI insights)
