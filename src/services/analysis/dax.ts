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
import type { AcctFilter, LedgerMeasure, LedgerSpec } from '../staticEngine/ledgerSpec';
import { tagged } from '../staticEngine/requests';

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

/** An account node as the static engine's account filter (see staticEngine/ledgerSpec.ts). */
export const nodeAcct = (n: AccountNode): AcctFilter => ('rest' in n ? { rest: OTHER_EXCLUDES } : { col: n.column, keys: [n.key] });
/** The query measures as the static engine's: one per base line and allocation node. */
const LINE_MEASURES: LedgerMeasure[] = [
  ...BASE_KEYS.map((k): LedgerMeasure => ({ as: k, src: 'ledger', acct: [nodeAcct(LINE[k].node!)] })),
  ...Object.entries(ALLOC_NODES).map(([k, node]): LedgerMeasure => ({ as: k, src: 'ledger', acct: [{ col: 'AccountL4Key', keys: [node] }] })),
];
/** A year window as the static engine's periods (a whole year takes period 013 too). */
export const windowPeriods = (w: YearWindow): LedgerSpec['periods'] => ({ years: w.years, through: w.throughPeriod >= 12 ? 13 : w.throughPeriod });
/** Tags `dax` with the static engine's ledger request for the same query. */
const asLedger = (dax: string, spec: LedgerSpec) => tagged(dax, { kind: 'ledger', spec });
const drillWhere = (drill: DrillStep[] = []): [string, string][] => drill.map((d) => [UNIT_LEVEL[d.level].column, d.value]);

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
  tagged(`EVALUATE ROW("key", CALCULATE(MAX(${D}[FiscalYearPeriod]), ${treatas([period], `${D}[YearMonthDefaultAll]`)}))`, { kind: 'asOfKey', period });

/** Every base line per fiscal year for the scope: one row per year. */
export const linesQuery = (scope: Scope, w: YearWindow, drill?: DrillStep[]) =>
  asLedger(query([`${D}[FiscalYear]`], [windowFilter(w), ...scopeArgs(scope), ...drillArgs(drill)], LINE_COLUMNS, `${D}[FiscalYear]`), {
    groupBy: [`${D}[FiscalYear]`],
    scope,
    periods: windowPeriods(w),
    where: drillWhere(drill),
    measures: LINE_MEASURES,
    orderBy: ['FiscalYear'],
  });

/**
 * Base lines per unit per year, e.g. every profit center's P&L. Units with no
 * activity in the window are dropped by SUMMARIZECOLUMNS.
 */
export const unitLinesQuery = (scope: Scope, w: YearWindow, level: UnitLevel, drill: DrillStep[]) =>
  asLedger(
    query([UNIT_LEVEL[level].column, `${D}[FiscalYear]`], [windowFilter(w), ...scopeArgs(scope), ...drillArgs(drill)], LINE_COLUMNS),
    { groupBy: [UNIT_LEVEL[level].column, `${D}[FiscalYear]`], scope, periods: windowPeriods(w), where: drillWhere(drill), measures: LINE_MEASURES }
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
  if (!parent) return null;
  const groupBy = [UNIT_LEVEL[level].column, UNIT_LEVEL[parent].column];
  return asLedger(query(groupBy, [windowFilter(w), ...scopeArgs(scope), ...drillArgs(drill)], ['"x", [_act]']), {
    groupBy,
    scope,
    periods: windowPeriods(w),
    where: drillWhere(drill),
    measures: [{ as: 'x', src: 'ledger' }],
  });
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
  const groupBy = [keyCol(level), nameCol(level), `${D}[FiscalYear]`];
  return asLedger(query(groupBy, [windowFilter(w), ...scopeArgs(scope), ...nodeFilters(parent)], ['"v", [_act]', `"sort", IGNORE(MIN(${H}[RACCTSort]))`]), {
    groupBy,
    scope,
    periods: windowPeriods(w),
    acct: [nodeAcct(parent)],
    measures: [
      { as: 'v', src: 'ledger' },
      { as: 'sort', src: 'glSort' },
    ],
  });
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
  asLedger(
    query(
      [keyCol(3), keyCol(4), nameCol(4), `${D}[FiscalYear]`],
      [windowFilter(w), ...scopeArgs(scope), ...drillArgs(drill), treatas(Object.values(EXPENSE_L3), keyCol(3))],
      ['"v", [_act]']
    ),
    {
      groupBy: [keyCol(3), keyCol(4), nameCol(4), `${D}[FiscalYear]`],
      scope,
      periods: windowPeriods(w),
      where: drillWhere(drill),
      acct: [{ col: 'AccountL3Key', keys: Object.values(EXPENSE_L3) }],
      measures: [{ as: 'v', src: 'ledger' }],
    }
  );

/** GL accounts of one expense sub-category (Level 4 node) per year. */
export const driverAccountsQuery = (scope: Scope, w: YearWindow, l4Key: string, drill?: DrillStep[]) =>
  asLedger(
    query([`${H}[RACCT]`, nameCol(5), `${D}[FiscalYear]`], [windowFilter(w), ...scopeArgs(scope), ...drillArgs(drill), treatas([l4Key], keyCol(4))], ['"v", [_act]']),
    {
      groupBy: [`${H}[RACCT]`, nameCol(5), `${D}[FiscalYear]`],
      scope,
      periods: windowPeriods(w),
      where: drillWhere(drill),
      acct: [{ col: 'AccountL4Key', keys: [l4Key] }],
      measures: [{ as: 'v', src: 'ledger' }],
    }
  );

export type { BaseKey };
