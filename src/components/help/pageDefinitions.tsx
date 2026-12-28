/**
 * "Source & Logical Definitions" content for every report page: where each
 * figure comes from in the ECC Financials Model and how the app derives
 * it. Keep this in step with the queries in `src/services/`.
 */
import { LINES } from '@/services/analysis/model';
import { KPIS, MATERIAL_SHARE, PEAK_MONTHS } from '@/services/unitEconomics/calc';
import { COST_LINES, l4Keys, linesOf, PROFIT_KEYS, PROFITS, SEGMENT_NAME } from '@/services/unitEconomics/model';
import { TOGGLES, type StatementKey } from '@/services/financials/model';
import { profile } from '@/profile';
import { STATIC_DATA } from '@/services/staticData';

import { Ref, type HelpSectionDef, type PageHelp } from './SourceDefinitions';

const SOURCE: HelpSectionDef = {
  title: 'Source',
  items: STATIC_DATA ? [
    ['Source', 'Versioned recorded synthetic semantic-model query results in public/fixtures; no live model in this demo.'],
    ['Security', 'Fixed demo viewer; no sign-in or actual row-level security.'],
    ['Freshness', 'The displayed refresh date is the recorded model refresh, not a live refresh. Missing filter combinations are identified rather than calculated.'],
  ] : [
    [
      'Semantic model',
      <>
        <b>{profile.modelName}</b> ({profile.modelLocation}), queried live with DAX — the same model and measures as its Power BI
        report.
      </>,
    ],
    ['Security', 'Every query runs as the signed-in user, so the model’s row-level security applies.'],
    ['Last refresh', <>The header’s “Refreshed” date is the model’s <Ref>[z_LastRefreshDate]</Ref> measure.</>],
  ],
};

const SLICERS: HelpSectionDef = {
  title: 'Filters (left panel)',
  items: [
    [
      'As of fiscal period',
      <>
        <Ref>DATE_FISCALPERIOD[YearMonthDefaultAll]</Ref>. The default is always “Prior Period”, a label the model moves to the
        latest prior fiscal period at each refresh (e.g. 2027002), so the report rolls forward on its own; only periods up to the current month are offered.
      </>,
    ],
    [
      'Segment › Group › Co.',
      <>
        <Ref>DIM_COMPANY</Ref> Business Segment › CompanyGroup › CompanyNameWithCode. As in Power BI, a fully selected branch
        filters at that branch’s level (a whole group filters the group, not its companies). Nothing selected = all companies.
      </>,
    ],
    [
      'Profit Center Group › Profit Center',
      <>
        <Ref>DIM_SAP_HIERARCHY_PCDEMO</Ref> ProfitCenterL2 (Profit Center Group) › ProfitCenter, listing only profit centers of the
        selected companies.
      </>,
    ],
    ['Selecting', 'Click selects just that item; Ctrl/⌘-click adds or removes it. Drag the panel’s right edge to resize it (double-click the edge to fit the content again).'],
  ],
};

const LEGEND: HelpSectionDef = {
  title: 'Legend toggles',
  intro: (
    <p>
      Both toggles filter <Ref>zHelper_ToggleActiveImages[Stage]</Ref>, which is how the model’s measures read them.
    </p>
  ),
  items: [
    [TOGGLES.closedOnly, 'Actuals stop at the last closed period.'],
    [TOGGLES.include013, 'Year-end adjustments (period 013) are rolled into period 012 and its calculations.'],
  ],
};

const MATRIX_FORMAT: HelpSectionDef = {
  title: 'Reading the matrix',
  items: [
    ['Amounts', 'Report format $#,0; negatives in parentheses and red.'],
    ['Section rows', 'Top-level lines with detail beneath them (e.g. Revenues, Expenses). Use the chevron to expand or collapse.'],
    ['Subtotal rows', 'Shaded rows (Gross Profit, Operating Income, Net Income Before Taxes, …) are calculated by the model’s measures — the app never sums rows itself.'],
    ['Net Income', 'Highlighted yellow under a heavy rule.'],
    ['Ratio rows', 'Margin and ratio rows are shown in italics.'],
    ['▲ / ▼ flags', 'Red triangles come from the model’s variance labels and mark an unfavourable variance.'],
    ['Trend column', 'On trend views: the row’s first measure across the period columns; the yellow dot marks the highest period and the red dot the lowest.'],
    ['Total column', 'The same measures with no period in scope (Income Statement only).'],
    ['Side totals', 'Balance Sheet only: “Total assets / liabilities / stockholders’ equity” rows from the numeric measures behind the view’s display measures; lines in statement order (current, fixed, then other).'],
    ['Zero rows', 'Rows whose values are all zero or blank are hidden.'],
    ['Focus & export', 'The buttons at the top-right of a visual open it full screen (Esc closes); there, the table button shows the data behind a chart. The download button exports what the visual shows — expanded rows, current view and filters — to Excel.'],
  ],
};

function matrixSections(statement: StatementKey): HelpSectionDef[] {
  if (statement === 'pnl')
    return [
      {
        title: 'Rows',
        items: [
          [
            'Hierarchy',
            <>
              <Ref>zHelper_IncomeStmt_FinancialsStructure[AccountTypeName]</Ref> › <Ref>DIM_SAP_HIERARCHY_1INCSTMT</Ref>{' '}
              FinStmtLevel3 › FinStmtLevel4 › FinStmtLevel5 / GL account (RACCT).
            </>,
          ],
          ['Order', 'AcctSortNum, then each level’s sort column, as in the Power BI matrix.'],
          ['Defaults', 'Expenses and Other Income (Expense) open expanded.'],
        ],
      },
      {
        title: 'Columns (Report View)',
        items: [
          [
            'Measures',
            <>
              <Ref>zParameter_IncomeStmtMeasures</Ref> rows whose Value4 is the selected view (from{' '}
              <Ref>zHelper_IncomeStmt_ReportViewSelection</Ref>).
            </>,
          ],
          ['Column axis', <><Ref>zParameter_IncomeStmtDimensions</Ref> for the view (periods, quarters, years…).</>],
          ['Year drill', <>Year columns expand to periods via <Ref>zParameter_IncomeStmtDimensions_Level2</Ref>.</>],
          [
            'Show',
            '$ actual, $ millions or $ thousands (no $ or M/K suffix); % of revenue, % of gross margin, % of net income or % of EBITDA (each line ÷ the Revenues, GROSS PROFIT, NET INCOME or EBITDA row in the same column; comparison columns — vs. Plan, vs. Prior, vs. … % — are left blank). Margin % and % columns are shown as the model reports them.',
          ],
        ],
      },
    ];
  return [
    {
      title: 'Rows',
      items: [
        [
          'Hierarchy',
          <>
            <Ref>zHelper_BalSheet_FinancialsStructure</Ref> AccountTypeGroupName › AccountTypeName ›{' '}
            <Ref>DIM_SAP_HIERARCHY_7BALSHEET</Ref> FinStmtLevel4 › FinStmtLevel5.
          </>,
        ],
        ['Headings', 'Group headings (e.g. Liquidity) carry no values of their own; all groups open expanded.'],
        ['Ratios', 'Ratio rows (Current Ratio, DSO, DIO, Debt-to-Equity…) are text measures shown exactly as the model formats them.'],
      ],
    },
    {
      title: 'Columns (Report View)',
      items: [
        [
          'Measures',
          <>
            <Ref>zParameter_BalSheetMeasures</Ref> rows whose Value4 is the selected view (from{' '}
            <Ref>zHelper_BalSheet_ReportViewSelection</Ref>).
          </>,
        ],
        ['Column axis', <><Ref>zParameter_BalSheetDimensions</Ref> for the view.</>],
        [
          'Opening (Summary View)',
          <>
            Added by the app after Current Mth: <b>FYyyyy Opening</b> = <Ref>[Act (Balance Sheet)]</Ref> at the prior fiscal year-end close (P12), and{' '}
            <b>vs. Opening</b> = current balance − opening. The model&rsquo;s <Ref>[BS Beginning Balance]</Ref> is the prior month&rsquo;s close, so it isn&rsquo;t used. In P01 the opening equals Prior Mth. Ratio rows (Liquidity, Working Capital Efficiency,
            Capital Structure) use their own measure at that close — <Ref>[Current Ratio]</Ref>, <Ref>[Days Sales Outstanding]</Ref>,{' '}
            <Ref>[Net Debt]</Ref> and so on — and show the change as the other columns do (▲ +1.10x, ▼ -3 days, ▲ +$19.2M | +27.6%).
          </>,
        ],
        ['No Total column', 'Balances are point-in-time, and the trend measures return misleading values with no period in scope, so trend views have no Total (as in Power BI).'],
        [
          'Show',
          '$ actual, $ millions or $ thousands (no $ or M/K suffix); % of parent (each line ÷ its side total — Total assets, liabilities, minority interests or stockholders’ equity — in the same column; comparison columns are left blank); and % Increase: in the Summary View each vs. column ÷ the opening, prior-month or prior-year balance it compares with, in trend views each period vs the same period a year earlier (or the period before). Ratio rows stay as the model formats them.',
        ],
      ],
    },
  ];
}

