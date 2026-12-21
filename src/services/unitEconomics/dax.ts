/**
 * DAX behind the Unit Economics page. Like the analysis pages, every query DEFINEs its own measures
 * (sign-corrected actuals from FACT_SAP_PCA01) rather than change the shared model, and every query is
 * limited to the SEG segment.
 *
 * Both queries group by profit center, so the app can divide each profit center's P&L by its own
 * volume and leave out profit centers that sold nothing (overheads, holding companies).
 */
import { nodeFilter, windowFilter, type Scope } from '../analysis/dax';
import { LINE, type YearWindow } from '../analysis/model';
import { scopeArgs, str, treatas } from '../financials/dax';

import { COST_LINES, l4Keys, SEGMENT, UNITS } from './model';

const F = 'FACT_SAP_PCA01';
const H = 'DIM_SAP_HIERARCHY_1INCSTMT';
const D = 'DATE_FISCALPERIOD';
const S = 'FACT_SALES_ORDER_SUMMARY';
export const PC_COL = 'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenter]';
export const COMPANY_COL = 'DIM_COMPANY[CompanyNameWithCode]';
/** Levels 3 and 4 of the Summit Ridge PC Standard Hierarchy (one per profit center), for the page's drill. */
export const DIVISION_COL = 'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL3]';
export const ROLLUP_COL = 'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL4]';

const EXPENSE_L3 = ['1OPERATING', '1MARKETING', '1GENADMIN'];

const DEFINE = [
  'DEFINE',
  `  MEASURE ${F}[_act] = -SUM(${F}[ACTUAL])`,
  `  MEASURE ${F}[_exp] = CALCULATE([_act], ${treatas(EXPENSE_L3, `${H}[AccountL3Key]`)})`,
  `  MEASURE ${F}[_rev] = CALCULATE([_act], ${H}[AccountL2Key] = "1REVENUES")`,
  `  MEASURE ${F}[_cogs] = CALCULATE([_act], ${H}[AccountL2Key] = "1COSTS")`,
  ...COST_LINES.filter((c) => c.suffixes).map((c) => `  MEASURE ${F}[_${c.key}] = CALCULATE([_exp], ${treatas(l4Keys(c), `${H}[AccountL4Key]`)})`),
  `  MEASURE ${F}[_${COST_LINES.find((c) => c.rest)!.key}] = [_exp] - ${COST_LINES.filter((c) => c.suffixes).map((c) => `[_${c.key}]`).join(' - ')}`,
  // Below EBITDA: the P&L Analysis lines (same account nodes).
  ...COST_LINES.filter((c) => c.analysis).map((c) => `  MEASURE ${F}[_${c.key}] = CALCULATE([_act], ${nodeFilter(LINE[c.analysis!].node!)})`),
].join('\n');

const LINE_COLUMNS = ['"rev", [_rev]', ...COST_LINES.map((c) => `"${c.key}", [_${c.key}]`)];
const VOLUME_COLUMNS = Object.values(UNITS).map((u) => `"${u.key}", SUM(${S}[${u.column}])`);

const segment = treatas([SEGMENT], 'DIM_COMPANY[Business Segment]');

function query(groupBy: string[], filters: string[], columns: string[]): string {
  return [DEFINE, 'EVALUATE', 'SUMMARIZECOLUMNS(', '  ' + [...groupBy, ...filters, ...columns].join(',\n  '), ')'].join('\n');
}

/**
 * Each profit center's P&L lines, volume, invoices and customer counts per fiscal year. Customer counts
 * are distinct within a profit center and period, so they are summed over periods here and averaged in
 * the app (`mo` = periods with sales). Division and rollup ride along (each profit center has one), so
 * the page drills Company → Division → Rollup → Plant without another query.
 */
export const annualQuery = (scope: Scope, w: YearWindow) =>
  query(
    [PC_COL, COMPANY_COL, DIVISION_COL, ROLLUP_COL, `${D}[FiscalYear]`],
    [windowFilter(w), segment, ...scopeArgs(scope)],
    [
      ...LINE_COLUMNS,
      `"ga", CALCULATE([_act], ${H}[AccountL3Key] = "1GENADMIN")`,
      ...VOLUME_COLUMNS,
      `"inv", SUM(${S}[Invoice Count])`,
      `"sold", SUM(${S}[Sold To Customer Count])`,
      `"ship", SUM(${S}[Ship To Customer Count])`,
      `"sales", SUM(${S}[Total Sales No Freight Amt])`,
      `"mo", DISTINCTCOUNT(${S}[sales_Fiscal_Year_Period])`,
    ]
  );

/**
 * P&L lines and volume per fiscal period (001–012; period 013 holds year-end entries and no sales) for
 * `years`, cut at `through` for YTD windows. With `pcs`, one row per profit center and period for just
 * those profit centers; without, the scope's total per period.
 */
export function monthlyQuery(scope: Scope, years: number[], through: number, pcs: string[] | null): string {
  const periods = `FILTER(ALL(${D}[FiscalYear], ${D}[FiscalYearPeriod]), ${D}[FiscalYear] IN {${years.join(', ')}} && VALUE(RIGHT(${D}[FiscalYearPeriod], 3)) <= ${Math.min(through, 12)})`;
  return query(
    [...(pcs ? [PC_COL] : []), `${D}[FiscalYearPeriod]`],
    [periods, segment, ...scopeArgs(scope), ...(pcs ? [`TREATAS({${pcs.map(str).join(', ')}}, ${PC_COL})`] : [])],
    [...LINE_COLUMNS, ...VOLUME_COLUMNS, `"inv", SUM(${S}[Invoice Count])`]
  );
}
