/**
 * How a total becomes monthly values (seasonality), and how a parent's
 * change is shared among its children (allocation). All amounts are rounded
 * to cents with the rounding residual placed on the largest share, so the
 * months always add back to the total exactly.
 */
import { QUARTERS } from './calendar';
import type { Series } from './history';

// ---------------------------------------------------------------------------
// Monthly distribution
// ---------------------------------------------------------------------------

export type MonthMethod =
  | 'current'
  | 'py-month'
  | 'py-total'
  | 'multi-year'
  | 'quarterly'
  | 'trailing'
  | 'even'
  | 'custom'
  | 'ratio'
  | 'linear'
  | 'step';

export interface MonthParams {
  /** Multi-year / quarterly: number of historical years averaged. */
  years?: number;
  /** Trailing: number of recent closed months. */
  months?: number;
  /** Custom: 12 percentages (only the selected periods are used; they must total 100). */
  weights?: number[];
}

export interface MonthMethodDef {
  value: MonthMethod;
  label: string;
  help: string;
  /** Flow methods suit income-statement totals; balance methods suit point-in-time balances. */
  for: 'flow' | 'balance' | 'driver';
}

export const MONTH_METHODS: MonthMethodDef[] = [
  { value: 'current', label: 'Keep current shape', help: 'Spreads the change in proportion to each month’s current planned value; the monthly pattern is kept.', for: 'flow' },
  { value: 'py-month', label: 'Same period prior year', help: 'Each month gets its own prior-year month’s share of the prior-year total over the same periods (reshapes to last year’s seasonality).', for: 'flow' },
  { value: 'py-total', label: 'Total prior-year distribution', help: 'Keeps the current monthly values and spreads only the change, weighted by the full prior year’s monthly values.', for: 'flow' },
  { value: 'multi-year', label: 'Multi-year monthly average', help: 'Each month’s average share of the year over the chosen number of historical years.', for: 'flow' },
  { value: 'quarterly', label: 'Quarterly seasonality', help: 'Splits the total across quarters by their historical share, then across each quarter’s months by their prior-year share.', for: 'flow' },
  { value: 'trailing', label: 'Trailing-period distribution', help: 'Weights from the most recent closed months (mapped onto their fiscal periods).', for: 'flow' },
  { value: 'even', label: 'Even', help: 'The same amount in every selected month.', for: 'flow' },
  { value: 'custom', label: 'Custom %', help: 'Your own monthly percentages; they must total 100%.', for: 'flow' },
  { value: 'ratio', label: 'Constant ratio each month', help: 'Margin drivers only: applies the ratio to every month’s own revenue, so the margin is the same each month.', for: 'driver' },
  { value: 'linear', label: 'Straight line to target', help: 'Balances move in equal steps from the opening balance to the target balance at the last period.', for: 'balance' },
  { value: 'step', label: 'Step to target', help: 'Every selected month holds the target balance.', for: 'balance' },
];

export const MONTH_METHOD = Object.fromEntries(MONTH_METHODS.map((m) => [m.value, m])) as Record<MonthMethod, MonthMethodDef>;

/** History a weighting can draw on, for one node. */
export interface HistoryView {
  /** The node's actuals in fiscal year `fy` (null when nothing is known). */
  year: (fy: number) => Series | null;
  /** The plan's fiscal year (prior year = fy − 1). */
  fy: number;
  /** The most recent closed months, oldest first, as [fiscal period, value]. */
  trailing: (n: number) => [number, number][];
}

export interface Weights {
  /** One weight per period (1–12); zero outside the selection; sums to 1 over it. */
  w: number[];
  /** Set when the method had no usable history and fell back to even weights. */
  fallback?: string;
}

const sumAbs = (xs: number[]) => xs.reduce((t, x) => t + Math.abs(x), 0);
const evenOver = (periods: number[]): number[] => Array.from({ length: 12 }, (_, i) => (periods.includes(i + 1) ? 1 / periods.length : 0));

