/**
 * Baselines: the starting values a plan is built from, frozen when the plan
 * is created. Income-statement leaves hold monthly activity; balance-sheet
 * leaves hold month-end balances.
 */
import { closedIn, leafActual, yearHasData, type History, type Series } from './history';
import { isBsKey } from './structure';
import { round2 } from './distribute';
import { periodsText } from './calendar';

export type BaselineMethod = 'prior-year' | 'multi-year' | 'trailing' | 'existing-plan' | 'actual-plan' | 'blank';

export interface BaselineParams {
  /** Multi-year: years averaged (2–5). */
  years?: number;
  /** Trailing: months (3, 6, 12, 24). */
  months?: number;
  /** Existing plan / Actual + Plan: the plan copied for planned periods. */
  sourcePlanId?: string;
  /** Actual + Plan: actuals through this fiscal period of the source year. */
  cutoff?: number;
  /** Existing plan / Actual + Plan: take the model's own Plan or Budget (SAP) instead of a saved plan. */
  model?: 'pln' | 'bgt';
  /**
   * Year the values come from (they land on the same periods of the plan year).
   * Defaults: prior year for Prior-year actuals, the plan year for Existing plan and Actual + Plan.
   */
  sourceYear?: number;
}

export const BASELINE_METHODS: { value: BaselineMethod; label: string; help: string }[] = [
  { value: 'prior-year', label: 'Prior-year actuals', help: 'Each period starts at the same period of the prior fiscal year.' },
  { value: 'multi-year', label: 'Multi-year average', help: 'Each period starts at the average of the same period over the chosen number of years.' },
  { value: 'trailing', label: 'Trailing-period average', help: 'Every period starts at the monthly average of the most recent closed months (balances: the latest balance).' },
  { value: 'existing-plan', label: 'Existing plan', help: 'Copies a plan: the model’s own Plan or Budget (SAP) for the year, or the calculated values of a saved budget, forecast or scenario.' },
  { value: 'actual-plan', label: 'Actual + Plan', help: 'Actuals through the cutoff period, then the model’s Plan, a saved plan, or prior-year actuals for the rest of the year.' },
  { value: 'blank', label: 'Blank', help: 'Every period starts at zero, to be entered.' },
];

export interface BaselineResult {
  values: Map<string, Series>;
  notes: string[];
}

const zeros = (): Series => Array.from({ length: 12 }, () => 0);

/** A leaf's model Plan / Budget for a year; balance-sheet leaves (no model plan) hold their latest closed balance. */
function modelOrBalance(h: History, leaf: string, model: 'pln' | 'bgt', year: number): Series {
  if (isBsKey(leaf)) {
    const y = Math.floor(h.lastClosed / 1000);
    const p = Math.min(h.lastClosed % 1000, 12);
    const v = leafActual(h, leaf, y)[p - 1] ?? 0;
    return Array.from({ length: 12 }, () => v);
  }
  return [...((model === 'pln' ? h.plnLeaf : h.bgtLeaf).get(leaf)?.get(year) ?? zeros())];
}

/**
 * The `n` most recent closed months, oldest first, as [fiscal year, period];
 * they end at the model's last closed period, or at the end of the plan
 * year when planning a year that is already closed.
 */
export function trailingMonths(h: History, fy: number, n: number): [number, number][] {
  const out: [number, number][] = [];
  let y = Math.floor(h.lastClosed / 1000);
  let p = Math.min(h.lastClosed % 1000, 12);
  if (y > fy) [y, p] = [fy, 12];
  while (out.length < n && y > 2000) {
    out.unshift([y, p]);
    if (--p < 1) [y, p] = [y - 1, 12];
  }
  return out;
}

/**
 * Computes the baseline of every leaf. `source` is the calculated plan for
 * Existing plan / Actual + Plan (leaf values by node).
 */
