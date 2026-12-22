/**
 * DAX behind the P&L Analysis and Expense Analysis pages.
 *
 * The model has no measures for some of these lines (Terminal contribution,
 * "without allocations", …). Rather than change the shared model, every
 * query DEFINEs the query-scoped measures it needs: actuals are summed
 * straight from FACT_SAP_PCA01 and sign-corrected (SAP stores revenue as a
 * credit), so revenue is positive, costs negative and net income signed.
 */
import { scopeArgs, str, treatas, type Filters } from '../financials/dax';

import {
  ALLOC_NODES,
  BASE_KEYS,
  EXPENSE_L3,
  LINE,
  OTHER_EXCLUDES,
  UNIT_LEVEL,
  type AccountNode,
  type BaseKey,
  type DrillStep,
  type UnitLevel,
  type YearWindow,
} from './model';

const F = 'FACT_SAP_PCA01';
const H = 'DIM_SAP_HIERARCHY_1INCSTMT';
const D = 'DATE_FISCALPERIOD';

/** A node as filter tables, usable both in CALCULATE and as SUMMARIZECOLUMNS filter arguments. */
const nodeFilters = (n: AccountNode): string[] =>
  'rest' in n
    ? [
        treatas(['1EXPENSES'], `${H}[AccountL2Key]`),
        `FILTER(ALL(${H}[AccountL3Key]), NOT ${H}[AccountL3Key] IN {${OTHER_EXCLUDES.map(str).join(', ')}})`,
      ]
    : [treatas([n.key], `${H}[${n.column}]`)];
export const nodeFilter = (n: AccountNode) => nodeFilters(n).join(', ');

/** Query measures: [_act] plus one per base line and allocation node. */
const DEFINE = [
  'DEFINE',
  `  MEASURE ${F}[_act] = -SUM(${F}[ACTUAL])`,
  ...BASE_KEYS.map((k) => `  MEASURE ${F}[_${k}] = CALCULATE([_act], ${nodeFilter(LINE[k].node!)})`),
  ...Object.entries(ALLOC_NODES).map(([k, node]) => `  MEASURE ${F}[_${k}] = CALCULATE([_act], ${H}[AccountL4Key] = ${str(node)})`),
].join('\n');

const LINE_COLUMNS = [...BASE_KEYS, ...Object.keys(ALLOC_NODES)].map((k) => `"${k}", [_${k}]`);

/** The window's years, cut at its period for YTD (period 013 only belongs to a full year). */
export function windowFilter(w: YearWindow): string {
  if (w.throughPeriod >= 12) return `TREATAS({${w.years.join(', ')}}, ${D}[FiscalYear])`;
  return `FILTER(ALL(${D}[FiscalYear], ${D}[FiscalYearPeriod]), ${D}[FiscalYear] IN {${w.years.join(', ')}} && VALUE(RIGHT(${D}[FiscalYearPeriod], 3)) <= ${w.throughPeriod})`;
}

export type Scope = Pick<Filters, 'companies' | 'companyScope' | 'profitCenters' | 'profitCenterScope' | 'excludeIntercompany'>;

const drillArgs = (drill: DrillStep[] = []) => drill.map((d) => treatas([d.value], UNIT_LEVEL[d.level].column));

function query(groupBy: string[], filters: string[], columns: string[], orderBy?: string): string {
  return [
    DEFINE,
    'EVALUATE',
    'SUMMARIZECOLUMNS(',
    '  ' + [...groupBy, ...filters, ...columns].join(',\n  '),
    ')',
    ...(orderBy ? [`ORDER BY ${orderBy}`] : []),
  ].join('\n');
}

/** "As Of Fiscal Period" slicer value → its FiscalYearPeriod key, e.g. "Prior Period" → "2027002". */
export const asOfQuery = (period: string) =>
  `EVALUATE ROW("key", CALCULATE(MAX(${D}[FiscalYearPeriod]), ${treatas([period], `${D}[YearMonthDefaultAll]`)}))`;

