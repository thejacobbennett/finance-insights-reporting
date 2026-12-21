/**
 * Budget Builder logic: the series a plan can be based on or viewed beside,
 * how a basis becomes a baseline, and how a margin entered on the statement
 * is backed into revenue.
 */
import type { BaselineMethod, BaselineParams } from './baseline';
import { closedIn, nodeActual, nodeModel, nodeSeries, yearHasData, type History, type Series } from './history';
import { hasYear } from '@/profile';
import type { Pl } from '@/services/analysis/calc';

import { statementOf } from './engine';
import { splitUnit } from './org';
import { lineOf, OPEX_GROUP, PLAN_LINES, type Tree } from './structure';

/** A series of the model, by fiscal year. */
export type SeriesKind = 'act' | 'bgt' | 'pln' | 'act-pln' | 'act-bgt' | 'avg' | 'saved';
export interface SeriesSpec {
  kind: SeriesKind;
  /** The fiscal year; for "avg", the last year averaged. */
  year: number;
  /** "avg": how many fiscal years are averaged (2–5), ending at `year`. */
  n?: number;
  /** "saved": the id of a budget or plan saved from the Builder. */
  id?: string;
}

export const specKey = (s: SeriesSpec) => (s.kind === 'saved' ? `saved:${s.id}` : s.kind === 'avg' ? `avg:${s.year}:${s.n ?? 3}` : `${s.kind}:${s.year}`);
export function parseSpec(key: string): SeriesSpec {
  if (key.startsWith('saved:')) return { kind: 'saved', year: 0, id: key.slice(6) };
  const [kind, year, n] = key.split(':');
  // "avg3:<year>" is the older key for the 3-year average.
  if (kind === 'avg3') return { kind: 'avg', year: Number(year), n: 3 };
  if (kind === 'avg') return { kind: 'avg', year: Number(year), n: Number(n) || 3 };
  return { kind: kind as SeriesKind, year: Number(year) };
}

/** The fiscal years an "avg" series covers, latest first. */
export const avgYears = (s: SeriesSpec) => Array.from({ length: s.n ?? 3 }, (_, i) => s.year - i);
/** The oldest fiscal year the Builder offers (actuals and averages reach back this far from the current year). */
export const HISTORY_YEARS = 6;

/**
 * Whether the scope has data for a series: actuals for the year, or the model's Budget / Plan for it. The
 * Builder only offers series that exist (no "Budget FY2028" before the model has one). Saved plans exist.
 */
export function seriesExists(h: History, s: SeriesSpec): boolean {
  const model = (which: 'bgt' | 'pln', y: number) => [...h[which].values()].some((m) => (m.get(y) ?? []).some((v) => Math.abs(v) > 0.005));
  switch (s.kind) {
    case 'act':
      return yearHasData(h, s.year);
    case 'bgt':
    case 'pln':
      return model(s.kind, s.year);
    case 'act-pln':
    case 'act-bgt':
      return yearHasData(h, s.year) || model(s.kind === 'act-pln' ? 'pln' : 'bgt', s.year);
    case 'avg':
      // Every year averaged must be fully closed with data, so a "3-year average" really is three years.
      return avgYears(s).every((y) => closedIn(h, y) >= 12 && yearHasData(h, y));
    case 'saved':
      return true;
  }
}

/**
 * "Actuals FY2026", "Budget FY2027", "FY2027 Act + Plan", with a subheading for its full-year column (`sub`)
 * and for its period columns (`periodSub`, without the "full year" wording).
 */
