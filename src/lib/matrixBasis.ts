/**
 * How the statement matrices show their numbers: as the model returns them
 * ($ actual), in millions or thousands, as a share (Income Statement: % of
 * revenue, gross margin, net income or EBITDA; Balance Sheet: % of the line's
 * side — Assets, Liabilities, Equity), or (Balance Sheet only) as growth
 * against whatever the view compares with (see {@link GrowthKind}).
 */
import { toNumber } from './format';

export type MatrixBasis = 'd' | 'm' | 'k' | 'share' | 'gm' | 'ni' | 'ebitda' | 'growth';

/** Income Statement share bases and the top-level row (AccountTypeName) each divides by. */
export const SHARE_ROWS: Partial<Record<MatrixBasis, RegExp>> = {
  share: /^revenues?$/i,
  gm: /^gross (profit|margin)$/i,
  ni: /^net income$/i,
  ebitda: /^ebitda$/i,
};

/**
 * What "growth" means for a view:
 * - 'yoy'    — trend columns vs the same period a year earlier, or a view whose comparisons are all prior-year;
 * - 'period' — trend columns vs the column before (no prior-year column on screen);
 * - 'change' — each variance column as a % of the plan, budget or prior month it compares with.
 */
export type GrowthKind = 'yoy' | 'period' | 'change';

export interface BasisMeasure {
  label: string;
  ref: string;
  variance?: boolean;
}

/** Percentage columns (vs. Plan %…) — shown as they are in every basis. */
export const isPercentMeasure = (m: BasisMeasure) => /%\s*$/.test(m.label) || /Variance %/.test(m.ref);

/** A difference column: flagged as one, or labelled "vs …" / "… vs. …". */
export const isVarianceMeasure = (m: BasisMeasure) => !isPercentMeasure(m) && (!!m.variance || /(^|\s)vs\.?\s/i.test(m.label));

/** The column a variance compares with: the nearest amount column before it (Plan for "vs. Plan"). */
export function baseOf(measures: BasisMeasure[], i: number): number | null {
  for (let j = i - 1; j >= 0; j--) if (!isVarianceMeasure(measures[j]) && !isPercentMeasure(measures[j])) return j;
  return null;
}

const PRIOR_YEAR = /\b(PY|LY|PYTD|SPLY|Prior Yr|Prior YTD|Pr YTD|Prior QTD|Prior TTM)\b/i;

/** What growth means for these columns; null when the view has nothing to grow against. */
export function growthKind(measures: BasisMeasure[], trend: boolean, hasPriorYearColumns: boolean): GrowthKind | null {
  if (trend) return hasPriorYearColumns ? 'yoy' : 'period';
  const variances = measures.map((m, i) => (isVarianceMeasure(m) ? i : -1)).filter((i) => i >= 0);
  if (!variances.length) return null;
  const priorYear = variances.every((i) => {
    const b = baseOf(measures, i);
    return PRIOR_YEAR.test(measures[i].label) || (b !== null && PRIOR_YEAR.test(measures[b].label));
  });
  return priorYear ? 'yoy' : 'change';
}

/** An amount behind a cell: a number, or the model's "$1,234" / "($1,234)" / "-$1,234" text. Null for ratio text ("3.66x", "$86.6M"). */
export function amountOf(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && /^\s*[-(]?\s*\$[\d,]+(\.\d+)?\)?\s*$/.test(v)) return toNumber(v);
  return null;
}

/** The same period a year earlier: "2027-02" → "2026-02", "2027" → "2026", "FY2027 Q1" → "FY2026 Q1". */
export function priorYearKey(col: string): string | null {
  const m = col.match(/^(\D*)(\d{4})(.*)$/);
  return m ? `${m[1]}${Number(m[2]) - 1}${m[3]}` : null;
}

/** 12.3 (millions, no $ or suffix); decreases in parentheses like the matrix: (1.4). */
export function millions(n: number): string {
  const s = (Math.abs(n) / 1e6).toFixed(1);
  return n < 0 && Math.abs(n) >= 5e4 ? `(${s})` : s;
}

/** 12,346 (thousands, no $ or suffix); decreases in parentheses: (1,400). */
export function thousands(n: number): string {
  const s = Math.round(Math.abs(n) / 1e3).toLocaleString('en-US');
  return n < 0 && Math.abs(n) >= 500 ? `(${s})` : s;
}

/** 12.3% / -4.5%. */
export const pct1 = (n: number) => `${n < 0 ? '-' : ''}${Math.abs(n * 100).toFixed(1)}%`;

/** Growth: +12.3% / -4.5%. */
export const signedPct = (n: number) => `${n > 0 ? '+' : n < 0 ? '-' : ''}${Math.abs(n * 100).toFixed(1)}%`;

const GROWTH_HINT: Record<GrowthKind, string> = {
  yoy: 'Each period against the same period a year earlier; comparison columns as a % of the prior-year amount',
  period: 'Each period against the period before it (no prior-year period is on screen)',
  change: 'Each comparison column as a % of what it is compared with (plan, budget, prior month…)',
};

export interface BasisOption {
  value: MatrixBasis;
  label: string;
  hint: string;
}

/**
 * The options for a statement: $ actual · $ millions · $ thousands, then
 * Income Statement: % of revenue · % of gross margin · % of net income ·
 * % of EBITDA; Balance Sheet: % of parent · % Increase (when the view has
 * something to compare against).
 */
export function basisOptions(statement: 'pnl' | 'bs', growth: GrowthKind | null): BasisOption[] {
  const amounts: BasisOption[] = [
    { value: 'd', label: '$ actual', hint: 'Amounts as the model reports them' },
    { value: 'm', label: '$ millions', hint: 'Amounts in millions of dollars' },
    { value: 'k', label: '$ thousands', hint: 'Amounts in thousands of dollars' },
  ];
  if (statement === 'pnl')
    return [
      ...amounts,
      { value: 'share', label: '% of revenue', hint: 'Each line as a % of revenue in the same column' },
      { value: 'gm', label: '% of gross margin', hint: 'Each line as a % of gross profit in the same column' },
      { value: 'ni', label: '% of net income', hint: 'Each line as a % of net income in the same column' },
      { value: 'ebitda', label: '% of EBITDA', hint: 'Each line as a % of EBITDA in the same column' },
    ];
  return [
    ...amounts,
    { value: 'share', label: '% of parent', hint: 'Each line as a % of its side total — assets, liabilities or equity — in the same column' },
    ...(growth ? [{ value: 'growth' as const, label: '% Increase', hint: GROWTH_HINT[growth] }] : []),
  ];
}
