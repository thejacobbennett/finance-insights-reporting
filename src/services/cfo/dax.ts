/**
 * Queries behind the CFO pages (Summary, Insights, Period Analysis, Balance
 * Sheet and Cash Flow analysis). Everything is a model measure; the pages
 * derive subtotals, ratios and the cash flow from these.
 */
import { filterArgs, nonPeriodArgs, treatas, type Filters } from '@/services/financials/dax';
import { VIEW_BY_COLUMN, type TimeDisplayed, type ViewBy } from '@/services/financials/dashboards';
import { tagged } from '@/services/staticEngine/requests';

const PERIOD = 'DATE_FISCALPERIOD[YearMonthDefaultAll]';
const ACCOUNT = 'zHelper_IncomeStmt_FinancialsStructure[AccountTypeName]';
const PNL_L3 = 'DIM_SAP_HIERARCHY_1INCSTMT[FinStmtLevel3]';
const BS = 'DIM_SAP_HIERARCHY_7BALSHEET';
const timeFilter = (t: TimeDisplayed) => treatas([t], 'zHelper_TimeSelection[Description2]');
const summarize = (args: string[]) => `EVALUATE SUMMARIZECOLUMNS(\n  ${args.join(',\n  ')}\n)`;

/** P&L by account type and Level 3 line for Time Displayed at one label, sign corrected (costs negative). */
export const pnlLinesQuery = (f: Filters, label: string, time: TimeDisplayed) =>
  tagged(summarize([ACCOUNT, PNL_L3, treatas([label], PERIOD), ...nonPeriodArgs(f), timeFilter(time), '"v", [Act (P&L) SelectedTime (sign corrected)]']), {
    kind: 'pnlLines',
    f,
    label,
    time,
  });

/** Headline P&L and budget per unit (company or profit center division) at each label. */
export const unitPnlQuery = (f: Filters, labels: string[], time: TimeDisplayed, viewBy: ViewBy) =>
  summarize([
    VIEW_BY_COLUMN[viewBy],
    PERIOD,
    treatas(labels, PERIOD),
    ...nonPeriodArgs(f),
    timeFilter(time),
    '"rev", [Act Revenue SelectedTime]',
    '"gp", [Act Gross Profit SelectedTime]',
    '"ebitda", [Act EBITDA SelectedTime]',
    '"ni", [Act Net Income SelectedTime]',
    '"bRev", [Bgt Revenue SelectedTime]',
    '"bGp", [Bgt Gross Profit SelectedTime]',
    '"bEbitda", [Bgt EBITDA SelectedTime]',
    '"bNi", [Bgt Net Income SelectedTime]',
  ]);

/** Month, year-to-date and full-year measures per statement line at the As Of period (costs positive). */
const PERIOD_MEASURES = [
  '"act", [Act (P&L)]',
  '"sply", [Act SPLY (P&L)]',
  '"bgt", [Bgt (P&L)]',
  '"ytd", [Act YTD (P&L)]',
  '"pytd", [Act PYTD (P&L)]',
  '"bytd", [Bgt YTD (P&L)]',
  '"bcy", [Bgt CY Total (P&L)]',
  '"proj", [Act & Budget (P&L - Projected Total Yr Total)]',
];

/** {@link PERIOD_MEASURES} per account type (Revenues, GROSS PROFIT, …). */
export const periodAccountsQuery = (f: Filters) => summarize([ACCOUNT, ...filterArgs(f), ...PERIOD_MEASURES]);

/** {@link PERIOD_MEASURES} for the Level 3 lines under Expenses and Other Income (Expense). */
export const periodDetailQuery = (f: Filters) =>
  summarize([ACCOUNT, PNL_L3, treatas(['Expenses', 'Other Income (Expense)'], ACCOUNT), ...filterArgs(f), ...PERIOD_MEASURES]);

/**
 * Balance sheet Level 3 › Level 4 lines at each label. Evaluated per label
 * with GENERATE, because [Act (Balance Sheet)] fails when a hierarchy level
 * is grouped together with the period.
 */
export const bsDetailQuery = (f: Filters, labels: string[]) =>
  `EVALUATE GENERATE(
  ${treatas(labels, PERIOD)},
  CALCULATETABLE(SUMMARIZECOLUMNS(
    ${[`${BS}[FinStmtLevel3]`, `${BS}[FinStmtLevel4]`, ...nonPeriodArgs(f), '"v", [Act (Balance Sheet)]'].join(',\n    ')}
  ))
)`;
