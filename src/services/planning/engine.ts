/**
 * The planning engine: baseline + assumptions → plan.
 *
 * Inputs are never mutated: a plan is recalculated from its frozen baseline
 * by replaying its assumptions in order. Each assumption becomes one of
 *
 * - an **override**: an explicit value on an account (a hierarchy leaf);
 * - a **target**: an explicit value on a line or group, shared among its
 *   accounts by an allocation method;
 * - a **driver**: a margin / ratio rule that sets the target of the line it
 *   drives (e.g. Gross margin % → Cost of sales) from the lines upstream of
 *   it, re-evaluated whenever they change;
 * - a **revert**, which clears overrides, targets and drivers.
 *
 * Reconciliation is top-down, one period at a time. A node with a target
 * gives its accounts that amount: children that are explicitly set (an
 * override, their own target, or nothing left free beneath them) keep their
 * values, and the remainder is shared among the free children by the
 * allocation method. When nothing is free the shortfall is reported as an
 * unresolved difference — explicit values are never silently overwritten.
 *
 * Periods up to `actualsThrough` show actuals (read-only); periods outside
 * the planning horizon keep their baseline.
 */
import { plOf, type Base, type Pl } from '@/services/analysis/calc';
import type { BaseKey } from '@/services/analysis/model';

import { periodsText, pp } from './calendar';
import {
  allocWeights,
  balancePath,
  distributeTotal,
  round2,
  splitRounded,
  type AllocSpec,
  type HistoryView,
  type MonthMethod,
  type MonthParams,
} from './distribute';
import type { Series } from './history';
import { CURRENT_EARNINGS, OPEX_GROUP, PLAN_LINES, subtree, type Tree } from './structure';

// ---------------------------------------------------------------------------
// Assumptions
// ---------------------------------------------------------------------------

export type AssumptionKind = 'set' | 'pct' | 'delta' | 'driver' | 'revert';
export type Basis = 'current' | 'baseline' | 'py';
export type DriverKey = 'rev_growth' | 'gm_pct' | 'cogs_pct' | 'opex_pct' | 'ebitda_pct' | 'op_pct';

export interface Assumption {
  id: string;
  seq: number;
  kind: AssumptionKind;
  node: string;
  /** Fiscal periods (1–12) it applies to. */
  periods: number[];
  /** "each": per period; "total": a total over the periods, distributed by `monthMethod`. */
  mode: 'each' | 'total';
  /** $ for set/delta, a fraction for pct (0.1 = +10%) and drivers (0.32 = 32%). */
  value: number;
  basis: Basis;
  monthMethod?: MonthMethod;
  monthParams?: MonthParams;
  alloc?: AllocSpec;
  driver?: DriverKey;
  label?: string;
  note?: string;
  createdBy: string;
  createdAt: string;
  removedAt?: string;
  removedBy?: string;
}

export interface DriverDef {
  key: DriverKey;
  label: string;
  /** The line or group whose value the driver calculates. */
  node: string;
  /** Lines it reads. */
  inputs: string[];
  formula: string;
}

/**
 * Margin and ratio drivers, defined with the reporting subtotals
 * (services/analysis/calc.ts `plOf`): Gross margin = Revenues + Cost of sales;
 * EBITDA = Gross margin + Operating + Marketing + G&A; Operating income
 * (terminal contribution) = EBITDA + D&A. Costs carry the model's negative sign.
 */
export const DRIVERS: Record<DriverKey, DriverDef> = {
  rev_growth: { key: 'rev_growth', label: 'Revenue growth % vs prior year', node: 'rev', inputs: [], formula: 'Revenues = prior-year revenues × (1 + growth)' },
  gm_pct: { key: 'gm_pct', label: 'Gross margin %', node: 'cogs', inputs: ['rev'], formula: 'Cost of sales = −Revenues × (1 − GM%)' },
  cogs_pct: { key: 'cogs_pct', label: 'Cost of sales % of revenue', node: 'cogs', inputs: ['rev'], formula: 'Cost of sales = −Revenues × COGS%' },
  opex_pct: { key: 'opex_pct', label: 'Operating expenses % of revenue', node: OPEX_GROUP, inputs: ['rev'], formula: 'Operating + Marketing + G&A = −Revenues × Opex%' },
  ebitda_pct: { key: 'ebitda_pct', label: 'EBITDA margin %', node: OPEX_GROUP, inputs: ['rev', 'cogs'], formula: 'Operating + Marketing + G&A = Revenues × EBITDA% − Gross margin' },
  op_pct: {
    key: 'op_pct',
    label: 'Operating margin % (EBITDA − D&A)',
    node: OPEX_GROUP,
    inputs: ['rev', 'cogs', 'da'],
    formula: 'Operating + Marketing + G&A = Revenues × OpM% − D&A − Gross margin',
  },
};