function dashboardSections(statement: StatementKey): HelpSectionDef[] {
  if (statement === 'pnl')
    return [
      {
        title: 'KPI cards',
        intro: <p>Values and variance labels/colors are the model’s own measures, so they read exactly as in Power BI.</p>,
        items: [
          ['Revenue', <Ref>[Act Revenue SelectedTime]</Ref>],
          ['Gross Profit', <Ref>[Act Gross Profit SelectedTime]</Ref>],
          ['Margin %', <Ref>[Act Margin % SelectedTime]</Ref>],
          ['Net Income', <Ref>[Act Net Income SelectedTime]</Ref>],
          ['EBITDA', <Ref>[Act EBITDA SelectedTime]</Ref>],
          ['vs. Plan / vs. LY', <><Ref>[&lt;KPI&gt; vs. Pln Variance Label]</Ref> and <Ref>[&lt;KPI&gt; vs. LY Variance Label]</Ref>, colored by the matching “Variance Color” measure.</>],
        ],
      },
      {
        title: 'Button slicers',
        items: [
          ['Time Displayed', <>Current Month, QTD, YTD or Rolling 12 Months — filters <Ref>zHelper_TimeSelection[Description2]</Ref> for the cards and charts.</>],
          ['View By', <>Bar-chart category: Company = CompanyNameWithCode; Profit Center L2, Profit Center L3 and Profit Center = ProfitCenterL2, ProfitCenterL3 and ProfitCenter (model filter <Ref>zParameter_DynamicDimension[Value4]</Ref> = Company or Profit Center).</>],
        ],
      },
      {
        title: 'Charts',
        items: [
          ['Bar chart', <><Ref>[Act (P&amp;L) SelectedTime - Label Abbrev]</Ref> by the View By category; Net Income unless a waterfall step or matrix row is selected.</>],
          ['P&L waterfall', <><Ref>[Act (P&amp;L) SelectedTime (sign corrected)]</Ref> by account type: Revenues → Cost of Sales → <b>Gross Profit</b> → Expenses excl. D&amp;A (the Expenses total less its Level 3 line “Depreciation &amp; Amortization”) → <b>EBITDA</b> → D&amp;A → <b>Operating Income</b> → Other Income (Expense) → <b>Pre-Tax Income</b> → Income Taxes → <b>Net Income</b>. Grey totals are running sums; hover a bar for its derivation.</>],
          ['12 month trend', <>Current year <Ref>[Curr Mth R12 Trend (P&amp;L) Display]</Ref>, prior year <Ref>[SPLY Curr Mth R12 Trend (P&amp;L)]</Ref> and plan <Ref>[Pln Curr Mth R12 Trend (P&amp;L)]</Ref>.</>],
        ],
      },
      CROSS_FILTER,
    ];
  return [
    {
      title: 'KPI cards',
      intro: <p>Values and variance labels are the model’s own measures; variances compare with the prior month and the prior year.</p>,
      items: [
        ['Cash · Working Capital · Total Debt · Equity', <><Ref>[Cash]</Ref>, <Ref>[Working Capital]</Ref>, <Ref>[Total Debt]</Ref>, <Ref>[Equity]</Ref>.</>],
        ['Current Ratio', <Ref>[Current Ratio Card Label]</Ref>],
        ['DSO / DIO', <><Ref>[Days Sales Outstanding Label]</Ref> / <Ref>[Days Inventory Outstanding Label]</Ref>, colored by their variance color measures.</>],
        ['D/E Ratio', <Ref>[Debt to Equity Ratio Card Label]</Ref>],
        ['vs. Pr Mth / vs. Pr Yr', <><Ref>[&lt;KPI&gt; vs. Prior Mth Variance Label]</Ref> and <Ref>[&lt;KPI&gt; vs. LY Variance Label]</Ref>.</>],
      ],
    },
    {
      title: 'Button slicer & charts',
      items: [
        ['View By', <>Bar-chart category: Company = CompanyNameWithCode; Profit Center L2, Profit Center L3 and Profit Center = ProfitCenterL2, ProfitCenterL3 and ProfitCenter (model filter <Ref>zParameter_DynamicDimension[Value4]</Ref> = Company or Profit Center).</>],
        ['Bar chart', <><Ref>[Act (Balance Sheet) - Default to WC]</Ref>: Working Capital, or the selected matrix row.</>],
        ['12 month trend', <><Ref>[Curr Mth R12 Balance (Balance Sheet)]</Ref> by period.</>],
      ],
    },
    CROSS_FILTER,
  ];
}

const CROSS_FILTER: HelpSectionDef = {
  title: 'Cross-filtering',
  intro: <p>As in Power BI, a selection filters the other visuals on the page, never the one it came from. Selections show as chips above the matrix; click a chip to clear it.</p>,
  items: [
    ['Bar', 'Filters the trend, waterfall, KPI cards and matrix.'],
    ['Waterfall step', 'Sets the account the bar and trend show, and filters the matrix. “Exp. excl. D&A” filters to Expenses without the Depreciation & Amortization line; “D&A” to that line alone.'],
    ['Matrix row', 'Sets the row the bar and trend show.'],
    ['Trend', 'Display only (hover for values).'],
  ],
};

