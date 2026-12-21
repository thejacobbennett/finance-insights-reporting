/**
 * Financial Scorecard: pure calculations — which periods a window spans, and
 * the cash flow derived from the balance sheet (indirect method).
 *
 * The model's own zHelper_CashFlowStructure / [Cash Flow Amount] is not yet
 * complete (subtotals, D&A and cash lines are blank, and it ignores Time
 * Displayed), so the cash flow is derived here with the same line mapping.
 */
import type { TimeDisplayed } from '@/services/financials/dashboards';

/** A row of the As Of Fiscal Period list: its slicer label and FiscalYearPeriod key (e.g. 2027002). */
export interface PeriodRow {
  label: string;
  key: number;
}

type YP = { year: number; period: number };

const split = (key: number): YP => ({ year: Math.floor(key / 1000), period: Math.min(key % 1000, 12) });

/** Period `n` months before (year, period); fiscal years have 12 periods (013 folds into 012). */
function back({ year, period }: YP, n: number): YP {
  const idx = year * 12 + (period - 1) - n;
  return { year: Math.floor(idx / 12), period: (idx % 12) + 1 };
}

/** Slicer label for a period: its own label ("2027001"), or "Prior Period"/"Current Period" when that is its name. */
export function labelFor(rows: PeriodRow[], { year, period }: YP): string | undefined {
  const key = year * 1000 + period;
  return rows.find((r) => r.key === key || (period === 12 && r.key === key + 1))?.label;
}

/** Closing and opening balance dates of a window ending at `close`. */
function openingOf(close: YP, time: TimeDisplayed): YP {
  if (time === 'Current Month') return back(close, 1);
  if (time === 'QTD') return back(close, ((close.period - 1) % 3) + 1);
  if (time === 'YTD') return { year: close.year - 1, period: 12 };
  return back(close, 12); // Rolling 12 Months
}

export interface Windows {
  /** Labels of the four balance dates: current close/open and the same window a year earlier. */
  cur: { close: string; open?: string };
  py: { close?: string; open?: string };
  /** Every label to query (defined ones only). */
  labels: string[];
}

/** Balance dates for the scorecard's window (Time Displayed ending at the As Of period) and its prior-year twin. */
export function windowsFor(rows: PeriodRow[], asOf: string, time: TimeDisplayed): Windows | undefined {
  const row = rows.find((r) => r.label === asOf);
  if (!row) return undefined;
  const close = split(row.key);
  const pyClose = { year: close.year - 1, period: close.period };
  const cur = { close: asOf, open: labelFor(rows, openingOf(close, time)) };
  const py = { close: labelFor(rows, pyClose), open: labelFor(rows, openingOf(pyClose, time)) };
  const labels = [...new Set([cur.close, cur.open, py.close, py.open].filter((l): l is string => !!l))];
  return { cur, py, labels };
}

/** Labels of the `n` month-ends up to and including the As Of period, oldest first (missing months skipped). */
export function trailingLabels(rows: PeriodRow[], asOf: string, n: number): string[] {
  const row = rows.find((r) => r.label === asOf);
  if (!row) return [];
  const close = split(row.key);
  return Array.from({ length: n }, (_, i) => labelFor(rows, back(close, n - 1 - i))).filter((l): l is string => !!l);
}

/**
 * The last `n` fiscal quarters ending at or before the As Of period, oldest
 * first: each quarter's closing label (its last month, or the As Of period for
 * the quarter in progress) and the prior quarter-end as its opening.
 */
