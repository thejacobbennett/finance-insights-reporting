/**
 * The Income Statement matrix measures the static engine knows (static build only; see pnl.ts), as expressions over
 * one version (actual, plan, budget) and one time window each. Read from the Finance Demo model's
 * zHelper_IncomeStmt_FinancialsStructure measures:
 * - "… (P&L)": the row's signed amount (revenue and other income negated, costs as booked), with the calculated
 *   rows (GROSS PROFIT, Margin %, OPERATING INCOME, …) at the top level.
 * - "… Variance (P&L)": the first minus the second; "… Variance % (P&L)": that over the second's absolute value,
 *   as text ("+3.4%", with 🔺 / 🔻 when unfavourable).
 * - "… Display": the same value (the model only adds a format string).
 * - Projected totals: the As Of year's actual months to the As Of period, then the plan's or budget's.
 *
 * Kept free of engine imports: the query builders use it to decide whether to tag a matrix query.
 */

export type Version = 'A' | 'P' | 'B';
/** MTD … CY as the summary's windows; PM: the month before the As Of month (crossing a year end). */
export type PnlWindow = 'MTD' | 'QTD' | 'YTD' | 'R12' | 'CY' | 'PM';

export type PnlExpr =
  | { k: 'val'; ver: Version; w: PnlWindow; back: number }
  /** Actuals to the As Of month plus `rest` (plan or budget) for the year's remaining months. */
  | { k: 'proj'; rest: 'P' | 'B' }
  | { k: 'diff'; a: PnlExpr; b: PnlExpr }
  | { k: 'pct'; a: PnlExpr; b: PnlExpr };

const val = (ver: Version, w: PnlWindow, back = 0): PnlExpr => ({ k: 'val', ver, w, back });
const diff = (a: PnlExpr, b: PnlExpr): PnlExpr => ({ k: 'diff', a, b });
const pct = (a: PnlExpr, b: PnlExpr): PnlExpr => ({ k: 'pct', a, b });

const ACT = val('A', 'MTD');
const ACT_YTD = val('A', 'YTD');
const ACT_QTD = val('A', 'QTD');
const ACT_PM = val('A', 'PM');
const ACT_SPLY = val('A', 'MTD', 1);
const ACT_PYTD = val('A', 'YTD', 1);
const ACT_PQTD = val('A', 'QTD', 1);
const TTM = val('A', 'R12');
const PRIOR_TTM = val('A', 'R12', 1);
const PLN = val('P', 'MTD');
const PLN_YTD = val('P', 'YTD');
const PLN_QTD = val('P', 'QTD');
const PLN_CY = val('P', 'CY');
const PLN_TTM = val('P', 'R12');
const BGT = val('B', 'MTD');
const BGT_YTD = val('B', 'YTD');
const BGT_QTD = val('B', 'QTD');
const BGT_CY = val('B', 'CY');
const PROJ_P: PnlExpr = { k: 'proj', rest: 'P' };
const PROJ_B: PnlExpr = { k: 'proj', rest: 'B' };