/** The Income Statement matrix's ± Plan scenario. */
const SCENARIO_HELP: HelpSectionDef = {
  title: 'Plan scenario',
  items: [
    ['Where', 'Month-by-month (trend) views only, on the Plan / Budget months after the As Of period: months that have already happened, and single-period views such as Curr Mth or YTD Plan, are not offered.'],
    ['Entering', 'Click a line or GL account, then a % or $ above a Plan / Budget month; Spread by sets how it is shared among the accounts beneath (plan mix, actual mix, equal). Nothing is saved.'],
    ['Fill right', 'The → beside a cell with a change (or Shift+Enter while typing) copies it to every period column to its right; total columns are left alone.'],
    ['YTD check', <>The selected line’s <Ref>[Act YTD (P&amp;L)]</Ref> against <Ref>[Pln YTD (P&amp;L)]</Ref> (or Bgt) at the As Of period, and actual + remaining plan against <Ref>[Pln CY Total (P&amp;L)]</Ref>. “Land on Plan” (trend views) adds the gap, spread evenly, to the planned months.</>],
    ['Copy to Budget Builder', 'Opens the Builder with the same changes on the same lines and months.'],
  ],
};

export function statementHelp(statement: StatementKey, dashboard: boolean): PageHelp {
  const name = statement === 'pnl' ? 'Income Statement' : 'Balance Sheet';
  return {
    page: `${name} · ${dashboard ? 'Dashboard' : 'Matrix'}`,
    sections: [
      SOURCE,
      ...(dashboard ? dashboardSections(statement) : []),
      ...matrixSections(statement),
      ...(statement === 'pnl' && !dashboard ? [SCENARIO_HELP] : []),
      MATRIX_FORMAT,
      SLICERS,
      LEGEND,
    ],
  };
}

// ---------------------------------------------------------------------------
// Financial Scorecard
// ---------------------------------------------------------------------------

const DERIVED_CF: HelpSectionDef = {
  title: 'Derived cash flow',
  intro: (
    <p>
      The model’s <Ref>zHelper_CashFlowStructure</Ref> / <Ref>[Cash Flow Amount]</Ref> is not complete yet (subtotals, D&amp;A and the cash lines
      are blank, and it ignores Time Displayed), so the app derives an indirect cash flow with the same line mapping, from{' '}
      <Ref>[Act (Balance Sheet)]</Ref> by <Ref>DIM_SAP_HIERARCHY_7BALSHEET</Ref> FinStmtLevel2 › FinStmtLevel3 at the opening and closing dates:
    </p>
  ),
  items: [
    ['Operating', 'Net income + D&A − change in current assets (excluding cash) + change in current liabilities.'],
    ['Investing', 'Capital expenditure −(change in PP&E + D&A), less the change in every other asset line (investments, other assets).'],
    ['Financing', 'Change in every other liability, equity and minority line (long-term debt, other liabilities, paid-in capital…), less net income.'],
    ['Capital expenditure', 'Cash spent on property, plant & equipment: −(closing PP&E − opening PP&E + D&A). PP&E is carried net of accumulated depreciation, so D&A is added back to the change to recover gross spend; a negative value is cash out.'],
    ['Dividends & other equity', 'Equity movements not explained by the period’s profit: (change in Retained Earnings + change in Current Earnings) − net income. Mostly dividends paid (negative), plus any other direct entries to retained earnings.'],
    ['Cash bridge', 'Opening cash + the three flows = closing cash. Every balance-sheet line lands in one bucket, so the bridge ties whenever the balance sheet balances.'],
    ['D&A', <>The P&amp;L Level 3 line “Depreciation &amp; Amortization” (<Ref>DIM_SAP_HIERARCHY_1INCSTMT[FinStmtLevel3]</Ref>).</>],
    ['Short-term debt', 'Sits inside current liabilities, so it counts as operating here (as in the model’s mapping).'],
  ],
};

const WINDOW_SECTION: HelpSectionDef = {
  title: 'Window',
  items: [
    ['Time Displayed', <>Current Month, QTD, YTD or Rolling 12 Months ending at the As Of period (shared with the dashboards). P&amp;L figures use the model’s “SelectedTime” measures filtered by <Ref>zHelper_TimeSelection[Description2]</Ref>.</>],
    ['Opening balance', 'Balance entering the window. YTD compares with the fiscal year opening (“vs. FY2027 Opening”, the prior year-end close); Current Month, QTD and Rolling 12 Months compare with the balance entering the window’s first period, named for that period (e.g. “vs. FY2026 P03 Opening” for the 12 months to FY2027 P02 — the FY2026 P02 close).'],
    ['PY / PYQTD / PYTD / Prior R12', 'The same window one year earlier, named for the Time Displayed: PY (Current Month), PYQTD, PYTD or Prior R12 (Rolling 12 Months). Point-in-time balances and ratios compare with PY, the same date last year.'],
    ['Budget / Plan', <>The model’s <Ref>[Bgt …]</Ref> and <Ref>[Pln …]</Ref> measures (P&amp;L only — the model has no balance-sheet budget or plan).</>],
  ],
};

const STATUS_SECTION: HelpSectionDef = {
  title: 'Status',
  items: [
    ['On track', 'At or above the comparison (budget, or prior year for units).'],
    ['Watchlist', 'Up to 5% below it.'],
    ['Attention', 'More than 5% below it.'],
  ],
};

export const SCORECARD_HELP: PageHelp = {
  page: 'Overview · Financial Scorecard',
  sections: [
    SOURCE,
    {
      title: 'Window',
      items: [
        ['Time Displayed', <>Current Month, QTD, YTD or Rolling 12 Months ending at the As Of period (shared with the Income Statement Dashboard). P&amp;L figures use the model’s “SelectedTime” measures filtered by <Ref>zHelper_TimeSelection[Description2]</Ref>.</>],
        ['Opening balance', 'Balance entering the window. YTD compares with the fiscal year opening (“vs. FY2027 Opening”, the prior year-end close); Current Month, QTD and Rolling 12 Months compare with the balance entering the window’s first period, named for that period (e.g. “vs. FY2026 P03 Opening” for the 12 months to FY2027 P02 — the FY2026 P02 close).'],
        ['PY / PYQTD / PYTD / Prior R12', 'The same window one year earlier (named for the Time Displayed), the comparison for cash flow; balance-sheet ratios compare with PY, the same date last year — the model holds no balance-sheet budget.'],
      ],
    },
    {
      title: 'Headline tiles',
      items: [
        ['Revenue / Gross Profit / EBITDA / Net Income', <><Ref>[Act Revenue SelectedTime]</Ref>, <Ref>[Act Gross Profit SelectedTime]</Ref>, <Ref>[Act EBITDA SelectedTime]</Ref>, <Ref>[Act Net Income SelectedTime]</Ref> against <Ref>[Bgt … SelectedTime]</Ref> and <Ref>[Pln … SelectedTime]</Ref>; each variance is actual − comparison and its % is of the comparison.</>],
        ['Closing cash', <><Ref>[Cash]</Ref> at the As Of period, against the opening balance.</>],
      ],
    },
    {
      title: 'Panels',
      items: [
        ['Margins', 'Gross profit, EBITDA and net income ÷ revenue, against the same ratios on budget and on plan.'],
        ['Cash', 'Operating cash flow and free cash flow (operating + capital expenditure) from the derived cash flow; cash conversion = operating cash flow ÷ EBITDA.'],
        ['Efficiency', <><Ref>[Cash Conversion Cycle]</Ref>, <Ref>[Days Sales Outstanding]</Ref>, <Ref>[Days Payables Outstanding]</Ref> at the As Of period. Lower CCC and DSO are favourable; higher DPO is.</>],
        ['Solvency & liquidity', <><Ref>[Current Ratio]</Ref> and <Ref>[Equity Ratio]</Ref>; interest coverage = operating income ÷ the P&amp;L line “Interest &amp; Other Financing Costs” (blank when there is none).</>],
        ['Colours', 'Green ▲/▼ = favourable change against the comparison, red = unfavourable.'],
      ],
    },
    DERIVED_CF,
    SLICERS,
    LEGEND,
  ],
};

