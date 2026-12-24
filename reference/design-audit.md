# LEDGER — Figma Make Design Audit

- **Source:** `https://www.figma.com/make/JiVTA4BlV1NTPBECXk1tRY/Redesign-Ledger-App` (strictly read-only reference)
- **Brand:** `LEDGER` — *"Take control of your money."*
- **Access & Limitations:** Inspected in View-only mode via Google Chrome + Chrome DevTools. The Figma Make `Review` / `Diff` source code panel is locked in View-only mode (`"Diff unavailable"`). All screens, navigation, modals, responsive layouts, and compiled CSS/HTML metadata were captured directly from the live Preview iframe.

---

## 1. Design Tokens

### Color System

| Token | Role | Dark Theme | Light Theme |
| :--- | :--- | :--- | :--- |
| `--bg` | Page background | `#0B0D15` | `#F4F5FB` |
| `--side` | Sidebar & navigation | `#10121D` | `#FFFFFF` |
| `--panel` | Card / section surface | `#151824` | `#FFFFFF` |
| `--field` | Input / field surface | `#111420` | `#F8F8FD` |
| `--edge` | 1px border / divider | `#262A39` | `#E4E5EE` |
| `--text` | Primary text | `#F5F6FC` | `#17192B` |
| `--muted` | Secondary / label text | `#9CA3B9` | `#636A80` |
| `--accent` | Brand primary / active | `#A791FF` | `#6447DC` |
| `--pos` | Positive / income / health | `#44D9AA` | `#087955` |
| `--neg` | Negative / expense / overdue | `#FF7E91` | `#C42F50` |

Additional semantic/brand surfaces observed:
- **Hero Balance Card & Auth Brand Panel:** Rich purple linear/radial gradient (`#6F52ED` -> `#4A2EC4`) with subtle curved SVG wave line-art overlay on the right, white typography (`#FFFFFF`), translucent pill badge (`rgba(255,255,255,0.16)`).
- **Primary CTA Button:** `#6447DC` / `#6F52ED` fill with `#FFFFFF` label, `border-radius: 12px`, `min-height: 44px`, `active: scale(0.98)`.
- **Category / Chart Palette:** Purple (`#A791FF`), Blue (`#5B9BFF`), Teal/Green (`#44D9AA`), Amber (`#F4A261` / `#E9B949`), Pink/Rose (`#FF7E91` / `#E879F9`).

### Typography
- **Font Family:** `Inter Variable`, `ui-sans-serif, system-ui, sans-serif`
- **Base Body:** `14px`, antialiased (`-webkit-font-smoothing: antialiased`)
- **Scale:**
  - `h1`: `clamp(24px, 2.1vw, 32px)`, weight `600`, `letter-spacing: -0.044em`, `line-height: 1.25`
  - `h2`: `18px`, weight `600`, `letter-spacing: -0.035em`
  - `strong` (KPI values): `22px`–`32px`, weight `600`, `letter-spacing: -0.035em`
  - `h3` (section labels): `13px`, color `var(--muted)`
  - `p`: `14px`, `line-height: 1.55`, color `var(--muted)`
  - `small` / `em`: `13px`, color `var(--muted)`
  - `12px`: micro labels, chart ticks, axis labels

### Spacing, Radii & Motion
- **Spacing Scale:** `4px`, `8px`, `12px`, `16px`, `24px`, `32px`, `48px`
- **Card / Section (`section`):** `background: var(--panel); border: 1px solid var(--edge); border-radius: 20px;`
- **Interactive Controls:** `min-height: 44px`, `font-weight: 500`, `gap: 8px`, `transition: background .18s, color .18s, transform .18s`, `active: scale(0.98)`
- **Icons:** Lucide icons (`stroke-width: 1.85px`)
- **Accessibility:** `:focus-visible` `2px solid` with `2px` offset; `prefers-reduced-motion: reduce` disables transitions/animations.

---

## 2. Navigation & Responsive Architecture

### Desktop (`>= 1024px`)
- Fixed left sidebar (`--side`, ~`240px`–`260px` wide) with right border `1px solid var(--edge)`:
  - Top brand header: Purple rounded-square LEDGER icon + `LEDGER` wordmark.
  - **MAIN MENU:** `Overview`, `Transactions`, `Calendar`, `Statistics`, `Wallets`
  - **PLANNING:** `Budgets`, `Goals`, `Net worth`, `Investments`, `Subscriptions`, `Bills & reminders`, `Loans & debts`, `Categories`
  - **Footer Nav:** `AI financial insights`, `Settings`
  - Active item has translucent purple pill background with left accent glow and `--accent` / `#FFFFFF` text.
- Main content header:
  - Back arrow + Page title (or greeting `"Good afternoon, Sridhar"` + date on Overview) on the left.
  - Right controls: Theme toggle (sun/moon), Notifications bell (with badge when unread), Period/Month selector (`December 2026`), Primary CTA (`+ Add transaction`, `+ Add budget`, etc.).

### Mobile (`< 768px` / `390×844` tested)
- Top header bar: Hamburger (`Open menu`) + `LEDGER` logo/account dropdown + Theme toggle + Notifications bell + User avatar.
- Full-height slide-out **Menu** drawer containing all desktop sidebar groups (`MAIN MENU`, `PLANNING`, footer items).
- Fixed 5-tab **Bottom Navigation Bar**: `Home`, `Transactions`, `Statistics`, `Wallets`, `More`.
- Floating `+` Action Button (FAB) on Transactions/Overview for quick entry.
- Modals/dialogs adapt into **bottom sheets** on mobile viewports.

---

## 3. Reusable Component Patterns
1. **KPI Summary Strip:** Horizontal 3-column card (`Total` / `Income` / `Expenses` or `Net worth` / `Assets` / `Liabilities`) with large tabular numbers.
2. **Hero Balance Card:** Gradient card with eye-mask toggle, percentage delta pill, and 3-column footer metrics.
3. **Quick Action Tile:** 4-up grid of icon-badged action buttons (`Add income`, `Add expense`, `Transfer`, `Add wallet`).
4. **Transaction / Activity Row:** Rounded-square category icon badge, title, subtitle (`time · wallet`), category label, right-aligned signed amount (`+₹...` in `--pos`, `-₹...` in `--neg`).
5. **Dual-Line / Area Chart:** Smooth spline SVG/Canvas chart with gradient area fill, horizontal gridlines, interactive hover tooltips, and period selector (`Last 3/6/12 months`, `Day/Week/Month/Year/Custom`).
6. **Donut Breakdown Chart:** Segmented ring chart with center `Total` figure and right-side percentage legend.
7. **Progress Bar Card:** Used in Budgets (`73%`, `91% · Near limit` amber bar) and Goals (`62%`, `29%`) with `Add money` action.
8. **Segmented Tab Switcher:** Pill container with active `--accent` pill (`Expense` / `Income`, `Active` / `Cancelled`, `All` / `Upcoming` / `Due today` / `Overdue` / `Paid`, `Tokens` / `Components` / `Page index`).
9. **Modal / Bottom Sheet:** Centered dark/light overlay card with close `X`, form fields (`--field` background, `--edge` border), inline validation (`--neg`), and full-width primary CTA.
