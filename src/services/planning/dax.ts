/**
 * History the planning engine reads from the semantic model (read-only).
 *
 * Income statement: monthly actual, budget and plan per account, summed
 * straight from FACT_SAP_PCA01 and sign-corrected exactly like the P&L
 * Analysis (services/analysis/dax.ts): revenue positive, costs negative.
 * Balance sheet: the model's own [Act (Balance Sheet)] month-end balances by
 * Level 3 line, one period at a time (the measure fails when a hierarchy
 * level is grouped together with the period).
 */
import { scopeArgs, str, treatas } from '@/services/financials/dax';
import type { Scope } from '@/services/analysis/dax';

const F = 'FACT_SAP_PCA01';
const H = 'DIM_SAP_HIERARCHY_1INCSTMT';
const D = 'DATE_FISCALPERIOD';
const BS = 'DIM_SAP_HIERARCHY_7BALSHEET';

/** Income-statement Level 2 nodes the plan covers (Revenues, Cost of Sales, Expenses). */
export const PNL_L2 = ['1REVENUES', '1COSTS', '1EXPENSES'];

/**
 * Monthly actual / budget / plan for one fiscal year, by account. At line
 * granularity only Level 2/3 keys are grouped (enough to place every amount
 * on its line); at account granularity Level 4 is grouped too. `unitColumn`
 * adds an organisational column (company group, profit center, …) for a
 * plan broken out by unit.
 */
export function pnlHistoryQuery(
  scope: Scope,
  fy: number,
  granularity: 'line' | 'account',
  unitColumn?: string,
  /** One slice of the year (statement sections and/or periods), to keep each response small. */
  part?: { l2?: string[]; periods?: string[] }
): string {
  const keys = [
    ...(unitColumn ? [unitColumn] : []),
    `${H}[AccountL2Key]`,
    `${H}[AccountL3Key]`,
    ...(granularity === 'account' ? [`${H}[AccountL3]`, `${H}[AccountL4Key]`, `${H}[AccountL4]`] : []),
  ];
  return [
    'DEFINE',
    // Actuals from closed books only: FACT_SAP_PCA01[Closed Flag] is "1" once a company has closed that period
    // (companies close on their own calendars), as the reports' "Only Show Closed Periods in Actuals" does.
    `  MEASURE ${F}[_a] = -CALCULATE(SUM(${F}[ACTUAL]), KEEPFILTERS(${F}[Closed Flag] = "1"))`,
    `  MEASURE ${F}[_b] = -SUM(${F}[BUDGET])`,
    `  MEASURE ${F}[_p] = -SUM(${F}[PLAN])`,
    'EVALUATE',
    'SUMMARIZECOLUMNS(',
    '  ' +
      [
        ...keys,
        `${D}[FISCALPERIOD]`,
        `TREATAS({${fy}}, ${D}[FiscalYear])`,
        treatas(part?.l2 ?? PNL_L2, `${H}[AccountL2Key]`),
        ...(part?.periods ? [treatas(part.periods, `${D}[FISCALPERIOD]`)] : []),
        ...scopeArgs(scope),
        `"a", [_a]`,
        `"b", [_b]`,
        `"p", [_p]`,
        `"s", IGNORE(MIN(${H}[RACCTSort]))`,
      ].join(',\n  '),
    ')',
  ].join('\n');
}

/**
 * Month-end balance-sheet balances by Level 3 line for the periods of one
 * fiscal year (001–013; 013 is the year-end after adjustments).
 */
export function bsHistoryQuery(scope: Scope, fy: number): string {
  const keys = Array.from({ length: 13 }, (_, i) => str(`${fy}${String(i + 1).padStart(3, '0')}`));
  return `EVALUATE GENERATE(
  FILTER(VALUES(${D}[FiscalYearPeriod]), ${D}[FiscalYearPeriod] IN {${keys.join(', ')}}),
  CALCULATETABLE(SUMMARIZECOLUMNS(
    ${[`${BS}[FinStmtLevel3]`, ...scopeArgs(scope), '"v", [Act (Balance Sheet)]'].join(',\n    ')}
  ))
)`;
}

/**
 * The Power BI query API silently truncates a response past 100,000 rows or
 * 15 MB. A break-out by unit multiplies the rows, so its history is fetched in
 * slices: each statement section (Revenues, Cost of Sales, Expenses) per quarter.
 */
export function pnlHistoryParts(scope: Scope, fy: number, granularity: 'line' | 'account', unitColumn: string): string[] {
  const quarters = [['001', '002', '003'], ['004', '005', '006'], ['007', '008', '009'], ['010', '011', '012', '013']];
  return PNL_L2.flatMap((l2) => quarters.map((periods) => pnlHistoryQuery(scope, fy, granularity, unitColumn, { l2: [l2], periods })));
}

/** The model's last closed period: the FiscalYearPeriod behind the "Prior Period" As Of label. */
export const lastClosedQuery = () =>
  `EVALUATE ROW("key", CALCULATE(MAX(${D}[FiscalYearPeriod]), ${treatas(['Prior Period'], `${D}[YearMonthDefaultAll]`)}))`;

/** Fiscal years the model has periods for (plannable years are the current one and later). */
export const fiscalYearsQuery = () =>
  `EVALUATE SUMMARIZECOLUMNS(${D}[FiscalYear], "cur", MAX(${D}[IsCurrMthOrPrior])) ORDER BY ${D}[FiscalYear]`;