export function quarterWindows(rows: PeriodRow[], asOf: string, n: number): { name: string; close: string; open: string }[] {
  const row = rows.find((r) => r.label === asOf);
  if (!row) return [];
  const close = split(row.key);
  const out: { name: string; close: string; open: string }[] = [];
  let end: YP = close;
  for (let i = 0; i < n; i++) {
    const q = Math.floor((end.period - 1) / 3) + 1;
    const start = back(end, ((end.period - 1) % 3) + 1);
    const c = labelFor(rows, end);
    const o = labelFor(rows, start);
    if (c && o) out.unshift({ name: `FY${String(end.year).slice(2)} Q${q}`, close: c, open: o });
    end = start;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Derived cash flow
// ---------------------------------------------------------------------------

/** Balance sheet at one date: Level 3 lines keyed "Level2|Level3", plus cash. */
export interface BsSnapshot {
  lines: Record<string, number>;
  cash: number;
}

export type CfSection = 'operating' | 'investing' | 'financing';

/** One line of the derived cash flow statement. */
export interface CfLine {
  section: CfSection;
  label: string;
  value: number;
}

export interface CashFlow {
  opening: number;
  closing: number;
  operating: number;
  investing: number;
  financing: number;
  /** Purchase of PP&E: −(ΔPP&E net + D&A). Negative = spend. */
  capex: number;
  /** Operating cash flow + capex. */
  freeCashFlow: number;
  /** Statement lines in order: operating, investing, financing. */
  lines: CfLine[];
}

const ASSETS = 'Assets';
const CURRENT_ASSETS = 'Current Assets';
const PPE = 'Property, Plant & Equipment';
const CURRENT_LIABILITIES = 'Current Liabilities';
/** Equity lines that net income closes into; their change beyond net income is dividends / other movements. */
const EARNINGS = new Set(['Retained Earnings', 'Current Earnings']);

/**
 * Indirect cash flow between two balance dates, mapped like the model's
 * zHelper_CashFlowStructure:
 *
 * - Operating = net income + D&A − Δ current assets (excl. cash) + Δ current liabilities
 * - Investing = −(Δ PP&E + D&A) − Δ every other asset line (investments, other assets)
 * - Financing = Δ every other liability, equity and minority line − net income
 *
 * Every balance-sheet line lands in exactly one bucket, so opening cash +
 * the three flows = closing cash whenever the balance sheet balances.
 */
export function cashFlow(open: BsSnapshot, close: BsSnapshot, netIncome: number, da: number): CashFlow {
  const keys = [...new Set([...Object.keys(open.lines), ...Object.keys(close.lines)])].sort();
  const d = (k: string) => (close.lines[k] ?? 0) - (open.lines[k] ?? 0);
  const dCash = close.cash - open.cash;
  const operating: CfLine[] = [
    { section: 'operating', label: 'Net income', value: netIncome },
    { section: 'operating', label: 'Depreciation & amortization', value: da },
  ];
  const investing: CfLine[] = [];
  const financing: CfLine[] = [];
  let earnings = -netIncome;
  let capex = 0;
  for (const k of keys) {
    const [l2, l3] = k.split('|');
    const delta = d(k);
    if (l2 === ASSETS) {
      if (l3 === CURRENT_ASSETS) operating.push({ section: 'operating', label: 'Change in current assets (excl. cash)', value: -(delta - dCash) });
      else if (l3 === PPE) capex = -(delta + da);
      else investing.push({ section: 'investing', label: `Change in ${l3.toLowerCase()}`, value: -delta });
    } else if (l3 === CURRENT_LIABILITIES) operating.push({ section: 'operating', label: 'Change in current liabilities', value: delta });
    else if (EARNINGS.has(l3)) earnings += delta;
    else if (!l3 && !l2) {
      // Balances with no statement line in the model: listed only when they moved.
      if (Math.abs(delta) >= 0.005) financing.push({ section: 'financing', label: 'Change in unclassified balances', value: delta });
    } else financing.push({ section: 'financing', label: `Change in ${(l3 || l2).toLowerCase()}`, value: delta });
  }
  investing.unshift({ section: 'investing', label: 'Capital expenditure', value: capex });
  financing.push({ section: 'financing', label: 'Dividends & other equity movements', value: earnings });
  const sum = (ls: CfLine[]) => ls.reduce((t, l) => t + l.value, 0);
  const op = sum(operating);
  return {
    opening: open.cash,
    closing: close.cash,
    operating: op,
    investing: sum(investing),
    financing: sum(financing),
    capex,
    freeCashFlow: op + capex,
    lines: [...operating, ...investing, ...financing],
  };
}

/** Ratio, or null when the denominator is (near) zero. */
export const ratio = (n: number | null | undefined, d: number | null | undefined) =>
  n === null || n === undefined || d === null || d === undefined || Math.abs(d) < 0.5 ? null : n / d;