/** Measure name (without " Display") → its expression. */
export const PNL_MEASURES: Record<string, PnlExpr> = {
  'Act (P&L)': ACT,
  'Act YTD (P&L)': ACT_YTD,
  'Act QTD (P&L)': ACT_QTD,
  'Act Prior Mth (P&L)': ACT_PM,
  'Act SPLY (P&L)': ACT_SPLY,
  'Act PYTD (P&L)': ACT_PYTD,
  'Act Prior QTD (P&L)': ACT_PQTD,
  'Curr Mth R12 Trend (P&L)': TTM,
  'Prior TTM (P&L)': PRIOR_TTM,
  'Pln (P&L)': PLN,
  'Pln YTD (P&L)': PLN_YTD,
  'Pln QTD (P&L)': PLN_QTD,
  'Pln CY Total (P&L)': PLN_CY,
  'Pln TTM - R12 Trend (P&L)': PLN_TTM,
  'Bgt (P&L)': BGT,
  'Bgt YTD (P&L)': BGT_YTD,
  'Bgt QTD (P&L)': BGT_QTD,
  'Bgt CY Total (P&L)': BGT_CY,
  'Act & Plan (P&L - Projected Total Yr Total)': PROJ_P,
  'Act & Plan (P&L) - Projected Total Yr Total': PROJ_P,
  'Act & Budget (P&L - Projected Total Yr Total)': PROJ_B,
  'Act & Budget (P&L) - Projected Total Yr Total': PROJ_B,
  'Curr Mth vs. Pln Variance (P&L)': diff(ACT, PLN),
  'Curr Mth vs. Bgt Variance (P&L)': diff(ACT, BGT),
  'Curr Mth vs. Prior Mth Variance (P&L)': diff(ACT, ACT_PM),
  'Curr Mth vs. SPLY Variance (P&L)': diff(ACT, ACT_SPLY),
  'YTD vs. Pln Variance (P&L)': diff(ACT_YTD, PLN_YTD),
  'YTD vs. Pln (P&L) Variance': diff(ACT_YTD, PLN_YTD),
  'YTD vs. Bgt Variance (P&L)': diff(ACT_YTD, BGT_YTD),
  'YTD vs. Bgt (P&L) Variance': diff(ACT_YTD, BGT_YTD),
  'YTD vs. Prior YTD Variance (P&L)': diff(ACT_YTD, ACT_PYTD),
  'QTD vs. Pln Variance (P&L)': diff(ACT_QTD, PLN_QTD),
  'QTD vs. Pln (P&L) Variance': diff(ACT_QTD, PLN_QTD),
  'QTD vs. Bgt Variance (P&L)': diff(ACT_QTD, BGT_QTD),
  'QTD vs. Bgt (P&L) Variance': diff(ACT_QTD, BGT_QTD),
  'QTD vs. Prior QTD Variance (P&L)': diff(ACT_QTD, ACT_PQTD),
  'TTM vs. Prior TTM Variance (P&L)': diff(TTM, PRIOR_TTM),
  'TTM vs. Pln TTM Variance (P&L)': diff(TTM, PLN_TTM),
  'Projected Total vs. Pln Variance': diff(PROJ_P, PLN_CY),
  'Projected Total vs. Bgt Variance': diff(PROJ_B, BGT_CY),
  'Curr Mth vs. Pln Variance % (P&L)': pct(ACT, PLN),
  'Curr Mth vs. Bgt Variance % (P&L)': pct(ACT, BGT),
  'YTD vs. Pln Variance % (P&L)': pct(ACT_YTD, PLN_YTD),
  'YTD vs. Bgt Variance % (P&L)': pct(ACT_YTD, BGT_YTD),
  'YTD vs. Prior YTD Variance % (P&L)': pct(ACT_YTD, ACT_PYTD),
  'QTD vs. Pln Variance % (P&L)': pct(ACT_QTD, PLN_QTD),
  'QTD vs. Bgt Variance % (P&L)': pct(ACT_QTD, BGT_QTD),
  'QTD vs. Prior QTD Variance % (P&L)': pct(ACT_QTD, ACT_PQTD),
};

/** A matrix column's measure: its expression, and whether the page blanks it on the Margin % row. */
export interface PnlMeasure {
  expr: PnlExpr;
  noMargin: boolean;
}

const NO_MARGIN = /^IF\(SELECTEDVALUE\(zHelper_IncomeStmt_FinancialsStructure\[AccountTypeName\]\) = "Margin %", BLANK\(\), (.+)\)$/s;

/** The measure a matrix column reference names (`[Act (P&L)]`, `Table[Act YTD (P&L) Display]`, …), if known. */
export function pnlMeasure(ref: string): PnlMeasure | undefined {
  const wrapped = NO_MARGIN.exec(ref.trim());
  const inner = (wrapped ? wrapped[1] : ref).trim();
  const m = /^(?:'?[\w ]+'?)?\[([^\]]+)\]$/.exec(inner);
  if (!m) return undefined;
  const name = m[1].replace(/ Display$/, '');
  const expr = PNL_MEASURES[name];
  return expr ? { expr, noMargin: !!wrapped } : undefined;
}

/** Column fields the engine can group a P&L matrix by (the "By Company / Profit Center / Business Segment" views). */
export const PNL_DIMS: Record<string, 'company' | 'segment' | 'profitCenter'> = {
  'dim_company[companynamewithcode]': 'company',
  'dim_company[businesssegment]': 'segment',
  'dim_company[business segment]': 'segment',
  'dim_profitcenterhier[profitcenterfull]': 'profitCenter',
  'dim_sap_hierarchy_pcbrand[profitcenter]': 'profitCenter',
};
export const pnlDim = (ref: string) => PNL_DIMS[ref.replace(/'/g, '').toLowerCase()];
