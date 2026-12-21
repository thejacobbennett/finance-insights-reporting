/**
 * Pure calculations for the analysis pages, in the analysis's
 * JS so its figures (subtotals, growth, CAGR, bridges, persistence) come out
 * the same. Every series is indexed by the window's years, oldest first.
 */
import type { DaxRow } from '../financials/runDax';

import {
  ALLOC_NODES,
  BASE_KEYS,
  BRIDGE_STEPS,
  EXPENSE_CATS,
  LINE,
  type AllocKey,
  type BaseKey,
  type ExpenseCat,
  type LineKey,
} from './model';

export type Base = Record<BaseKey | AllocKey, number[]>;
export type Pl = Record<LineKey, number[]>;

const ALL_BASE = [...BASE_KEYS, ...(Object.keys(ALLOC_NODES) as AllocKey[])];
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const zeros = (n: number) => Array.from({ length: n }, () => 0);
const add = (...s: number[][]) => s[0].map((_, i) => s.reduce((t, x) => t + x[i], 0));

/** Year-indexed base lines from {@link linesQuery}-shaped rows (FiscalYear + one column per line). */
export function toBase(rows: DaxRow[], years: number[]): Base {
  const base = Object.fromEntries(ALL_BASE.map((k) => [k, zeros(years.length)])) as Base;
  for (const r of rows) {
    const i = years.indexOf(Number(r.FiscalYear));
    if (i < 0) continue;
    for (const k of ALL_BASE) base[k][i] += num(r[k]);
  }
  return base;
}

/**
 * The fourteen P&L lines. "Without allocations" removes the allocation credits
 * from Operating, Marketing and G&A (gross cost), then rebuilds the subtotals.
 */
export function plOf(b: Base, withAllocations = true): Pl {
  const opex = withAllocations ? b.opex : b.opex.map((v, i) => v - b.opexAlloc[i]);
  const mkt = withAllocations ? b.mkt : b.mkt.map((v, i) => v - b.mktAlloc[i]);
  const ga = withAllocations ? b.ga : b.ga.map((v, i) => v - b.gaAlloc[i]);
  const gm = add(b.rev, b.cogs);
  const ebitda = add(gm, opex, mkt, ga);
  const tc = add(ebitda, b.da);
  const nibt = add(tc, b.other, b.int);
  const niat = add(nibt, b.tax);
  return { rev: b.rev, cogs: b.cogs, gm, opex, mkt, ga, ebitda, da: b.da, tc, other: b.other, int: b.int, nibt, tax: b.tax, niat };
}

/** Operating + marketing + G&A as a positive cost (cost of sales and D&A excluded). */
export const expenses = (pl: Pick<Pl, ExpenseCat>) => pl.opex.map((_, i) => -(pl.opex[i] + pl.mkt[i] + pl.ga[i]));

export interface Unit {
  name: string;
  base: Base;
  pl: Pl;
}

/** One {@link Unit} per distinct value of `column` (a bare column name such as "ProfitCenterL3"). */
export function toUnits(rows: DaxRow[], column: string, years: number[], withAllocations = true): Unit[] {
  const groups = new Map<string, DaxRow[]>();
  for (const r of rows) {
    const name = r[column];
    if (name === null || name === undefined || name === '') continue;
    const list = groups.get(String(name)) ?? [];
    list.push(r);
    groups.set(String(name), list);
  }
  return [...groups].map(([name, rs]) => {
    const base = toBase(rs, years);
    return { name, base, pl: plOf(base, withAllocations) };
  });
}

// ---------------------------------------------------------------------------
// Ratios
// ---------------------------------------------------------------------------

/** Growth on magnitudes (|to| / |from| − 1), the report's convention for costs and profits alike. */
export function growth(from: number, to: number): number | null {
  if (Math.abs(from) < 0.5) return null;
  return Math.abs(to) / Math.abs(from) - 1;
}

/** Compound annual growth over `periods` steps; only defined for two positive endpoints. */
export function cagr(from: number, to: number, periods: number): number | null {
  if (from <= 0 || to <= 0 || periods <= 0) return null;
  return (to / from) ** (1 / periods) - 1;
}

/** Line as a share of revenue; null when there is no revenue (support / cost centers). */
export const margin = (v: number, rev: number) => (rev > 0 ? v / rev : null);

/** True for units that never earn revenue in the window (cost / support centers). */
export const isSupport = (pl: Pl) => Math.max(...pl.rev) <= 0;

/** Years (after the first) in which the series rose by more than $0.005. */
export function yearsUp(series: number[]): number {
  let n = 0;
  for (let i = 1; i < series.length; i++) if (series[i] > series[i - 1] + 0.005) n++;
  return n;
}

/** |v| / |v₀| × 100 (null when the first year is zero). */
export const indexed = (s: number[]) => s.map((v) => (Math.abs(s[0]) < 0.5 ? null : (Math.abs(v) / Math.abs(s[0])) * 100));

// ---------------------------------------------------------------------------
// Bridges
// ---------------------------------------------------------------------------

export interface BridgeStep {
  label: string;
  value: number;
  /** Start and end bars; every other step floats from the running total. */
  total?: boolean;
}

