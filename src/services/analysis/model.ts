/**
 * P&L Analysis / Expense Analysis: a multi-year view of the income statement
 * on the ECC Financials Model, for any company or profit center.
 *
 * Every line maps to one node of the Summit Ridge PC Standard income-statement
 * hierarchy (DIM_SAP_HIERARCHY_1INCSTMT), e.g. "1REVENUES", "1OPERATING".
 */
import { hasYear } from '@/profile';

/** Lines read straight from the model, one query measure each. */
export type BaseKey = 'rev' | 'cogs' | 'opex' | 'mkt' | 'ga' | 'da' | 'other' | 'int' | 'tax';
/** Allocation credits inside Operating / Marketing / G&A (for the "without allocations" view). */
export type AllocKey = 'opexAlloc' | 'mktAlloc' | 'gaAlloc';
/** Subtotals computed from the base lines. */
export type SubtotalKey = 'gm' | 'ebitda' | 'tc' | 'nibt' | 'niat';
export type LineKey = BaseKey | SubtotalKey;

/** Where a base line sits in the account hierarchy, for its measure and its drill-down. */
export type AccountNode =
  | { column: `AccountL${2 | 3 | 4 | 5}Key`; key: string }
  /** Every Level 3 node under Expenses not claimed by another line. */
  | { column: 'AccountL3Key'; rest: true };

export interface LineDef {
  key: LineKey;
  label: string;
  /** Subtotals render bold with rules, and cannot be drilled. */
  subtotal?: boolean;
  /** A top-level section of the model's income statement (Revenues, Cost of Sales, Provision for Income Taxes): bold like the matrix. Other lines sit under Expenses / Other Income there and render regular weight. */
  section?: boolean;
  node?: AccountNode;
  /** Trend-chart series color. */
  color: string;
}

export const EXPENSE_L3 = { opex: '1OPERATING', mkt: '1MARKETING', ga: '1GENADMIN' } as const;
const NAMED_L3 = [...Object.values(EXPENSE_L3), '1DEPRAMORT', '1INTEREST', '1PROVTAXES'];
export const OTHER_EXCLUDES = NAMED_L3;

export const LINES: LineDef[] = [
  { key: 'rev', label: 'Revenues', section: true, node: { column: 'AccountL2Key', key: '1REVENUES' }, color: '#5C6066' },
  { key: 'cogs', label: 'Cost of sales', section: true, node: { column: 'AccountL2Key', key: '1COSTS' }, color: '#B4763C' },
  { key: 'gm', label: 'Gross margin', subtotal: true, color: '#2E6F9E' },
  { key: 'opex', label: 'Operating expenses', node: { column: 'AccountL3Key', key: EXPENSE_L3.opex }, color: '#C0563E' },
  { key: 'mkt', label: 'Marketing expenses', node: { column: 'AccountL3Key', key: EXPENSE_L3.mkt }, color: '#A2548F' },
  { key: 'ga', label: 'General & administrative', node: { column: 'AccountL3Key', key: EXPENSE_L3.ga }, color: '#7A6BB5' },
  { key: 'ebitda', label: 'EBITDA', subtotal: true, color: '#C9A227' },
  { key: 'da', label: 'Depreciation & amortization', node: { column: 'AccountL3Key', key: '1DEPRAMORT' }, color: '#8A8E93' },
  { key: 'tc', label: 'Terminal contribution', subtotal: true, color: '#2E8B72' },
  { key: 'other', label: 'Other income (expense)', node: { column: 'AccountL3Key', rest: true }, color: '#4FA3A0' },
  { key: 'int', label: 'Interest & financing', node: { column: 'AccountL3Key', key: '1INTEREST' }, color: '#9A6A4F' },
  { key: 'nibt', label: 'Net income before taxes', subtotal: true, color: '#3E7CB1' },
  { key: 'tax', label: 'Provision for income taxes', section: true, node: { column: 'AccountL3Key', key: '1PROVTAXES' }, color: '#8C6F92' },
  { key: 'niat', label: 'Net income after taxes', subtotal: true, color: '#1F7A4D' },
];

export const LINE = Object.fromEntries(LINES.map((l) => [l.key, l])) as Record<LineKey, LineDef>;