// ---------------------------------------------------------------------------
// CFO pages
// ---------------------------------------------------------------------------

export const CFO_SUMMARY_HELP: PageHelp = {
  page: 'Overview · CFO Executive Summary',
  sections: [
    SOURCE,
    WINDOW_SECTION,
    {
      title: 'Income statement column',
      items: [
        ['Tiles', <>Revenue, gross profit, EBITDA and net income (<Ref>[Act … SelectedTime]</Ref>) vs budget, vs plan and vs PY, as a % of the comparison.</>],
        ['Profit build', <>Horizontal waterfall from <Ref>[Act (P&amp;L) SelectedTime (sign corrected)]</Ref> by AccountTypeName and FinStmtLevel3: revenue less each cost to net income; grey bars are subtotals, with EBITDA (operating income + D&amp;A) before the D&amp;A step.</>],
      ],
    },
    {
      title: 'Balance sheet column',
      items: [
        ['Tiles', <><Ref>[Current Ratio]</Ref>; cash ratio = <Ref>[Cash]</Ref> ÷ <Ref>[Current Liabilities]</Ref>; <Ref>[Debt-to-Equity]</Ref>; debt to assets = <Ref>[Total Debt]</Ref> ÷ <Ref>[Total Assets]</Ref> — vs the opening balance and vs PY. (In this model Total Debt is total liabilities.)</>],
        ['Total assets bridge', 'Opening total assets → change in cash, receivables, inventory, other current assets, PP&E, investments & other → closing total assets.'],
      ],
    },
    { title: 'Cash flow column', items: [['Tiles & movement', 'Free, operating, investing and financing cash flow vs PY, and opening cash → each cash-flow line → closing cash, from the derived cash flow below.']] },
    DERIVED_CF,
    { title: 'Commentary', intro: <p>Rule-based sentences generated from the figures on the page (ahead of / behind budget, direction of change, coverage).</p> },
    SLICERS,
    LEGEND,
  ],
};

export const CFO_INSIGHTS_HELP: PageHelp = {
  page: 'Overview · CFO Insights & Performance Review',
  sections: [
    SOURCE,
    WINDOW_SECTION,
    {
      title: 'Overall',
      items: [
        ['Measure cards', 'One card each for revenue, gross profit, EBITDA and net income: actual with its status vs budget, the change vs budget, plan (where it differs) and the prior-year window (SPLY, PYQTD, PYTD or Prior R12), the comparison chart, driver and risk, and a narrative.'],
        ['Comparison charts', 'Prior-year window (grey), Actual (slate), Budget (outlined) and Plan (outlined yellow). Actual is measured against Plan to start (Budget where Plan matches it); clicking a column measures every chart against that column.'],
        ['Driver and risk', 'The units with the largest increase and decrease vs the prior-year window.'],
        ['Narrative', 'Where the gap to budget comes from (revenue: growth budgeted vs delivered; gross profit: volume vs margin rate; EBITDA: gross profit vs operating costs; net income: EBITDA vs items below it), the units it sits in by their own gap to budget, and any unit whose move vs the prior-year window stands out (larger than the whole change, or sizeably against it).'],
        ['Units', <>View By: Company (<Ref>DIM_COMPANY[CompanyNameWithCode]</Ref>) or Profit Center (<Ref>DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL3]</Ref>), within the sidebar filters.</>],
      ],
    },
    {
      title: 'Measure tabs',
      items: [
        ['Units list', 'Each unit’s current value, change vs PY and status vs PY, largest moves first.'],
        ['Contribution analysis', 'Prior year → the six largest unit changes (+ “Other”) → current year.'],
      ],
    },
    STATUS_SECTION,
    SLICERS,
    LEGEND,
  ],
};

export const PERIOD_ANALYSIS_HELP: PageHelp = {
  page: 'Income Statement · Period Analysis',
  sections: [
    SOURCE,
    {
      title: 'Columns',
      items: [
        ['Month', <><Ref>[Act (P&amp;L)]</Ref> for the As Of month; PY <Ref>[Act SPLY (P&amp;L)]</Ref>; budget <Ref>[Bgt (P&amp;L)]</Ref>; plan <Ref>[Pln (P&amp;L)]</Ref>; variances <Ref>[Curr Mth vs. SPLY / Bgt / Pln Variance (P&amp;L)]</Ref>.</>],
        ['YTD', <><Ref>[Act YTD (P&amp;L)]</Ref>, <Ref>[Act PYTD (P&amp;L)]</Ref>, <Ref>[Bgt YTD (P&amp;L)]</Ref>, <Ref>[Pln YTD (P&amp;L)]</Ref> and the YTD variance measures.</>],
        ['Full year', <>Projected (budget) = <Ref>[Act &amp; Budget (P&amp;L - Projected Total Yr Total)]</Ref> vs <Ref>[Bgt CY Total (P&amp;L)]</Ref>; projected (plan) = <Ref>[Act &amp; Plan (P&amp;L - Projected Total Yr Total)]</Ref> vs <Ref>[Pln CY Total (P&amp;L)]</Ref> — actuals to date plus budget or plan for the remaining months. Blank on Margin %.</>],
        ['Variances', 'Actual − comparison, as the model calculates them. Green is favourable: an increase for income lines, a decrease for costs (Cost of Sales, Expenses, Taxes).'],
      ],
    },
    {
      title: 'Rows',
      items: [
        ['Drill', <>Same hierarchy as the Income Statement Matrix: <Ref>zHelper_IncomeStmt_FinancialsStructure[AccountTypeName]</Ref> › FinStmtLevel3 › FinStmtLevel4 › FinStmtLevel5 / GL account; expand with the chevrons.</>],
        ['Signs', 'Costs are positive amounts, as the model returns them.'],
      ],
    },
    MATRIX_FORMAT,
    SLICERS,
    LEGEND,
  ],
};

