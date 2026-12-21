/**
 * Pure calculations for the Unit Economics page: profit-center economics per year, per-unit KPIs,
 * peer quartiles, the per-unit bridges, monthly fit and seasonality, and the opportunity sizing.
 * Costs are positive amounts. "Profit" is the measure picked on the page (gross margin, EBITDA, operating
 * income, net income before / after taxes): revenue less that measure's lines (see `PROFITS`), the P&L
 * Analysis definitions.
 */
import type { DaxRow } from '../financials/runDax';

import { COST_KEYS, COST_LINES, linesOf, runningKeys, UNITS, UNIT_KEYS, type CostKey, type PcBasis, type ProfitDef, type VolumeUnit } from './model';

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const zeroCosts = (): Record<CostKey, number> => Object.fromEntries(COST_KEYS.map((k) => [k, 0])) as Record<CostKey, number>;
const zeroVol = (): Record<VolumeUnit, number> => ({ gal: 0, bbl: 0, ton: 0 });
export const div = (a: number, b: number) => (Math.abs(b) > 1e-9 ? a / b : null);

// ---------------------------------------------------------------------------
// Profit centers per year
// ---------------------------------------------------------------------------

export interface PcYear {
  pc: string;
  company: string;
  /** Summit Ridge PC Standard Hierarchy levels 3 and 4 ('' when the profit center isn't in it). */
  division: string;
  rollup: string;
  year: number;
  rev: number;
  cost: Record<CostKey, number>;
  /** G&A section (positive), for G&A per customer. */
  ga: number;
  vol: Record<VolumeUnit, number>;
  inv: number;
  /** Sold-to / ship-to customer counts summed over the periods with sales. */
  sold: number;
  ship: number;
  /** Sales order amounts without freight. */
  sales: number;
  /** Periods with sales. */
  mo: number;
}

/** Rows of {@link annualQuery} as profit-center years (costs made positive). */
export function toPcYears(rows: DaxRow[]): PcYear[] {
  return rows
    .filter((r) => r.ProfitCenter !== null && r.ProfitCenter !== undefined && r.ProfitCenter !== '')
    .map((r) => {
      const cost = zeroCosts();
      for (const k of COST_KEYS) cost[k] = -num(r[k]);
      const vol = zeroVol();
      for (const u of UNIT_KEYS) vol[u] = num(r[u]);
      return {
        pc: String(r.ProfitCenter),
        company: String(r.CompanyNameWithCode ?? ''),
        division: String(r.ProfitCenterL3 ?? ''),
        rollup: String(r.ProfitCenterL4 ?? ''),
        year: Number(r.FiscalYear),
        rev: num(r.rev),
        cost,
        ga: -num(r.ga),
        vol,
        inv: num(r.inv),
        sold: num(r.sold),
        ship: num(r.ship),
        sales: num(r.sales),
        mo: num(r.mo),
      };
    });
}

/** Share of the largest profit center's volume below which a profit center doesn't count as selling volume. */
export const MATERIAL_SHARE = 0.01;

/**
 * Profit centers that sold volume each year: at least {@link MATERIAL_SHARE} of the largest peer's
 * volume in that unit. Keeps service centers and overheads with a handful of units (and millions of
 * revenue) from swamping the per-unit figures.
 */