/** Driven value for one period from its inputs (linear in them, so totals follow the same formula). */
function driven(d: DriverKey, r: number, v: { rev: number; cogs: number; da: number; pyRev: number }): number {
  switch (d) {
    case 'rev_growth':
      return v.pyRev * (1 + r);
    case 'gm_pct':
      return -v.rev * (1 - r);
    case 'cogs_pct':
      return -v.rev * r;
    case 'opex_pct':
      return -v.rev * r;
    case 'ebitda_pct':
      return v.rev * r - (v.rev + v.cogs);
    case 'op_pct':
      return v.rev * r - v.da - (v.rev + v.cogs);
  }
}

/** "P01–P03", or "every period" for the whole year. */
const inPeriods = (ps: number[]) => (periodsText(ps) === 'Full year' ? 'every period' : periodsText(ps));

// ---------------------------------------------------------------------------
// Engine input / output
// ---------------------------------------------------------------------------

export interface PlanSettings {
  /** Balance sheet: Current Earnings follows the plan's year-to-date net income. */
  linkNetIncome?: boolean;
  /** Balance sheet: this line absorbs whatever keeps assets = liabilities + equity. */
  plugLine?: string;
  /** Income statement broken out by unit (company group, company or profit-center level). */
  groupBy?: import('./org').OrgLevel;
  /** How each saved value is spread to company × profit center × GL rows (PlanDetail); default basis proportions. */
  detailSpread?: import('./detail').DetailSpread;
  /**
   * A master plan: centrally owned, with units (profit centers / companies of its break-out) planned by assigned
   * contributors. Owners (lower-case emails) edit it and review submissions; autoApply applies them on submit.
   */
  /** volumeEdits: assigned people may change their units’ driver volume (price stays the deck’s). */
  master?: { owners: string[]; autoApply: boolean; cycleId?: string; volumeEdits?: boolean };
  /**
   * Revenue from a published volume × price driver set, laid over the basis when the plan was built (frozen into its
   * baseline), and how cost of sales follows: the basis as is, each unit's basis gross margin %, one gross margin %,
   * or the set's cost deck. The detail spread takes the drivers' own company × profit center × GL mix for those rows.
   */
  drivers?: import('./drivers').DriverBasis;
  /**
   * The cycle's loaded SAP depreciation was laid over this master's D&A rows (open periods). The detail spread takes
   * the load's company × profit center mix on GL 5209201 for those rows.
   */
  depreciation?: { cycleId: string; loadedAt: string; fileName: string };
  /** Lines that started from a different basis than the plan's (Builder basis keys by statement line). */
  lineBasis?: import('./lineBasis').LineBasis;
  /** Same for the cycle's OpEx load (operating expense GLs by profit center). */
  opex?: { cycleId: string; loadedAt: string; fileName: string };
}

export interface EngineInput {
  tree: Tree;
  fy: number;
  /** Frozen baseline per leaf. */
  baseline: Map<string, Series>;
  /** Plan-year actuals per leaf (used for periods ≤ actualsThrough). */
  actual: (leaf: string) => Series;
  actualsThrough: number;
  start: number;
  end: number;
  /** History of any node, for seasonality and allocation weights. */
  history: (node: string) => HistoryView;
  assumptions: Assumption[];
  settings: PlanSettings;
}

export type Prov = 'actual' | 'outside' | 'baseline' | 'allocated' | 'override' | 'target' | 'driver' | 'sum' | 'linked' | 'plug';

export type IssueLevel = 'error' | 'warning' | 'info';

export interface Issue {
  level: IssueLevel;
  code:
    | 'unresolved'
    | 'conflict'
    | 'weights'
    | 'sign'
    | 'div-zero'
    | 'missing-history'
    | 'actualized'
    | 'bs-imbalance'
    | 'bs-plug'
    | 'bs-link'
    | 'not-met'
    | 'missing-node'
    | 'fallback'
    | 'recon';
  message: string;
  node?: string;
  periods?: number[];
  assumptions?: string[];
}

export interface PlanOutput {
  values: Map<string, Series>;
  prov: Map<string, Prov[]>;
  /** Assumption that set each explicit value (override, target, driver). */
  src: Map<string, (string | undefined)[]>;
  /** Baseline of every node (sum of its leaves). */
  base: Map<string, Series>;
  issues: Issue[];
  /** Income-statement lines, subtotals and margins (null when the plan has no income statement). */
  pl: Pl | null;
  /** Broken-out plans: each unit's statement, keyed by the unit's prefix ("CR Plant§"). */
  unitPl?: Map<string, Pl>;
}

// ---------------------------------------------------------------------------
// Constraints
// ---------------------------------------------------------------------------

