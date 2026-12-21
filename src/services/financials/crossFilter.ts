/**
 * Dashboard cross-filtering, Power BI style: a selection in one visual
 * filters other visuals on the page, never the visual it came from.
 *
 *   bar (Company / Profit Center) → trend, waterfall, KPIs, matrix
 *   waterfall step (P&L account)  → bar, trend (their account), matrix
 *   matrix row (any level)        → bar, trend (their account/row)
 *
 * The 12 Month Trend is display-only (hover tooltips, no selection).
 */
import { ACCOUNT_COLUMN, DEFAULT_ACCOUNT, VIEW_BY_COLUMN, type ViewBy } from './dashboards';
import { treatas, type Filters } from './dax';
import { STATEMENTS, type StatementKey } from './model';

export interface CrossFilter {
  /** Bar chart: a Company (CompanyNameWithCode) or Profit Center (L3), per View By. */
  category?: string;
  /** Waterfall: an AccountTypeName such as "Expenses" (P&L only). */
  account?: string;
  /** Matrix row header: its hierarchy path, e.g. ["Expenses", "Operating Expenses"]. */
  row?: string[];
}

export type CrossVisual = 'bar' | 'trend' | 'waterfall' | 'kpi' | 'matrix';

const PNL_L3 = 'DIM_SAP_HIERARCHY_1INCSTMT[FinStmtLevel3]';

/**
 * Waterfall bars that are part of an account rather than a whole one: they
 * cross-filter to the account *and* its Level 3 slice, so "Expenses excl. D&A"
 * shows expenses without the Depreciation & Amortization line, and "D&A" only that line.
 */
export const ACCOUNT_SLICES: Record<string, { account: string; l3: string; exclude?: boolean }> = {
  'Expenses excl. D&A': { account: 'Expenses', l3: 'Depreciation & Amortization', exclude: true },
  'Depreciation & Amortization': { account: 'Expenses', l3: 'Depreciation & Amortization' },
};

const sliceFilter = (s: { l3: string; exclude?: boolean }) =>
  s.exclude ? `FILTER(ALL(${PNL_L3}), ${PNL_L3} <> "${s.l3.replace(/"/g, '""')}")` : treatas([s.l3], PNL_L3);

export function filtersFor(
  visual: CrossVisual,
  base: Filters,
  cf: CrossFilter,
  viewBy: ViewBy,
  statement: StatementKey
): Filters {
  const extra = [...(base.extra ?? [])];
  if (cf.category && visual !== 'bar') extra.push(treatas([cf.category], VIEW_BY_COLUMN[viewBy]));
  const slice = cf.account ? ACCOUNT_SLICES[cf.account] : undefined;
  if (cf.account && visual === 'matrix') extra.push(treatas([slice?.account ?? cf.account], ACCOUNT_COLUMN));
  // The bar and trend already filter to the account (accountFor); a slice narrows them to its lines.
  if (slice && !cf.row && (visual === 'matrix' || visual === 'bar' || visual === 'trend')) extra.push(sliceFilter(slice));
  if (cf.row && (visual === 'bar' || visual === 'trend')) {
    const levels = STATEMENTS[statement].levels;
    cf.row.forEach((v, i) => extra.push(treatas([v], levels[i].column)));
  }
  return { ...base, extra };
}

/**
 * Account the P&L bar and trend are filtered to: none when a matrix row is
 * selected (its path filter already scopes them), else the waterfall pick,
 * else Net Income.
 */
export function accountFor(cf: CrossFilter): string | null {
  if (cf.row) return null;
  return cf.account ? (ACCOUNT_SLICES[cf.account]?.account ?? cf.account) : DEFAULT_ACCOUNT;
}

/** How values of the selected row should be formatted in the charts. */
export type ValueKind = 'currency' | 'percent' | 'ratio' | 'days';

const BS_KIND: Record<string, ValueKind> = {
  'Current Ratio': 'ratio',
  'Quick Ratio': 'ratio',
  'Debt-to-Equity': 'ratio',
  DSO: 'days',
  DIO: 'days',
  DPO: 'days',
  'Cash Conversion Cycle': 'days',
  'Debt-to-Capital': 'percent',
  'Equity Ratio': 'percent',
  'Cash-to-Debt': 'percent',
};

export function valueKindFor(statement: StatementKey, cf: CrossFilter): ValueKind {
  const top = cf.row?.[0] ?? cf.account;
  if (statement === 'pnl') return top === 'Margin %' ? 'percent' : 'currency';
  return (cf.row && BS_KIND[cf.row[cf.row.length - 1]]) || 'currency';
}

/** Human-readable chips for the active selections. */
export function describe(cf: CrossFilter): { key: keyof CrossFilter; label: string }[] {
  const out: { key: keyof CrossFilter; label: string }[] = [];
  if (cf.category) out.push({ key: 'category', label: cf.category });
  if (cf.account) out.push({ key: 'account', label: cf.account });
  if (cf.row) out.push({ key: 'row', label: `Row: ${cf.row.join(' › ')}` });
  return out;
}