export function materialSet(peers: PcYear[], unit: VolumeUnit): Map<number, Set<string>> {
  const max = new Map<number, number>();
  for (const r of peers) max.set(r.year, Math.max(max.get(r.year) ?? 0, r.vol[unit]));
  const out = new Map<number, Set<string>>();
  for (const r of peers) {
    const floor = Math.max((max.get(r.year) ?? 0) * MATERIAL_SHARE, 1e-9);
    if (r.vol[unit] >= floor) {
      if (!out.has(r.year)) out.set(r.year, new Set());
      out.get(r.year)!.add(r.pc);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Economics of a set of profit centers
// ---------------------------------------------------------------------------

export interface Econ {
  pcs: number;
  volume: number;
  rev: number;
  cost: Record<CostKey, number>;
  /** The measure's lines added up (revenue − profit). */
  costTotal: number;
  /** Revenue less the measure's lines. */
  profit: number;
  ga: number;
  inv: number;
  /** Average monthly sold-to customers (summed over profit centers). */
  customers: number;
  /** Average monthly ship-to locations. */
  locations: number;
  sales: number;
}

export const EMPTY: Econ = { pcs: 0, volume: 0, rev: 0, cost: zeroCosts(), costTotal: 0, profit: 0, ga: 0, inv: 0, customers: 0, locations: 0, sales: 0 };

export function aggregate(rows: PcYear[], unit: VolumeUnit, measure: ProfitDef): Econ {
  const cost = zeroCosts();
  let volume = 0, rev = 0, ga = 0, inv = 0, customers = 0, locations = 0, sales = 0;
  for (const r of rows) {
    volume += r.vol[unit];
    rev += r.rev;
    ga += r.ga;
    inv += r.inv;
    sales += r.sales;
    if (r.mo > 0) {
      customers += r.sold / r.mo;
      locations += r.ship / r.mo;
    }
    for (const k of COST_KEYS) cost[k] += r.cost[k];
  }
  const costTotal = measure.lines.reduce((s, k) => s + cost[k], 0);
  return { pcs: new Set(rows.map((r) => r.pc)).size, volume, rev, cost, costTotal, profit: rev - costTotal, ga, inv, customers, locations, sales };
}

/** Several economics added together (e.g. every peer profit center: their company's figure). */
export function combine(list: Econ[]): Econ {
  const cost = zeroCosts();
  for (const e of list) for (const k of COST_KEYS) cost[k] += e.cost[k];
  const sum = (f: (e: Econ) => number) => list.reduce((s, e) => s + f(e), 0);
  return {
    pcs: sum((e) => e.pcs),
    volume: sum((e) => e.volume),
    rev: sum((e) => e.rev),
    cost,
    costTotal: sum((e) => e.costTotal),
    profit: sum((e) => e.profit),
    ga: sum((e) => e.ga),
    inv: sum((e) => e.inv),
    customers: sum((e) => e.customers),
    locations: sum((e) => e.locations),
    sales: sum((e) => e.sales),
  };
}

export const perUnitOf = (e: Econ, v: number) => div(v, e.volume);
export const revPerUnit = (e: Econ) => perUnitOf(e, e.rev);
export const costPerUnit = (e: Econ) => perUnitOf(e, e.costTotal);
export const profitPerUnit = (e: Econ) => perUnitOf(e, e.profit);
/** Operating, marketing and G&A (the cost-to-serve lines other than cost of sales), whatever the measure. */
export const operatingRunning = (e: Pick<Econ, 'cost'>) => (['people', 'plant', 'contract', 'office', 'corp'] as CostKey[]).reduce((s, k) => s + e.cost[k], 0);

/** A profit center's economics for the latest year, with the year before. */
export interface PcEcon {
  pc: string;
  company: string;
  e: Econ;
  prev?: Econ;
}

/** Everything the page shows, for one unit and basis. Arrays are indexed by the window's years. */
export interface UnitData {
  unit: VolumeUnit;
  /** The profit measure reported per unit. */
  profit: ProfitDef;
  years: number[];
  /** The scope's profit centers counted in the per-unit figures. */
  scope: Econ[];
  /** The scope's profit centers left out (no or little volume) — only under the "volume" basis. */
  excluded: Econ[];
  /** Counted profit centers in scope, latest year. */
  pcs: PcEcon[];
  /** Counted profit centers among the peers (the companies selected, every profit center), latest year. */
  peers: PcEcon[];
  /** Counted profit centers per year (for the monthly query). */
  counted: Map<number, Set<string>>;
  /** The scope's profit-center years behind `scope` (every year), for the breakdowns by division, rollup and plant. */
  rows: PcYear[];
}

export function unitData(scopeRows: PcYear[], peerRows: PcYear[], years: number[], unit: VolumeUnit, basis: PcBasis, profit: ProfitDef): UnitData {
  const counted = materialSet(peerRows, unit);
  const isCounted = (r: PcYear) => counted.get(r.year)?.has(r.pc) ?? false;
  const yearRows = (rows: PcYear[], y: number) => rows.filter((r) => r.year === y);
  const rows = scopeRows.filter((r) => years.includes(r.year) && (basis === 'all' || isCounted(r)));
  const scope = years.map((y) => aggregate(yearRows(rows, y), unit, profit));
  const excluded = years.map((y) => (basis === 'all' ? EMPTY : aggregate(yearRows(scopeRows, y).filter((r) => !isCounted(r)), unit, profit)));
  const L = years.length - 1;
  const byPc = (rows: PcYear[]): PcEcon[] => {
    const last = rows.filter((r) => r.year === years[L] && isCounted(r));
    return last.map((r) => {
      const prior = rows.filter((p) => p.pc === r.pc && p.year === years[L - 1] && isCounted(p));
      return { pc: r.pc, company: r.company, e: aggregate([r], unit, profit), prev: prior.length ? aggregate(prior, unit, profit) : undefined };
    });
  };
  return { unit, profit, years, scope, excluded, pcs: byPc(scopeRows), peers: byPc(peerRows), counted, rows };
}

// ---------------------------------------------------------------------------
// Statistics
// ---------------------------------------------------------------------------

/** Linear-interpolated quantile of `values` (q in 0–1); null when empty. */
export function quantile(values: number[], q: number): number | null {
  const s = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!s.length) return null;
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export interface Fit {
  slope: number;
  intercept: number;
  r: number;
  /** Volume at which the fitted profit is zero. */
  breakEven: number | null;
}

/** Least-squares line through (x, y) with its correlation; null with fewer than four points. */
export function fit(points: { x: number; y: number }[]): Fit | null {
  if (points.length < 4) return null;
  const n = points.length;
  const mx = points.reduce((s, p) => s + p.x, 0) / n;
  const my = points.reduce((s, p) => s + p.y, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (const p of points) {
    sxy += (p.x - mx) * (p.y - my);
    sxx += (p.x - mx) ** 2;
    syy += (p.y - my) ** 2;
  }
  if (sxx === 0 || syy === 0) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  return { slope, intercept, r: sxy / Math.sqrt(sxx * syy), breakEven: slope > 0 ? -intercept / slope : null };
}

// ---------------------------------------------------------------------------
// Bridges
// ---------------------------------------------------------------------------

export interface Step {
  label: string;
  value: number;
  total?: boolean;
}

/** Profit per unit from year a to year b: the change in revenue per unit, then each of the measure's lines per unit. */
export function perUnitBridge(a: Econ, b: Econ, labels: [string, string], measure: ProfitDef): Step[] {
  const ea = profitPerUnit(a);
  const eb = profitPerUnit(b);
  if (ea === null || eb === null) return [];
  return [
    { label: labels[0], value: ea, total: true },
    { label: 'Revenue per unit', value: (revPerUnit(b) ?? 0) - (revPerUnit(a) ?? 0) },
    ...linesOf(measure).map((c) => ({ label: c.label, value: -((perUnitOf(b, b.cost[c.key]) ?? 0) - (perUnitOf(a, a.cost[c.key]) ?? 0)) })),
    { label: labels[1], value: eb, total: true },
  ];
}

/** Revenue per unit down to profit per unit through each of the measure's lines (the cost-to-serve waterfall). */
export function costToServe(e: Econ, measure: ProfitDef): Step[] {
  const rev = revPerUnit(e);
  const eb = profitPerUnit(e);
  if (rev === null || eb === null) return [];
  return [
    { label: 'Revenue', value: rev, total: true },
    ...linesOf(measure).map((c) => ({ label: c.label, value: -(perUnitOf(e, e.cost[c.key]) ?? 0) })),
    { label: measure.label, value: eb, total: true },
  ];
}

// ---------------------------------------------------------------------------
// Months
// ---------------------------------------------------------------------------

export interface Month {
  year: number;
  /** 1–12 (July = 1). */
  period: number;
  rev: number;
  cost: Record<CostKey, number>;
  vol: Record<VolumeUnit, number>;
  inv: number;
}

export const monthProfit = (m: Month, measure: ProfitDef) => m.rev - measure.lines.reduce((s, k) => s + m.cost[k], 0);
export const monthRunning = (m: Month, measure: ProfitDef) => runningKeys(measure).reduce((s, k) => s + m.cost[k], 0);

/**
 * {@link monthlyQuery} rows summed per year and period. `keep(pc, year)` drops rows of profit centers
 * not counted that year (rows without a profit center column are always kept).
 */
export function toMonths(rows: DaxRow[], keep?: (pc: string, year: number) => boolean): Month[] {
  const out = new Map<string, Month>();
  for (const r of rows) {
    const key = String(r.FiscalYearPeriod ?? '');
    if (!/^\d{7}$/.test(key)) continue;
    const year = Number(key.slice(0, 4));
    const period = Number(key.slice(4));
    if (period < 1 || period > 12) continue;
    if (keep && r.ProfitCenter !== undefined && !keep(String(r.ProfitCenter), year)) continue;
    const m = out.get(key) ?? { year, period, rev: 0, cost: zeroCosts(), vol: zeroVol(), inv: 0 };
    m.rev += num(r.rev);
    for (const k of COST_KEYS) m.cost[k] += -num(r[k]);
    for (const u of UNIT_KEYS) m.vol[u] += num(r[u]);
    m.inv += num(r.inv);
    out.set(key, m);
  }
  return [...out.values()];
}

/** A year's months in fiscal order (null where the period has no data yet). */
export function yearMonths(months: Month[], year: number): (Month | null)[] {
  return Array.from({ length: 12 }, (_, i) => months.find((m) => m.year === year && m.period === i + 1) ?? null);
}

export type SeasonKind = 'Seasonal' | 'Moves with sales' | 'Partly variable' | 'Flat all year' | 'Steady';

export interface SeasonRow {
  key: 'rev' | CostKey | 'profit';
  label: string;
  values: (number | null)[];
  total: number;
  /** Average peak month vs average off-season month. */
  peakAvg: number;
  offAvg: number;
  change: number | null;
  kind?: SeasonKind;
}

export interface Seasonality {
  /** Period indexes (0–11) of the peak months: the five with the most volume. */
  peak: number[];
  rows: SeasonRow[];
}

export const PEAK_MONTHS = 5;

/** Each line month by month, with the peak months against the rest (needs eight months of data). */
export function seasonality(months: (Month | null)[], unit: VolumeUnit, measure: ProfitDef): Seasonality | null {
  const have = months.map((m, i) => ({ m, i })).filter((x): x is { m: Month; i: number } => x.m !== null);
  if (have.length < 8) return null;
  const peak = [...have].sort((a, b) => b.m.vol[unit] - a.m.vol[unit]).slice(0, PEAK_MONTHS).map((x) => x.i).sort((a, b) => a - b);
  const row = (key: SeasonRow['key'], label: string, get: (m: Month) => number): SeasonRow => {
    const values = months.map((m) => (m ? get(m) : null));
    const pk = have.filter((x) => peak.includes(x.i)).map((x) => get(x.m));
    const off = have.filter((x) => !peak.includes(x.i)).map((x) => get(x.m));
    const peakAvg = pk.reduce((s, v) => s + v, 0) / (pk.length || 1);
    const offAvg = off.reduce((s, v) => s + v, 0) / (off.length || 1);
    return { key, label, values, total: have.reduce((s, x) => s + get(x.m), 0), peakAvg, offAvg, change: Math.abs(offAvg) > 0.5 ? peakAvg / offAvg - 1 : null };
  };
  const rev = row('rev', 'Revenue', (m) => m.rev);
  rev.kind = (rev.change ?? 0) >= 0.5 ? 'Seasonal' : 'Steady';
  const costs = linesOf(measure).map((c) => {
    const r = row(c.key, c.label, (m) => m.cost[c.key]);
    const ch = r.change ?? 0;
    const revCh = rev.change ?? 0;
    r.kind = revCh > 0.25 && ch >= revCh * 0.6 ? 'Moves with sales' : Math.abs(ch) < 0.25 ? 'Flat all year' : 'Partly variable';
    return r;
  });
  return { peak, rows: [rev, ...costs, row('profit', measure.label, (m) => monthProfit(m, measure))] };
}

// ---------------------------------------------------------------------------
// KPIs
// ---------------------------------------------------------------------------

export type KpiGroup = 'headline' | 'revenue' | 'cost';
export type KpiFormat = 'unit' | 'pct' | 'dollars' | 'volume';

export interface KpiDef {
  key: string;
  /** The label for a unit and profit measure, e.g. "EBITDA per gallon". */
  label: (u: VolumeUnit, p: ProfitDef) => string;
  group: KpiGroup;
  /** True when a higher value is better. */
  up: boolean;
  format: KpiFormat;
  value: (e: Econ, prev?: Econ) => number | null;
  /** Formula, for the help panel and the tree. */
  formula: string;
  /** The dollar value of a one-step improvement on today's base, with the step's text. */
  move?: (e: Econ, u: VolumeUnit) => { step: string; value: number } | null;
  /** Comparing profit centers on it is not meaningful (e.g. corporate charges). */
  noPeers?: boolean;
  /**
   * A cost line some profit centers don't carry (a site's people or plant costs booked on one of its
   * profit centers): profit centers with none are not comparable and are left out of the peer figures.
   */
  skipZero?: boolean;
}

const per = (u: VolumeUnit) => UNITS[u].singular;
const growthOf = (a: number, b: number | undefined) => (b !== undefined && Math.abs(b) > 1e-9 ? a / b - 1 : null);
/** Contribution per unit (revenue − cost of sales), what a unit of volume adds to profit. */
export const contribution = (e: Econ) => perUnitOf(e, e.rev - e.cost.cogs);
const perUnitMove = (e: Econ, u: VolumeUnit) => ({ step: UNITS[u].stepText, value: UNITS[u].step * e.volume });

export const KPIS: KpiDef[] = [
  { key: 'rev', label: (u) => `Revenue per ${per(u)}`, group: 'headline', up: true, format: 'unit', value: revPerUnit, formula: 'All revenue ÷ volume sold', move: perUnitMove },
  { key: 'cost', label: (u, p) => `${p.costLabel} per ${per(u)}`, group: 'headline', up: false, format: 'unit', value: costPerUnit, formula: 'The profit measure’s lines (for EBITDA: cost of sales + Operating, Marketing and G&A incl. allocations, before D&A) ÷ volume', move: perUnitMove },
  { key: 'profit', label: (u, p) => `${p.label} per ${per(u)}`, group: 'headline', up: true, format: 'unit', value: profitPerUnit, formula: 'Revenue per unit − the cost per unit above', move: perUnitMove },
  {
    key: 'volYoY',
    label: () => 'Volume vs last year',
    group: 'revenue',
    up: true,
    format: 'pct',
    value: (e, p) => growthOf(e.volume, p?.volume),
    formula: 'Volume this year ÷ volume last year − 1',
    move: (e) => {
      const c = contribution(e);
      return c === null ? null : { step: '1% more volume', value: 0.01 * e.volume * c };
    },
  },
  {
    key: 'custYoY',
    label: () => 'Customers vs last year',
    group: 'revenue',
    up: true,
    format: 'pct',
    value: (e, p) => growthOf(e.customers, p?.customers),
    formula: 'Average monthly sold-to customers ÷ last year − 1',
    move: (e) => (e.customers > 0 ? { step: '1% more customers', value: 0.01 * (e.rev - e.cost.cogs) } : null),
  },
  {
    key: 'gm',
    label: (u) => `Gross margin per ${per(u)}`,
    group: 'revenue',
    up: true,
    format: 'unit',
    value: contribution,
    formula: '(Revenue − cost of sales) ÷ volume: price and product cost together',
    move: perUnitMove,
  },
  { key: 'revCust', label: () => 'Revenue per customer', group: 'revenue', up: true, format: 'dollars', value: (e) => div(e.rev, e.customers), formula: 'Revenue ÷ average monthly sold-to customers' },
  { key: 'revInv', label: () => 'Revenue per invoice', group: 'revenue', up: true, format: 'dollars', value: (e) => div(e.rev, e.inv), formula: 'Revenue ÷ invoices', move: (e) => (e.inv > 0 ? { step: '$10 an invoice', value: 10 * e.inv } : null) },
  { key: 'cogs', label: (u) => `Cost of sales per ${per(u)}`, group: 'cost', up: false, format: 'unit', value: (e) => perUnitOf(e, e.cost.cogs), formula: 'Cost of sales ÷ volume', move: perUnitMove },
  { key: 'people', label: (u) => `People cost per ${per(u)}`, group: 'cost', up: false, format: 'unit', value: (e) => perUnitOf(e, e.cost.people), formula: 'Salaries + employee taxes, benefits & expenses ÷ volume', move: perUnitMove, skipZero: true },
  { key: 'plant', label: (u) => `Plant & throughput per ${per(u)}`, group: 'cost', up: false, format: 'unit', value: (e) => perUnitOf(e, e.cost.plant), formula: 'Rental & throughput, utilities, repairs, fuel, chemicals … ÷ volume', move: perUnitMove, skipZero: true },
  { key: 'volInv', label: (u) => `${UNITS[u].plural[0].toUpperCase()}${UNITS[u].plural.slice(1)} per invoice`, group: 'cost', up: true, format: 'volume', value: (e) => div(e.volume, e.inv), formula: 'Volume ÷ invoices: the average order (the drop size)' },
  {
    key: 'costInv',
    label: () => 'Running cost per invoice',
    group: 'cost',
    up: false,
    format: 'dollars',
    value: (e) => div(operatingRunning(e), e.inv),
    formula: 'Operating, Marketing and G&A expenses (cost to serve less cost of sales) ÷ invoices',
    move: (e) => (e.inv > 0 ? { step: '$10 an invoice', value: 10 * e.inv } : null),
    skipZero: true,
  },
  { key: 'gaCust', label: () => 'G&A per customer', group: 'cost', up: false, format: 'dollars', value: (e) => div(e.ga, e.customers), formula: 'General & administrative expenses ÷ average monthly sold-to customers', move: (e) => (e.customers > 0 ? { step: '$10 a customer', value: 10 * e.customers } : null), skipZero: true },
  { key: 'corp', label: (u) => `Management fees & allocations per ${per(u)}`, group: 'cost', up: false, format: 'unit', value: (e) => perUnitOf(e, e.cost.corp), formula: 'Management fees + allocations ÷ volume (set by corporate)', move: perUnitMove, noPeers: true },
];

export const KPI = Object.fromEntries(KPIS.map((k) => [k.key, k])) as Record<string, KpiDef>;

export interface PeerStats {
  median: number | null;
  /** The best-quartile threshold: the 75th percentile where higher is better, the 25th where lower is. */
  best: number | null;
  min: number | null;
  max: number | null;
  n: number;
}

/** A profit center's value for the peer figures (null when it isn't comparable). */
export function peerValue(def: KpiDef, p: Pick<PcEcon, 'e' | 'prev'>): number | null {
  const v = def.value(p.e, p.prev);
  return v === null || !Number.isFinite(v) || (def.skipZero && Math.abs(v) < 1e-9) ? null : v;
}

export function peerStats(def: KpiDef, peers: PcEcon[]): PeerStats {
  const vals = peers.map((p) => peerValue(def, p)).filter((v): v is number => v !== null);
  return {
    median: quantile(vals, 0.5),
    best: quantile(vals, def.up ? 0.75 : 0.25),
    min: vals.length ? Math.min(...vals) : null,
    max: vals.length ? Math.max(...vals) : null,
    n: vals.length,
  };
}

export type Verdict = 'Ahead' | 'In line' | 'Behind';

/** Against the profit centers: better than the best quartile = Ahead; better than the median = In line. */
export function verdict(def: KpiDef, v: number | null, s: PeerStats): Verdict | null {
  if (v === null || s.best === null || s.median === null) return null;
  const better = (a: number, b: number) => (def.up ? a >= b : a <= b);
  return better(v, s.best) ? 'Ahead' : better(v, s.median) ? 'In line' : 'Behind';
}

/** Rank (1 = best) of `v` among the peers' values. */
export function rankOf(def: KpiDef, v: number | null, peers: PcEcon[]): number | null {
  if (v === null) return null;
  const vals = peers.map((p) => peerValue(def, p)).filter((x): x is number => x !== null);
  return 1 + vals.filter((x) => (def.up ? x > v + 1e-12 : x < v - 1e-12)).length;
}

// ---------------------------------------------------------------------------
// Opportunity
// ---------------------------------------------------------------------------

/** What the gaps are sized to: the peers' median, or their best quartile. */
export type Target = 'median' | 'best';

export interface Lever {
  key: string;
  label: string;
  kpi: KpiDef;
  /** The scope's value today. */
  today: number | null;
  /** The peer threshold the gap is sized to. */
  target: number | null;
  /** Profit centers in scope short of the threshold. */
  behind: number;
  /** Profit centers in scope that carry the line (are compared). */
  of: number;
  value: number;
  /** `value` by profit center (those short of the threshold), for the breakdowns. */
  byPc: Map<string, number>;
}

/** Per-unit KPIs for the cost lines without their own KPI card. */
const lineKpi = (key: CostKey): KpiDef => {
  const label = COST_LINES.find((c) => c.key === key)!.label;
  return { key, label: (u: VolumeUnit) => `${label} per ${per(u)}`, group: 'cost', up: false, format: 'unit', value: (e) => perUnitOf(e, e.cost[key]), formula: `${label} ÷ volume`, skipZero: true };
};

/** The cost lines a profit center runs: separate lines of the P&L, so their values add up. */
const COST_LEVERS: { key: string; label: string; kpi: KpiDef }[] = [
  { key: 'people', label: 'People', kpi: KPI.people },
  { key: 'plant', label: 'Plants, rent & throughput', kpi: KPI.plant },
  { key: 'contract', label: 'Contract services', kpi: lineKpi('contract') },
  { key: 'office', label: 'Office, insurance, other', kpi: lineKpi('office') },
];

function sizeLever(d: UnitData, l: { key: string; label: string; kpi: KpiDef }, target: Target): Lever {
  const s = peerStats(l.kpi, d.peers);
  const t = target === 'best' ? s.best : s.median;
  let value = 0;
  let behind = 0;
  let of = 0;
  const byPc = new Map<string, number>();
  for (const p of d.pcs) {
    const v = peerValue(l.kpi, p);
    if (v === null || t === null) continue;
    of++;
    const gap = l.kpi.up ? t - v : v - t;
    if (gap > 0) {
      behind++;
      value += gap * p.e.volume;
      byPc.set(p.pc, gap * p.e.volume);
    }
  }
  return { key: l.key, label: l.label, kpi: l.kpi, today: l.kpi.value(d.scope[d.scope.length - 1]), target: t, behind, of, value, byPc };
}

/**
 * What closing each cost gap is worth a year: for every profit center in scope above the peers'
 * threshold on a line, the gap per unit × its volume. Management fees & allocations are left out
 * (corporate sets them). `margin` sizes price & product margin the same way; it is reported on its own,
 * not added, because most of it is product mix (polymer against asphalt, …).
 */
export function opportunity(d: UnitData, target: Target = 'best'): { levers: Lever[]; margin: Lever } {
  return {
    levers: COST_LEVERS.map((l) => sizeLever(d, l, target)).sort((a, b) => b.value - a.value),
    margin: sizeLever(d, { key: 'gm', label: 'Price & product margin', kpi: KPI.gm }, target),
  };
}