type Slots<T> = (T | undefined)[];
const slots = <T>(): Slots<T> => Array.from({ length: 12 }, () => undefined);
const zeros = (): Series => Array.from({ length: 12 }, () => 0);

interface Constraints {
  fixed: Map<string, Slots<number>>;
  src: Map<string, Slots<string>>;
  alloc: Map<string, AllocSpec>;
  drivers: Map<string, Slots<Assumption>>;
  /** "total" assumptions still in force: node → [assumption, target, periods]. */
  totals: { a: Assumption; node: string; total: number; periods: number[]; superseded: boolean }[];
}

const emptyConstraints = (): Constraints => ({ fixed: new Map(), src: new Map(), alloc: new Map(), drivers: new Map(), totals: [] });

function slot<T>(map: Map<string, Slots<T>>, key: string): Slots<T> {
  let s = map.get(key);
  if (!s) map.set(key, (s = slots<T>()));
  return s;
}

/** Income-statement roots in dependency order: drivers read lines resolved before them. */
const PNL_ORDER = ['rev', 'da', 'other', 'int', 'tax', 'cogs', OPEX_GROUP];

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

interface Resolved {
  values: Map<string, Series>;
  prov: Map<string, Prov[]>;
  src: Map<string, (string | undefined)[]>;
  /** Driver targets computed this pass. */
  driverTarget: Map<string, Slots<number>>;
}

