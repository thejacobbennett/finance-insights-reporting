/**
 * CFO Insights drivers: what each company, profit center or GL account
 * contributed to the change between a window (Current Month, QTD, YTD,
 * Rolling 12 Months ending at the As Of period) and what it is compared
 * with — the same window a year earlier, the window before it (prior month,
 * prior quarter to date), or the model's Budget or Plan for the same months.
 *
 * Amounts are summed straight from FACT_SAP_PCA01 by fiscal period and
 * sign-corrected like the P&L Analysis (revenue positive, costs negative), so
 * every breakdown — GL accounts included, which the model's "SelectedTime"
 * measures don't split — adds up to the same totals and the waterfall closes.
 */
import type { TimeDisplayed } from '@/services/financials/dashboards';
import { scopeArgs, type Filters } from '@/services/financials/dax';
import type { DaxRow } from '@/services/financials/runDax';
import { pnlLeafOf } from '@/services/planning/history';

export type DriverDim = 'Company' | 'Profit Center L2' | 'Profit Center L3' | 'Profit Center' | 'GL Account';
export const DRIVER_DIMS: DriverDim[] = ['Company', 'Profit Center L2', 'Profit Center L3', 'Profit Center', 'GL Account'];

/** What each level is, for its button's tooltip. */
export const DRIVER_DIM_HELP: Record<DriverDim, string> = {
  Company: 'Each company (DIM_COMPANY)',
  'Profit Center L2': 'The top profit-center level (e.g. “Granite Paving, Inc.”)',
  'Profit Center L3': 'Divisions under Level 2 (e.g. “CR Granite Paving Operations”) — the dashboards’ “Profit Center” view',
  'Profit Center': 'Individual profit centers',
  'GL Account': 'Each income-statement GL account',
};

const COLUMNS: Record<DriverDim, string[]> = {
  Company: ['DIM_COMPANY[CompanyNameWithCode]'],
  'Profit Center L2': ['DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL2]'],
  'Profit Center L3': ['DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL3]'],
  'Profit Center': ['DIM_SAP_HIERARCHY_PCDEMO[ProfitCenter]'],
  'GL Account': ['DIM_SAP_HIERARCHY_1INCSTMT[RACCT]', 'DIM_SAP_HIERARCHY_1INCSTMT[MaxHierLevelValue]'],
};

/** A unit's name from a result row: the column value, or "GL number  account name". */
function unitName(r: DaxRow, dim: DriverDim): string {
  if (dim === 'GL Account') {
    const gl = String(r.RACCT ?? '').replace(/^0+/, '');
    const name = String(r.MaxHierLevelValue ?? '');
    return gl ? `${gl} ${name}`.trim() : name;
  }
  const col = COLUMNS[dim][0].replace(/^.*\[|\]$/g, '');
  return String(r[col] ?? '');
}

export type Baseline = 'py' | 'seq' | 'Budget' | 'Plan';

/** The comparisons a window offers, named the way finance says them. */
export function baselineOptions(time: TimeDisplayed): { value: Baseline; label: string; help: string }[] {
  const py: Record<TimeDisplayed, string> = { 'Current Month': 'SPLY', QTD: 'PY QTD', YTD: 'Prior YTD', 'Rolling 12 Months': 'Prior R12' };
  const seq: Partial<Record<TimeDisplayed, string>> = { 'Current Month': 'Prior Month', QTD: 'Prior QTD' };
  return [
    { value: 'py', label: py[time], help: 'The same months a year earlier' },
    ...(seq[time] ? [{ value: 'seq' as const, label: seq[time]!, help: time === 'QTD' ? 'The quarter before, to the same point (e.g. P04–P05 → P01–P02)' : 'The month before' }] : []),
    { value: 'Budget', label: 'Budget', help: 'The model’s Budget for the same months' },
    { value: 'Plan', label: 'Plan', help: 'The model’s Plan for the same months' },
  ];
}

/** Fiscal month index: FY2027 P03 → 2027 × 12 + 2. */
export const monthIndex = (fy: number, p: number) => fy * 12 + Math.min(p, 12) - 1;
const fyOf = (i: number) => Math.floor(i / 12);
const pOf = (i: number) => (i % 12) + 1;
export const monthText = (i: number) => `FY${fyOf(i)} P${String(pOf(i)).padStart(2, '0')}`;

/** The months of a window ending at `close` (a month index). */
export function windowMonths(close: number, time: TimeDisplayed): number[] {
  const p = pOf(close);
  const first = time === 'Current Month' ? close : time === 'QTD' ? close - ((p - 1) % 3) : time === 'YTD' ? close - (p - 1) : close - 11;
  return Array.from({ length: close - first + 1 }, (_, k) => first + k);
}

/** The months a baseline covers (actuals); Budget and Plan use the window's own months. */
export function baselineMonths(months: number[], time: TimeDisplayed, b: Baseline): number[] {
  if (b === 'Budget' || b === 'Plan') return months;
  const shift = b === 'py' ? 12 : time === 'QTD' ? 3 : 1;
  return months.map((m) => m - shift);
}

/** "FY2027 P01–P03" / "FY2026 P12 – FY2027 P02". */
export function monthsText(ms: number[]): string {
  if (!ms.length) return '—';
  const a = ms[0];
  const z = ms[ms.length - 1];
  if (a === z) return monthText(a);
  return fyOf(a) === fyOf(z) ? `${monthText(a)}–P${String(pOf(z)).padStart(2, '0')}` : `${monthText(a)} – ${monthText(z)}`;
}