export const BS_ANALYSIS_HELP: PageHelp = {
  page: 'Balance Sheet · Analysis',
  sections: [
    SOURCE,
    WINDOW_SECTION,
    {
      title: 'Analysis',
      items: [
        ['Ratios', 'Current ratio, cash ratio (cash ÷ current liabilities), debt-to-equity and debt to assets (total debt ÷ total assets) vs opening and PY.'],
        ['Contribution', 'Total assets from the opening balance to now, by asset group.'],
        ['Statement', <><Ref>[Act (Balance Sheet)]</Ref> by FinStmtLevel2 › FinStmtLevel3 › FinStmtLevel4 at each date.</>],
      ],
    },
    { title: 'Strength', items: [['Pairs', 'Opening vs current receivables, cash, total debt, equity and working capital; green when the change is favourable (lower receivables and debt, higher cash, equity and working capital).']] },
    { title: 'Composition', items: [['Columns', 'Assets (cash, receivables, inventory, other current, PP&E, investments & other) against liabilities + equity (payables, other current, non-current, equity) at PY, opening and current dates.']] },
    {
      title: 'Return on Equity',
      items: [
        ['DuPont', <>ROE = net margin × asset turnover × financial leverage, using rolling-12 <Ref>[Act Net Income R12]</Ref> and <Ref>[Act Revenue R12]</Ref> with <Ref>[Total Assets]</Ref> and <Ref>[Equity]</Ref> at each date.</>],
        ['Movement', 'Opening → closing ROE split by sequential substitution: margin first, then turnover, then leverage.'],
      ],
    },
    SLICERS,
    LEGEND,
  ],
};

export const CF_ANALYSIS_HELP: PageHelp = {
  page: 'Cash Flow · Analysis',
  sections: [
    SOURCE,
    WINDOW_SECTION,
    DERIVED_CF,
    {
      title: 'Liquidity Analysis',
      items: [
        ['Trends', <><Ref>[Cash]</Ref>, <Ref>[Net Debt]</Ref>, <Ref>[Current Ratio]</Ref> and <Ref>[Quick Ratio]</Ref> at each of the last 12 month-ends.</>],
        ['OPEX coverage', <>Cash ÷ that month’s <Ref>[Act Operating Expense SelectedTime]</Ref> (Current Month): months of operating expenses the cash balance covers.</>],
        ['Free cash flow by quarter', 'The derived cash flow for each of the last four fiscal quarters (the latest may be in progress), with net debt at each quarter-end.'],
        ['Liquidity position', 'Current assets (cash, receivables, inventory, other) against current liabilities (payables, other).'],
      ],
    },
    SLICERS,
    LEGEND,
  ],
};

export const CF_MATRIX_HELP: PageHelp = {
  page: 'Cash Flow · Matrix',
  sections: [
    SOURCE,
    DERIVED_CF,
    {
      title: 'Views',
      items: [
        ['Summary', 'Section totals for the Time Displayed window: actual, budget, plan (shown only where it differs from budget), the same window last year, and the variances.'],
        ['YTD vs. PYTD', 'Every line, fiscal year to date against the same months last year, with budget and plan where they exist.'],
        ['Curr Mth vs. SPLY', 'Every line for the As Of month against the same month last year (SPLY), with budget and plan where they exist.'],
        ['YTD Trend', 'Each month of the current fiscal year to the As Of period, and the year to date (their sum).'],
        ['12 Month Trend', 'Each of the last 12 months and their total.'],
        ['Quarterly', 'The last eight fiscal quarters; the current one runs to the As Of period.'],
        ['Annual Historical', 'The last four fiscal years (opening = the prior year-end) and the current year to date.'],
        [
          'Budget and plan',
          <>
            The model has no balance-sheet budget or plan, so only the income-statement lines carry them: net income (<Ref>[Bgt Net Income SelectedTime]</Ref>,{' '}
            <Ref>[Pln Net Income SelectedTime]</Ref>) and D&amp;A (<Ref>[Bgt SelectedTime]</Ref> / <Ref>[Pln SelectedTime]</Ref> on the Depreciation &amp;
            Amortization line). Working capital, investing, financing and cash have none.
          </>,
        ],
        ['Totals', 'Trend totals add each period’s flows; opening cash is the first period’s and closing cash the last’s.'],
      ],
    },
    SLICERS,
    LEGEND,
  ],
};

// ---------------------------------------------------------------------------
// Analysis pages
// ---------------------------------------------------------------------------

const DERIVED: Record<string, string> = {
  gm: 'Revenues + Cost of sales',
  ebitda: 'Gross margin + Operating + Marketing + G&A',
  tc: 'EBITDA + D&A',
  nibt: 'Terminal contribution + Other + Interest',
  niat: 'Net income before taxes + Taxes',
};

