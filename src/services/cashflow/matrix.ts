/**
 * Cash Flow Matrix: the derived cash flow statement (services/scorecard/calc.ts `cashFlow`, indirect method from the
 * balance sheet) laid out in several views — period trends (monthly, YTD by month, quarterly, annual) and
 * comparisons against last year (current month vs SPLY, YTD vs PYTD, the Time Displayed window). No budget or plan:
 * the model has none for the balance sheet, which most of the statement comes from.
 */
import type { TimeDisplayed } from '@/services/financials/dashboards';
import { cashFlow, labelFor, type BsSnapshot, type CashFlow, type CfSection, type PeriodRow } from '@/services/scorecard/calc';

export type CfView = 'summary' | 'ytd' | 'month' | 'ytd-trend' | 'trend12' | 'quarterly' | 'annual';

export const CF_VIEWS: { value: CfView; label: string; help: string }[] = [
  { value: 'summary', label: 'Summary', help: 'Section totals for the Time Displayed window: actual and the same window last year, with variances.' },
  { value: 'ytd', label: 'YTD vs. PYTD', help: 'Every line, fiscal year to date against the same months last year.' },
  { value: 'month', label: 'Curr Mth vs. SPLY', help: 'Every line for the As Of month against the same month last year.' },
  { value: 'ytd-trend', label: 'YTD Trend', help: 'Each month of the current fiscal year to the As Of period, and the year to date.' },
  { value: 'trend12', label: '12 Month Trend', help: 'Each of the last 12 months and their total.' },
  { value: 'quarterly', label: 'Quarterly', help: 'The last eight fiscal quarters (the current one to date) and their total.' },
  { value: 'annual', label: 'Annual Historical', help: 'The last four fiscal years and the current year to date.' },
];

export const isComparison = (v: CfView) => v === 'summary' || v === 'ytd' || v === 'month';

/** One period's flow: balances at `open` and `close`, and the P&L for `time` ending at `close`. */
export interface CfPeriod {
  name: string;
  open?: string;
  close: string;
  time: TimeDisplayed;
}

type YP = { year: number; period: number };
const split = (key: number): YP => ({ year: Math.floor(key / 1000), period: Math.min(key % 1000, 12) });
const back = ({ year, period }: YP, n: number): YP => {
  const i = year * 12 + (period - 1) - n;
  return { year: Math.floor(i / 12), period: (i % 12) + 1 };
};
const ypName = ({ year, period }: YP) => `FY${String(year).slice(2)} P${String(period).padStart(2, '0')}`;

/** The periods a view shows, oldest first. Comparison views return [current, prior year] for their window. */
export function periodsFor(view: CfView, rows: PeriodRow[], asOf: string, time: TimeDisplayed): CfPeriod[] {
  const row = rows.find((r) => r.label === asOf);
  if (!row) return [];
  const close = split(row.key);
  const at = (yp: YP) => labelFor(rows, yp);
  const month = (yp: YP): CfPeriod | null => {
    const c = at(yp);
    return c ? { name: ypName(yp), open: at(back(yp, 1)), close: c, time: 'Current Month' } : null;
  };
  const opening = (yp: YP, t: TimeDisplayed): YP =>
    t === 'Current Month' ? back(yp, 1) : t === 'QTD' ? back(yp, ((yp.period - 1) % 3) + 1) : t === 'YTD' ? { year: yp.year - 1, period: 12 } : back(yp, 12);
  const pair = (t: TimeDisplayed): CfPeriod[] => {
    const py = { year: close.year - 1, period: close.period };
    const pyClose = at(py);
    return [
      { name: 'Actual', open: at(opening(close, t)), close: asOf, time: t },
      ...(pyClose ? [{ name: 'PY', open: at(opening(py, t)), close: pyClose, time: t }] : []),
    ];
  };
  switch (view) {
    case 'summary':
      return pair(time);
    case 'ytd':
      return pair('YTD');
    case 'month':
      return pair('Current Month');
    case 'ytd-trend':
      return Array.from({ length: close.period }, (_, i) => month({ year: close.year, period: i + 1 })).filter((p): p is CfPeriod => !!p);
    case 'trend12':
      return Array.from({ length: 12 }, (_, i) => month(back(close, 11 - i))).filter((p): p is CfPeriod => !!p);
    case 'quarterly': {
      const out: CfPeriod[] = [];
      let end = close;
      for (let i = 0; i < 8; i++) {
        const start = back(end, ((end.period - 1) % 3) + 1);
        const c = at(end);
        if (c) out.unshift({ name: `FY${String(end.year).slice(2)} Q${Math.floor((end.period - 1) / 3) + 1}${end.period % 3 ? ' (to date)' : ''}`, open: at(start), close: c, time: 'QTD' });
        end = start;
      }
      return out;
    }
    case 'annual': {
      const years = [4, 3, 2, 1].map((n) => ({ year: close.year - n, period: 12 }));
      const done = years
        .map((yp): CfPeriod | null => {
          const c = at(yp);
          return c ? { name: `FY${yp.year}`, open: at({ year: yp.year - 1, period: 12 }), close: c, time: 'YTD' as const } : null;
        })
        .filter((p): p is CfPeriod => !!p);
      return [...done, { name: `FY${close.year} YTD`, open: at({ year: close.year - 1, period: 12 }), close: asOf, time: 'YTD' }];
    }
  }
}