/**
 * Actual, budget and plan by unit, statement line and fiscal period for the given months. P013 (year-end
 * adjustments) belongs to P12 when the report's "Display Period 013 Impact" toggle is on; with "Only Show
 * Closed Periods in Actuals" on, actuals count only postings flagged closed (FACT_SAP_PCA01[Closed Flag]),
 * as the model's own measures do.
 */
export function driversQuery(f: Filters, dim: DriverDim, months: number[]): string {
  const periods = [...new Set(months)].flatMap((m) => {
    const tuple = (p: number) => `(${fyOf(m)}, "${String(p).padStart(3, '0')}")`;
    return pOf(m) === 12 && f.include013 ? [tuple(12), tuple(13)] : [tuple(pOf(m))];
  });
  return [
    'DEFINE',
    // "Only Show Closed Periods in Actuals": actuals from postings the model flags as closed (each company
    // closes on its own calendar, so a period can be closed for one unit and open for another).
    f.closedOnly
      ? '  MEASURE FACT_SAP_PCA01[_a] = -CALCULATE(SUM(FACT_SAP_PCA01[ACTUAL]), KEEPFILTERS(FACT_SAP_PCA01[Closed Flag] = "1"))'
      : '  MEASURE FACT_SAP_PCA01[_a] = -SUM(FACT_SAP_PCA01[ACTUAL])',
    '  MEASURE FACT_SAP_PCA01[_b] = -SUM(FACT_SAP_PCA01[BUDGET])',
    '  MEASURE FACT_SAP_PCA01[_p] = -SUM(FACT_SAP_PCA01[PLAN])',
    'EVALUATE',
    'SUMMARIZECOLUMNS(',
    '  ' +
      [
        ...COLUMNS[dim],
        'DIM_SAP_HIERARCHY_1INCSTMT[AccountL2Key]',
        'DIM_SAP_HIERARCHY_1INCSTMT[AccountL3Key]',
        'DATE_FISCALPERIOD[FiscalYear]',
        'DATE_FISCALPERIOD[FISCALPERIOD]',
        `TREATAS({${periods.join(', ')}}, DATE_FISCALPERIOD[FiscalYear], DATE_FISCALPERIOD[FISCALPERIOD])`,
        'TREATAS({"1REVENUES", "1COSTS", "1EXPENSES"}, DIM_SAP_HIERARCHY_1INCSTMT[AccountL2Key])',
        ...scopeArgs(f),
        '"a", [_a]',
        '"b", [_b]',
        '"p", [_p]',
      ].join(',\n  '),
    ')',
  ].join('\n');
}

export type DriverMetric = 'rev' | 'gp' | 'exp' | 'ebitda' | 'ni';
/** Statement lines in each headline measure (EBITDA: before D&A, other income, interest and tax). */
const IN_METRIC: Record<DriverMetric, Set<string>> = {
  rev: new Set(['rev']),
  gp: new Set(['rev', 'cogs']),
  // Expenses: the Income Statement's Expenses section (operating, marketing, G&A, D&A), shown as positive costs.
  exp: new Set(['opex', 'mkt', 'ga', 'da']),
  ebitda: new Set(['rev', 'cogs', 'opex', 'mkt', 'ga']),
  ni: new Set(['rev', 'cogs', 'opex', 'mkt', 'ga', 'da', 'other', 'int', 'tax']),
};

export interface DriverUnit {
  name: string;
  /** The window's actual. */
  cur: number;
  /** What it is compared with (actual in the baseline months, or Budget / Plan). */
  base: number;
  delta: number;
}

/** Each unit's actual in the window and its baseline for one measure, largest change first. */
export function driverUnits(rows: DaxRow[], dim: DriverDim, metric: DriverMetric, months: number[], baseline: Baseline, baseMonths: number[]): DriverUnit[] {
  const cur = new Set(months);
  const base = new Set(baseMonths);
  const map = new Map<string, DriverUnit>();
  // Costs are negative in the model; Expenses reads them as positive amounts.
  const sign = metric === 'exp' ? -1 : 1;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v * sign : 0);
  for (const r of rows) {
    const leaf = pnlLeafOf(r, 'line');
    if (!leaf || !IN_METRIC[metric].has(leaf.line)) continue;
    const name = unitName(r, dim);
    if (!name) continue;
    const m = monthIndex(Number(r.FiscalYear), Number(String(r.FISCALPERIOD ?? r.FiscalPeriod ?? '').replace(/\D/g, '')));
    const u = map.get(name) ?? { name, cur: 0, base: 0, delta: 0 };
    if (cur.has(m)) {
      u.cur += n(r.a);
      if (baseline === 'Budget') u.base += n(r.b);
      if (baseline === 'Plan') u.base += n(r.p);
    }
    if ((baseline === 'py' || baseline === 'seq') && base.has(m)) u.base += n(r.a);
    map.set(name, u);
  }
  return [...map.values()]
    .map((u) => ({ ...u, delta: u.cur - u.base }))
    .filter((u) => Math.abs(u.cur) >= 0.5 || Math.abs(u.base) >= 0.5)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
}