/** Normalises |values| over the periods; even weights when they are all zero. */
export function weightsFrom(values: number[], periods: number[], why = 'no history'): Weights {
  const xs = periods.map((p) => values[p - 1] ?? 0);
  const total = sumAbs(xs);
  if (total < 1e-9) return { w: evenOver(periods), fallback: why };
  const w = Array.from({ length: 12 }, () => 0);
  periods.forEach((p, i) => (w[p - 1] = Math.abs(xs[i]) / total));
  return { w };
}

/** Average monthly shares over the last `n` closed years with data. */
function multiYear(h: HistoryView, n: number): number[] | null {
  const shares: number[][] = [];
  for (let y = h.fy - 1; y >= h.fy - n; y--) {
    const s = h.year(y);
    if (!s) continue;
    const t = sumAbs(s);
    if (t > 1e-9) shares.push(s.map((v) => Math.abs(v) / t));
  }
  if (!shares.length) return null;
  return Array.from({ length: 12 }, (_, i) => shares.reduce((t, s) => t + s[i], 0) / shares.length);
}

/**
 * Monthly weights for a method over the selected periods. `current` is the
 * node's current planned values.
 */
export function monthWeights(method: MonthMethod, periods: number[], current: number[], h: HistoryView, params: MonthParams = {}): Weights {
  switch (method) {
    case 'current':
      return weightsFrom(current, periods, 'the current plan is zero in these periods');
    case 'py-month':
    case 'py-total':
      return weightsFrom(h.year(h.fy - 1) ?? [], periods, `no FY${h.fy - 1} actuals`);
    case 'multi-year': {
      const avg = multiYear(h, params.years ?? 3);
      return avg ? weightsFrom(avg, periods) : { w: evenOver(periods), fallback: 'no history in the averaged years' };
    }
    case 'quarterly': {
      const avg = multiYear(h, params.years ?? 3);
      const py = h.year(h.fy - 1);
      if (!avg) return { w: evenOver(periods), fallback: 'no history in the averaged years' };
      const w = Array.from({ length: 12 }, () => 0);
      for (const q of QUARTERS) {
        const inQ = q.filter((p) => periods.includes(p));
        if (!inQ.length) continue;
        const qShare = inQ.reduce((t, p) => t + avg[p - 1], 0);
        const within = weightsFrom(py ?? avg, inQ);
        for (const p of inQ) w[p - 1] = qShare * within.w[p - 1];
      }
      const t = w.reduce((a, b) => a + b, 0);
      return t > 1e-9 ? { w: w.map((x) => x / t) } : { w: evenOver(periods), fallback: 'no history in the averaged years' };
    }
    case 'trailing': {
      const recent = h.trailing(params.months ?? 12);
      const byPeriod = Array.from({ length: 12 }, () => [] as number[]);
      for (const [p, v] of recent) byPeriod[p - 1].push(Math.abs(v));
      const known = byPeriod.filter((xs) => xs.length);
      if (!known.length) return { w: evenOver(periods), fallback: 'no recent closed months' };
      const mean = known.flat().reduce((a, b) => a + b, 0) / known.flat().length;
      const avg = byPeriod.map((xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : mean));
      return weightsFrom(avg, periods, 'no recent closed months');
    }
    case 'custom': {
      const raw = params.weights ?? [];
      const w = Array.from({ length: 12 }, (_, i) => (periods.includes(i + 1) ? Math.max(0, raw[i] ?? 0) : 0));
      const t = w.reduce((a, b) => a + b, 0);
      return t > 1e-9 ? { w: w.map((x) => x / t) } : { w: evenOver(periods), fallback: 'custom weights are all zero' };
    }
    default:
      return { w: evenOver(periods) };
  }
}

/** Spread methods keep the current months and distribute only the change; the rest reshape. */
export const isSpread = (m: MonthMethod) => m === 'current' || m === 'py-total';

export const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Splits `total` into shares by `weights` (indexed like `weights`), rounded to
 * cents, residual on the largest weight, so the parts add up exactly.
 */
export function splitRounded(total: number, weights: number[]): number[] {
  const parts = weights.map((w) => round2(total * w));
  const residual = round2(total - parts.reduce((a, b) => a + b, 0));
  if (Math.abs(residual) > 0) {
    let at = 0;
    weights.forEach((w, i) => Math.abs(w) > Math.abs(weights[at]) && (at = i));
    parts[at] = round2(parts[at] + residual);
  }
  return parts;
}

