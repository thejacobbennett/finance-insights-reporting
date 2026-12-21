/**
 * Fiscal calendar of the ECC Financials Model (DATE_FISCALPERIOD):
 * FY2027 runs July 2026 (P01) to June 2027 (P12). Period 013 holds year-end
 * adjustments; planning folds it into P12, as the reports do with the
 * "Display Period 013 Impact in Period 012" toggle on, so a planned full year
 * ties to the full-year actuals of the P&L Analysis.
 */

export const PERIODS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
export const MONTH_NAMES = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
export const QUARTERS: number[][] = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
  [10, 11, 12],
];

export const quarterOf = (p: number) => Math.ceil(p / 3);
export const pp = (p: number) => `P${String(p).padStart(2, '0')}`;

/** "P01 Jul". */
export const periodLabel = (p: number) => `${pp(p)} ${MONTH_NAMES[p - 1]}`;

/** FiscalYearPeriod key: 2027 / 3 → 2027003. */
export const fypKey = (fy: number, p: number) => fy * 1000 + p;

/** "FY2027 P03" for a FiscalYearPeriod key. */
export const keyText = (key: number) => `FY${Math.floor(key / 1000)} ${pp(Math.min(key % 1000, 12))}`;

/** Inclusive period range. */
export const range = (from: number, to: number) => PERIODS.filter((p) => p >= from && p <= to);

/** Calendar month of a fiscal period, e.g. FY2027 P01 → "Jul 2026". */
export function calendarText(fy: number, p: number): string {
  const year = p <= 6 ? fy - 1 : fy;
  return `${MONTH_NAMES[p - 1]} ${year}`;
}

/**
 * Periods of `fy` that are closed actuals, given the model's last closed
 * period key (the "Prior Period" of the As Of slicer, e.g. 2027003).
 */
export function closedThrough(fy: number, lastClosed: number): number {
  const y = Math.floor(lastClosed / 1000);
  if (y > fy) return 12;
  if (y < fy) return 0;
  return Math.min(lastClosed % 1000, 12);
}

/** Short description of a set of periods: "P01–P12", "Q2", "P04, P07". */
export function periodsText(periods: number[]): string {
  const ps = [...periods].sort((a, b) => a - b);
  if (!ps.length) return '—';
  if (ps.length === 12) return 'Full year';
  const q = QUARTERS.findIndex((qs) => qs.length === ps.length && qs.every((x, i) => x === ps[i]));
  if (q >= 0) return `Q${q + 1}`;
  const contiguous = ps.every((x, i) => i === 0 || x === ps[i - 1] + 1);
  if (contiguous && ps.length > 1) return `${pp(ps[0])}–${pp(ps[ps.length - 1])}`;
  return ps.map(pp).join(', ');
}
