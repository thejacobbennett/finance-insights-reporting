# Finance Insights

A financial reporting web app for **Summit Ridge Holdings**, a fictional industrial manufacturer: eight companies
across four segments, four currencies, and a July–June fiscal year. Every number is synthetic.

**Live demo:** https://thejacobbennett.github.io/finance-insights-reporting/

> **About this copy.** The app was built as a **Microsoft Fabric app** (on Fabric's Rayfin app platform): it runs
> inside Fabric, signs users in with Microsoft Entra ID, and queries a Power BI semantic model live. This repository
> is a version converted for public display: the same code, built to run on GitHub Pages with no sign-in and no
> backend, using a browser-side query engine over an exported synthetic data snapshot and recorded query results. References to Fabric and Rayfin in the code belong
> to the original app; the demo here doesn't use them.
>
> The browser-side engine supports tagged queries against the exported dataset. Untagged queries fall back to
> recorded fixtures; if a result is unavailable, a short notice explains that limitation.

<table>
  <tr>
    <th>Desktop · Industrial Materials</th>
    <th>Mobile · All companies</th>
  </tr>
  <tr>
    <td valign="top"><img src="https://raw.githubusercontent.com/thejacobbennett/finance-insights-reporting/main/docs/screenshots/scorecard.png" width="700" alt="Financial Scorecard filtered to Industrial Materials"></td>
    <td valign="top"><img src="https://raw.githubusercontent.com/thejacobbennett/finance-insights-reporting/main/docs/screenshots/mobile-scorecard.png" width="245" alt="Financial Scorecard on a phone with populated consolidated KPIs"></td>
  </tr>
</table>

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

Reports open with all companies selected and **Eliminate intercompany** enabled by default. The latter removes the group's internal management fee as a consolidation would. Period 013, closed-period reporting and intercompany policy remain adjustable under **Filters → Accounting options**.

## Desktop and mobile reporting

The phone layout uses compact report navigation, collapsible filters, a horizontally scrollable financial matrix with pinned account names, and a responsive DuPont breakdown. Desktop retains its wider reporting canvas.

### Income Statement

<table>
  <tr>
    <th>Desktop · Consolidated matrix</th>
    <th>Mobile · Scrollable matrix</th>
  </tr>
  <tr>
    <td valign="top"><img src="https://raw.githubusercontent.com/thejacobbennett/finance-insights-reporting/main/docs/screenshots/desktop-income-current.png" width="700" alt="Desktop income statement matrix with filter pane and numeric columns"></td>
    <td valign="top"><img src="https://raw.githubusercontent.com/thejacobbennett/finance-insights-reporting/main/docs/screenshots/mobile-income-statement.png" width="245" alt="Mobile income statement matrix with pinned account names and visible current month and plan values"></td>
  </tr>
</table>

### Return on Equity

<table>
  <tr>
    <th>Desktop · Industrial Materials</th>
    <th>Mobile · All companies</th>
  </tr>
  <tr>
    <td valign="top"><img src="https://raw.githubusercontent.com/thejacobbennett/finance-insights-reporting/main/docs/screenshots/cfo-balance-sheet-roe.png" width="700" alt="Desktop Return on Equity analysis with DuPont equation"></td>
    <td valign="top"><img src="https://raw.githubusercontent.com/thejacobbennett/finance-insights-reporting/main/docs/screenshots/mobile-roe.png" width="245" alt="Mobile Return on Equity analysis with two by two KPI cards and the DuPont formula"></td>
  </tr>
</table>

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
demo viewer. Tagged queries use a DuckDB-WASM engine over the synthetic Parquet snapshot in `public/data/` (`src/services/staticEngine/`); other queries replay `public/fixtures/` (`src/services/staticData.ts`). Missing fallback results show a note and no data.

```
pnpm install
pnpm dev                 # http://localhost:5173
pnpm build && pnpm screenshots
```

Pushes to `main` deploy to GitHub Pages (`.github/workflows/pages.yml`).

The source lives in a private repository and is exported here by a script that records fresh results, copies the
code without credentials or internal names, builds it and scans it, so this copy follows the live app.

## Analytical evidence and boundaries

- **Source and freshness:** the public app calculates supported queries from the exported synthetic snapshot and replays recorded query responses for other queries; its refresh label describes the recorded model, not current data.
- **Definitions and scope:** use in-app Docs and metric tooltips to inspect DAX logic, units, time windows, company/profit-center selection, currency, and intercompany policy. Unavailable fallback queries show no result, not zero. The demo does not perform live model or RLS validation.
- **Assumptions and sensitivity:** open [Analytical evidence & sensitivity](https://thejacobbennett.github.io/finance-insights-reporting/docs/analytical-defensibility/) directly, or select **Sensitivity analysis** on Home or **Start here → Analytical evidence & sensitivity** in Docs. A separate two-entity calendar-year lab uses a synthetic ledger for June 2025 only, distinct from Summit Ridge's July–June fiscal year and recorded results. Change revenue and cost to see the effect on gross margin.
- **Reproduction:** [worked finance case](https://github.com/thejacobbennett/enterprise-analytics-playbook/blob/main/reference-implementations/finance-model/defensibility-case.md) publishes the ledger, inputs, independent calculations, and expected results. Run `pnpm test` to compare the browser calculation with those results and check denominator handling; `pnpm build` validates the app build. Neither test runs the Power BI engine.

<table>
  <tr>
    <th>Mobile · Home</th>
    <th>Mobile · Accounting options</th>
    <th>Mobile · Sensitivity analysis</th>
  </tr>
  <tr>
    <td valign="top"><img src="https://raw.githubusercontent.com/thejacobbennett/finance-insights-reporting/main/docs/screenshots/mobile-home.png" width="245" alt="Finance demo mobile home page with sensitivity analysis link"></td>
    <td valign="top"><img src="https://raw.githubusercontent.com/thejacobbennett/finance-insights-reporting/main/docs/screenshots/mobile-accounting-filters.png" width="245" alt="Mobile filter pane showing Period 013, closed periods and intercompany elimination controls"></td>
    <td valign="top"><img src="https://raw.githubusercontent.com/thejacobbennett/finance-insights-reporting/main/docs/screenshots/mobile-sensitivity.png" width="245" alt="Interactive sensitivity example on a phone showing revenue and cost assumptions and scenario results"></td>
  </tr>
</table>

See the [Enterprise Analytics Playbook](https://github.com/thejacobbennett/enterprise-analytics-playbook), [Data Enablement Portal](https://github.com/thejacobbennett/data-enablement-portal) for model metadata and lineage, and [Reporting Studio](https://github.com/thejacobbennett/reporting-studio) for analytical review.

## More desktop report views

The retained segment-level desktop examples use **Industrial Materials** at 80% effective screen zoom and reflect the filter settings at the time of capture. The consolidated matrix and mobile captures above show the updated public demo (390 CSS-pixel WebKit phone viewport, default all-company scope where applicable). The separate sensitivity lab uses its own synthetic example data.

| | |
|---|---|
| ![CFO Summary](https://raw.githubusercontent.com/thejacobbennett/finance-insights-reporting/main/docs/screenshots/cfo-summary.png) | ![Financial Summary](https://raw.githubusercontent.com/thejacobbennett/finance-insights-reporting/main/docs/screenshots/pnl-summary.png) |
| ![Cash Flow Analysis](https://raw.githubusercontent.com/thejacobbennett/finance-insights-reporting/main/docs/screenshots/cfo-cash-flow.png) | ![Unit Economics](https://raw.githubusercontent.com/thejacobbennett/finance-insights-reporting/main/docs/screenshots/analysis-unit-economics.png) |
| ![Balance Sheet Analysis (MTD)](https://raw.githubusercontent.com/thejacobbennett/finance-insights-reporting/main/docs/screenshots/cfo-balance-sheet.png) | ![Expense Analysis](https://raw.githubusercontent.com/thejacobbennett/finance-insights-reporting/main/docs/screenshots/analysis-expense.png) |
