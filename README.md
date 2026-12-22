# Finance Insights

A financial reporting web app for **Summit Ridge Holdings**, a fictional industrial manufacturer: eight companies
across four segments, four currencies, and a July–June fiscal year. Every number is synthetic.

**Live demo:** https://thejacobbennett.github.io/finance-insights-reporting/

> **About this copy.** The app was built as a **Microsoft Fabric app** (on Fabric's Rayfin app platform): it runs
> inside Fabric, signs users in with Microsoft Entra ID, and queries a Power BI semantic model live. This repository
> is a version converted for public display: the same code, built to run on GitHub Pages with no sign-in and no
> backend, answering from results recorded from the live model. References to Fabric and Rayfin in the code belong
> to the original app; the demo here doesn't use them.
>
> Because the data is recorded, the demo covers each page as it opens, with every company or any one segment,
> company group, company or profit center selected, and the intercompany toggle. Other filter combinations show a
> note instead of data.

![Financial Scorecard filtered to Industrial Materials](docs/screenshots/scorecard.png)

## What it covers

| Section | Pages |
|---|---|
| Executive | Scorecard (KPIs and ratios against budget, plan and prior year) · CFO Summary (income statement, balance sheet and cash flow side by side) |
| Income Statement | Matrix (drillable to GL account and journal entry) · Period Analysis · Financial Summary · P&L Analysis (growth, margins, profitability by unit, heat map) · Expense Analysis · Pareto |
| Unit Economics | Revenue, cost and profit per gallon, barrel or short ton, by plant · Cost to Serve · Profit Centers · Opportunity (what closing the gap to the best quartile is worth) |
| Balance Sheet | Matrix · Analysis · Composition · Return on Equity (DuPont) |
| Cash Flow | Matrix · Analysis |
| Sales | Pareto (which businesses make up 80% of sales and volume) |
| Self-service | Explore: pick fields and values, see a table, matrix or chart |

A global **Eliminate intercompany** filter removes the group's internal management fee from every page, as a
consolidation would.

## How it's built

- **React 19 + TypeScript + Vite + Tailwind**. In production it's a
  [Microsoft Fabric](https://learn.microsoft.com/fabric/) app (Rayfin) that queries a Power BI semantic model in DAX
  as the signed-in user, through Fabric connectors.
- **Model profiles** (`src/profile`): the pages are written against one canonical model; a profile maps tables,
  columns and literals to another model's names, so the same code runs on more than one semantic model.
- **Variants** (`src/profile/variant.ts`): the same code ships as several apps (full reporting, a budgeting app,
  and this trimmed one).
- **Synthetic data**: a seeded generator produces balanced journal entries (billing, payroll, depreciation,
  intercompany fees, tax), period-end balance sheets that balance in every currency, budget and plan, and invoice
  volumes that tie to the ledger within month-end accrual timing.

## This repository

This is the static build of the Fabric app. It has no backend: `VITE_STATIC_DATA=true` swaps Fabric sign-in for a
demo viewer and answers every query from the recorded results in `public/fixtures/` (`src/services/staticData.ts`),
captured by clicking through the live app. Filter combinations that weren't recorded show a note and no data.

```
pnpm install
pnpm dev                 # http://localhost:5173
pnpm build && pnpm screenshots
```

Pushes to `main` deploy to GitHub Pages (`.github/workflows/pages.yml`).

The source lives in a private repository and is exported here by a script that records fresh results, copies the
code without credentials or internal names, builds it and scans it, so this copy follows the live app.

## Screenshots

Captured from the live demo with **Industrial Materials** selected at 80% effective screen zoom.

| | |
|---|---|
| ![CFO Summary](docs/screenshots/cfo-summary.png) | ![Income statement](docs/screenshots/pnl.png) |
| ![Cash Flow Analysis](docs/screenshots/cfo-cash-flow.png) | ![Unit Economics](docs/screenshots/analysis-unit-economics.png) |
| ![Balance Sheet Analysis (MTD)](docs/screenshots/cfo-balance-sheet.png) | ![Expense Analysis](docs/screenshots/analysis-expense.png) |
