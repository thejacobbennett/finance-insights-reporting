import type { ReactNode } from 'react';
import { profile } from '@/profile';
import { STATIC_DATA } from '@/services/staticData';
import { AnalyticalEvidence } from '@/components/help/AnalyticalEvidence';
import { BUILDER_NAME, HOME_ROUTE, REVISION, STEPS } from '@/services/planning/workflow';

/** One page's documentation (or the shared "Getting started"). */
export interface DocEntry {
  slug: string;
  /** The page it documents (absent for the shared entry). */
  to?: string;
  title: string;
  /** Landing-page section it belongs to. */
  section: 'Start here' | 'Executive' | 'Income Statement' | 'Balance Sheet' | 'Cash Flow' | 'Planning' | 'Self-Service';
  summary: string;
  parts: { heading: string; body: ReactNode }[];
}

const B = ({ children }: { children: ReactNode }) => <b className="text-ink">{children}</b>;

const TIME = (
  <>
    <B>Time Displayed</B> — Current Month, QTD (fiscal quarter to date), YTD (fiscal year to date) or Rolling 12 Months, all ending at the As Of period. The
    prior-year comparison follows it: PY, PYQTD, PYTD or Prior R12.
  </>
);

export const DOCS: DocEntry[] = [
  {
    slug: 'getting-started',
    title: 'Getting started',
    section: 'Start here',
    summary: 'What the app covers, the filters every page shares, and the tools in every page header.',
    parts: [
      {
        heading: 'What the app is',
        body: (
          <p>
            Reporting, self-service analysis and planning over the <B>{profile.modelName}</B> (the Power BI semantic model). {STATIC_DATA ? 'This public demo calculates supported queries from an exported synthetic dataset and replays recorded results for other queries. There is no live model, sign-in or row-level security. Missing fallback results show no data rather than an invented result.' : 'The connected build reads the model as the signed-in user, subject to configured row-level security.'} The rail on the left holds Home, the sections — Executive, Income Statement,
            Balance Sheet, Cash Flow, Planning and Self-Service — Docs and Theme. The Planning pages save budgets and plans in the app’s own database; they never
            write to the model or SAP.
          </p>
        ),
      },
      {
        heading: 'Filters (left panel)',
        body: (
          <ul>
            <li>
              <B>As Of Fiscal Period</B> — the month the report runs to. It defaults to <i>Prior Period</i>, the model’s last closed month. Type in the list
              to search. A year-end choice such as <i>2026012</i> is the full year including period 013 (year-end adjustments).
            </li>
            <li>
              <B>Segment › Group › Co.</B> and <B>Profit Center Group › Profit Center</B> — what the report covers. Search, select several (Ctrl/⌘-click) or Select all.
              Only companies and profit centers with actual GL postings in the As Of fiscal year to date are listed. An <B>Open</B> tag marks a company whose As
              Of month (at year-end: its period 013 adjustments) isn’t closed yet; hover a company for its last closed period, or a company group or segment
              for the period all its companies share. Choosing companies narrows the profit center list; choosing profit centers instead (with no
              company picked) tints the companies they post to in blue, and the Company(s) chip above the report lists those companies. Report pages stay empty until one is chosen. Use the Eliminate intercompany filter to exclude the synthetic internal management fee when comparing combined companies. The public demo calculates supported filter combinations locally; other queries require recorded results.
            </li>
            <li>
              <B>Report View</B> (matrix pages) — which columns the statement shows; searchable.
            </li>
            <li>The panel collapses with «, and its right edge can be dragged wider (double-click to fit).</li>
          </ul>
        ),
      },
      {
        heading: 'Toggles on report headers',
        body: (
          <ul>
            <li>
              <B>Display Period 013 Impact in Period 012</B> — includes year-end adjustments (period 013) in P12.
            </li>
            <li>
              <B>Only Show Closed Periods in Actuals</B> — counts only actuals from closed books. Each company closes on its own calendar, so a recent month
              can be closed for one company and still open for another; open months then show less (or nothing) in actuals.
            </li>
          </ul>
        ),
      },
      {
        heading: 'In every page header',
        body: (
          <ul>
            <li>
              <B>Export</B> (report pages; not Planning) — the whole page, including what is scrolled out of view, as a PDF (Letter, landscape) or a PNG / JPG
              image. Button slicers are left out of the picture and their choices listed under the header with the refresh and export times.
            </li>
            <li>
              <B>Reset</B> — every filter, view and selection back to the defaults.
            </li>
            <li>
              <B>?</B> — the page’s sources and definitions (which model measures and how each visual is calculated). <B>Docs</B> opens this documentation for
              the page.
            </li>
          </ul>
        ),
      },
      {
        heading: 'Working with visuals and tables',
        body: (
          <ul>
            <li>Each chart and table card has full-screen focus, “show as table” and an Excel download.</li>
            <li>Drag the right edge of any column header to resize it; double-click the edge to put the table back to its own widths.</li>
            <li>Table headers stay in view while the page scrolls; a wide table keeps a sideways scrollbar at the bottom of the screen.</li>
            <li>A small “?” beside a metric explains it (definition and formula). Hover a sparkline for each period’s value.</li>
            <li>Negatives show in parentheses and red; variance colours are green when favourable and red when not (for costs, a decrease is favourable).</li>
          </ul>
        ),
      },
    ],
  },

  {
    slug: 'analytical-defensibility',
    title: 'Analytical evidence & sensitivity',
    section: 'Start here',
    summary: 'Trace where a number comes from, what is included, and how a changed assumption affects the result.',
    parts: [{ heading: 'Reproducible gross margin example', body: <AnalyticalEvidence /> }],
  },
  // ---------------------------------------------------------------- Executive
  {
    slug: 'scorecard',
    to: '/scorecard',
    title: 'Scorecard',
    section: 'Executive',
    summary: 'Headline KPIs and ratios against budget, plan and the prior year.',
    parts: [
      {
        heading: 'What it shows',
        body: (
          <ul>
            <li>
              <B>Revenue, Gross Profit, EBITDA and Net Income</B> tiles: the actual for the window, against budget (Bgt), plan (only where it differs from budget) and the same
              window last year.
            </li>
            <li>
              <B>Closing cash</B> against the opening balance of the window.
            </li>
            <li>
              <B>Margins</B> (gross, EBITDA, net) against budget; <B>Cash</B> (operating cash flow, cash conversion, free cash flow) against last year;{' '}
              <B>Efficiency</B> (cash conversion cycle, DSO, DPO) and <B>Solvency &amp; Liquidity</B> (current ratio, equity ratio, interest coverage) against
              the same date last year.
            </li>
            <li>
              <B>Cash bridge</B> from opening cash through operating, investing and financing to closing cash.
            </li>
          </ul>
        ),
      },
      { heading: 'Controls', body: <p>{TIME}</p> },
      {
        heading: 'Notes',
        body: (
          <p>
            The model has no balance-sheet budget, so balance-sheet ratios compare with last year. Cash flow is derived from balance-sheet movements (indirect
            method), not read from a cash-flow table.
          </p>
        ),
      },
    ],
  },
  {
    slug: 'cfo-summary',
    to: '/cfo/summary',
    title: 'CFO Summary',
    section: 'Executive',
    summary: 'Income statement, balance sheet and cash flow side by side, with rule-based commentary.',
    parts: [
      {
        heading: 'What it shows',
        body: (
          <ul>
            <li>
              Three columns — <B>Income Statement</B>, <B>Balance Sheet</B>, <B>Cash Flow</B> — each with KPI tiles, a horizontal waterfall and commentary.
            </li>
            <li>
              The profit build runs revenue → gross profit → expenses → EBITDA → D&amp;A → operating income → net income. Balance-sheet tiles compare with the
              window’s opening balance and the same date last year.
            </li>
            <li>Each commentary starts with what it covers (the window and what it is compared with).</li>
          </ul>
        ),
      },
      { heading: 'Controls', body: <p>{TIME}</p> },
    ],
  },
  {
    slug: 'cfo-insights',
    to: '/cfo/insights',
    title: 'CFO Insights',
    section: 'Executive',
    summary: 'The CFO brief, and which companies, profit centers or GL accounts drive each change.',
    parts: [
      {
        heading: 'Overall',
        body: (
          <ul>
            <li>
              <B>CFO Brief</B> for revenue, gross profit, EBITDA and net income: actual against budget, plan (where it differs) and last year, with a status
              (on track ≥ 0%, watchlist −5% to 0%, attention below −5%).
            </li>
            <li>
              <B>Key driver / Risk</B>: the unit (by View By) with the biggest gain / fall against last year. <B>Action</B>: what closes the gap to budget,
              naming units by their own gap to budget. With a single unit in scope at the View By level, no unit is named.
            </li>
            <li>Comparison charts: click the prior-year, Budget or Plan column to measure that chart’s actual against it.</li>
          </ul>
        ),
      },
      {
        heading: 'Measure tabs (Revenue, Gross Profit, Expenses, EBITDA, Net Income)',
        body: (
          <ul>
            <li>
              <B>Compare with</B> — the same window last year (SPLY, PY QTD, Prior YTD, Prior R12), the window before (Prior Month, Prior QTD), Budget or Plan.
            </li>
            <li>
              <B>View By</B> — Company, Profit Center L2, Profit Center L3, Profit Center or GL Account.
            </li>
            <li>
              The list ranks units by the size of their move (Show more / Show all). The <B>contribution waterfall</B> runs from the comparison to the actual:
              increases first, then decreases, each largest first, then Other. Click <B>Other</B> or use <B>Units in the chart</B> to break out more.
            </li>
            <li>Expenses are costs: a fall is green / on track.</li>
          </ul>
        ),
      },
      {
        heading: 'Data',
        body: (
          <p>
            The tabs sum the model’s actual, budget and plan by period, so every breakdown (including GL accounts) adds up to the same totals and follows the
            closed-books toggle.
          </p>
        ),
      },
    ],
  },

  // ---------------------------------------------------------------- Income Statement
  {
    slug: 'is-matrix',
    to: '/pnl',
    title: 'Income Statement · Matrix',
    section: 'Income Statement',
    summary: 'The income statement in any of the model’s report views, drillable to GL account.',
    parts: [
      {
        heading: 'Using it',
        body: (
          <ul>
            <li>
              Pick the columns with <B>Report View</B> (Curr Mth / YTD, with Plan or Budget, trends by period or quarter, by company or profit center…).
            </li>
            <li>
              Expand rows down to GL account; in trend views, <B>+</B> on a year header breaks it into periods. Trend views add a sparkline.
            </li>
            <li>
              <B>Show</B> switches the numbers: $ actual, $ millions or thousands, or % of revenue, gross margin, net income or EBITDA (then “vs.” columns show
              the difference in points).
            </li>
          </ul>
        ),
      },
      {
        heading: 'Plan scenario',
        body: (
          <ul>
            <li>
              In views with Plan or Budget columns, <B>± Plan scenario</B> opens a row of inputs. Click a line or GL account, then enter a <B>%</B> or{' '}
              <B>$</B> above a Plan column; choose how it spreads to the accounts beneath (plan mix, actual mix or equally).
            </li>
            <li>
              The change flows into the subtotals, margins, “vs.” columns and (trend views) the projected total. <B>Summary</B> describes the scenario; changed
              cells show model → scenario on hover. Nothing is saved.
            </li>
            <li>
              <B>Fill right</B>: the <B>→</B> beside a cell with a change (or <B>Shift+Enter</B> while typing) copies it to every period column to its right
              (totals excluded).
            </li>
            <li>
              <B>YTD check</B>: under the selected line, its year-to-date actual against the plan (or budget) at the As Of period, ahead or behind, and where
              actual + the remaining plan lands for the full year. In trend views, <B>Land on Plan</B> spreads the gap over the planned months so the full year
              lands on the plan again.
            </li>
            <li>
              <B>Copy to Budget Builder</B> opens the Builder with the same changes on the same lines and months.
            </li>
          </ul>
        ),
      },
    ],
  },
  {
    slug: 'is-dashboard',
    to: '/pnl/dashboard',
    title: 'Income Statement · Dashboard',
    section: 'Income Statement',
    summary: 'KPI cards, the profit waterfall, a breakdown by unit and the 12-month trend.',
    parts: [
      {
        heading: 'Using it',
        body: (
          <ul>
            <li>KPI cards with vs. plan and vs. last year; a P&amp;L waterfall with gross profit, EBITDA (D&amp;A shown separately), operating and net income.</li>
            <li>
              Click a waterfall bar or a matrix row to filter the other charts to that account; click again to clear. <B>View By</B> switches the bar chart
              between company, Profit Center L2, Profit Center L3 and individual profit centers.
            </li>
            <li>{TIME}</li>
          </ul>
        ),
      },
    ],
  },
  {
    slug: 'pnl-analysis',
    to: '/analysis/pnl',
    title: 'P&L Analysis',
    section: 'Income Statement',
    summary: 'Multi-year growth, margins, bridges and findings for any company or profit center.',
    parts: [
      {
        heading: 'What it shows',
        body: (
          <ul>
            <li>Five fiscal years of the income statement (full years, or each year to the As Of period with the Year basis switch).</li>
            <li>Growth and CAGR, margin trends, net-income bridges, drivers, a breakdown by unit with a heat map, and rule-based findings and questions.</li>
            <li>Lines follow the Summit Ridge PC Standard Hierarchy (revenue, cost of sales, operating, marketing, G&amp;A, D&amp;A, other, interest, taxes).</li>
          </ul>
        ),
      },
    ],
  },
  {
    slug: 'expense-analysis',
    to: '/analysis/expense',
    title: 'Expense Analysis',
    section: 'Income Statement',
    summary: 'Where the cost base sits and how it is moving.',
    parts: [
      {
        heading: 'What it shows',
        body: (
          <p>
            The cost base by category and unit over the years — stacked columns with each category’s share, unit comparisons, and commentary with the questions
            to ask. Same year basis and scope as P&amp;L Analysis.
          </p>
        ),
      },
    ],
  },
  {
    slug: 'period-analysis',
    to: '/cfo/income-statement',
    title: 'Period Analysis',
    section: 'Income Statement',
    summary: 'Month, YTD and full year against prior year, budget and plan, drillable to GL.',
    parts: [
      {
        heading: 'What it shows',
        body: (
          <ul>
            <li>
              Three bands: the As Of <B>month</B>, <B>YTD</B> and the <B>full year</B> — actual, prior year, budget and plan with their variances; the full year
              adds the projection (actuals to date + budget or plan for the rest).
            </li>
            <li>When the model’s plan equals its budget for the year, the plan columns are left out.</li>
            <li>Variances are actual − comparison; green is favourable (for costs, a decrease). Costs are positive amounts.</li>
          </ul>
        ),
      },
    ],
  },

  // ---------------------------------------------------------------- Balance Sheet
  {
    slug: 'bs-matrix',
    to: '/bs',
    title: 'Balance Sheet · Matrix',
    section: 'Balance Sheet',
    summary: 'The balance sheet in any report view, drillable to GL account.',
    parts: [
      {
        heading: 'Using it',
        body: (
          <ul>
            <li>
              Lines in statement order, with a total under each side (assets, liabilities, equity). <B>Summary View</B> compares the current month with the
              fiscal-year opening, the prior month and the prior year.
            </li>
            <li>
              <B>Show</B>: $ actual, millions, thousands, % of parent (share of its side) or % increase.
            </li>
          </ul>
        ),
      },
    ],
  },
  {
    slug: 'bs-dashboard',
    to: '/bs/dashboard',
    title: 'Balance Sheet · Dashboard',
    section: 'Balance Sheet',
    summary: 'Balances, working capital and trends at a glance.',
    parts: [{ heading: 'What it shows', body: <p>KPI cards, working capital by company or profit-center level (L2, L3 or profit center), balance trends and the matrix; click to cross-filter.</p> }],
  },
  {
    slug: 'bs-analysis',
    to: '/cfo/balance-sheet',
    title: 'Balance Sheet · Analysis · Overview',
    section: 'Balance Sheet',
    summary: 'The statement against the opening balance and last year, drillable.',
    parts: [
      {
        heading: 'What it shows',
        body: (
          <p>
            A summary, the headline ratios and the contribution of each asset group, beside the balance sheet against the window’s opening balance and last
            year (expand any line). <B>Strength</B>, <B>Composition</B> and <B>Return on Equity</B> are the other views under Analysis in the navigation.
          </p>
        ),
      },
    ],
  },
  {
    slug: 'bs-strength',
    to: '/cfo/balance-sheet/strength',
    title: 'Balance Sheet · Analysis · Strength',
    section: 'Balance Sheet',
    summary: 'Liquidity and leverage against the opening balance and last year.',
    parts: [{ heading: 'What it shows', body: <p>Liquidity and leverage pairs (e.g. current assets against current liabilities) at the opening, current and prior-year dates.</p> }],
  },
  {
    slug: 'bs-composition',
    to: '/cfo/balance-sheet/composition',
    title: 'Balance Sheet · Analysis · Composition',
    section: 'Balance Sheet',
    summary: 'What assets and funding are made of, and how they moved.',
    parts: [{ heading: 'What it shows', body: <p>Assets against liabilities + equity, by component, at last year’s, the opening and the current date.</p> }],
  },
  {
    slug: 'return-on-equity',
    to: '/cfo/balance-sheet/roe',
    title: 'Balance Sheet · Analysis · Return on Equity',
    section: 'Balance Sheet',
    summary: 'ROE broken into margin, turnover and leverage (DuPont, 12-month basis).',
    parts: [{ heading: 'What it shows', body: <p>Return on equity broken into net margin, asset turnover and leverage (DuPont), on a trailing 12-month basis, with how each moved.</p> }],
  },

  // ---------------------------------------------------------------- Cash Flow
  {
    slug: 'cash-flow-matrix',
    to: '/cf',
    title: 'Cash Flow · Matrix',
    section: 'Cash Flow',
    summary: 'The cash flow statement by month, quarter or year, or against budget, plan and last year.',
    parts: [
      {
        heading: 'Views',
        body: (
          <ul>
            <li>
              <B>Summary</B>, <B>YTD vs. PYTD</B> and <B>Curr Mth vs. SPLY</B>: actual against budget, plan (where it differs) and last year, with variances. Budget
              and plan cover net income and D&amp;A only: the model has no balance-sheet budget.
            </li>
            <li>
              <B>YTD Trend</B>, <B>12 Month Trend</B>, <B>Quarterly</B> and <B>Annual Historical</B>: one column per period and a total.
            </li>
            <li>Amounts in dollars, thousands or millions. Derived from the balance sheet (indirect method), like the Cash Flow Statement page.</li>
          </ul>
        ),
      },
    ],
  },
  {
    slug: 'cash-flow',
    to: '/cfo/cash-flow',
    title: 'Cash Flow · Analysis · Cash Flow Statement',
    section: 'Cash Flow',
    summary: 'The cash flow statement against last year, with free cash flow and the cash movement.',
    parts: [
      {
        heading: 'What it shows',
        body: (
          <ul>
            <li>
              A cash flow statement derived from the balance sheet (indirect method): net income and D&amp;A, then working-capital, investing and financing
              movements between the window’s opening and closing balances.
            </li>
            <li>Free cash flow, operating / investing / financing cards against last year, and the cash movement waterfall.</li>
          </ul>
        ),
      },
      { heading: 'Controls', body: <p>{TIME}</p> },
    ],
  },
  {
    slug: 'liquidity',
    to: '/cfo/liquidity',
    title: 'Cash Flow · Analysis · Liquidity Analysis',
    section: 'Cash Flow',
    summary: 'Cash, net debt and coverage over 12 months, free cash flow by quarter and short-term cover.',
    parts: [
      {
        heading: 'What it shows',
        body: (
          <ul>
            <li>Liquidity trends over the last 12 months, free cash flow by quarter, operating-expense coverage, and current assets against current liabilities.</li>
          </ul>
        ),
      },
      { heading: 'Controls', body: <p>{TIME}</p> },
    ],
  },

  // ---------------------------------------------------------------- Pareto pages
  ...(
    [
      ['pnl-pareto', '/pnl/pareto', 'Income Statement', 'Income Statement · Pareto', 'Revenue, gross profit, EBITDA, net income, costs, or a shortfall to budget or plan — by company, profit-center level or (for expenses) GL line.'],
      ['bs-pareto', '/bs/pareto', 'Balance Sheet', 'Balance Sheet · Pareto', 'Receivables, inventory, payables, total assets or debt at the As Of period, by company or profit-center level.'],
      ['cf-pareto', '/cf/pareto', 'Cash Flow', 'Cash Flow · Pareto', 'Uses or sources of cash by cash flow line, or the working-capital build (receivables, inventory, payables) by company or profit-center level.'],
      ['unit-pareto', '/analysis/unit-economics/pareto', 'Income Statement', 'Income Statement · Unit Economics · Pareto', `${profile.volumeSegment.name} volume (gallons, barrels, tons), sales, throughput cost, revenue or EBITDA by plant, rollup, division or company.`],
    ] as const
  ).map(([slug, to, section, title, what]) => ({
    slug,
    to,
    title,
    section,
    summary: 'Which few items make up 80% (or any cutoff) of a total, as a chart and a ranked matrix.',
    parts: [
      {
        heading: 'Using it',
        body: (
          <ul>
            <li>
              <B>Analyze</B>: {what}
            </li>
            <li>
              <B>Cutoff</B>: drag the slider (0–100%). The “vital few” are the fewest items, largest first, that together reach it; the chart marks the point and
              the matrix groups them with a subtotal.
            </li>
            <li>Items with the opposite sign (a loss, a favourable variance) are left out of the ranking and noted under the chart.</li>
          </ul>
        ),
      },
    ],
  })),

  // ---------------------------------------------------------------- Planning
  {
    slug: 'budget-workflow',
    to: HOME_ROUTE,
    title: `Budget workflow (${BUILDER_NAME} home)`,
    section: 'Planning',
    summary: 'The planning cycle step by step: what each step needs, whose move it is, and Continue to the next.',
    parts: [
      {
        heading: 'In short',
        body: (
          <ol>
            <li>
              Open the <B>{BUILDER_NAME}</B>: its home page’s <B>What’s next for you</B> names your next task; its button takes you to it.
            </li>
            <li>
              Every step has a guide at the top: <B>What’s needed to move on</B>, each item marked <B>Your task</B> or with who it’s for, a button to do it,
              and the step’s due date. When it’s done, <B>Continue</B> takes you to the next step.
            </li>
            <li>
              Nothing is locked: <B>Skip ahead</B> and the steps down the left always work. Warnings say what a step is missing (for example, profit centers that
              haven’t submitted) but never stop you. Once a step is done, a green banner says what to do next, with a button to it.
            </li>
            <li>
              Not sure what something on a page does? The <B>?</B> icon at the top right (beside the light/dark switch) dims the page and labels each part, with arrows. The notes follow
              what’s on screen: switch a tab or option (Volume &amp; Price’s tabs, Annual / Monthly, and so on) and they change with it. On Home a gold-edged box
              describes the whole app. Click anywhere, press Esc or click <B>Hide guide</B> to close it.
            </li>
            <li>
              The steps down the left stay open, so every page is one click away. Home shows your progress, the inputs, each step’s checklist and the key
              dates.
            </li>
          </ol>
        ),
      },
      {
        heading: 'The steps',
        body: (
          <ol>
            {STEPS.map((s) => (
              <li key={s.id}>
                <B>
                  {s.number}. {s.label}
                </B>
                {s.group ? ` (${s.group}: do in any order)` : ''} — {s.desc}
              </li>
            ))}
          </ol>
        ),
      },
      {
        heading: 'Working with others',
        body: (
          <ul>
            <li>
              Several people work in the same cycle, so a step can be finished for you and still open for the team. The guide then says <B>Waiting on others</B>{' '}
              and who; you can move on.
            </li>
            <li>The guide updates after anything you save, and every couple of minutes for what teammates do.</li>
            <li>
              Planning leads (approvers included) see <B>Team progress</B>: each person’s profit centers applied, waiting for review, returned and still owed, with due
              dates. <B>Email a reminder</B> opens a message in your mail app to everyone who still owes.
            </li>
            <li>
              Two roles, with nothing to assign. <B>Planning leads</B> see every step and Settings: they collect and load the inputs (the sales volume and
              price files, OpEx, depreciation), build the masters, review, sign off and export. Approvers, master owners and reviewers get the same view (to
              publish, change the product map or manage roles they also need to be on Planning leads). <B>Profit center owners</B> (anyone assigned profit
              centers) see My Profit Centers. <B>Viewers</B> (members of the Budget Builder Viewers Entra group with nothing assigned) see Home and Roll-ups,
              read-only. <B>View as</B> on Home previews any of the three.
            </li>
            <li>
              Leads can lead <B>everything</B> or one <B>segment, company group, company or set of profit centers</B>; the gold <B>You lead</B> chip in the header
              says which. A scoped lead makes, manages, approves and signs off only the plans inside their area.
            </li>
            <li>
              <B>View as person</B> (Home’s options row) shows the app exactly as someone else would see it: their lead scope, role, assignments, to-do list and,
              for leads of everything with write access on the model, the model’s figures under their row-level security. Scoped leads and master owners can view
              as the people assigned in their area. Nothing can be saved while viewing; the purple banner’s <B>Stop viewing as</B> ends it.
            </li>
          </ul>
        ),
      },
      {
        heading: 'Revisions',
        body: (
          <p>
            When the cycle is a plan revision (not the original budget), Continue goes straight to Volume &amp; Price, only the {REVISION.editableMonths} months
            after the last closed period can be changed, and the submitted or approved budget stays read-only.
          </p>
        ),
      },
      {
        heading: 'Expense budgets and plans',
        body: (
          <p>
            For corporate cost centers, open the cycle with <B>Plans: Expenses only</B> (beside its Type on Planning Cycles). It skips the inputs
            (Volume &amp; Price, OpEx Files, Depreciation): the steps start at Master Plans, a new master starts from the latest full year of actuals, and
            nothing asks for a published Volume &amp; Price. It can run alongside a full budget for the same year.
          </p>
        ),
      },
    ],
  },
  {
    slug: 'budget-builder',
    to: '/planning/builder',
    title: 'Budget Builder',
    section: 'Planning',
    summary: 'Build a budget or plan from a basis, statement first; save and submit it.',
    parts: [
      {
        heading: 'In short',
        body: (
          <ol>
            <li>Pick the scope in the Filters panel.</li>
            <li>
              Check <B>Building</B> (Budget or Plan), the fiscal year and the <B>Basis</B> — model series with data (including earlier years' actuals and 2- to 5-year averages), or a budget or plan already saved here. In view's <B>＋ Past year or average…</B> adds the same history as reference columns. <B>Sparklines</B> (on by default) draw each row's basis (orange, dashed) and budget / plan (blue) by period beside its name; hover for the values. <B>Chart</B> opens a pop-out line chart by period of the budget / plan, the basis and the In view series (the last full year and the 3-year average when nothing is in view). It shows net income until you click a row name, and its list picks any subtotal. <B>By month / Cumulative</B> (in the toolbar and the chart) switches both to running year-to-date totals, so each line climbs to its projected full-year total.
              With an Act + Plan / Budget basis, <B>Actuals through</B> can hand open months back to the model plan or budget.
            </li>
            <li>
              Change numbers in cells (+250k, *1.05, +5%…) or with the yellow strip; margin rows take a margin. In the strip, <B>→</B> (or <B>Shift+Enter</B>)
              applies an entry to that month and every later open month. With a row selected, the strip shows its <B>YTD actual vs the model Plan / Budget</B>;
              <B>Land on Plan</B> adds the gap to the open months.
            </li>
            <li>
              Review <B>Changes to the basis</B>, then <B>Save</B> and <B>Submit</B>. A saved budget or plan reopens here from <B>Open</B> on Submitted Budgets
              &amp; Plans (a master plan is read-only unless you own it).
            </li>
          </ol>
        ),
      },
      {
        heading: 'Basis by line',
        body: (
          <p>
            The <B>Basis</B> sets where the whole income statement starts. <B>Customise by line</B> (next to it) gives any line its own basis instead — for
            example G&amp;A on a 3-year average while revenue takes the current budget. Each line says <B>Same as above</B> until you change it;{' '}
            <B>Reset all to the basis above</B> undoes them. Inputs still win on their lines: revenue from Volume &amp; Price, operating expenses from the OpEx
            load, D&amp;A from the depreciation load. A saved plan can be the overall basis but not a single line’s.
          </p>
        ),
      },
      {
        heading: 'Company × profit center × GL detail',
        body: (
          <p>
            Every save also stores the budget or plan at the grain it is submitted at: company code × profit center × GL account (ID and description) ×
            period, in the PlanDetails table. You plan at account-group level; <B>Spread to profit center &amp; GL by</B> (next to Distribute) decides how
            each value is shared among the rows beneath it. The default, basis proportions, reproduces the basis row for row and moves every row by the
            same % as its account. The rows always add up to the plan. Saving takes a little longer while the detail is written (progress shows by the Save
            button).
          </p>
        ),
      },
      {
        heading: 'More',
        body: (
          <p>
            The <B>Planning Guide</B> (Planning › Guide) covers every control in detail.
          </p>
        ),
      },
    ],
  },
  {
    slug: 'submitted',
    to: '/planning/submitted',
    title: 'Submitted Budgets & Plans',
    section: 'Planning',
    summary: 'What has been submitted, by whom and when, with each one’s numbers.',
    parts: [
      {
        heading: 'Using it',
        body: (
          <ul>
            <li>Show Submitted (default), Saved but not submitted, or All; search by name, scope, year or person. <B>Open</B> reopens one in the Budget Builder.</li>
            <li>Open a row for its full-year income statement, its basis, every change made and its history.</li>
            <li>
              <B>Company × profit center × GL detail</B>: how many rows it was stored at, whether they tie to net income, and <B>Download CSV</B> (one row per
              company × profit center × GL, P01–P12). Plans saved before the detail existed have <B>Write detail now</B>.
            </li>
            <li>Submit a saved draft, or return a submitted one to draft to change it. <B>Delete</B> removes a draft and everything stored with it (type its name to confirm); return a submitted one to draft first.</li>
            <li>
              Planning leads also see <B>Submit as master</B> on broken-out drafts, <B>Approve</B> on submitted ones (locks it; a change then needs a new version) and <B>Reopen</B> on
              approved ones.
            </li>
          </ul>
        ),
      },
    ],
  },
  {
    slug: 'close-status',
    to: '/close-status',
    title: 'Close Status',
    section: 'Start here',
    summary: 'Which months each company code has closed, and which are still open.',
    parts: [
      {
        heading: 'Using it',
        body: (
          <ul>
            <li>
              Counts of companies closed and open for the model’s prior month (click one to filter), a Show filter and search, then every company code by
              segment: its status, last closed period, how many months behind, and a strip of the last six months (filled = closed, outlined = open, dashed =
              no data).
            </li>
            <li>
              Closed means <B>FACT_SAP_PCA01[Closed Flag]</B> = 1 for the company and period. Open months carry forecast in actuals, so their reporting may
              change. The table header stays in view while you scroll.
            </li>
          </ul>
        ),
      },
    ],
  },
  {
    slug: 'my-profit-centers',
    to: '/planning/contribute',
    title: 'My Profit Centers',
    section: 'Planning',
    summary: 'Plan the profit centers you’re assigned on a master plan and submit them.',
    parts: [
      {
        heading: 'Using it',
        body: (
          <ul>
            <li>Pick the <B>master plan</B> and one of <B>your profit centers</B> (only those its owners assigned you are listed).</li>
            <li>Change numbers in the grid as in the Budget Builder (250k, +5%, *1.05…). Your changes and the profit center’s net income show underneath.</li>
            <li>
              Add a note and <B>Submit</B>. Depending on the master, the owners review it (Accept or Return with a note) or it applies at once. Your submissions
              and their status are listed below; <B>Withdraw</B> takes one back before it’s reviewed.
            </li>
          </ul>
        ),
      },
      {
        heading: 'Master plans (for owners)',
        body: (
          <p>
            Planning leads make a plan broken out by profit center (or company) a master: <B>Submit as master</B> in the Budget Builder or on Submitted Budgets &amp;
            Plans, or <B>Make this a master plan</B> on its row there. Owners and leads add other owners, choose review or auto-apply, join it to a cycle, and keep
            its <B>roster</B>: owners, backups and reviewers per profit center with due dates (assign many at once, import a roster CSV, copy another master’s). Owners,
            leads and each profit center’s reviewer Accept or Return submissions. Accepting changes that profit center in the master, the company totals with it,
            and its company × profit center × GL rows. Only owners can edit a master in the Budget Builder (<B>Open</B> on its row).{' '}
            <B>Budget Lines</B> (planning leads, under Master Plans) is each profit center’s full P&amp;L as its master has it: pick a profit center, change any
            line, and save — it goes into the master at once and is kept as a version. Revenue and cost of sales are normally driven by Volume &amp; Price and the
            master’s cost method, so changing them is noted as an <B>override</B> and needs a note. Owners do the same on My Profit Centers, for review.{' '}
            <B>Version history</B> (under Submissions) lists each profit center’s versions: the starting point, every accepted submission, every direct edit
            to the master and every restore, with who and when. Owners and leads can <B>Restore this version</B>: the profit center goes back to how it was,
            recalculated, and the restore is saved as a new version, so it can be undone the same way.
          </p>
        ),
      },
    ],
  },
  {
    slug: 'planning-cycles',
    to: '/planning/cycles',
    title: 'Planning Cycles',
    section: 'Planning',
    summary: 'Planning leads, budget and plan rounds with their deadlines, and the status of every master’s profit centers.',
    parts: [
      {
        heading: 'Using it',
        body: (
          <ul>
            <li>
              <B>Profit center assignments</B>: who enters inputs for (owner) or reviews (reviewer) which profit centers of each master plan in the open
              cycle. <B>+ Assign profit centers</B> picks the person, master and profit centers. To have someone build
              an area’s budget, add them as a planning lead narrowed to that area.
            </li>
            <li>
              <B>Planning leads</B>: leads of <B>everything</B> run cycles, publish Volume &amp; Price, keep the product map and manage roles and leads. When adding a
              lead you can narrow them to a segment, company group, company or profit centers (picked top-down); they then lead only the plans inside it. Leads
              add and remove each other; removing the last lead lets anyone make themselves the first again.
            </li>
            <li>
              <B>Roles</B> follow from the setup, with nothing to assign: planning leads (approvers included) see every step; anyone assigned profit
              centers sees My Profit Centers.
            </li>
            <li>
              Closing a cycle <B>locks</B> its master plans until a lead reopens it.
            </li>
            <li>
              <B>Open a cycle</B>: 1. what it covers (the whole business, or a segment, company group, company or profit centers; picking a company fills
              in its group and segment), 2. its Type (<B>Budget</B> or <B>Plan</B>), what it <B>Plans</B> — <B>Full P&amp;L</B> or <B>Expenses only</B>
              (for corporate cost centers: skips the inputs, and masters start from actual history) — and the fiscal year, 3. a name made from those (you can
              change it). Deadlines (volume &amp; price loaded, profit centers submit, company sign-off, final approval) and a note are optional; the
              submission date is every unit’s default due date. Two open cycles of the same year and type can’t cover the same part of the business.
            </li>
            <li>
              Each cycle lists its master plans with counts (no owner, not submitted, waiting for review, returned, accepted, overdue), the units needing
              attention and how far the sign-off has got; <B>Roster &amp; submissions</B> opens the master’s row on Submitted Budgets &amp; Plans.
            </li>
            <li>
              <B>Sign-off</B> (on each master’s row): its units roll up to companies, company groups and the business segment. A company is signed off once its
              profit centers are accepted, then the group, then the segment; each sign-off locks the units beneath it until someone returns it with a reason.
              Leads, owners and the people named as a level’s signers sign off.
            </li>
            <li>
              <B>Remind</B> (on the roster) drafts an Outlook email or Teams chat to each person with profit centers still to submit.
            </li>
          </ul>
        ),
      },
    ],
  },
  {
    slug: 'consolidated',
    to: '/planning/consolidated',
    title: 'Roll-ups (Consolidated View)',
    section: 'Planning',
    summary:
      'A cycle’s segment masters side by side and added up: Drill-down (each master, then its profit centers) or Presentation (headline totals and quarters). A signed-off master is approved and locked here.',
    parts: [
      {
        heading: 'Master plan vs roll-up',
        body: (
          <ul>
            <li>
              A <B>master plan</B> is one budget for a slice of the business (for example the Emulsion division), broken out by profit center. It’s where the work
              happens: it’s built from a basis and the inputs, its profit centers are handed out to owners, they plan and submit, and its owners or reviewers
              accept the changes. The cycle usually has a few masters, one per segment or division.
            </li>
            <li>
              The <B>roll-up</B> doesn’t hold any numbers of its own: it adds the cycle’s masters together into the whole company’s budget, so leadership can see
              the total, compare the masters side by side, and sign off. Approving a signed-off master here locks it, ready for the SAP export.
            </li>
          </ul>
        ),
      },
      {
        heading: 'Using it',
        body: (
          <ul>
            <li>Pick a cycle: its masters are ticked. Tick or untick any other budget or plan of that year and type.</li>
            <li>
              Each plan’s saved income statement sits in its own column with the total beside it, or the total by quarter. Subtotals and margins are recalculated on
              the sum. Plans covering the same company are flagged, since they would count it twice.
            </li>
            <li>Nothing here is saved.</li>
          </ul>
        ),
      },
    ],
  },
  {
    slug: 'volume-price',
    to: '/planning/drivers',
    title: 'Volume & Price',
    section: 'Planning',
    summary: 'Upload volume and price files, review them married up against last year, and publish them as a revenue basis.',
    parts: [
      {
        heading: 'Using it',
        body: (
          <ul>
            <li>
              <B>Product map</B> (planning leads): each product’s revenue GL, cost-of-sales GL, unit of measure and gallons per unit. Import or download it as CSV.
            </li>
            <li>
              <B>Uploads</B>: a volume projection or a price deck for a fiscal year, as CSV (templates on the tab); planning leads collect these from Sales
              (or Sales enters them on Sales Projections). The file is checked line by line before it can be
              saved; the same version name again replaces the earlier upload.
            </li>
            <li>
              <B>Review &amp; publish</B>: pick a volume file and a price deck. The page shows driver revenue (and cost of sales with COST prices) by product, profit
              center or company, by quarter or month; the exceptions (must fix, check, info); and a bridge from last year’s revenue through volume and price &amp; mix.
              A planning lead publishes a clean pair as a driver set.
            </li>
            <li>
              In the <B>Budget Builder</B>, <B>Revenue from drivers</B> lays a published set over any basis, with cost of sales from the basis gross margin %, a margin
              % you set, the cost deck, or the basis.
            </li>
            <li>
              On a master built that way, owners can let assigned people change their profit centers’ <B>driver volume</B> on My Profit Centers (price stays the
              deck’s). Revenue and cost of sales follow; a change over ±25% needs a note.
            </li>
          </ul>
        ),
      },
    ],
  },
  {
    slug: 'sales-projections',
    to: '/planning/sales-projections',
    title: 'Sales Projections',
    section: 'Planning',
    summary: 'Volume and price per plant and product by month, on screen, with revenue worked out.',
    parts: [
      {
        heading: 'Using it',
        body: (
          <ul>
            <li>Tabs: <B>Emulsion</B> (gallons), <B>Asphalt</B> and <B>Polymer</B> (tons). Pick the company and plant, then <B>Filter</B>.</li>
            <li>
              The <B>summary</B> up front shows each plant’s volume for the four prior fiscal years, the trailing 12 months and the 3-year average beside this
              year’s projection, and flags a projection 15% or more off the average. It also shows each plant’s starting price.
            </li>
            <li>Each row is a plant × material with Vol, Price and Rev $ for every month Jul–Jun; <B>Add a row</B> for a plant and material not there yet.</li>
            <li>
              <B>Starting prices</B>: each plant’s average selling price over the last 12 closed months (sales without freight ÷ tons or gallons). New rows start
              at it, and <B>Fill empty prices from the last 12 months</B> puts it in every month with no price yet (typed prices stay).
            </li>
            <li>
              <B>Submit Projections</B> saves to the year’s volume file and price deck — the same ones Volume &amp; Price uploads — so review and publishing work as
              before.
            </li>
          </ul>
        ),
      },
    ],
  },
  {
    slug: 'opex',
    to: '/planning/opex',
    title: 'OpEx Files & OpEx on screen',
    section: 'Planning',
    summary: 'Operating expenses by profit center and GL, Jul–Jun, pre-filled from the last 12 months; entered by file or on screen and applied to the masters.',
    parts: [
      {
        heading: 'Using it',
        body: (
          <ul>
            <li>
              <B>Generate template</B>: one row per profit center × operating expense GL in the cycle’s masters, each month pre-filled with the same month of the
              last 12 × (1 + escalator, 3% by default), so seasonality carries over.
            </li>
            <li>
              Fill it in and <B>Upload</B> it, or use <B>OpEx on screen (leads)</B> to type it: three fiscal years and the trailing 12 months beside the escalator, the
              total and Jul–Jun. Changing a month needs a reason; changing a row’s escalator moves the months still on the pre-fill.
            </li>
            <li>
              <B>OpEx Submissions</B> is the same grid for profit center owners: only the profit centers assigned to you, and <B>Submit</B> records who and when.
            </li>
            <li>
              Both have an <B>Annual</B> view (the plant OpEx forms’ layout: one fiscal-year figure per GL, spread over the months like the trailing 12 months)
              beside <B>Monthly</B> (Jul–Jun). <B>Whole plant (F-)</B> adds up a plant’s profit centers by GL, read only. GL group rows total their lines and
              collapse with − / +; leaving a cell saves it.
            </li>
            <li><B>Apply to master plans</B> sets each master’s operating expense rows from the load (open months only) and recalculates.</li>
          </ul>
        ),
      },
    ],
  },
  {
    slug: 'depreciation',
    to: '/planning/depreciation',
    title: 'Depreciation',
    section: 'Planning',
    summary: 'Load SAP’s depreciation projection (Excel or CSV) and apply it to the masters’ D&A.',
    parts: [
      {
        heading: 'Using it',
        body: (
          <ul>
            <li>Choose SAP’s depreciation export as it comes (Excel, .xlsx or .xls) or saved as CSV. Asset rows are kept and subtotals skipped.</li>
            <li>
              Each cost center goes to profit center P0 + cost center (1002 → P01002), with an overrides box for exceptions; everything posts to GL 5209201. Choose
              whether month columns are calendar or fiscal, and amounts as exported or annual ÷ 12.
            </li>
            <li>The schedule shows asset by asset with class and cost-center totals. <B>Apply to master plans</B> sets each master’s D&amp;A from it.</li>
          </ul>
        ),
      },
    ],
  },
  {
    slug: 'sap-export',
    to: '/planning/sap-export',
    title: 'SAP Export',
    section: 'Planning',
    summary: 'The final budget in accounting’s SAP upload layout.',
    parts: [
      {
        heading: 'Using it',
        body: (
          <p>
            One row per profit center × GL account with descriptions, Jul–Jun in whole dollars, then TOTALS. Revenue is negative and expenses positive (SAP
            sign); GLs are 7 digits; zero rows are kept. Download it once the masters are approved.
          </p>
        ),
      },
    ],
  },
  {
    slug: 'regions',
    to: '/planning/regions',
    title: 'Regions',
    section: 'Planning',
    summary: 'Which plant, division, sales region and operations region each profit center rolls up to, and the masters rolled up by each.',
    parts: [
      {
        heading: 'Using it',
        body: (
          <ul>
            <li>
              Division comes from the profit center code (P01 Emulsion, P06 Asphalt, P07 Polymer, P033 Marketing, P165 Admin &amp; Ops Support) and plant from its
              shared code body (P01002, P06002 and P07002 are one plant).
            </li>
            <li>Download the table, fill in sales region, operations region and operations manager, and upload it back.</li>
            <li>The roll-up shows the cycle’s masters by division, plant or region: revenue, gross margin, operating expenses and net income.</li>
          </ul>
        ),
      },
    ],
  },
  {
    slug: 'explore',
    to: '/explore',
    title: 'Explore',
    section: 'Self-Service',
    summary: 'Build your own table, matrix or chart from any value and field in the model, and save it.',
    parts: [
      {
        heading: 'Building a view',
        body: (
          <ul>
            <li>
              Pick <B>values</B> from the list on the left. <B>Financials</B> has a section per statement line — Revenue, Cost of Sales, Gross Profit,
              Gross Margin %, Operating Income, Total Expenses, EBITDA, Net Income — each with Actual, Budget, Plan, Actual PY and the variances, from
              the model’s own measures. <B>Account amounts</B> split by any account field; there are also volumes and every other model measure.
            </li>
            <li>
              Add <B>fields</B> to <B>Rows</B> (group down), <B>Columns</B> (one field across — matrix columns or chart series) and <B>Filters</B>. Drag them,
              or hover a field and use Row / Col / Filter. Drag chips between shelves; ‹ › reorders, ✕ removes.
            </li>
            <li>
              Choose <B>Years</B>, <B>Periods</B> (full year, or year to date to the As Of period — use it to compare actuals with budget), and whether the
              Filters panel’s company / profit-center selection applies. The <B>Period 013</B> and <B>closed periods</B> toggles are the same as on every
              other page. <B>Account signs</B> (shown when an account amount is used): Revenue + as on the income statement, or Costs + as posted.
            </li>
            <li>Start from a template to see how the pieces fit together.</li>
          </ul>
        ),
      },
      {
        heading: 'Visuals',
        body: (
          <ul>
            <li>
              <B>Table</B> (sortable), <B>Matrix</B> (nested rows with subtotals; click a group to collapse), <B>Column</B>, <B>Bar</B>, <B>Stacked</B> and{' '}
              <B>Line</B>. Charts use the first row field as categories and the column field (or the values) as series.
            </li>
            <li>With no rows or columns you get one headline number per value.</li>
            <li>Every total is computed by the model, so ratios and the model’s own measures total correctly.</li>
            <li>Focus mode, table view and Excel export work as on every other visual; Show DAX gives the query.</li>
          </ul>
        ),
      },
      {
        heading: 'Good to know',
        body: (
          <ul>
            <li>The financial sections, volumes and model measures don’t split by account; a ⚠ on the value chip says when a row field repeats their total.</li>
            <li>Up to 2,000 rows come back (the largest); filter to see the rest.</li>
            <li>Saved explorations are kept in this browser for now.</li>
          </ul>
        ),
      },
    ],
  },
];

/** The entry for a page path, if it has one. */
/** A page's documentation; a view without its own entry (e.g. a Unit Economics view) uses its page's. */
export const docFor = (path: string) => DOCS.find((d) => d.to === path) ?? DOCS.find((d) => path.startsWith(`${d.to}/`));