/** Every balance date and every (P&L time, label) pair the periods need. */
export function needs(periods: CfPeriod[]) {
  const labels = [...new Set(periods.flatMap((p) => [p.open, p.close]).filter((l): l is string => !!l))];
  const pnl = new Map<TimeDisplayed, string[]>();
  for (const p of periods) pnl.set(p.time, [...new Set([...(pnl.get(p.time) ?? []), p.close])]);
  return { labels, pnl };
}

/** P&L figures for one period: actual net income and D&A. */
export interface CfPnl {
  ni: number;
  da: number;
}

export interface CfColumn {
  key: string;
  name: string;
  sub?: string;
  kind: 'actual' | 'variance' | 'pct';
}

export type RowKind = 'header' | 'line' | 'subtotal' | 'change' | 'cash' | 'fcf';

export interface CfRow {
  key: string;
  label: string;
  kind: RowKind;
  section?: CfSection;
  values: (number | null)[];
}

export interface CfMatrix {
  columns: CfColumn[];
  rows: CfRow[];
}

const SECTIONS: { key: CfSection; label: string }[] = [
  { key: 'operating', label: 'Operating activities' },
  { key: 'investing', label: 'Investing activities' },
  { key: 'financing', label: 'Financing activities' },
];
const NI = 'Net income';

/** A line's value in a flow (0 when the flow has no such line), or null without a flow. */
const lineOf = (cf: CashFlow | undefined, label: string) => (cf ? (cf.lines.find((l) => l.label === label)?.value ?? 0) : null);
const sectionOf = (cf: CashFlow | undefined, s: CfSection) => (cf ? (s === 'operating' ? cf.operating : s === 'investing' ? cf.investing : cf.financing) : null);

/** Statement rows for some flows: each section's lines (in first-seen order), subtotals, change in cash, opening / closing cash, free cash flow. */
function statementRows(flows: (CashFlow | undefined)[], summary: boolean): { key: string; label: string; kind: RowKind; section?: CfSection; get: (cf: CashFlow | undefined) => number | null }[] {
  const out: { key: string; label: string; kind: RowKind; section?: CfSection; get: (cf: CashFlow | undefined) => number | null }[] = [];
  for (const s of SECTIONS) {
    const labels: string[] = [];
    for (const cf of flows) for (const l of cf?.lines ?? []) if (l.section === s.key && !labels.includes(l.label)) labels.push(l.label);
    if (!summary) {
      out.push({ key: `h:${s.key}`, label: s.label, kind: 'header', section: s.key, get: () => null });
      for (const label of labels) out.push({ key: `l:${s.key}:${label}`, label, kind: 'line', section: s.key, get: (cf) => lineOf(cf, label) });
    } else if (s.key === 'operating') {
      // The summary keeps net income, where operating cash starts.
      out.push({ key: `l:${s.key}:${NI}`, label: NI, kind: 'line', section: s.key, get: (cf) => lineOf(cf, NI) });
    }
    out.push({ key: `t:${s.key}`, label: `Net cash from ${s.label.toLowerCase()}`, kind: 'subtotal', section: s.key, get: (cf) => sectionOf(cf, s.key) });
  }
  out.push(
    { key: 'change', label: 'Net change in cash', kind: 'change', get: (cf) => (cf ? cf.closing - cf.opening : null) },
    { key: 'open', label: 'Opening cash', kind: 'cash', get: (cf) => cf?.opening ?? null },
    { key: 'close', label: 'Closing cash', kind: 'cash', get: (cf) => cf?.closing ?? null },
    { key: 'fcf', label: 'Free cash flow (operating + capital expenditure)', kind: 'fcf', get: (cf) => cf?.freeCashFlow ?? null }
  );
  return out;
}