function resolve(input: EngineInput, cons: Constraints, issues: Issue[] | null): Resolved {
  const { tree, actualsThrough, start, end } = input;
  const values = new Map<string, Series>();
  const prov = new Map<string, Prov[]>();
  const src = new Map<string, (string | undefined)[]>();
  const driverTarget = new Map<string, Slots<number>>();
  for (const k of tree.nodes.keys()) {
    values.set(k, zeros());
    prov.set(k, Array.from({ length: 12 }, () => 'baseline' as Prov));
    src.set(k, slots<string>());
  }
  const base = (leaf: string, m: number) => input.baseline.get(leaf)?.[m - 1] ?? 0;
  const fixedAt = (k: string, m: number): number | undefined => driverTarget.get(k)?.[m - 1] ?? cons.fixed.get(k)?.[m - 1];
  const kids = (k: string) => tree.nodes.get(k)?.children ?? [];

  const hasFreeLeaf = (k: string, m: number): boolean => {
    const c = kids(k);
    if (!c.length) return fixedAt(k, m) === undefined;
    return c.some((x) => fixedAt(x, m) === undefined && hasFreeLeaf(x, m));
  };
  const natural = (k: string, m: number): number => {
    const f = fixedAt(k, m);
    if (f !== undefined) return f;
    const c = kids(k);
    return c.length ? c.reduce((t, x) => t + natural(x, m), 0) : base(k, m);
  };
  const set = (k: string, m: number, v: number, p: Prov, id?: string) => {
    values.get(k)![m - 1] = v;
    prov.get(k)![m - 1] = p;
    if (id) src.get(k)![m - 1] = id;
  };
  const baseOf = (k: string, m: number): number => {
    const c = kids(k);
    return c.length ? c.reduce((t, x) => t + baseOf(x, m), 0) : base(k, m);
  };
  const allocBasis = (child: string, m: number, method: AllocSpec['method']): number => {
    if (method === 'current') return natural(child, m);
    if (method === 'baseline') return baseOf(child, m);
    const h = input.history(child);
    if (method === 'py') return h.year(input.fy - 1)?.[m - 1] ?? 0;
    if (method === 'py-year') return (h.year(input.fy - 1) ?? []).reduce((a, b) => a + b, 0);
    let t = 0;
    for (let y = 1; y <= 3; y++) t += h.year(input.fy - y)?.[m - 1] ?? 0;
    return t / 3;
  };
  const allocBasisYear = (child: string, method: AllocSpec['method']): number => {
    if (method === 'baseline' || method === 'current') return Array.from({ length: 12 }, (_, i) => Math.abs(baseOf(child, i + 1))).reduce((a, b) => a + b, 0);
    const h = input.history(child);
    const years = method === 'multi-year' ? [1, 2, 3] : [1];
    return years.reduce((t, y) => t + (h.year(input.fy - y) ?? []).reduce((a, b) => a + Math.abs(b), 0), 0);
  };

  const solve = (k: string, m: number, req?: number): number => {
    const c = kids(k);
    if (m <= actualsThrough) {
      const v = c.length ? c.reduce((t, x) => t + solve(x, m), 0) : round2(input.actual(k)[m - 1] ?? 0);
      set(k, m, v, 'actual');
      return v;
    }
    if (m < start || m > end) {
      const v = c.length ? c.reduce((t, x) => t + solve(x, m), 0) : base(k, m);
      set(k, m, v, 'outside');
      return v;
    }
    const own = fixedAt(k, m);
    const ownId = driverTarget.get(k)?.[m - 1] !== undefined ? cons.drivers.get(k)?.[m - 1]?.id : cons.src.get(k)?.[m - 1];
    const ownProv: Prov = driverTarget.get(k)?.[m - 1] !== undefined ? 'driver' : c.length ? 'target' : 'override';
    if (!c.length) {
      const v = own ?? req ?? base(k, m);
      set(k, m, v, own !== undefined ? ownProv : req !== undefined ? 'allocated' : 'baseline', own !== undefined ? ownId : undefined);
      return v;
    }
    const T = own ?? req;
    if (T === undefined) {
      const v = c.reduce((t, x) => t + solve(x, m), 0);
      set(k, m, round2(v), 'sum');
      return round2(v);
    }
    const isFree = (x: string) => fixedAt(x, m) === undefined && hasFreeLeaf(x, m);
    const free = c.filter(isFree);
    const fixed = c.filter((x) => !isFree(x));
    const F = fixed.reduce((t, x) => t + solve(x, m), 0);
    let total = F;
    if (free.length) {
      const W = free.map((x) => natural(x, m));
      const delta = T - F - W.reduce((a, b) => a + b, 0);
      const spec = cons.alloc.get(k) ?? { method: 'baseline' as const };
      let wts = allocWeights(free, (x) => allocBasis(x, m, spec.method), spec);
      if (wts.fallback && spec.method !== 'custom' && spec.method !== 'equal') {
        // That month has no basis (e.g. no prior-year activity): use the accounts' annual basis.
        const annual = allocWeights(free, (x) => allocBasisYear(x, spec.method), spec);
        if (!annual.fallback) wts = annual;
      }
      const parts = splitRounded(delta, wts.w);
      free.forEach((x, i) => (total += solve(x, m, round2(W[i] + parts[i]))));
    }
    const v = round2(total);
    set(k, m, v, own !== undefined ? ownProv : 'allocated', own !== undefined ? ownId : undefined);
    return v;
  };

  // Drivers: the target of the node they drive, from lines already resolved.
  const computeDrivers = (root: string) => {
    const ds = cons.drivers.get(root);
    if (!ds?.some(Boolean)) return;
    const byA = new Map<Assumption, number[]>();
    ds.forEach((a, i) => a && byA.set(a, [...(byA.get(a) ?? []), i + 1]));
    const target = slot(driverTarget, root);
    for (const [a, open] of byA) {
      const d = a.driver!;
      const pyRev = input.history('rev').year(input.fy - 1) ?? zeros();
      const inputsAt = (m: number) => ({
        rev: values.get('rev')?.[m - 1] ?? 0,
        cogs: values.get('cogs')?.[m - 1] ?? 0,
        da: values.get('da')?.[m - 1] ?? 0,
        pyRev: pyRev[m - 1] ?? 0,
      });
      const span = a.periods.filter((m) => m >= start && m <= end);
      if (d === 'rev_growth' && span.every((m) => Math.abs(pyRev[m - 1] ?? 0) < 0.5)) {
        issues?.push({ level: 'warning', code: 'missing-history', message: `${DRIVERS[d].label}: no prior-year revenue in ${inPeriods(span)}, so revenue is planned at zero there.`, node: root, periods: open, assumptions: [a.id] });
      } else if (d !== 'rev_growth' && span.every((m) => Math.abs(inputsAt(m).rev) < 0.5)) {
        issues?.push({ level: 'warning', code: 'div-zero', message: `${DRIVERS[d].label}: revenue is zero in ${inPeriods(span)}; the ratio has nothing to apply to.`, node: root, periods: open, assumptions: [a.id] });
      }
      if (a.monthMethod === 'ratio') {
        for (const m of open) target[m - 1] = round2(driven(d, a.value, inputsAt(m)));
        continue;
      }
      // Annual (or period-total) driver: the total follows the formula; the months follow the seasonality method.
      const fullTotal = span.reduce((t, m) => t + driven(d, a.value, inputsAt(m)), 0);
      // The driven line isn't solved yet: read its actualized periods from the actuals.
      const actualOf = (k: string, m: number): number => {
        const c = kids(k);
        return c.length ? c.reduce((t, x) => t + actualOf(x, m), 0) : round2(input.actual(k)[m - 1] ?? 0);
      };
      const actualPart = span.filter((m) => m <= actualsThrough).reduce((t, m) => t + actualOf(root, m), 0);
      const current = Array.from({ length: 12 }, (_, i) => cons.fixed.get(root)?.[i] ?? natural(root, i + 1));
      const { values: months, fallback } = distributeTotal(fullTotal - actualPart, open, current, a.monthMethod ?? 'py-month', input.history(root), a.monthParams);
      if (fallback) issues?.push({ level: 'info', code: 'fallback', message: `${DRIVERS[d].label}: ${fallback}; months spread evenly.`, node: root, assumptions: [a.id] });
      for (const m of open) target[m - 1] = months[m - 1];
    }
  };

  const solveRoot = (root: string) => {
    for (let m = 1; m <= 12; m++) solve(root, m);
  };
  for (const root of PNL_ORDER) {
    if (!tree.nodes.has(root) || !tree.roots.pnl.includes(root)) continue;
    computeDrivers(root);
    solveRoot(root);
  }
  for (const root of tree.roots.bs) solveRoot(root);

  if (tree.roots.bs.length) balanceSheetLinks(input, cons, values, prov, issues);
  return { values, prov, src, driverTarget };
}

