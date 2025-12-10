# Moe Budget HUD

Local-only HTML5 personal finance app styled like a game HUD — built for quick iteration and future offline growth.

## Project Overview
- Purpose: Track income, expenses, budgets, and investments entirely in the browser with a gamified dashboard vibe (Unity/Unreal menu energy without the clutter).
- Scope: Single-page app, dark/neon theme, modular panels, charts for insights, and local persistence only.

## Tech Stack
- HTML5 + modern CSS (Grid/Flex), custom properties for theming.
- Vanilla JavaScript (ES2020+), ES modules.
- IndexedDB via Dexie.js (CDN module) for persistence.
- Chart.js via CDN for visuals (dashboard charts).
- No frameworks, no external data APIs; BRL currency focus.
- Headless checks: Playwright (Chromium) available for quick UI smoke runs.

## Architecture Overview
- Entry: `index.html` wires the shell and loads `assets/js/main.js` (module).
  - Modules:
    - `storage.js`: Dexie-backed IndexedDB access, schema versioning, defaults seeding.
    - `state.js`: In-memory state container with pub/sub.
    - `ui-transactions.js`: transaction add/filter/delete UI wired to state + storage.
    - `ui-budget.js`: budgeting UI (plan vs actual per period).
    - `ui-investments.js`: investments UI (positions, contributions, deltas).
    - `ui-dashboard.js`: KPIs, XP level, and charts (Chart.js).
    - `ui-reports.js`: printable reports and simple forecasts.
    - Settings section: base currency, start-of-week, chart smoothing, XP thresholds, categories/subcategories/tags, backups, shortcuts.
    - Navigation: top-bar tabs for Dashboard, Transactions, Budget, Investments, Reports, Settings.
    - `utils.js`: formatting/helpers.
- Flow: UI triggers ƒ+' state update ƒ+' storage sync ƒ+' render functions refresh panels and charts. Pure helpers handle calculations to keep render deterministic.
  - Budget actuals are derived client-side by matching expense transactions to budget categories for the selected month key (YYYY-MM).
  - Investments: contributions and current values stored locally; totals and per-type breakdown derived client-side.
  - Investment cashflows: Transactions can optionally link to a position; linked entries append a contribution record on that position (tagged with tx id). Editing/deleting the linked transaction keeps the position contribution history in sync.
  - Dashboard: YTD/month KPIs and charts driven from transaction aggregates; XP level derived from net YTD against thresholds.
  - Reports: Monthly table, current-month category breakdown, investment summary, and simple 3-month forecasts (short trend based on last 3 months).
  - Navigation: top-bar tab links (Dashboard, Transactions, Budget, Investments, Reports, Settings) with hash routing; last section remembered in localStorage; sections toggle visibility.
  - Categories live in Settings and feed Transactions/Budget dropdowns.
  - Investment types live in Settings and feed the Investments type dropdown (customizable list; defaults kept as fallback).
  - Investment cashflows auto-adjust linked positions: adding/editing/deleting a linked investment cashflow updates the position’s contribution log and current value (adds contribution, reduces current by tx amount; delete reverses).

## Storage Model
- Backend: IndexedDB wrapped with Dexie.js.
- Versioning: Current schema `v1`; future migrations will bump version and add `upgrade` hooks when altering stores.
- Stores (`v1`):
  - `transactions`: `++id,type,category,date` (fields include `subCategory?`, `amount`, `notes`, `tags?`).
  - `budgetRules`: `++id,period,category` (fields include `plannedAmount`).
  - `investments`: `++id,type,name` (fields include `contributions[]`, `currentValue`).
    - `settings`: `&key` (singleton keyed `app`, includes `baseCurrency`, `preferredStartOfWeek`, `xpThresholds`, `categories[]` with `name`, `subCategories[]`, `tags[]`).
  - Defaults: On first load, settings are seeded to `{ baseCurrency: 'BRL', preferredStartOfWeek: 1, xpThresholds: [0, 5000, 20000, 50000], chartSmoothing: true, categories: [] }`.

## Coding Style & Conventions
- General: Small, focused functions; single responsibility. Separate storage, state, UI, utilities. Avoid god objects.
- Modules: ES modules only; explicit exports/imports. No accidental globals.
- Naming: `camelCase` for variables/functions; `PascalCase` for classes. Prefer descriptive names over abbreviations (allowed: `db`, `ctx`, `id`).
- Comments & docs: JSDoc for public functions. Comment intent/why, not obvious mechanics.
- Error handling: Wrap storage/parsing in `try/catch`. Log errors loudly in dev but keep UI responsive and non-breaking.
- UI & UX: Centralize DOM selectors and event wiring. Non-blocking operations; render-from-state mindset with `update*` functions.
- Game-dev influence: Think state + render loops. Keep deterministic logic and pure helpers for calculations.
- Accessibility: Prefer visible focus states; add `aria-label` for icon-only buttons and `role="alert"` + `aria-live` for validation errors.
- Testing & manual checks: Each major feature documents manual test steps in this README as it lands.