/** Net income from year `a` to year `b`, explained by the change in each P&L line. */
export function netIncomeBridge(pl: Pl, a: number, b: number, labels: string[]): BridgeStep[] {
  return [
    { label: `Net income ${labels[a]}`, value: pl.niat[a], total: true },
    ...BRIDGE_STEPS.map((k) => ({ label: LINE[k].label, value: pl[k][b] - pl[k][a] })).filter((s) => Math.abs(s.value) > 1),
    { label: `Net income ${labels[b]}`, value: pl.niat[b], total: true },
  ];
}

/** Expenses from first to last year, explained by the change in each category (cost as positive). */
export function categoryBridge(pl: Pl, labels: string[]): BridgeStep[] {
  const L = labels.length - 1;
  const tot = expenses(pl);
  return [
    { label: `Expenses ${labels[0]}`, value: tot[0], total: true },
    ...EXPENSE_CATS.map((c) => ({ label: c.label, value: -(pl[c.key][L] - pl[c.key][0]) })),
    { label: `Expenses ${labels[L]}`, value: tot[L], total: true },
  ];
}

export interface StructureBucket {
  key: 'existing' | 'new' | 'closed' | 'other';
  label: string;
  units: string[];
  from: number;
  to: number;
  delta: number;
}

/**
 * Splits the expense change across units into existing (cost in both end
 * years), new (none at the start), closed (none at the end) and the rest —
 * is growth structural, or from an expanded footprint?
 */
export function structureBuckets(units: Unit[]): StructureBucket[] {
  const make = (key: StructureBucket['key'], label: string): StructureBucket => ({ key, label, units: [], from: 0, to: 0, delta: 0 });
  const b = {
    existing: make('existing', 'Existing centers'),
    new: make('new', 'New centers'),
    closed: make('closed', 'Closed centers'),
    other: make('other', 'Other'),
  };
  for (const u of units) {
    const e = expenses(u.pl);
    const v0 = e[0];
    const vL = e[e.length - 1];
    const key = v0 > 0.5 && vL > 0.5 ? 'existing' : Math.abs(v0) <= 0.5 && vL > 0.5 ? 'new' : v0 > 0.5 && Math.abs(vL) <= 0.5 ? 'closed' : 'other';
    const bucket = b[key];
    bucket.units.push(u.name);
    bucket.from += v0;
    bucket.to += vL;
    bucket.delta += vL - v0;
  }
  return Object.values(b);
}

// ---------------------------------------------------------------------------
// Expense drivers
// ---------------------------------------------------------------------------

export interface Driver {
  key: string;
  name: string;
  cat: ExpenseCat;
  /** Cost as a positive number per year (allocation credits are negative). */
  values: number[];
  delta: number;
  yearsUp: number;
}

const CAT_BY_L3: Record<string, ExpenseCat> = { '1OPERATING': 'opex', '1MARKETING': 'mkt', '1GENADMIN': 'ga' };

/** Sub-categories from {@link expenseDriversQuery} rows. */
export function toDrivers(rows: DaxRow[], years: number[]): Driver[] {
  const map = new Map<string, Driver>();
  for (const r of rows) {
    const cat = CAT_BY_L3[String(r.AccountL3Key)];
    const i = years.indexOf(Number(r.FiscalYear));
    if (!cat || i < 0) continue;
    const key = String(r.AccountL4Key);
    let d = map.get(key);
    if (!d) map.set(key, (d = { key, name: String(r.AccountL4 ?? key), cat, values: zeros(years.length), delta: 0, yearsUp: 0 }));
    d.values[i] += -num(r.v);
  }
  for (const d of map.values()) {
    d.delta = d.values[d.values.length - 1] - d.values[0];
    d.yearsUp = yearsUp(d.values);
  }
  return [...map.values()];
}

/** Per-year value arrays keyed by an id column, e.g. GL accounts from {@link driverAccountsQuery}. */
export function seriesBy(rows: DaxRow[], idCol: string, nameCol: string, years: number[], sign = 1) {
  const map = new Map<string, { id: string; name: string; values: number[]; sort: number }>();
  for (const r of rows) {
    const i = years.indexOf(Number(r.FiscalYear));
    if (i < 0) continue;
    const id = String(r[idCol]);
    let s = map.get(id);
    if (!s) map.set(id, (s = { id, name: String(r[nameCol] ?? id), values: zeros(years.length), sort: num(r.sort) }));
    s.values[i] += sign * num(r.v);
  }
  return [...map.values()];
}

// ---------------------------------------------------------------------------
// Heat map
// ---------------------------------------------------------------------------

/**
 * Background for a heat-map cell: its position between the column's min and
 * max, green above the middle, red below, stronger toward either end.
 */
export function heatColor(v: number | null, min: number, max: number): string | undefined {
  if (v === null || max - min < 1e-9) return undefined;
  const t = (v - min) / (max - min);
  const pct = Math.round(12 + Math.abs(t - 0.5) * 2 * 58);
  return `color-mix(in srgb, ${t >= 0.5 ? '#6DA064' : '#D96B6B'} ${pct}%, transparent)`;
}