/** Net income → Current Earnings, the balancing (plug) line, and the balance check. */
function balanceSheetLinks(input: EngineInput, cons: Constraints, values: Map<string, Series>, prov: Map<string, Prov[]>, issues: Issue[] | null) {
  const { tree, actualsThrough, start, end, settings } = input;
  const open = (m: number) => m > actualsThrough && m >= start && m <= end;
  const resum = (side: string) => {
    const s = values.get(side);
    if (!s) return;
    for (let m = 1; m <= 12; m++) s[m - 1] = round2((tree.nodes.get(side)?.children ?? []).reduce((t, c) => t + values.get(c)![m - 1], 0));
  };
  const sides = tree.roots.bs;

  if (settings.linkNetIncome && tree.nodes.has(CURRENT_EARNINGS) && tree.roots.pnl.length) {
    const pl = statementOf(values);
    const ce = values.get(CURRENT_EARNINGS)!;
    let ytd = 0;
    const clashes: number[] = [];
    for (let m = 1; m <= 12; m++) {
      ytd += pl.niat[m - 1];
      if (!open(m)) continue;
      if (cons.fixed.get(CURRENT_EARNINGS)?.[m - 1] !== undefined) clashes.push(m);
      ce[m - 1] = round2(ytd);
      prov.get(CURRENT_EARNINGS)![m - 1] = 'linked';
    }
    if (clashes.length)
      issues?.push({ level: 'warning', code: 'bs-link', message: `Current Earnings follows planned net income, so values entered on it for ${periodsText(clashes)} are ignored. Turn the link off to plan it directly.`, node: CURRENT_EARNINGS, periods: clashes });
    resum(tree.nodes.get(CURRENT_EARNINGS)!.parent!);
  }

  const assets = sides.find((s) => s === 'bs:Assets');
  const others = sides.filter((s) => s !== assets);
  const gap = (m: number) => (assets ? values.get(assets)![m - 1] : 0) - others.reduce((t, s) => t + values.get(s)![m - 1], 0);

  const plug = settings.plugLine && tree.nodes.has(settings.plugLine) ? settings.plugLine : undefined;
  if (plug) {
    const onAssets = tree.nodes.get(plug)!.parent === assets;
    for (let m = 1; m <= 12; m++) {
      if (!open(m)) continue;
      const g = gap(m);
      values.get(plug)![m - 1] = round2(values.get(plug)![m - 1] + (onAssets ? -g : g));
      prov.get(plug)![m - 1] = 'plug';
    }
    resum(tree.nodes.get(plug)!.parent!);
    if (cons.fixed.get(plug)?.some((v, i) => v !== undefined && open(i + 1)))
      issues?.push({ level: 'warning', code: 'bs-plug', message: `${tree.nodes.get(plug)!.label} is the balancing line, so values entered on it are replaced by the amount that balances the sheet.`, node: plug });
  }

  if (!issues || !assets) return;
  const off = Array.from({ length: 12 }, (_, i) => i + 1).filter((m) => open(m) && Math.abs(gap(m)) > 1);
  if (off.length) {
    const worst = Math.max(...off.map((m) => Math.abs(gap(m))));
    issues.push({
      level: 'warning',
      code: 'bs-imbalance',
      message: `Assets ≠ liabilities + equity in ${inPeriods(off)} (largest gap $${Math.round(worst).toLocaleString('en-US')}). The plan has no assumptions for working capital, capex, debt or distributions; choose a balancing line or adjust balances.`,
      periods: off,
    });
  }
}

// ---------------------------------------------------------------------------
// Applying one assumption
// ---------------------------------------------------------------------------

function nodeBaseline(input: EngineInput, key: string): Series {
  const out = zeros();
  const walk = (k: string) => {
    const n = input.tree.nodes.get(k);
    if (!n) return;
    if (!n.children.length) {
      const b = input.baseline.get(k);
      if (b) for (let i = 0; i < 12; i++) out[i] += b[i];
    } else n.children.forEach(walk);
  };
  walk(key);
  return out;
}

