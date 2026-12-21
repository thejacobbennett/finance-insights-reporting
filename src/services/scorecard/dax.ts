/**
 * Queries behind the Financial Scorecard. Each groups by the As Of period
 * label, so one query returns the current window and its prior-year twin.
 * Every figure is a model measure except the derived cash flow (see calc.ts).
 */
import { nonPeriodArgs, treatas, type Filters } from '@/services/financials/dax';
import type { TimeDisplayed } from '@/services/financials/dashboards';

const PERIOD = 'DATE_FISCALPERIOD[YearMonthDefaultAll]';
const PNL_L3 = 'DIM_SAP_HIERARCHY_1INCSTMT[FinStmtLevel3]';
const BS = 'DIM_SAP_HIERARCHY_7BALSHEET';

const periods = (labels: string[]) => [PERIOD, treatas(labels, PERIOD)];
const summarize = (args: string[]) => `EVALUATE SUMMARIZECOLUMNS(\n  ${args.join(',\n  ')}\n)`;

/** P&L lines of one P&L Level 3 node for the selected time, as a positive expense. */
const l3Expense = (node: string) => `ABS(CALCULATE([Act (P&L) SelectedTime (sign corrected)], ${treatas([node], PNL_L3)}))`;

/** Actual and budget P&L for Time Displayed ending at each label. */
export const scorecardPnlQuery = (f: Filters, labels: string[], time: TimeDisplayed) =>
  summarize([
    ...periods(labels),
    ...nonPeriodArgs(f),
    treatas([time], 'zHelper_TimeSelection[Description2]'),
    '"rev", [Act Revenue SelectedTime]',
    '"gp", [Act Gross Profit SelectedTime]',
    '"ebitda", [Act EBITDA SelectedTime]',
    '"oi", [Act Operating Income SelectedTime]',
    '"ni", [Act Net Income SelectedTime]',
    '"bRev", [Bgt Revenue SelectedTime]',
    '"bGp", [Bgt Gross Profit SelectedTime]',
    '"bEbitda", [Bgt EBITDA SelectedTime]',
    '"bNi", [Bgt Net Income SelectedTime]',
    '"pRev", [Pln Revenue SelectedTime]',
    '"pGp", [Pln Gross Profit SelectedTime]',
    '"pEbitda", [Pln EBITDA SelectedTime]',
    '"pNi", [Pln Net Income SelectedTime]',
    '"opex", [Act Operating Expense SelectedTime]',
    `"da", ${l3Expense('Depreciation & Amortization')}`,
    `"interest", ${l3Expense('Interest & Other Financing Costs')}`,
  ]);

/**
 * Balance sheet Level 3 lines at each label. [Act (Balance Sheet)] fails when
 * a hierarchy level is grouped together with the period (or with
 * FinStmtLevel2), so each label is evaluated on its own via GENERATE and the
 * sides come from {@link bsSidesQuery}.
 */
export const scorecardBsLinesQuery = (f: Filters, labels: string[]) =>
  `EVALUATE GENERATE(
  ${treatas(labels, PERIOD)},
  CALCULATETABLE(SUMMARIZECOLUMNS(
    ${[`${BS}[FinStmtLevel3]`, ...nonPeriodArgs(f), '"v", [Act (Balance Sheet)]'].join(',\n    ')}
  ))
)`;

/** Which side (Assets, Liabilities, Stockholders' Equity, Minority Interests) each Level 3 line sits on. */
export const bsSidesQuery = () => `EVALUATE SUMMARIZECOLUMNS(${BS}[FinStmtLevel2], ${BS}[FinStmtLevel3])`;

/** Cash and the working-capital / solvency ratios at each label. */
export const scorecardBsKpiQuery = (f: Filters, labels: string[]) =>
  summarize([
    ...periods(labels),
    ...nonPeriodArgs(f),
    '"cash", [Cash]',
    '"ccc", [Cash Conversion Cycle]',
    '"dso", [Days Sales Outstanding]',
    '"dpo", [Days Payables Outstanding]',
    '"currentRatio", [Current Ratio]',
    '"equityRatio", [Equity Ratio]',
    '"quickRatio", [Quick Ratio]',
    '"debtToEquity", [Debt-to-Equity]',
    '"totalAssets", [Total Assets]',
    '"totalDebt", [Total Debt]',
    '"equity", [Equity]',
    '"currentAssets", [Current Assets]',
    '"currentLiabilities", [Current Liabilities]',
    '"ar", [Accounts Receivable]',
    '"inventory", [Inventory]',
    '"ap", [Accounts Payable]',
    '"netDebt", [Net Debt]',
    '"workingCapital", [Working Capital]',
  ]);

/** Rolling-12-month revenue and net income at each label (annualised figures for ROE). */
export const r12Query = (f: Filters, labels: string[]) =>
  summarize([...periods(labels), ...nonPeriodArgs(f), '"rev12", [Act Revenue R12]', '"ni12", [Act Net Income R12]']);