export function specLabel(s: SeriesSpec, h?: History): { label: string; sub: string; periodSub: string } {
  const closed = h ? closedIn(h, s.year) : 12;
  const cut = closed ? `P01–P${String(closed).padStart(2, '0')}` : 'no closed periods';
  switch (s.kind) {
    case 'act':
      return closed >= 12 ? { label: `Actuals FY${s.year}`, sub: 'Full Year', periodSub: '' } : { label: `Actuals FY${s.year}`, sub: `closed ${cut} only`, periodSub: `closed ${cut} only` };
    case 'bgt':
      return { label: `Budget FY${s.year}`, sub: 'Full Year Model (SAP)', periodSub: 'Model (SAP)' };
    case 'pln':
      return { label: `Plan FY${s.year}`, sub: 'Full Year Model (SAP)', periodSub: 'Model (SAP)' };
    case 'act-pln':
      return { label: `FY${s.year} Act + Plan`, sub: `actuals ${cut}, model plan after`, periodSub: `actuals ${cut}, model plan after` };
    case 'act-bgt':
      return { label: `FY${s.year} Act + Budget`, sub: `actuals ${cut}, model budget after`, periodSub: `actuals ${cut}, model budget after` };
    case 'avg': {
      const span = `FY${s.year - (s.n ?? 3) + 1}–FY${s.year}`;
      return { label: `${s.n ?? 3}-year average`, sub: span, periodSub: span };
    }
    case 'saved':
      return { label: 'Saved budget or plan', sub: 'saved in the app', periodSub: 'saved in the app' };
  }
}

/**
 * What a series means, for the Basis list and In view chips. `noun` is what is being built
 * ("Budget" or "Plan").
 */
export function specHelp(s: SeriesSpec, h: History | undefined, noun: string): string {
  const closed = h ? closedIn(h, s.year) : 12;
  const cut = closed ? `P01–P${String(closed).padStart(2, '0')}` : '';
  const rest = closed < 12 ? `P${String(closed + 1).padStart(2, '0')}–P12` : '';
  switch (s.kind) {
    case 'act':
      return closed >= 12
        ? `Closed actuals for all twelve periods of FY${s.year}. Starts the ${noun} from ${h && s.year === Math.floor(h.lastClosed / 1000) - 1 ? "last year's" : `FY${s.year}'s`} results, month by month.`
        : `Closed actuals of FY${s.year} only (${cut || 'none yet'}); periods not yet closed are zero.`;
    case 'bgt':
      return `The FY${s.year} Budget loaded in the model (SAP), by account and period.`;
    case 'pln':
      return `The FY${s.year} Plan loaded in the model (SAP), by account and period — the latest re-plan where one has been loaded.`;
    case 'act-pln':
    case 'act-bgt': {
      const m = s.kind === 'act-pln' ? 'Plan' : 'Budget';
      return closed >= 12
        ? `FY${s.year} is closed, so this is the full-year actuals.`
        : `Closed actuals for ${cut || 'no periods yet'}, then the model ${m} for ${rest}: the best estimate of how FY${s.year} lands. In the grid, actual periods are shaded and marked over/under the ${m}. *Only actuals from closed books are included, so totals can be understated where a company hasn't closed a period yet — use “Actuals through” to take the model ${m} for those months instead.`;
    }
    case 'avg': {
      const n = s.n ?? 3;
      return `The average of ${n} fully closed fiscal years of actuals (FY${s.year - n + 1}–FY${s.year}), period by period. Smooths out one-off years.`;
    }
    case 'saved':
      return `A budget or plan saved from the Budget Builder: its calculated values, period by period.`;
  }
}

/**
 * The plan the Builder opens on, from the model's current-year Budget and Plan (`b` / `p` per account and
 * period, as {@link pnlHistoryQuery} returns them):
 * - Budget exists and Plan matches it everywhere → build the current year's Plan (it hasn't been re-planned);
 * - Budget and Plan differ anywhere (one difference is enough) → the re-plan is done; build next year's Budget;
 * - no Budget → next year's Budget.
 */
