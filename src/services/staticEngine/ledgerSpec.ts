/**
 * The ledger and sales-summary queries the static engine answers generically (static build only; see ledger.ts):
 * the P&L Analysis, Expense Analysis and Unit Economics queries and the Pareto "ledger" and "volume" measures.
 * Each is a SUMMARIZECOLUMNS over canonical columns with query-scoped measures that sum FACT_SAP_PCA01[ACTUAL]
 * (sign-corrected, filtered to an account node) or FACT_SALES_ORDER_SUMMARY columns.
 *
 * Kept free of engine imports: the query builders that build these specs ship in every build.
 */
import type { Filters } from '@/services/financials/dax';

/** The slicers a ledger query carries (no As Of period, no legend toggles: the queries pick their own periods). */
export type LedgerScope = Pick<Filters, 'companies' | 'companyScope' | 'profitCenters' | 'profitCenterScope' | 'excludeIntercompany'>;

/**
 * An income-statement account filter: canonical hierarchy keys (ECC node keys such as "1OPERATING", mapped to the
 * model's level text by the profile) on one level, FinStmtLevel2 values, or every Level 3 node under Expenses but
 * the listed ones (P&L Analysis's "Other income (expense)").
 */
export type AcctFilter =
  | { col: 'AccountL2Key' | 'AccountL3Key' | 'AccountL4Key' | 'AccountL5Key' | 'FinStmtLevel2'; keys: string[] }
  | { rest: string[] };

export type LedgerMeasure =
  /** -SUM(FACT_SAP_PCA01[ACTUAL]) (or + with `sign` 1) filtered to every account filter listed. */
  | { as: string; src: 'ledger'; acct?: AcctFilter[]; sign?: 1 | -1 }
  /** SUM of a FACT_SALES_ORDER_SUMMARY column (canonical name), or DISTINCTCOUNT of its fiscal period. */
  | { as: string; src: 'sales'; col: string }
  | { as: string; src: 'salesPeriods' }
  /** `base` minus each of `minus` (other measures' names), DAX blank arithmetic. */
  | { as: string; src: 'minus'; base: string; minus: string[] }
  /** IGNORE(MIN(income statement GL account)): returned, but not counted when dropping blank rows. */
  | { as: string; src: 'glSort' };

export interface LedgerSpec {
  /** Canonical columns grouped by (organisation, income statement hierarchy, fiscal year / period). */
  groupBy: string[];
  scope: LedgerScope;
  /**
   * Periods: fiscal `years` up to period `through` (13: the whole year with period 013), or the
   * FiscalYearPeriod keys after `open` up to and including `close`.
   */
  periods: { years: number[]; through: number } | { open: number; close: number };
  /** Business segment (canonical literal, e.g. "SEG") every measure is limited to. */
  segment?: string;
  /** Organisation columns (canonical) pinned to one value each: a drill path. */
  where?: [string, string][];
  /** Profit centers (ProfitCenter names) every measure is limited to. */
  pcs?: string[];
  /** Account filters on every ledger measure (filter arguments on the hierarchy). */
  acct?: AcctFilter[];
  measures: LedgerMeasure[];
  /** Result order (canonical bare column names). */
  orderBy?: string[];
}

/** A flow measure term: `sign` × [<ver> <metric> SelectedTime]. */
export interface FlowTerm {
  ver: 'A' | 'P' | 'B';
  metric: string;
  sign: 1 | -1;
}

/**
 * "[Act EBITDA SelectedTime]" or "[Bgt EBITDA SelectedTime] - [Act EBITDA SelectedTime]" → its terms; undefined
 * for anything else (left to the recorded fixtures).
 */
export function flowTerms(expr: string): FlowTerm[] | undefined {
  const parts = expr.split(/\s+-\s+/);
  const VER: Record<string, FlowTerm['ver']> = { Act: 'A', Pln: 'P', Bgt: 'B' };
  const out: FlowTerm[] = [];
  for (const [i, p] of parts.entries()) {
    const m = /^\[(Act|Pln|Bgt) (.+) SelectedTime\]$/.exec(p.trim());
    if (!m) return undefined;
    out.push({ ver: VER[m[1]], metric: m[2], sign: i === 0 ? 1 : -1 });
  }
  return out.length && out.length <= 2 ? out : undefined;
}