/** The sum of consecutive flows: lines and sections add up; opening cash is the first's, closing the last's. */
export function totalFlow(flows: CashFlow[]): CashFlow | undefined {
  if (!flows.length) return undefined;
  const lines = new Map<string, { section: CfSection; value: number }>();
  for (const cf of flows) for (const l of cf.lines) lines.set(l.label, { section: l.section, value: (lines.get(l.label)?.value ?? 0) + l.value });
  const sum = (f: (c: CashFlow) => number) => flows.reduce((t, c) => t + f(c), 0);
  return {
    opening: flows[0].opening,
    closing: flows[flows.length - 1].closing,
    operating: sum((c) => c.operating),
    investing: sum((c) => c.investing),
    financing: sum((c) => c.financing),
    capex: sum((c) => c.capex),
    freeCashFlow: sum((c) => c.freeCashFlow),
    lines: [...lines].map(([label, l]) => ({ label, ...l })),
  };
}

const diff = (a: number | null, b: number | null) => (a === null || b === null ? null : a - b);
const pct = (a: number | null, b: number | null) => (a === null || b === null || Math.abs(b) < 0.5 ? null : (a - b) / Math.abs(b));

/**
 * Builds the matrix. `flowOf` returns a period's flow (undefined when its balances aren't loaded or the opening
 * date doesn't exist). Comparison views get Actual, PY, vs PY and vs PY % (no budget or plan: the model has none for the
 * balance sheet, which most of the statement comes from); trend views get each period and a Total.
 */
export function buildMatrix(view: CfView, periods: CfPeriod[], flowOf: (p: CfPeriod) => CashFlow | undefined, pyLabel: string): CfMatrix {
  const summary = view === 'summary';
  if (!isComparison(view)) {
    const flows = periods.map(flowOf);
    const total = flows.every(Boolean) ? totalFlow(flows as CashFlow[]) : undefined;
    const all = [...flows, total];
    const columns: CfColumn[] = [
      ...periods.map((p) => ({ key: p.close + p.name, name: p.name, kind: 'actual' as const })),
      { key: 'total', name: view === 'ytd-trend' ? 'YTD' : 'Total', kind: 'actual' },
    ];
    const rows = statementRows(all, false).map((r) => ({ key: r.key, label: r.label, kind: r.kind, section: r.section, values: all.map((cf) => (r.kind === 'header' ? null : r.get(cf))) }));
    return { columns, rows };
  }

  const [curP, pyP] = periods;
  const cur = curP ? flowOf(curP) : undefined;
  const py = pyP ? flowOf(pyP) : undefined;
  const columns: CfColumn[] = [
    { key: 'act', name: 'Actual', kind: 'actual' },
    { key: 'py', name: pyLabel, kind: 'actual' },
    { key: 'vpy', name: `vs ${pyLabel}`, kind: 'variance' },
    { key: 'vpyp', name: `vs ${pyLabel} %`, kind: 'pct' },
  ];
  const rows = statementRows([cur, py], summary).map((r) => {
    if (r.kind === 'header') return { key: r.key, label: r.label, kind: r.kind, section: r.section, values: columns.map(() => null) };
    const a = r.get(cur);
    const y = r.get(py);
    const values = [a, y, diff(a, y), pct(a, y)];
    return { key: r.key, label: r.label, kind: r.kind, section: r.section, values };
  });
  return { columns, rows };
}

/** A flow from loaded snapshots and P&L, or undefined until both are there. */
export function flowFrom(open: BsSnapshot | undefined, close: BsSnapshot | undefined, pnl: CfPnl | undefined): CashFlow | undefined {
  return open && close && pnl ? cashFlow(open, close, pnl.ni, pnl.da) : undefined;
}