function apply(a: Assumption, input: EngineInput, cons: Constraints, r: Resolved, issues: Issue[]) {
  const { tree, actualsThrough, start, end } = input;
  const node = a.kind === 'driver' && a.driver ? DRIVERS[a.driver].node : a.node;
  const n = tree.nodes.get(node);
  const label = a.label || n?.label || node;
  if (!n) {
    issues.push({ level: 'warning', code: 'missing-node', message: `“${label}” refers to an account that isn't in this plan (${node}); it has no effect.`, assumptions: [a.id] });
    return;
  }
  const P = a.periods.filter((m) => m >= start && m <= end);
  const actualized = P.filter((m) => m <= actualsThrough);
  const open = P.filter((m) => m > actualsThrough);
  if (!open.length) {
    issues.push({ level: 'info', code: 'actualized', message: `“${label}” only covers actualized or out-of-horizon periods (${periodsText(a.periods)}); it has no effect.`, node, assumptions: [a.id] });
    return;
  }
  if (actualized.length && a.mode === 'each' && a.kind !== 'revert')
    issues.push({ level: 'info', code: 'actualized', message: `“${label}”: ${periodsText(actualized)} are actuals and stay unchanged.`, node, periods: actualized, assumptions: [a.id] });

  if (a.kind === 'revert') {
    for (const k of subtree(tree, node)) {
      for (const m of open) {
        const f = cons.fixed.get(k);
        if (f) f[m - 1] = undefined;
        const s = cons.src.get(k);
        if (s) s[m - 1] = undefined;
        const d = cons.drivers.get(k);
        if (d) d[m - 1] = undefined;
      }
      for (const t of cons.totals) if (t.node === k && t.periods.some((m) => open.includes(m))) t.superseded = true;
    }
    return;
  }

  if (a.kind === 'driver') {
    const ds = slot(cons.drivers, node);
    const clashes = new Set<string>();
    for (const m of open) {
      const prior = cons.src.get(node)?.[m - 1];
      if (cons.fixed.get(node)?.[m - 1] !== undefined && prior) clashes.add(prior);
      if (ds[m - 1] && ds[m - 1]!.id !== a.id) clashes.add(ds[m - 1]!.id);
      ds[m - 1] = a;
      const f = cons.fixed.get(node);
      if (f) f[m - 1] = undefined;
    }
    for (const t of cons.totals) if (t.node === node && t.periods.some((m) => open.includes(m))) t.superseded = true;
    if (clashes.size)
      issues.push({
        level: 'warning',
        code: 'conflict',
        message: `${DRIVERS[a.driver!].label} drives ${n.label}, which an earlier assumption also set for ${periodsText(open)}. The later assumption wins (precedence: most recent first); remove one to clear this warning.`,
        node,
        periods: open,
        assumptions: [...clashes, a.id],
      });
    return;
  }

  const cur = r.values.get(node)!;
  const ref =
    a.basis === 'baseline' ? nodeBaseline(input, node) : a.basis === 'py' ? (input.history(node).year(input.fy - 1) ?? zeros()) : cur;
  const targets: Slots<number> = slots<number>();
  const v = a.value;

  if (a.mode === 'each') {
    for (const m of open) {
      const x = ref[m - 1];
      targets[m - 1] = round2(a.kind === 'set' ? v : a.kind === 'pct' ? x * (1 + v) : x + v);
    }
  } else if (!n.balance) {
    const refTotal = P.reduce((t, m) => t + ref[m - 1], 0);
    const total = a.kind === 'set' ? v : a.kind === 'pct' ? refTotal * (1 + v) : refTotal + v;
    const actualPart = actualized.reduce((t, m) => t + cur[m - 1], 0);
    const { values: months, fallback } = distributeTotal(total - actualPart, open, cur, a.monthMethod ?? 'current', input.history(node), a.monthParams);
    if (fallback) issues.push({ level: 'info', code: 'fallback', message: `“${label}”: ${fallback}; the change was spread evenly.`, node, assumptions: [a.id] });
    for (const m of open) targets[m - 1] = months[m - 1];
    for (const t of cons.totals) if (t.node === node && t.periods.some((m) => open.includes(m))) t.superseded = true;
    cons.totals.push({ a, node, total: round2(total), periods: P, superseded: false });
  } else {
    // A balance: the value is the balance at the last selected period; the months lead up to it.
    const last = Math.max(...P);
    const target = a.kind === 'set' ? v : a.kind === 'pct' ? ref[last - 1] * (1 + v) : ref[last - 1] + v;
    const first = Math.min(...open);
    const opening = first > 1 ? cur[first - 2] : (input.history(node).year(input.fy - 1)?.[11] ?? cur[0]);
    const method = a.monthMethod === 'step' ? 'step' : 'linear';
    const path = balancePath(target, open, opening, method);
    for (const m of open) targets[m - 1] = path[m - 1];
  }

  // Sign convention: costs are negative, revenue positive (balances positive).
  if (a.kind === 'set') {
    const py = (input.history(node).year(input.fy - 1) ?? []).reduce((t, x) => t + x, 0);
    const natural = Math.sign(py || nodeBaseline(input, node).reduce((t, x) => t + x, 0));
    if (natural && v && Math.sign(v) !== natural)
      issues.push({
        level: 'warning',
        code: 'sign',
        message: `“${label}” was entered as ${v < 0 ? 'a negative' : 'a positive'} amount, but ${n.label} normally carries ${natural < 0 ? 'negative (cost)' : 'positive'} values in the model's sign convention (revenue positive, costs negative).`,
        node,
        assumptions: [a.id],
      });
  }

  const fixed = slot(cons.fixed, node);
  const src = slot(cons.src, node);
  const ds = cons.drivers.get(node);
  const clashes = new Set<string>();
  for (const m of open) {
    if (targets[m - 1] === undefined) continue;
    if (ds?.[m - 1]) {
      clashes.add(ds[m - 1]!.id);
      ds[m - 1] = undefined;
    }
    fixed[m - 1] = targets[m - 1];
    src[m - 1] = a.id;
  }
  if (clashes.size)
    issues.push({
      level: 'warning',
      code: 'conflict',
      message: `“${label}” sets ${n.label}, which a margin driver calculates for ${periodsText(open)}. The later assumption wins (precedence: most recent first); remove one to clear this warning.`,
      node,
      periods: open,
      assumptions: [...clashes, a.id],
    });

  if (n.children.length) {
    const spec = a.alloc ?? cons.alloc.get(node) ?? { method: 'baseline' };
    if (spec.method === 'custom') {
      const t = n.children.reduce((s, c) => s + (spec.weights?.[c] ?? 0), 0);
      if (Math.abs(t - 100) > 0.01)
        issues.push({ level: 'warning', code: 'weights', message: `“${label}”: custom allocation weights total ${t.toFixed(2)}%, not 100%; they were scaled to 100%.`, node, assumptions: [a.id] });
    }
    cons.alloc.set(node, spec);
  }
  if (a.monthMethod === 'custom') {
    const t = P.reduce((s, m) => s + (a.monthParams?.weights?.[m - 1] ?? 0), 0);
    if (Math.abs(t - 100) > 0.01)
      issues.push({ level: 'warning', code: 'weights', message: `“${label}”: custom monthly percentages total ${t.toFixed(2)}%, not 100%; they were scaled to 100%.`, node, assumptions: [a.id] });
  }
}