const ANALYSIS_SOURCE: HelpSectionDef = {
  title: 'Source & mapping',
  intro: (
    <p>
      Actuals come from SAP profit-center accounting (<Ref>FACT_SAP_PCA01</Ref>), filtered by the Company and Profit Center slicers.
      Amounts are sign-corrected (<Ref>-SUM(FACT_SAP_PCA01[ACTUAL])</Ref>): revenue positive, costs negative. Each line maps to one node of
      the Summit Ridge PC Standard Hierarchy income statement; the measures are defined inside each query, so the shared model is unchanged.
    </p>
  ),
  body: (
    <>
      <table className="w-full border-collapse text-[11px]">
        <thead>
          <tr className="bg-ink text-white">
            <th className="px-2 py-1 text-left font-semibold">P&amp;L line</th>
            <th className="px-2 py-1 text-left font-semibold">SAP node / derivation</th>
          </tr>
        </thead>
        <tbody>
          {LINES.map((l) => (
            <tr key={l.key} className={`border-b border-line ${l.subtotal ? 'bg-soft font-semibold' : ''}`}>
              <td className="px-2 py-[3px]">{l.label}</td>
              <td className="px-2 py-[3px] text-gray-600">
                {!l.node ? DERIVED[l.key] : 'rest' in l.node ? 'All other Expenses nodes (Other Income, Other Expenses, …)' : l.node.key}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2">
        {STATIC_DATA ? 'Figures are drawn from recorded synthetic query results for supported scopes. Cross-check the Income Statement with the same scope, years and basis; an unrecorded combination cannot be reconciled by this demo.' : 'Figures are calculated from the connected model for the selected scope. Reconcile to the Income Statement with the same scope and years; prior periods may reflect restatements or remapping.'}
      </p>
    </>
  ),
};

const WINDOW: HelpSectionDef = {
  title: 'Years compared',
  items: [
    ['Full fiscal years', `The five most recent complete fiscal years (period 013 included)${profile.firstFiscalYear ? `, from FY${profile.firstFiscalYear} at the earliest` : ''}. The as-of year counts once period 012 is reached.`],
    ['YTD to As Of period', `Five years ending with the as-of year${profile.firstFiscalYear ? ` (from FY${profile.firstFiscalYear} at the earliest)` : ''}, each cut at the as-of period (e.g. periods 1–2), so years compare like for like.`],
  ],
};

const UNITS: HelpSectionDef = {
  title: 'Units',
  items: [
    ['Levels', 'Company › Division (ProfitCenterL3) › Rollup (ProfitCenterL4) › Profit center. Breakdowns start at companies when more than one is in scope, else divisions.'],
    ['Support units', 'Units with no revenue in any year (cost / support centers); margins are not shown for them.'],
  ],
};

const MEASURES: HelpSectionDef = {
  title: 'Calculations',
  items: [
    ['Margin', 'A line as a share of revenue; blank when there is no revenue.'],
    ['Growth', 'Change on magnitudes: |later| ÷ |earlier| − 1, for costs and profits alike.'],
    ['CAGR', '(last ÷ first)^(1 ÷ years) − 1; only defined when both endpoints are positive.'],
    ['Without allocations', 'Removes the allocation credits (1OPERALLOC, 1MKTALLOC, 1ADMALLOC) from Operating, Marketing and G&A, then rebuilds the subtotals.'],
  ],
};

export const PNL_ANALYSIS_HELP: PageHelp = {
  page: 'Income Statement · P&L Analysis',
  sections: [
    ANALYSIS_SOURCE,
    WINDOW,
    MEASURES,
    {
      title: 'Sections',
      items: [
        ['Income statement', 'The fourteen lines by year; base lines drill to the next account level and down to GL accounts.'],
        ['Variance & waterfall', 'Net income from the first to the last year, explained by the change in each P&L line.'],
        ['Heat map', 'Each cell is shaded by its position between the column’s lowest and highest value: green above the middle, red below.'],
        ['Insights & questions', 'Rule-based text generated from the figures on the page.'],
      ],
    },
    UNITS,
    SLICERS,
  ],
};

export const EXPENSE_ANALYSIS_HELP: PageHelp = {
  page: 'Income Statement · Expense Analysis',
  sections: [
    ANALYSIS_SOURCE,
    WINDOW,
    {
      title: 'Expense definitions',
      items: [
        ['Expenses', 'Operating + Marketing + G&A, as a positive cost. Cost of sales and D&A are excluded.'],
        ['Categories', 'Operating = 1OPERATING, Marketing = 1MARKETING, G&A = 1GENADMIN (Level 3 nodes).'],
        ['Drivers', 'Level 4 sub-categories of the three categories (Salaries, Repairs & Maintenance, …), drilling to GL accounts.'],
        ['Persistence', 'Years (after the first) in which a driver rose.'],
        ['Allocation credits', 'Appear as negative costs.'],
      ],
    },
    MEASURES,
    {
      title: 'Sections',
      items: [
        ['Growth acceleration', 'Expense growth against gross-margin growth, year by year.'],
        ['Category bridge', 'Expenses from the first to the last year, explained by the change in each category.'],
        ['Structural or expansion?', 'Splits the change across profit centers: existing (cost in both end years), new (none at the start), closed (none at the end).'],
        ['Investigate, commentary & questions', 'Rule-based text generated from the figures on the page.'],
      ],
    },
    UNITS,
    SLICERS,
  ],
};

export const CLOSE_STATUS_HELP: PageHelp = {
  page: 'Close Status',
  sections: [
    SOURCE,
    {
      title: 'Close status',
      items: [
        ['Prior month', <>The model’s Prior Period: the FiscalYearPeriod behind <Ref>DATE_FISCALPERIOD[YearMonthDefaultAll]</Ref> = “Prior Period”.</>],
        ['Closed', <>The company has postings for the prior month flagged closed (<Ref>FACT_SAP_PCA01[Closed Flag]</Ref> = "1").</>],
        ['Open', 'No closed postings for the prior month yet. Open periods carry forecast in actuals (ActPlanStatus “Plan”), so reports with “Only Show Closed Periods in Actuals” on leave them out.'],
        ['Inactive', 'No period closed in the last 12 months (dormant entities); listed apart and left out of the Open and Closed counts.'],
        ['Last closed · Behind', <>The latest period flagged closed (<Ref>FACT_SAP_PCA01[FISCPER]</Ref>), and how many months it is behind the prior month (P013 counts as P12).</>],
        ['Strip', 'The six months to the prior month: filled where the period is at or before the company’s last closed period.'],
        ['Scope', 'Every company you can see; the sidebar filters don’t apply.'],
      ],
    },
  ],
};

export const FINANCIAL_SUMMARY_HELP: PageHelp = {
  page: 'Income Statement · Financial Summary',
  sections: [
    SOURCE,
    {
      title: 'Financial Summary',
      intro: 'The ISL Financials Report’s “Financial Summary” page, for whatever companies and profit centers the sidebar selects; the title names the business segment when the selection sits in one.',
      items: [
        ['Matrix', <>Revenue, gross margin, operating expenses, SG&amp;A, EBITDA and net income in thousands, by Segment › Company Group, or directly by Company Group when one segment is selected, for the Time Displayed window: <Ref>[Act … SelectedTime]</Ref>, the Report View’s comparison and the difference (Δ).</>],
        ['Report View', <>Plan: <Ref>[Pln … SelectedTime]</Ref>. PY: the same window a year earlier, <Ref>[Act … SelectedTime Prior]</Ref>. SG&amp;A has no SelectedTime plan or prior in the model, so the page builds them from <Ref>[Pln SG&amp;A]</Ref> and <Ref>[Act SG&amp;A]</Ref> over the window, as the report’s own measures do.</>],
        ['Trend', <>The chart metric by fiscal period of the As Of year: actual months (dark, <Ref>[Act … YTD]</Ref>) through the As Of period, plan months (light, <Ref>[Pln … CY Total]</Ref>) after it, and running totals of the bars, the plan, the prior year (<Ref>[Act … PY Total]</Ref>) and the 3-year average (<Ref>[Act … CY Total 3 Year Avg]</Ref>). “All” shows net income, as the report does.</>],
        ['Cross-filter', 'Click a metric heading (Revenue, Gross Margin…) to chart that metric, and a matrix row to show that segment or company group; click either again to clear.'],
      ],
    },
    SLICERS,
    LEGEND,
  ],
};

export const FINANCIAL_ANALYZER_HELP: PageHelp = {
  page: 'Income Statement · Financial Analyzer',
  sections: [
    SOURCE,
    {
      title: 'Financial Analyzer',
      intro: 'The ISL Financials Report’s “Financial Analyzer” page, for whatever companies and profit centers the sidebar selects.',
      items: [
        ['KPI cards', <>Gross margin, expenses before taxes &amp; interest, operating income, EBITDA and net income for the Time Displayed window (<Ref>[Act … SelectedTime]</Ref>), against plan and the same window last year. Arrows follow the change; green is favourable (lower expenses are favourable). Click a card to chart that KPI.</>],
        ['By company', 'The selected KPI by Company Group, Company or Profit Center level (View by). Report View “Δ vs Plan” shows actual less plan.'],
        ['Revenue & Expense Summary', <>Revenues, cost of sales and expenses with the sign switched (<Ref>-[Act SelectedTime]</Ref>), so they add up to net income in the header. Click a line to drill to the lines beneath it.</>],
        ['12 Mth Trend', <>The selected KPI month by month for the 12 months to the As Of period (<Ref>[Act … R12]</Ref> by <Ref>DATE_FISCALPERIOD_TRENDS</Ref>).</>],
        ['Cross-filter', 'A company bar filters the cards, the Revenue & Expense Summary and the trend. A trend month shows that month in the company chart and the Revenue & Expense Summary (the cards keep the window). Click again, or the chip, to clear.'],
      ],
    },
    SLICERS,
    LEGEND,
  ],
};

export const ACTUALS_DETAIL_HELP: PageHelp = {
  page: 'Income Statement · Actuals Detail',
  sections: [
    SOURCE,
    {
      title: 'Actuals detail',
      intro: 'The accounting documents behind one amount of the Income Statement matrix, as the report’s “Actuals Detail Drill Through” page lists them.',
      items: [
        ['Scope', 'The line you clicked (and every line under it), the clicked column for trend and by-company views, the Report View, and the slicers and legend toggles as they were on the matrix.'],
        ['Amount', <>Only the column you clicked: Curr Mth, YTD, QTD, Prior Mth, TTM… — its entry in the model’s “Displayed Value” field parameter (<Ref>zParameter_IncomeStmt_ActDetailDisplay</Ref>), or a trend view’s drill-thru measure for the clicked period. Plan, budget and variance columns have no documents of their own, so they show the actuals for the same window, and say so.</>],
        ['Rows', 'One per accounting document and GL account, largest amount first; # of items counts its journal lines in the period.'],
        ['Journal entry', 'Click a document number for every line of that entry, balance sheet included.'],
      ],
    },
  ],
};

export const JOURNAL_ENTRY_HELP: PageHelp = {
  page: 'Income Statement · Journal Entry Detail',
  sections: [
    SOURCE,
    {
      title: 'Journal entry',
      intro: 'Every line of one accounting document: its income-statement lines and their offsets (payables, clearing, cash…).',
      items: [
        ['Document', 'Identified by its number, ledger, company and fiscal year (document numbers repeat across companies and years).'],
        ['Amounts', <>In the currency the matrix showed: <Ref>[Amt (Global Currency)]</Ref> (the model’s default, <Ref>zHelper_CurrencySelection</Ref>), or <Ref>[Amt (Company Code Currency)]</Ref> when company code currency is selected. Signed as posted: debits positive, credits negative. A complete entry nets to zero.</>],
        ['Scope', 'No period, statement or slicer filters apply: the whole entry is shown.'],
      ],
    },
  ],
};

export const EXPLORE_HELP: PageHelp = {
  page: 'Explore',
  sections: [
    SOURCE,
    {
      title: 'Values',
      items: [
        ['Financials', 'Revenue, Cost of Sales, Gross Profit, Gross Margin %, Operating Income, Total Expenses, EBITDA and Net Income: the model’s own [Act / Bgt / Pln …] measures (Revenue, COGS, Gross Profit, Margin %, Operating Income, Expenses Before Taxes & Interest, EBITDA, Net Income), so they match the report pages. Costs come back positive. They are fixed statement lines, so they don’t split by account fields.'],
        ['Total Expenses', 'The statement’s Expenses section: [Act / Pln Expenses Before Taxes & Interest]. The model has no budget version, so Budget = [Bgt Gross Profit] − [Bgt Operating Income] (the same identity ties on actuals).'],
        ['Actual PY · variances', 'PY = the same fiscal periods one year earlier. vs Budget / Plan / PY are differences (percentage points for Gross Margin %); the % versions divide by the absolute comparison.'],
        ['Account amounts', <>The query’s own measures: <Ref>-SUM(FACT_SAP_PCA01[ACTUAL])</Ref> (BUDGET, PLAN) over income-statement accounts only (<Ref>DIM_SAP_HIERARCHY_1INCSTMT[AccountL2]</Ref> not blank), like the P&amp;L Analysis. With no account field they equal net income. Account signs: “Revenue +” is −SUM (as on the income statement), “Costs +” is SUM (as posted in SAP). The switch changes these values only.</>],
        ['Actual PY', <>Actual for the same <Ref>DATE_FISCALPERIOD[FiscalYearPeriod]</Ref> values one year earlier.</>],
        ['Variances and %', 'Actual − Budget / Plan / PY; the % versions divide by the absolute comparison. % of revenue divides by the same slice’s Revenues.'],
        ['Volume', <>Sums of <Ref>FACT_SALES_ORDER_SUMMARY</Ref> (short tons, barrels, gallons, sales, thru fee, thruput cost). No account relationship.</>],
        ['More model measures', 'Any other model measure, unchanged. Time-intelligence measures (YTD, SPLY…) follow the model’s As Of logic, not the years chosen here.'],
        [TOGGLES.include013, 'Shared with the other pages. Off: period 013 (year-end adjustments) is left out. On: it is counted and folded into period 012 — P12 rows and columns include it, and P13 has no row or column of its own.'],
        [TOGGLES.closedOnly, <>Shared with the other pages. Actuals only where <Ref>FACT_SAP_PCA01[Closed Flag]</Ref> = "1"; the model’s measures read the same toggle.</>],
      ],
    },
    {
      title: 'Fields and totals',
      items: [
        ['Fields', 'Company (DIM_COMPANY), profit center (DIM_SAP_HIERARCHY_PCDEMO), EAE region (DIM_EAE_HIER_FIN), account (DIM_SAP_HIERARCHY_1INCSTMT), time (DATE_FISCALPERIOD) and fact attributes.'],
        ['Totals', <>One <Ref>SUMMARIZECOLUMNS</Ref> query with <Ref>ROLLUPADDISSUBTOTAL</Ref> per shelf, so every subtotal and total is computed by the model, not added up on screen.</>],
        ['Rows', 'Up to 2,000 detail rows (largest first value); all-zero rows are hidden.'],
        ['Scope', 'The Filters panel’s company and profit-center selection applies unless turned off; with nothing selected, the visible scope (row-level security in the connected build; recorded scope in the public demo). The As Of period only sets Periods → YTD (each year’s periods up to its number); otherwise use Years.'],
      ],
    },
  ],
};

export const UNIT_ECONOMICS_HELP: PageHelp = {
  page: 'Income Statement · Unit Economics',
  sections: [
    {
      title: 'Source',
      items: [
        [
          'P&L',
          <>
            <Ref>FACT_SAP_PCA01[ACTUAL]</Ref> by profit center and fiscal year, sign-corrected (revenue positive, costs positive), defined in the page’s own queries; the shared model is unchanged.
          </>,
        ],
        [
          'Volume',
          <>
            <Ref>FACT_SALES_ORDER_SUMMARY</Ref>: <Ref>Total QTY Gallons</Ref> / <Ref>Total QTY Barrels</Ref> / <Ref>Total QTY Short Ton</Ref> (the Unit of Measure slicer), <Ref>Invoice Count</Ref>,{' '}
            <Ref>Sold To Customer Count</Ref>, <Ref>Ship To Customer Count</Ref>. Related to the P&L through company, profit center (RPRCTR) and fiscal period.
          </>,
        ],
        ['Segment', <>Every query is limited to <Ref>DIM_COMPANY[Business Segment]</Ref> = “{SEGMENT_NAME}”, within the Company and Profit Center filters.</>],
      ],
    },
    {
      title: 'Drill',
      items: [
        [
          'Path',
          'Company › Division › Rollup › Plant: levels 3 and 4 of the Summit Ridge PC Standard Hierarchy, then the profit center. A level is skipped when it doesn’t split the node (one member, or every member a single plant). Every tab follows the drill; the breadcrumb goes back up, and a change to the Filters clears it.',
        ],
        ['Product', 'The model has no product dimension. For Summit Ridge Asphalt & Emulsions the divisions are the product lines (asphalt, polymer, emulsion, Summit Ridge Armor), the nearest product grain that carries volume.'],
        ['Breakdowns', 'Summary: the per-unit P&L by member. Performance: what moved the profit per unit. Cost to Serve: each line per unit. KPIs / Scorecard: the KPI clicked. Opportunity: where the gaps sit. Click a name to drill; plant names in the rankings drill straight to the plant.'],
        [
          'Own performance and mix',
          'With s = share of the node’s volume and p = profit per unit: own performance = s (later year) × change in p; mix = change in s × (p − the node’s p, earlier year). Members arriving or leaving are all mix. The parts add up to the node’s change.',
        ],
        ['Peers', 'Medians, best quartiles and ranks still compare every profit center of the companies selected, so a drilled division or plant is measured against the same group.'],
      ],
    },
    {
      title: 'Profit centers counted',
      items: [
        [
          'Selling volume (default)',
          `A profit center counts in a year when it sold at least ${MATERIAL_SHARE * 100}% of the largest peer profit center’s volume in the chosen unit. Overheads, service centers and holding companies (P&L with no or little volume) are left out of the per-unit figures and reported in the footnotes.`,
        ],
        ['All in scope', 'Every profit center’s P&L over the scope’s volume (overheads included).'],
        ['Peers', 'Rankings, medians and best quartiles compare the profit centers of the companies selected (the Profit Center filter only picks which ones are “in scope” and highlighted).'],
        ['Customers', 'Customer counts are distinct within a profit center and period, so “customers” = the average month’s sold-to count (periods with sales), summed over profit centers. A customer buying from two profit centers counts twice.'],
      ],
    },
    {
      title: 'Profit measure (slicer)',
      intro: (
        <p>
          Every “per unit” profit figure, bridge, ranking and finding uses the measure picked. Each is revenue less the lines listed (the P&L Analysis definitions); the cost figure beside it is
          revenue less the profit.
        </p>
      ),
      items: [
        ...PROFIT_KEYS.map((k) => {
          const p = PROFITS[k];
          return [p.label, `Revenue − ${linesOf(p).map((c) => c.label.toLowerCase()).join(' − ')}. Cost shown as “${p.costLabel}”.`] as [string, string];
        }),
        [
          'Below operating income',
          'Interest, other income and taxes are mostly booked at company level, on few profit centers: the scope total is right, but profit-center rankings on the two net-income measures mostly show where those costs are booked.',
        ],
      ],
    },
    {
      title: 'Cost lines',
      intro: <p>Operating, Marketing and G&A share the same Level 4 groups; each line takes its groups from all three (e.g. People = 1OPERSAL, 1MKTSAL, 1ADMSAL, 1OPEREMP, 1MKTEMP, 1ADMEMP).</p>,
      items: COST_LINES.map((c) => [
        c.label,
        c.key === 'cogs' ? 'The statement’s Cost of Sales section (1COSTS).' : c.rest || c.analysis ? `${c.holds}.` : `${c.holds} (${l4Keys(c).join(', ')}).`,
      ]),
    },
    {
      title: 'KPI definitions',
      items: KPIS.map((k) => [k.label('gal', PROFITS.ebitda).replace(/gallon/g, 'unit').replace(/^Gallons/, 'Volume').replace(/^EBITDA/, 'Profit').replace(/^Cost to serve/, 'Cost'), k.formula] as [string, string]),
    },
    {
      title: 'Views',
      items: [
        ['Summary', 'The latest year’s headline numbers; revenue − cost = profit per unit (the measure picked) with the five best and worst profit centers.'],
        ['Performance', 'Profit by month (latest three years) against volume, with a least-squares fit of monthly profit on volume; the bridge explains profit per unit between two years line by line.'],
        ['Cost to Serve', `Revenue per unit down to profit per unit; revenue and costs by month; each line by month, peak months = the ${PEAK_MONTHS} with the most volume.`],
        ['Scorecard', 'Verdicts against the peer profit centers: Ahead = at or better than the best quartile, In line = better than the median, Behind = worse. No outside or industry benchmark is used.'],
        ['Opportunity', 'For each profit center in scope short of the peers’ best quartile (or median) on people, plants, contract services and office, the gap per unit × its volume, summed. The same whatever the profit measure: the lines below EBITDA aren’t run by the profit centers.'],
        ['Findings', 'Rule-based text generated from the figures on the page.'],
      ],
    },
    WINDOW,
    SLICERS,
  ],
};


/** Pareto pages (one per section). */
export const PARETO_HELP: PageHelp = {
  page: 'Pareto',
  sections: [
    {
      title: 'Using it',
      items: [
        ['Analyze', 'What is ranked: revenue, costs, variances (unfavourable only), balances, working-capital movements, cash flow lines or volume, depending on the section. Hover the list for each one’s measure.'],
        ['Account-based measures', 'Income statement: Revenue, Cost of Sales, Operating Expense, Expenses, Marketing, G&A, D&A, all operating expenses, Other income, Interest and Taxes — the P&L Analysis account nodes. Balance sheet: Total Assets, Liabilities, Equity and each statement line. Ranked by an account field they read the ledger (FACT_SAP_PCA01) or [Act (Balance Sheet)] for that grouping; costs and other negative groupings are ranked by size.'],
        ['Ranked by', 'Company, company group and profit-center levels for every measure; account-based measures also by account field (income statement Account L3 / L4, balance sheet Level 3 / 4 / 5) down to GL account; cash flow statement lines by line. Items with the opposite sign (a loss, a favourable variance, a release, a contra account) are left out of the ranking and noted.'],
        ['Cutoff', 'The share of the total the “vital few” must reach (0–100%, 80% by default): the fewest items, largest first, that together reach it.'],
        ['Time', 'Income, cash flow and volume measures use Time Displayed ending at the As Of period; balances are at the As Of period; movements run from the window’s opening balance to its close.'],
      ],
    },
    {
      title: 'Chart and matrix',
      items: [
        ['Chart', 'Each item’s share of the total, largest first; slate bars are the vital few, grey the rest. The gold line is the running total and the dashed line the cutoff; the marked point is the last of the vital few. Beyond 20 bars the rest are folded into “Other (n)”.'],
        ['Matrix', 'Every item with its rank, amount, share, cumulative amount and cumulative %, in two groups — the benchmarked few and the others — each with a subtotal (click to collapse), and the total.'],
        ['Sections', `Income Statement, Balance Sheet, Cash Flow and Unit Economics (${SEGMENT_NAME}, plant / rollup / division). The model has no customer, vendor or ageing detail, so rankings are by organisation, GL line or cash flow line.`],
      ],
    },
  ],
};