/** Every base line per fiscal year for the scope: one row per year. */
export const linesQuery = (scope: Scope, w: YearWindow, drill?: DrillStep[]) =>
  query([`${D}[FiscalYear]`], [windowFilter(w), ...scopeArgs(scope), ...drillArgs(drill)], LINE_COLUMNS, `${D}[FiscalYear]`);

/**
 * Base lines per unit per year, e.g. every profit center's P&L. Units with no
 * activity in the window are dropped by SUMMARIZECOLUMNS.
 */
export const unitLinesQuery = (scope: Scope, w: YearWindow, level: UnitLevel, drill: DrillStep[]) =>
  query(
    [UNIT_LEVEL[level].column, `${D}[FiscalYear]`],
    [windowFilter(w), ...scopeArgs(scope), ...drillArgs(drill)],
    LINE_COLUMNS
  );

/** The level a unit rolls up to (profit center → division, rollup → division, division → company → group → segment). */
export const PARENT_LEVEL: Partial<Record<UnitLevel, UnitLevel>> = {
  pc: 'division',
  rollup: 'division',
  division: 'company',
  company: 'group',
  group: 'segment',
};

/** Each unit at `level` with its parent unit, for the "Parent" column. */
export const unitParentsQuery = (scope: Scope, w: YearWindow, level: UnitLevel, drill: DrillStep[]) => {
  const parent = PARENT_LEVEL[level];
  return parent
    ? query([UNIT_LEVEL[level].column, UNIT_LEVEL[parent].column], [windowFilter(w), ...scopeArgs(scope), ...drillArgs(drill)], ['"x", [_act]'])
    : null;
};

/** Account levels an income-statement row can drill through, top down. */
const ACCOUNT_LEVELS = [2, 3, 4, 5] as const;
const keyCol = (level: number) => `${H}[AccountL${level}Key]`;
const nameCol = (level: number) => `${H}[AccountL${level}]`;

/**
 * Children of an account node, per year: the next hierarchy level beneath
 * `parent` (Level 3 under a Level 2 line, …). GL accounts are the rows whose
 * key is the account number itself.
 */
export function accountChildrenQuery(scope: Scope, w: YearWindow, parent: AccountNode): string {
  const level = ACCOUNT_LEVELS.find((l) => l > nodeLevel(parent)) ?? 5;
  return query(
    [keyCol(level), nameCol(level), `${D}[FiscalYear]`],
    [windowFilter(w), ...scopeArgs(scope), ...nodeFilters(parent)],
    ['"v", [_act]', `"sort", IGNORE(MIN(${H}[RACCTSort]))`]
  );
}

/** Level of the hierarchy column a node filters. */
export const nodeLevel = (n: AccountNode) => Number(n.column.match(/L(\d)Key/)![1]);

/** Child account node for a key returned by {@link accountChildrenQuery}. */
export function childNode(parent: AccountNode, key: string): AccountNode {
  const level = ACCOUNT_LEVELS.find((l) => l > nodeLevel(parent)) ?? 5;
  return { column: `AccountL${level}Key`, key };
}

/** GL accounts are keyed by their (zero-padded) account number; nodes by names like "1OPERSAL". */
export const isGlKey = (key: string) => /^\d+$/.test(key);

/** Expense sub-categories (Salaries, Repairs & Maintenance, …) of Operating, Marketing and G&A per year. */
export const expenseDriversQuery = (scope: Scope, w: YearWindow, drill?: DrillStep[]) =>
  query(
    [keyCol(3), keyCol(4), nameCol(4), `${D}[FiscalYear]`],
    [windowFilter(w), ...scopeArgs(scope), ...drillArgs(drill), treatas(Object.values(EXPENSE_L3), keyCol(3))],
    ['"v", [_act]']
  );

/** GL accounts of one expense sub-category (Level 4 node) per year. */
export const driverAccountsQuery = (scope: Scope, w: YearWindow, l4Key: string, drill?: DrillStep[]) =>
  query(
    [`${H}[RACCT]`, nameCol(5), `${D}[FiscalYear]`],
    [windowFilter(w), ...scopeArgs(scope), ...drillArgs(drill), treatas([l4Key], keyCol(4))],
    ['"v", [_act]']
  );

export type { BaseKey };