// ---------------------------------------------------------------------------
// Statement
// ---------------------------------------------------------------------------

/** Income-statement lines, subtotals and margins from resolved line values, with the reporting `plOf`. */
export function statementOf(values: Map<string, Series>): Pl {
  const line = (k: BaseKey) => values.get(k) ?? zeros();
  const b = Object.fromEntries([...PLAN_LINES.map((k) => [k, line(k)]), ...['opexAlloc', 'mktAlloc', 'gaAlloc'].map((k) => [k, zeros()])]) as Base;
  return plOf(b, true);
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

/** Active assumptions in replay order. */
export const ordered = (as: Assumption[]) =>
  as.filter((a) => !a.removedAt).sort((x, y) => x.seq - y.seq || x.createdAt.localeCompare(y.createdAt));

export function runPlan(input: EngineInput): PlanOutput {
  const cons = emptyConstraints();
  const issues: Issue[] = [];
  for (const a of ordered(input.assumptions)) {
    const needsValues = a.kind !== 'revert' && a.kind !== 'driver';
    apply(a, input, cons, needsValues ? resolve(input, cons, null) : (undefined as unknown as Resolved), issues);
  }
  const r = resolve(input, cons, issues);

  // Explicit values the hierarchy couldn't honour.
  const unresolved = new Map<string, { periods: number[]; worst: number; ids: Set<string> }>();
  for (const [k, f] of cons.fixed) {
    f.forEach((want, i) => {
      const m = i + 1;
      if (want === undefined || m <= input.actualsThrough || m < input.start || m > input.end) return;
      if (r.prov.get(k)?.[i] === 'linked' || r.prov.get(k)?.[i] === 'plug') return;
      const got = r.values.get(k)?.[i] ?? 0;
      if (Math.abs(got - want) > 0.5) {
        const u = unresolved.get(k) ?? { periods: [], worst: 0, ids: new Set<string>() };
        u.periods.push(m);
        if (Math.abs(got - want) > Math.abs(u.worst)) u.worst = want - got;
        const id = cons.src.get(k)?.[i];
        if (id) u.ids.add(id);
        unresolved.set(k, u);
      }
    });
  }
  for (const [k, d] of r.driverTarget) {
    d.forEach((want, i) => {
      if (want === undefined) return;
      const got = r.values.get(k)?.[i] ?? 0;
      if (Math.abs(got - want) > 0.5) {
        const u = unresolved.get(k) ?? { periods: [], worst: 0, ids: new Set<string>() };
        u.periods.push(i + 1);
        if (Math.abs(got - want) > Math.abs(u.worst)) u.worst = want - got;
        const id = cons.drivers.get(k)?.[i]?.id;
        if (id) u.ids.add(id);
        unresolved.set(k, u);
      }
    });
  }
  for (const [k, u] of unresolved) {
    const label = input.tree.nodes.get(k)?.label ?? k;
    issues.push({
      level: 'error',
      code: 'unresolved',
      message: `${label} can't reach its target in ${inPeriods(u.periods)}: every account beneath it is explicitly set. Unresolved difference up to $${Math.round(Math.abs(u.worst)).toLocaleString('en-US')} (${u.worst > 0 ? 'short' : 'over'}). Release an account override or change the target.`,
      node: k,
      periods: u.periods,
      assumptions: [...u.ids],
    });
  }

  // Period totals that later edits moved away from.
  for (const t of cons.totals) {
    if (t.superseded) continue;
    const got = t.periods.reduce((s, m) => s + (r.values.get(t.node)?.[m - 1] ?? 0), 0);
    if (Math.abs(got - t.total) > 1 && !unresolved.has(t.node))
      issues.push({
        level: 'warning',
        code: 'not-met',
        message: `“${t.a.label || input.tree.nodes.get(t.node)?.label}” set ${periodsText(t.periods)} to $${Math.round(t.total).toLocaleString('en-US')}, but the plan now totals $${Math.round(got).toLocaleString('en-US')} after later per-period edits.`,
        node: t.node,
        periods: t.periods,
        assumptions: [t.a.id],
      });
  }

  // Parent-child reconciliation (a guard: resolution should always satisfy it).
  for (const n of input.tree.nodes.values()) {
    if (!n.children.length) continue;
    const off: number[] = [];
    for (let m = 1; m <= 12; m++) {
      const sum = n.children.reduce((t, c) => t + r.values.get(c)![m - 1], 0);
      if (Math.abs(sum - r.values.get(n.key)![m - 1]) > 0.02) off.push(m);
    }
    if (off.length) issues.push({ level: 'error', code: 'recon', message: `${n.label} doesn't equal the sum of its accounts in ${inPeriods(off)}.`, node: n.key, periods: off });
  }

  const base = new Map<string, Series>();
  for (const k of input.tree.nodes.keys()) base.set(k, nodeBaseline(input, k));
  return {
    values: r.values,
    prov: r.prov,
    src: r.src,
    base,
    issues: dedupe(issues),
    pl: input.tree.roots.pnl.length ? statementOf(r.values) : null,
  };
}

function dedupe(issues: Issue[]): Issue[] {
  const seen = new Set<string>();
  return issues.filter((i) => {
    const k = `${i.code}|${i.message}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Human description of an assumption, e.g. "Revenues +10.0% · Full year · Same period prior year". */
export function describe(a: Assumption, label: (node: string) => string): string {
  if (a.kind === 'driver' && a.driver) return `${DRIVERS[a.driver].label} = ${(a.value * 100).toFixed(2)}% · ${periodsText(a.periods)}`;
  const who = label(a.node);
  const when = a.mode === 'total' ? `${periodsText(a.periods)} total` : a.periods.length === 1 ? pp(a.periods[0]) : `each of ${periodsText(a.periods)}`;
  const basis = a.basis === 'baseline' ? ' of baseline' : a.basis === 'py' ? ' of prior year' : '';
  const money = (x: number) => `${x < 0 ? '−' : ''}$${Math.abs(Math.round(x)).toLocaleString('en-US')}`;
  switch (a.kind) {
    case 'set':
      return `${who} = ${money(a.value)} · ${when}`;
    case 'pct':
      return `${who} ${a.value >= 0 ? '+' : '−'}${Math.abs(a.value * 100).toFixed(2)}%${basis} · ${when}`;
    case 'delta':
      return `${who} ${a.value >= 0 ? '+' : '−'}${money(Math.abs(a.value))}${basis} · ${when}`;
    case 'revert':
      return `${who} reverted to baseline · ${periodsText(a.periods)}`;
    default:
      return who;
  }
}