export function computeBaseline(
  method: BaselineMethod,
  params: BaselineParams,
  h: History,
  fy: number,
  leaves: string[],
  source?: Map<string, Series>
): BaselineResult {
  const values = new Map<string, Series>();
  const notes: string[] = [];
  const py = fy - 1;

  const actualYear = method === 'prior-year' ? (params.sourceYear ?? py) : py;
  const actualClosed = closedIn(h, actualYear);
  if ((method === 'prior-year' || (method === 'actual-plan' && !source && !params.model)) && actualClosed < 12)
    notes.push(`FY${actualYear} has ${actualClosed} closed period${actualClosed === 1 ? '' : 's'}; later periods have no actuals and start at zero.`);
  if (params.model && (method === 'existing-plan' || method === 'actual-plan')) {
    const y = params.sourceYear ?? fy;
    const any = [...(params.model === 'pln' ? h.plnLeaf : h.bgtLeaf).values()].some((m) => m.has(y));
    notes.push(any ? `Model ${params.model === 'pln' ? 'Plan' : 'Budget'} (SAP) for FY${y}, by account.` : `The model has no ${params.model === 'pln' ? 'Plan' : 'Budget'} for FY${y} in this scope: those periods start at zero.`);
    if (leaves.some(isBsKey)) notes.push('The model has no balance-sheet plan or budget: balance-sheet lines hold the latest closed balance.');
  }

  for (const leaf of leaves) {
    const bs = isBsKey(leaf);
    let v: Series;
    switch (method) {
      case 'prior-year':
        v = leafActual(h, leaf, params.sourceYear ?? py);
        break;
      case 'multi-year': {
        const n = Math.max(1, Math.min(params.years ?? 3, 5));
        v = zeros();
        for (let m = 1; m <= 12; m++) {
          const ys = Array.from({ length: n }, (_, i) => (params.sourceYear ?? py) - i).filter((y) => closedIn(h, y) >= m && yearHasData(h, y));
          v[m - 1] = ys.length ? ys.reduce((t, y) => t + leafActual(h, leaf, y)[m - 1], 0) / ys.length : 0;
        }
        break;
      }
      case 'trailing': {
        const months = trailingMonths(h, fy, params.months ?? 12);
        const xs = months.map(([y, p]) => leafActual(h, leaf, y)[p - 1]);
        // Balances: hold the latest balance; activity: the monthly run-rate.
        const level = bs ? (xs[xs.length - 1] ?? 0) : xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
        v = Array.from({ length: 12 }, () => level);
        break;
      }
      case 'existing-plan':
        v = params.model ? modelOrBalance(h, leaf, params.model, params.sourceYear ?? fy) : [...(source?.get(leaf) ?? zeros())];
        break;
      case 'actual-plan': {
        const year = params.sourceYear ?? fy;
        const cut = params.cutoff ?? closedIn(h, year);
        const act = leafActual(h, leaf, year);
        const rest = source?.get(leaf) ?? (params.model ? modelOrBalance(h, leaf, params.model, year) : bs ? Array.from({ length: 12 }, () => act[Math.max(cut, 1) - 1] ?? 0) : leafActual(h, leaf, year - 1));
        v = Array.from({ length: 12 }, (_, i) => (i + 1 <= cut ? act[i] : rest[i]));
        break;
      }
      default:
        v = zeros();
    }
    values.set(leaf, v.map(round2));
  }

  if (method === 'multi-year') notes.push(`Averaged over FY${(params.sourceYear ?? py) - Math.max(1, Math.min(params.years ?? 3, 5)) + 1}–FY${params.sourceYear ?? py} (each period over the years in which it is closed).`);
  if (method === 'trailing') {
    const ms = trailingMonths(h, fy, params.months ?? 12);
    if (ms.length) notes.push(`Trailing ${ms.length} months: FY${ms[0][0]} P${String(ms[0][1]).padStart(2, '0')} – FY${ms[ms.length - 1][0]} P${String(ms[ms.length - 1][1]).padStart(2, '0')}.`);
  }
  if (method === 'actual-plan') {
    const year = params.sourceYear ?? fy;
    const cut = params.cutoff ?? closedIn(h, year);
    const rest = source ? 'the source plan' : params.model ? `the model ${params.model === 'pln' ? 'Plan' : 'Budget'}` : `FY${year - 1} actuals`;
    notes.push(`FY${year} actuals through ${cut ? periodsText(Array.from({ length: cut }, (_, i) => i + 1)) : 'none'}; ${rest} after that.`);
    if (cut > closedIn(h, year)) notes.push(`Only ${closedIn(h, year)} periods of FY${year} are closed; later "actual" periods are zero.`);
  }
  const empty = leaves.filter((l) => values.get(l)!.every((x) => Math.abs(x) < 0.005));
  if (method !== 'blank' && leaves.length && empty.length === leaves.length) notes.push('No history found for this scope and method: every baseline value is zero.');
  return { values, notes };
}