export function defaultBuild(rows: { b?: unknown; p?: unknown }[], current: number): { type: 'budget' | 'forecast'; fy: number; reason: string } {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  let budget = false;
  let differ = false;
  for (const r of rows) {
    if (Math.abs(n(r.b)) > 0.005) budget = true;
    if (Math.abs(n(r.b) - n(r.p)) > 0.005) {
      differ = true;
      break;
    }
  }
  if (budget && !differ)
    return { type: 'forecast', fy: current, reason: `The model's FY${current} Plan still matches its Budget line for line, so FY${current} hasn't been re-planned yet.` };
  if (differ)
    return { type: 'budget', fy: current + 1, reason: `The model's FY${current} Budget and Plan already differ, so FY${current} has been re-planned; next up is the FY${current + 1} Budget.` };
  return { type: 'budget', fy: current + 1, reason: `The model has no FY${current} Budget for this scope.` };
}

const zeros = (): Series => Array.from({ length: 12 }, () => 0);

/**
 * A model series for any node of the plan's tree. Lines and groups take the
 * model's Budget / Plan at line level (its budget accounts differ from the
 * actual accounts); accounts take their own.
 */
export function seriesOf(h: History, tree: Tree, s: SeriesSpec): (node: string) => Series | null {
  const isLineOrGroup = (node: string) => node === OPEX_GROUP || (!!lineOf(node) && !node.includes(':'));
  const model = (which: 'bgt' | 'pln', node: string, y: number): Series => (isLineOrGroup(node) ? (nodeModel(h, which, node, y) ?? zeros()) : nodeSeries(h, tree, node, y, which));
  return (node) => {
    if (!tree.nodes.has(node)) return null;
    switch (s.kind) {
      case 'act':
        return nodeActual(h, tree, node, s.year);
      case 'bgt':
      case 'pln':
        return model(s.kind, node, s.year);
      case 'act-pln':
      case 'act-bgt': {
        const cut = closedIn(h, s.year);
        const a = nodeActual(h, tree, node, s.year);
        const m = model(s.kind === 'act-pln' ? 'pln' : 'bgt', node, s.year);
        return a.map((v, i) => (i < cut ? v : m[i]));
      }
      case 'saved':
        return null;
      case 'avg': {
        const years = avgYears(s).filter((y) => closedIn(h, y) >= 12);
        if (!years.length) return zeros();
        const parts = years.map((y) => nodeActual(h, tree, node, y));
        return zeros().map((_, i) => parts.reduce((t, x) => t + x[i], 0) / parts.length);
      }
    }
  };
}

/** The baseline method and parameters that reproduce a basis. */
export function basisBaseline(s: SeriesSpec): { method: BaselineMethod; params: BaselineParams } {
  switch (s.kind) {
    case 'act':
      return { method: 'prior-year', params: { sourceYear: s.year } };
    case 'bgt':
    case 'pln':
      return { method: 'existing-plan', params: { model: s.kind, sourceYear: s.year } };
    case 'act-pln':
    case 'act-bgt':
      return { method: 'actual-plan', params: { sourceYear: s.year, model: s.kind === 'act-pln' ? 'pln' : 'bgt' } };
    case 'avg':
      return { method: 'multi-year', params: { years: s.n ?? 3, sourceYear: s.year } };
    case 'saved':
      return { method: 'existing-plan', params: { sourcePlanId: s.id } };
  }
}

/** The Basis choice a saved plan was built from ({@link basisBaseline} in reverse); undefined for methods the Builder doesn't offer. */
export function specFromBaseline(method: BaselineMethod, params: BaselineParams, fy: number): SeriesSpec | undefined {
  switch (method) {
    case 'prior-year':
      return { kind: 'act', year: params.sourceYear ?? fy - 1 };
    case 'existing-plan':
      if (params.model) return { kind: params.model, year: params.sourceYear ?? fy };
      return params.sourcePlanId ? { kind: 'saved', year: fy, id: params.sourcePlanId } : undefined;
    case 'actual-plan':
      return params.model ? { kind: params.model === 'pln' ? 'act-pln' : 'act-bgt', year: params.sourceYear ?? fy } : undefined;
    case 'multi-year':
      return { kind: 'avg', year: params.sourceYear ?? fy - 1, n: params.years ?? 3 };
    default:
      return undefined;
  }
}