/**
 * Monthly values over `periods` that total `total`, by method. Returns a
 * 12-slot array (undefined outside the periods).
 */
export function distributeTotal(
  total: number,
  periods: number[],
  current: number[],
  method: MonthMethod,
  h: HistoryView,
  params: MonthParams = {}
): { values: (number | undefined)[]; fallback?: string } {
  const out: (number | undefined)[] = Array.from({ length: 12 }, () => undefined);
  if (!periods.length) return { values: out };
  const { w, fallback } = monthWeights(method, periods, current, h, params);
  const ws = periods.map((p) => w[p - 1]);
  if (isSpread(method)) {
    const cur = periods.reduce((t, p) => t + (current[p - 1] ?? 0), 0);
    const change = splitRounded(total - cur, ws);
    periods.forEach((p, i) => (out[p - 1] = round2((current[p - 1] ?? 0) + change[i])));
  } else {
    const parts = splitRounded(total, ws);
    periods.forEach((p, i) => (out[p - 1] = parts[i]));
  }
  return { values: out, fallback };
}

/**
 * Balance path to a target at the last selected period: straight line from
 * `opening` (the balance before the first selected period), or a step.
 */
export function balancePath(target: number, periods: number[], opening: number, method: MonthMethod): (number | undefined)[] {
  const out: (number | undefined)[] = Array.from({ length: 12 }, () => undefined);
  const ps = [...periods].sort((a, b) => a - b);
  ps.forEach((p, i) => (out[p - 1] = method === 'step' ? round2(target) : round2(opening + ((target - opening) * (i + 1)) / ps.length)));
  return out;
}

// ---------------------------------------------------------------------------
// Allocation across children
// ---------------------------------------------------------------------------

export type AllocMethod = 'baseline' | 'py' | 'py-year' | 'multi-year' | 'current' | 'equal' | 'custom';

export const ALLOC_METHODS: { value: AllocMethod; label: string; help: string }[] = [
  {
    value: 'baseline',
    label: 'Basis proportions',
    help: 'Default. Bigger accounts take a bigger share: each account gets the share it has of the line in the basis for the same period (an account that is 60% of the line gets 60% of the change).',
  },
  { value: 'py', label: 'Same period last year (SPLY)', help: 'Shares the change by each account’s prior-year actual for the same period (the prior-year total when that period is empty).' },
  { value: 'py-year', label: 'Prior full-year proportions', help: 'Shares the change by each account’s share of last fiscal year’s total — the same mix in every period.' },
  { value: 'multi-year', label: 'Prior 3-year average', help: 'Shares the change by each account’s average actual for that period over the last three years.' },
  { value: 'current', label: 'Current plan proportions', help: 'Shares the change by each account’s value in the plan as it stands now, after your earlier changes.' },
  {
    value: 'equal',
    label: 'Equal',
    help: 'Every account under the line gets the same dollar amount, whatever its size: +$90K on a line with three accounts adds $30K to each (a % change is turned into dollars on the line first). Accounts you set directly are left alone.',
  },
  { value: 'custom', label: 'Custom weights', help: 'Your own percentage per account; they must total 100%.' },
];

export interface AllocSpec {
  method: AllocMethod;
  /** Custom: percentage per child key. */
  weights?: Record<string, number>;
}

/** Weights among `children` (summing to 1) from per-child basis values; equal when the basis is all zero. */
export function allocWeights(children: string[], basis: (child: string) => number, spec: AllocSpec): Weights {
  if (!children.length) return { w: [] };
  const equal = () => children.map(() => 1 / children.length);
  if (spec.method === 'equal') return { w: equal() };
  const raw = spec.method === 'custom' ? children.map((c) => Math.max(0, spec.weights?.[c] ?? 0)) : children.map((c) => Math.abs(basis(c)));
  const t = raw.reduce((a, b) => a + b, 0);
  if (t < 1e-9) return { w: equal(), fallback: spec.method === 'custom' ? 'custom weights are zero for the accounts free to move' : 'the allocation basis is zero' };
  return { w: raw.map((x) => x / t) };
}