## How to Run Locally
1. Use any static server from the repo root (examples):
   - `npx serve .`
   - `python -m http.server 8000`
   - VS Code Live Server extension
2. Open `http://localhost:8000` (or your port). App is local-only; no backend required.

## Phase Plan
- [x] Phase 1: Project skeleton, HUD shell layout, base theme, README.
- [x] Phase 2: Storage layer (Dexie), schema versioning, state scaffolding.
- [x] Phase 3: Transactions UI/logic (income/expenses), filtering, totals.
- [x] Phase 4: Budget system (planned vs actual, signals).
- [x] Phase 5: Investments tracking (positions, contributions, deltas).
- [x] Phase 6: Dashboard KPIs, charts, XP/level visualization.
- [x] Phase 7: Reports, estimations/forecasting, polish and print view.

## How to Test (current phase)
- Automation option: With Playwright installed, you can run a quick smoke by serving locally (e.g., `npx serve .`) and scripting add flows. Example snippet:
  - `node -e "const { chromium } = require('playwright');(async()=>{const browser=await chromium.launch({headless:true});const page=await browser.newPage();await page.goto('http://localhost:8000');/* add minimal data here */await browser.close();})();"` 
- Phase 1: Run a local server and open the app. Confirm the HUD layout renders with header, hero banner, placeholder panels, and neon theme. No data wiring yet.
- Phase 2: Open the app via a local server, then open DevTools console. You should see a bootstrap log with DB version, counts for transactions/budget/investments (all zero on first run), and BRL currency formatting. Verify `window.__moeState.get()` returns the hydrated state object.
- Phase 3:
  1) Run via local server and open the Transactions panel.
  2) Add income and expense entries; totals should update (income/expense/net).
  3) Use type/date filters to narrow the list; totals respect filters.
  4) Delete an entry with the âœ• button; it disappears and totals refresh. Refresh the page to confirm persistence.
- Phase 4 (budget):
  1) In Budget section, ensure period defaults to current month.
  2) Add a budget rule (e.g., Category: Food, Planned: 500); it appears in the list with a bar.
  3) Add expenses in Transactions with matching category and same month; budget actual/remaining updates and bar reflects status (green under, red over).
  4) Totals (planned/actual/delta) update as you add/delete rules or matching expenses. Delete a budget row with â€œxâ€ and confirm it disappears and totals recalc; refresh to confirm persistence.
- Phase 5 (investments):
  1) Add an investment with name/type, contribution, and current value; it should appear in the list with gain/loss coloring.
  2) Totals (contributions/current/delta) update after adding; per-type breakdown shows pills.
  3) Add another position with different type to see breakdown expand.
  4) Delete a position with â€œxâ€; list and totals update. Refresh page to confirm persistence.
- Phase 6 (dashboard):
  1) Add some income/expense transactions across different months (including current month) and refresh; dashboard KPIs should show current-month and YTD values.
  2) Net bar and XP bar should adjust as totals change; XP uses net YTD against thresholds.
  3) Charts: line chart shows last 6 months income vs expenses; doughnut shows current-month expense by category. Update transactions and confirm charts refresh; reload page to confirm persistence.
- Phase 7 (reports & forecasts):
  1) Reports section shows monthly table (last 6 months), current-month expense by category, and investment summary.
  2) Forecast list shows next 3 months using 3-month trend; update transactions and confirm forecasts refresh.
  3) Click â€œPrint / Save PDFâ€ to open browser print dialog; print view should simplify styling (white background, minimal borders).
  4) Use â€œExport CSVâ€ to download a local CSV; file should include monthly totals, current-month category spend, and investment deltas.
  - Latest improvements:
    - Settings: change base currency, start-of-week, chart smoothing, and XP thresholds; save and confirm dashboard rerenders (charts use smoothing flag; currency updates across KPIs/reports).
    - Accessibility: form errors use `role="alert"` with `aria-live`, action buttons include descriptive `aria-label`s, and forms are keyboard-focusable with visible outlines.
    - Backups: export/import JSON with checksum validation; optional bound file writes via File System Access API (Chrome/Edge) plus throttled auto-backup (checks every 30 min, writes once per 24h when a bound file exists).
    - Keyboard/ARIA: Alt+N focuses add-transaction amount; Alt+E focuses the first edit button (transactions/budget/investments); Alt+P triggers print; Alt+X triggers export. Chart and report updates are announced via aria-live regions. Shortcuts are rebindable in Settings and can be disabled or conflict-checked.
    - Backups UI: shows last backup in header; "Run auto-backup now" works even unbound (downloads JSON). Force backups update timestamp.
    - Navigation: Tabbed sections in the top bar with Alt+1..6 shortcuts; hash routing and last section persistence to reduce clutter.
    - Categories: manage categories/subcategories/tags in Settings; rename/delete controls included. Transactions add/edit and Budgets use dropdowns from Settings. Last selected category/subcategory persists per form. Transactions list includes a category filter.
    - Investment cashflows: link a transaction to an investment position to auto-append/remove contribution entries on that position when adding/editing/deleting transactions.
    - Investment types: manage a custom list in Settings; Investments type dropdown pulls from this list (defaults kept as fallback).