/** Basis choices for a plan type and year (`current` = the fiscal year in progress). */
export function basisOptions(type: 'budget' | 'forecast', fy: number, current: number): SeriesSpec[] {
  if (type === 'forecast' && fy === current)
    return [
      { kind: 'act-pln', year: fy },
      { kind: 'act-bgt', year: fy },
      { kind: 'bgt', year: fy },
      { kind: 'pln', year: fy },
      { kind: 'act', year: fy - 1 },
      ...pastOptions(current),
    ];
  return unique([
    { kind: 'act-pln', year: current },
    { kind: 'bgt', year: current },
    { kind: 'pln', year: current },
    { kind: 'act', year: current - 1 },
    { kind: 'avg', year: current - 1, n: 3 },
    { kind: 'bgt', year: fy },
    { kind: 'pln', year: fy },
    ...pastOptions(current),
  ]);
}

const unique = (xs: SeriesSpec[]) => xs.filter((s, i) => xs.findIndex((t) => specKey(t) === specKey(s)) === i);

/**
 * Further history: actuals for each earlier fiscal year (back {@link HISTORY_YEARS} years) and 2- to 5-year
 * averages ending at the last full year. The caller keeps only those {@link seriesExists} for the scope.
 */
export function pastOptions(current: number): SeriesSpec[] {
  const out: SeriesSpec[] = [];
  for (let y = current - 2; y >= current - HISTORY_YEARS && hasYear(y); y--) out.push({ kind: 'act', year: y });
  // An average only when every year in it is in the model.
  for (const n of [2, 3, 4, 5]) if (hasYear(current - n)) out.push({ kind: 'avg', year: current - 1, n });
  return out;
}

/** Series offered as "in view" columns (actuals for full closed years only; the year in progress is in Act + Plan). */
export function viewOptions(fy: number, current: number): SeriesSpec[] {
  const ys = [...new Set([fy, current, current - 1])].sort((a, b) => b - a);
  const out: SeriesSpec[] = [];
  for (const y of ys) {
    if (y < current) out.push({ kind: 'act', year: y });
    out.push({ kind: 'bgt', year: y }, { kind: 'pln', year: y });
    if (y === current) out.push({ kind: 'act-pln', year: y });
  }
  const seen = new Set(out.map(specKey));
  return [...out, ...pastOptions(current).filter((s) => !seen.has(specKey(s)))];
}

/** A derived in-view column: another series × (1 + %), plus $ adders on chosen rows (spread evenly over the year). */
export interface Derived {
  id: string;
  base: string;
  pct: number;
  adds: Record<string, number>;
}

export function derivedOf(tree: Tree, base: (node: string) => Series | null, d: Derived): (node: string) => Series | null {
  const addOf = (node: string): number => {
    const n = tree.nodes.get(node);
    if (!n) return 0;
    return (d.adds[node] ?? 0) + n.children.reduce((t, c) => t + addOf(c), 0);
  };
  return (node) => {
    const b = base(node);
    if (!b) return null;
    const add = addOf(node) / 12;
    return b.map((v) => v * (1 + d.pct) + add);
  };
}

export const derivedLabel = (d: Derived, baseLabel: string) => {
  const parts = [d.pct ? `${d.pct > 0 ? '+' : '−'}${Math.abs(d.pct * 100).toFixed(1)}%` : '', Object.keys(d.adds).length ? '+ adders' : ''].filter(Boolean);
  return `${baseLabel}${parts.length ? ` ${parts.join(' ')}` : ''}`;
};

// ---------------------------------------------------------------------------
// Margins entered on the statement
// ---------------------------------------------------------------------------

export type MarginTarget = 'gm' | 'ebitda' | 'tc';

