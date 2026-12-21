/**
 * Model queries behind the Cash Flow Matrix: cash at each balance date, and the income-statement figures the derived
 * cash flow starts from (actual net income and D&A) for a Time Displayed ending at each label.
 * Balance-sheet lines come from services/scorecard/dax.ts (`scorecardBsLinesQuery`, `bsSidesQuery`).
 */
import type { TimeDisplayed } from '@/services/financials/dashboards';
import { nonPeriodArgs, treatas, type Filters } from '@/services/financials/dax';

const PERIOD = 'DATE_FISCALPERIOD[YearMonthDefaultAll]';
const PNL_L3 = 'DIM_SAP_HIERARCHY_1INCSTMT[FinStmtLevel3]';
const DA = treatas(['Depreciation & Amortization'], PNL_L3);
const summarize = (args: string[]) => `EVALUATE SUMMARIZECOLUMNS(\n  ${args.join(',\n  ')}\n)`;

export const cashAtQuery = (f: Filters, labels: string[]) => summarize([PERIOD, treatas(labels, PERIOD), ...nonPeriodArgs(f), '"cash", [Cash]']);

export const cfPnlQuery = (f: Filters, labels: string[], time: TimeDisplayed) =>
  summarize([
    PERIOD,
    treatas(labels, PERIOD),
    ...nonPeriodArgs(f),
    treatas([time], 'zHelper_TimeSelection[Description2]'),
    '"ni", [Act Net Income SelectedTime]',
    `"da", ABS(CALCULATE([Act (P&L) SelectedTime (sign corrected)], ${DA}))`,
  ]);
