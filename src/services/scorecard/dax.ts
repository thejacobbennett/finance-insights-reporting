/**
 * Queries behind the Financial Scorecard. Each groups by the As Of period
 * label, so one query returns the current window and its prior-year twin.
 * Every figure is a model measure except the derived cash flow (see calc.ts).
 */
import { nonPeriodArgs, treatas, type Filters } from '@/services/financials/dax';
import type { TimeDisplayed } from '@/services/financials/dashboards';
import { tagged } from '@/services/staticEngine/requests';

const PERIOD = 'DATE_FISCALPERIOD[YearMonthDefaultAll]';
const PNL_L3 = 'DIM_SAP_HIERARCHY_1INCSTMT[FinStmtLevel3]';
const BS = 'DIM_SAP_HIERARCHY_7BALSHEET';

const periods = (labels: string[]) => [PERIOD, treatas(labels, PERIOD)];
const summarize = (args: string[]) => `EVALUATE SUMMARIZECOLUMNS(\n  ${args.join(',\n  ')}\n)`;

/**
 * The static engine's measure key (bs.ts LABEL_MEASURES) for each `"name", expression` argument: a plain measure
 * reference names itself; the P&L Level 3 expenses have their own keys.
 */
export function labelMeasureKeys(args: string[]): [string, string][] {
  return args.map((a) => {
    const m = /^"([^"]+)", (.+)$/s.exec(a);
    if (!m) throw new Error(`not a measure argument: ${a}`);
    const [, as, expr] = m;
    if (expr === l3Expense('Depreciation & Amortization') || /Depreciation & Amortization/.test(expr)) return [as, 'D&A L3 Expense'];
    if (expr === l3Expense('Interest & Other Financing Costs')) return [as, 'Interest L3 Expense'];
    return [as, expr.replace(/^\[|\]$/g, '')];
  });
}
const measureArgs = (args: string[]) => args.filter((a) => a.startsWith('"'));

/** P&L lines of one P&L Level 3 node for the selected time, as a positive expense. */
const l3Expense = (node: string) => `ABS(CALCULATE([Act (P&L) SelectedTime (sign corrected)], ${treatas([node], PNL_L3)}))`;

/** Actual and budget P&L for Time Displayed ending at each label. */
export const scorecardPnlQuery = (f: Filters, labels: string[], time: TimeDisplayed) => {
  const args = [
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
  ];
  return tagged(summarize(args), { kind: 'labelMeasures', f, labels, time, measures: labelMeasureKeys(measureArgs(args)) });
};

/**
 * Balance sheet Level 3 lines at each label. [Act (Balance Sheet)] fails when
 * a hierarchy level is grouped together with the period (or with
 * FinStmtLevel2), so each label is evaluated on its own via GENERATE and the
 * sides come from {@link bsSidesQuery}.
 */
export const scorecardBsLinesQuery = (f: Filters, labels: string[]) =>
  tagged(`EVALUATE GENERATE(
  ${treatas(labels, PERIOD)},
  CALCULATETABLE(SUMMARIZECOLUMNS(
    ${[`${BS}[FinStmtLevel3]`, ...nonPeriodArgs(f), '"v", [Act (Balance Sheet)]'].join(',\n    ')}
  ))
)`, { kind: 'bsLines', f, labels, detail: false });

/** Which side (Assets, Liabilities, Stockholders' Equity, Minority Interests) each Level 3 line sits on. */
export const bsSidesQuery = () => tagged(`EVALUATE SUMMARIZECOLUMNS(${BS}[FinStmtLevel2], ${BS}[FinStmtLevel3])`, { kind: 'bsSides' });

/** Cash and the working-capital / solvency ratios at each label. */
export const scorecardBsKpiQuery = (f: Filters, labels: string[]) => {
  const args = [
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
  ];
  return tagged(summarize(args), { kind: 'labelMeasures', f, labels, time: null, measures: labelMeasureKeys(measureArgs(args)) });
};

/** Rolling-12-month revenue and net income at each label (annualised figures for ROE). */
export const r12Query = (f: Filters, labels: string[]) => {
  const args = [...periods(labels), ...nonPeriodArgs(f), '"rev12", [Act Revenue R12]', '"ni12", [Act Net Income R12]'];
  return tagged(summarize(args), { kind: 'labelMeasures', f, labels, time: null, measures: labelMeasureKeys(measureArgs(args)) });
};