export const MARGIN_INFO: Record<MarginTarget, { label: string; driver: 'gm_pct' | 'ebitda_pct' | 'op_pct'; cost: string }> = {
  gm: { label: 'Gross margin %', driver: 'gm_pct', cost: 'Cost of sales' },
  ebitda: { label: 'EBITDA margin %', driver: 'ebitda_pct', cost: 'Operating expenses (total)' },
  tc: { label: 'Operating margin %', driver: 'op_pct', cost: 'Operating expenses (total)' },
};

/**
 * Revenue that delivers margin `m` with today's costs held:
 * margin = (revenue + costs) / revenue  ⇒  revenue = −costs / (1 − m),
 * where costs are the (negative) lines between revenue and that margin.
 */
export function revenueForMargin(key: MarginTarget, m: number, lines: { cogs: number; opex: number; da: number }): number | null {
  const costs = key === 'gm' ? lines.cogs : key === 'ebitda' ? lines.cogs + lines.opex : lines.cogs + lines.opex + lines.da;
  if (m >= 1 || costs >= 0) return null;
  return -costs / (1 - m);
}

// ---------------------------------------------------------------------------
// Summary of changes to the basis
// ---------------------------------------------------------------------------

/** One row of the change summary: a line, subtotal or margin, full year, basis vs the plan. */
export interface BasisChange {
  key: string;
  label: string;
  basis: number;
  plan: number;
  kind: 'line' | 'total' | 'margin';
}

const SUMMARY: { key: keyof Pl; label: string; kind: 'line' | 'total' }[] = [
  { key: 'rev', label: 'Revenues', kind: 'line' },
  { key: 'cogs', label: 'Cost of sales', kind: 'line' },
  { key: 'gm', label: 'Gross margin', kind: 'total' },
  { key: 'opex', label: 'Operating expenses', kind: 'line' },
  { key: 'mkt', label: 'Marketing expenses', kind: 'line' },
  { key: 'ga', label: 'General & administrative', kind: 'line' },
  { key: 'ebitda', label: 'EBITDA', kind: 'total' },
  { key: 'da', label: 'Depreciation & amortization', kind: 'line' },
  { key: 'tc', label: 'Operating income', kind: 'total' },
  { key: 'other', label: 'Other income (expense)', kind: 'line' },
  { key: 'int', label: 'Interest & financing', kind: 'line' },
  { key: 'nibt', label: 'Net income before taxes', kind: 'total' },
  { key: 'tax', label: 'Provision for income taxes', kind: 'line' },
  { key: 'niat', label: 'Net income after taxes', kind: 'total' },
];

/**
 * Full-year income statement of the basis and of the plan as it stands, line by line, with gross,
 * EBITDA and net margins. Broken-out plans add up every unit's lines (the grand total).
 */
export function basisChanges(out: { base: Map<string, Series>; pl: Pl | null }): BasisChange[] {
  if (!out.pl) return [];
  const lines = new Map<string, Series>();
  for (const [k, s] of out.base) {
    const { node } = splitUnit(k);
    if (!(PLAN_LINES as string[]).includes(node)) continue;
    const t = lines.get(node) ?? Array.from({ length: 12 }, () => 0);
    s.forEach((v, i) => (t[i] += v));
    lines.set(node, t);
  }
  const base = statementOf(lines);
  const fy = (x: Series) => x.reduce((a, b) => a + b, 0);
  const rows: BasisChange[] = SUMMARY.map((r) => ({ key: r.key, label: r.label, basis: fy(base[r.key]), plan: fy(out.pl![r.key]), kind: r.kind }));
  const of = (rev: number, v: number) => (Math.abs(rev) > 0.5 ? v / rev : 0);
  const at = (k: keyof Pl) => rows.find((r) => r.key === k)!;
  for (const [k, label] of [['gm', 'Gross margin %'], ['ebitda', 'EBITDA margin %'], ['niat', 'Net margin %']] as const)
    rows.push({ key: `pct:${k}`, label, basis: of(at('rev').basis, at(k).basis), plan: of(at('rev').plan, at(k).plan), kind: 'margin' });
  return rows;
}