export const BASE_KEYS: BaseKey[] = ['rev', 'cogs', 'opex', 'mkt', 'ga', 'da', 'other', 'int', 'tax'];
export const ALLOC_NODES: Record<AllocKey, string> = { opexAlloc: '1OPERALLOC', mktAlloc: '1MKTALLOC', gaAlloc: '1ADMALLOC' };

/** The three categories the Expense Analysis calls "expenses" (cost of sales and D&A excluded). */
export const EXPENSE_CATS = [
  { key: 'opex', label: 'Operating', color: '#53565A' },
  { key: 'mkt', label: 'Marketing', color: '#C9A227' },
  { key: 'ga', label: 'G&A', color: '#8A8E93' },
] as const;
export type ExpenseCat = (typeof EXPENSE_CATS)[number]['key'];

/** Net-income bridge steps, in P&L order. */
export const BRIDGE_STEPS: BaseKey[] = ['rev', 'cogs', 'opex', 'mkt', 'ga', 'da', 'other', 'int', 'tax'];

/** Series the trend chart opens with ("profit build"). */
export const PROFIT_BUILD: LineKey[] = ['rev', 'gm', 'ebitda', 'tc', 'niat'];

// ---------------------------------------------------------------------------
// Units (the "by profit center" breakdowns)
// ---------------------------------------------------------------------------

export type UnitLevel = 'segment' | 'group' | 'company' | 'division' | 'rollup' | 'pc';

export interface UnitLevelDef {
  key: UnitLevel;
  label: string;
  column: string;
}

/**
 * Levels a breakdown can show, top down. Division and rollup are levels 3 and
 * 4 of the Summit Ridge PC Standard Hierarchy (level 2 is the company itself).
 */
export const UNIT_LEVELS: UnitLevelDef[] = [
  { key: 'segment', label: 'Segment', column: 'DIM_COMPANY[Business Segment]' },
  { key: 'group', label: 'Company group', column: 'DIM_COMPANY[CompanyGroup]' },
  { key: 'company', label: 'Company', column: 'DIM_COMPANY[CompanyNameWithCode]' },
  { key: 'division', label: 'Division', column: 'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL3]' },
  { key: 'rollup', label: 'Rollup', column: 'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL4]' },
  { key: 'pc', label: 'Profit center', column: 'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenter]' },
];

export const UNIT_LEVEL = Object.fromEntries(UNIT_LEVELS.map((l) => [l.key, l])) as Record<UnitLevel, UnitLevelDef>;

/** One step of a breakdown drill: the unit clicked and the level it belongs to. */
export interface DrillStep {
  level: UnitLevel;
  value: string;
}

// ---------------------------------------------------------------------------
// Fiscal-year window
// ---------------------------------------------------------------------------

/** Full fiscal years, or the same YTD periods of each year (comparable with the current year). */
export type YearBasis = 'fy' | 'ytd';

export const YEAR_COUNT = 5;

export interface YearWindow {
  basis: YearBasis;
  years: number[];
  /** Last period included in each year (12 = full year, which includes period 013). */
  throughPeriod: number;
  /** Column labels, e.g. "FY2026" or "FY26 YTD P02". */
  labels: string[];
  short: string[];
}

/**
 * The five years the analysis compares, from the As Of Fiscal Period (a
 * FiscalYearPeriod key such as "2027002"). Full-year mode ends at the last
 * complete year; YTD mode ends at the as-of year and cuts every year at the
 * as-of period. Years before the model's first fiscal year are left out.
 */
export function yearWindow(asOfKey: string, basis: YearBasis): YearWindow {
  const year = Number(asOfKey.slice(0, 4));
  const period = Number(asOfKey.slice(4));
  const complete = period >= 12;
  const last = basis === 'ytd' || complete ? year : year - 1;
  const years = Array.from({ length: YEAR_COUNT }, (_, i) => last - YEAR_COUNT + 1 + i).filter(hasYear);
  const through = basis === 'ytd' && !complete ? period : 12;
  const suffix = through < 12 ? ` YTD P${String(through).padStart(2, '0')}` : '';
  return {
    basis,
    years,
    throughPeriod: through,
    labels: years.map((y) => `FY${y}${suffix}`),
    short: years.map((y) => `FY${String(y).slice(2)}${suffix ? ' YTD' : ''}`),
  };
}
