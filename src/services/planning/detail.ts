/**
 * A plan at its submission grain: company × profit center × GL account × period.
 *
 * The plan is edited at account-group level (or per unit when broken out). On every save each plan value is
 * spread to the company / profit center / GL rows beneath it, by the plan's "Spread to profit center & GL by"
 * setting. "Basis proportions" (the default) runs the plan's own basis method (prior-year actuals, averages, the
 * model's Budget / Plan…) at that grain through computeBaseline, so an unchanged plan reproduces its basis row for
 * row; a +5% change becomes +5% on every row. Periods already closed in the plan year (Actual + Plan) are spread by
 * the plan year's actuals, so they reproduce the actuals exactly. The rows of a plan add up to its results.
 */
import { scopeArgs, treatas } from '@/services/financials/dax';
import { runDax, type DaxRow } from '@/services/financials/runDax';

import { computeBaseline, trailingMonths, type BaselineMethod, type BaselineParams } from './baseline';
import { closedThrough } from './calendar';
import { PNL_L2 } from './dax';
import { round2 } from './distribute';
import { emptyHistory, pnlLeafOf, type History, type Series } from './history';
import type { PlanRecord, PlanScope } from './model';
import { UNASSIGNED, UNIT_SEP, type OrgLevel } from './org';

export type DetailSpread = 'baseline' | 'py' | 'py-year' | 'multi-year' | 'equal';

export const DETAIL_SPREADS: { value: DetailSpread; label: string; help: string }[] = [
  {
    value: 'baseline',
    label: 'Basis proportions',
    help: 'Default. Each row gets the share it has of the account in the basis for the same period — the basis method run at company, profit center and GL level. An unchanged plan reproduces its basis row for row; a +5% change adds 5% to every row.',
  },
  { value: 'py', label: 'Same period last year (SPLY)', help: 'Shares each value by every row’s prior-year actual for the same period (the prior-year total when that period is empty).' },
  { value: 'py-year', label: 'Prior full-year proportions', help: 'Shares each value by every row’s share of last fiscal year’s total — the same mix in every period.' },
  { value: 'multi-year', label: 'Prior 3-year average', help: 'Shares each value by every row’s average actual for that period over the last three years.' },
  {
    value: 'equal',
    label: 'Equal',
    help: 'Every company / profit center / GL row under the account gets the same amount, whatever its size. The rows are those with basis or prior-year activity.',
  },
];

const F = 'FACT_SAP_PCA01';
const H = 'DIM_SAP_HIERARCHY_1INCSTMT';
const D = 'DATE_FISCALPERIOD';
const C = 'DIM_COMPANY';
const PC = 'DIM_SAP_HIERARCHY_PCDEMO';

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

const MEASURES = [
  // Actuals from closed books only, as the plan's own history (dax.ts pnlHistoryQuery).
  `  MEASURE ${F}[_a] = -CALCULATE(SUM(${F}[ACTUAL]), KEEPFILTERS(${F}[Closed Flag] = "1"))`,
  `  MEASURE ${F}[_b] = -SUM(${F}[BUDGET])`,
  `  MEASURE ${F}[_p] = -SUM(${F}[PLAN])`,
];

const QUARTERS = [['001', '002', '003'], ['004', '005', '006'], ['007', '008', '009'], ['010', '011', '012', '013']];

/**
 * One slice of a year at company × profit center × GL × period. A year is fetched in 12 slices (statement section ×
 * quarter): the query API silently truncates responses over 100,000 rows / 15 MB, and an all-ECC year is ~800,000 cells.
 */
export function detailSliceQuery(scope: PlanScope, fy: number, l2: string, periods: string[]): string {
  return [
    'DEFINE',
    ...MEASURES,
    'EVALUATE',
    'SUMMARIZECOLUMNS(',
    '  ' +
      [
        `${C}[COMPANY_CODE]`,
        `${PC}[RPRCTR]`,
        `${H}[RACCT]`,
        `${D}[FISCALPERIOD]`,
        `TREATAS({${fy}}, ${D}[FiscalYear])`,
        treatas([l2], `${H}[AccountL2Key]`),
        treatas(periods, `${D}[FISCALPERIOD]`),
        ...scopeArgs(scope),
        '"a", [_a]',
        '"b", [_b]',
        '"p", [_p]',
      ].join(',\n  '),
    ')',
  ].join('\n');
}

/** The year's totals per statement section, to prove the slices came back complete. */
export function detailCheckQuery(scope: PlanScope, fy: number): string {
  return [
    'DEFINE',
    ...MEASURES,
    'EVALUATE',
    `SUMMARIZECOLUMNS(${H}[AccountL2Key], TREATAS({${fy}}, ${D}[FiscalYear]), ${treatas(PNL_L2, `${H}[AccountL2Key]`)}, ${scopeArgs(scope).join(', ')}${scopeArgs(scope).length ? ', ' : ''}"a", [_a], "b", [_b], "p", [_p])`,
  ].join('\n');
}

export const companyMapQuery = () => `EVALUATE SUMMARIZECOLUMNS(${C}[COMPANY_CODE], ${C}[COMPANY_NAME], ${C}[CompanyNameWithCode], ${C}[CompanyGroup])`;
export const profitCenterMapQuery = () =>
  `EVALUATE SUMMARIZECOLUMNS(${PC}[RPRCTR], ${PC}[ProfitCenter], ${PC}[ProfitCenterL2], ${PC}[ProfitCenterL3])`;
export const glMapQuery = () =>
  `EVALUATE SUMMARIZECOLUMNS(${H}[RACCT], ${H}[MaxHierLevelValue], ${H}[AccountL2Key], ${H}[AccountL3Key], ${H}[AccountL3], ${H}[AccountL4Key], ${H}[AccountL4], ${treatas(PNL_L2, `${H}[AccountL2Key]`)})`;

// ---------------------------------------------------------------------------
// Model data at detail grain
// ---------------------------------------------------------------------------

/** Company, profit center and GL descriptions, and each GL's plan row. */
export interface DetailMaps {
  company: Map<string, { name: string; withCode: string; group: string }>;
  pc: Map<string, { name: string; l2: string; l3: string }>;
  gl: Map<string, { description: string; row: DaxRow }>;
}

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const periodOf = (r: DaxRow) => Math.min(Number(str(r.FISCALPERIOD ?? r.FiscalPeriod).replace(/\D/g, '')) || 0, 13);

export function toMaps(company: DaxRow[], pc: DaxRow[], gl: DaxRow[]): DetailMaps {
  return {
    company: new Map(company.map((r) => [str(r.COMPANY_CODE), { name: str(r.COMPANY_NAME), withCode: str(r.CompanyNameWithCode), group: str(r.CompanyGroup) }])),
    pc: new Map(pc.map((r) => [str(r.RPRCTR), { name: str(r.ProfitCenter), l2: str(r.ProfitCenterL2), l3: str(r.ProfitCenterL3) }])),
    gl: new Map(gl.map((r) => [str(r.RACCT), { description: str(r.MaxHierLevelValue), row: r }])),
  };
}

/** One detail row's identity. */
export interface DetailKey {
  company: string;
  pc: string;
  gl: string;
}
const KEY_SEP = '\u0001';
/** A detail row's identity as text (company, profit center, GL). */
export const detailKey = (k: DetailKey) => `${k.company}${KEY_SEP}${k.pc}${KEY_SEP}${k.gl}`;
const keyOf = (t: string): DetailKey => {
  const [company, pc, gl] = t.split(KEY_SEP);
  return { company, pc, gl };
};

/** The org unit a row belongs to in a broken-out plan (same values as the plan's own break-out). */
export function unitOf(level: OrgLevel, k: DetailKey, maps: DetailMaps): string {
  const co = maps.company.get(k.company);
  const pc = maps.pc.get(k.pc);
  const v = { group: co?.group, company: co?.withCode, pcl2: pc?.l2, pcl3: pc?.l3, pc: pc?.name }[level];
  return !v ? UNASSIGNED : v.replaceAll(UNIT_SEP, ' ');
}

/**
 * The model's history at detail grain, as a planning History whose "leaves" are detail rows keyed
 * "<plan row>\u0002<company>\u0001<profit center>\u0001<GL>" (the plan row includes the unit for a broken-out plan).
 * computeBaseline then runs any basis method on it unchanged.
 */
export const LEAF_SEP = '\u0002';

export function detailHistory(years: Map<number, DaxRow[]>, maps: DetailMaps, plan: Pick<PlanRecord, 'granularity' | 'settings'>, lastClosed: number): History {
  const h = emptyHistory(lastClosed);
  const level = plan.settings.groupBy;
  const bump = (map: Map<string, Map<number, Series>>, key: string, fy: number, p: number, v: number) => {
    let byYear = map.get(key);
    if (!byYear) map.set(key, (byYear = new Map()));
    let s = byYear.get(fy);
    if (!s) byYear.set(fy, (s = Array.from({ length: 12 }, () => 0)));
    s[Math.min(p, 12) - 1] += v;
  };
  for (const [fy, rows] of years) {
    const closed = closedThrough(fy, lastClosed);
    for (const r of rows) {
      const k: DetailKey = { company: str(r.COMPANY_CODE), pc: str(r.RPRCTR), gl: str(r.RACCT) };
      const gl = maps.gl.get(k.gl);
      const leaf = gl ? pnlLeafOf(gl.row, plan.granularity) : null;
      const p = periodOf(r);
      if (!leaf || p < 1) continue;
      const parent = level ? `${unitOf(level, k, maps)}${UNIT_SEP}${leaf.node}` : leaf.node;
      const key = `${parent}${LEAF_SEP}${detailKey(k)}`;
      const isClosed = p === 13 ? closed >= 12 : p <= closed;
      if (isClosed && num(r.a)) bump(h.act, key, fy, p, num(r.a));
      if (num(r.b)) bump(h.bgtLeaf, key, fy, p, num(r.b));
      if (num(r.p)) bump(h.plnLeaf, key, fy, p, num(r.p));
      if (!h.leaves.has(key)) h.leaves.set(key, { node: key, label: gl?.description ?? k.gl, sort: 0 });
    }
  }
  return h;
}

/** Fiscal years a plan's detail needs: its basis method's years, the spread's years, the plan year and the year before. */
export function detailYears(plan: Pick<PlanRecord, 'fiscalYear' | 'baselineMethod' | 'baselineParams' | 'settings'>, lastClosed: number): number[] {
  const fy = plan.fiscalYear;
  const prm = plan.baselineParams;
  const ys = new Set([fy, fy - 1]);
  const src = prm.sourceYear;
  switch (plan.baselineMethod) {
    case 'prior-year':
      ys.add(src ?? fy - 1);
      break;
    case 'multi-year':
      for (let i = 0; i < Math.max(1, Math.min(prm.years ?? 3, 5)); i++) ys.add((src ?? fy - 1) - i);
      break;
    case 'trailing':
      for (const [y] of trailingMonths({ ...emptyHistory(lastClosed) }, fy, prm.months ?? 12)) ys.add(y);
      break;
    case 'existing-plan':
    case 'actual-plan':
      ys.add(src ?? fy);
      ys.add((src ?? fy) - 1);
      break;
  }
  if ((plan.settings.detailSpread ?? 'baseline') === 'multi-year') for (let i = 1; i <= 3; i++) ys.add(fy - i);
  return [...ys].filter((y) => y > 2000).sort();
}

/** Fetches the detail history (all slices) and checks it against the year totals. */
export async function loadDetailHistory(
  plan: PlanRecord,
  lastClosed: number,
  progress?: (msg: string) => void
): Promise<{ history: History; maps: DetailMaps }> {
  const [company, pc, gl] = await Promise.all([runDax(companyMapQuery()), runDax(profitCenterMapQuery()), runDax(glMapQuery())]);
  const maps = toMaps(company, pc, gl);
  const years = new Map<number, DaxRow[]>();
  for (const fy of detailYears(plan, lastClosed)) {
    progress?.(`Reading FY${fy} by company, profit center and GL account…`);
    const [parts, check] = await Promise.all([
      Promise.all(PNL_L2.flatMap((l2) => QUARTERS.map((periods) => runDax(detailSliceQuery(plan.scope, fy, l2, periods))))),
      runDax(detailCheckQuery(plan.scope, fy)),
    ]);
    const rows = parts.flat();
    // Each slice must add up to its section's total: a silently truncated response would leave rows out.
    const sums = new Map<string, [number, number, number]>();
    for (const r of rows) {
      const g = maps.gl.get(str(r.RACCT))?.row.AccountL2Key;
      const l2 = g === undefined ? '?' : str(g);
      const t = sums.get(l2) ?? [0, 0, 0];
      sums.set(l2, [t[0] + num(r.a), t[1] + num(r.b), t[2] + num(r.p)]);
    }
    const unmapped = sums.get('?');
    for (const r of check) {
      const l2 = str(r.AccountL2Key);
      const got = sums.get(l2) ?? [0, 0, 0];
      // Rows whose GL is missing from the GL list can't be placed; they are part of this check's difference.
      const off = [num(r.a) - got[0], num(r.b) - got[1], num(r.p) - got[2]].map(Math.abs);
      if (off.some((x) => x > 1) && !(unmapped && off.every((x, i) => x <= Math.abs(unmapped[i]) + 1)))
        throw new Error(`FY${fy} ${l2}: the detail doesn't add up to the model's total (off by $${Math.round(Math.max(...off)).toLocaleString()}), so it wasn't written. The response may have been cut short; try again, or narrow the plan's scope.`);
    }
    years.set(fy, rows);
  }
  return { history: detailHistory(years, maps, plan, lastClosed), maps };
}

// ---------------------------------------------------------------------------
// Spreading
// ---------------------------------------------------------------------------

/** A stored detail row (twelve periods, the plan's signs). */
export interface DetailRow {
  companyCode: string;
  companyName: string;
  profitCenter: string;
  profitCenterName: string;
  glAccount: string;
  glDescription: string;
  node: string;
  values: Series;
}

export interface DetailResult {
  rows: DetailRow[];
  /** Plan rows (with a value) that had no company / profit center / GL row to go to: stored as one unallocated row each. */
  unallocated: string[];
}

const zeros = (): Series => Array.from({ length: 12 }, () => 0);
const sum = (s: Series) => s.reduce((a, b) => a + b, 0);

/** Signed shares scale every row by value ÷ mix total; past this factor (rows that nearly cancel) they would blow up. */
const MAX_SCALE = 10;

/**
 * Weights among a plan row's detail rows for one period, from a mix (one value per row). Proportional to the mix, so
 * each row moves by the same factor as the total (+5% on the account is +5% on every row) — unless the rows nearly
 * cancel and `value` is far from their net (factor over {@link MAX_SCALE}): then by their absolute sizes.
 * Null when the mix is all zero.
 */
export function weightsOf(mix: number[], value: number): number[] | null {
  const abs = mix.reduce((a, b) => a + Math.abs(b), 0);
  if (abs < 0.005) return null;
  const s = sum(mix);
  return Math.abs(s) >= 0.005 && Math.abs(value / s) <= MAX_SCALE ? mix.map((x) => x / s) : mix.map((x) => Math.abs(x) / abs);
}

/**
 * One plan cell spread to its rows in cents: `start` (each row's starting value, or zeros) plus the cell's difference
 * from their total, shared by `w`. The rounding difference goes to the largest share, so the rows add up to `value`.
 */
export function splitCents(value: number, w: number[], start: number[] = w.map(() => 0)): number[] {
  const change = value - sum(start);
  const out = w.map((x, i) => round2(start[i] + change * x));
  const diff = round2(round2(value) - sum(out));
  if (Math.abs(diff) >= 0.005) {
    let big = 0;
    w.forEach((x, i) => Math.abs(x) > Math.abs(w[big]) && (big = i));
    out[big] = round2(out[big] + diff);
  }
  return out;
}

export interface SpreadInput {
  plan: Pick<PlanRecord, 'fiscalYear' | 'baselineMethod' | 'baselineParams' | 'actualsThrough' | 'settings'>;
  /** The plan's calculated values per plan row (leaf; "unit§node" for a broken-out plan). Balance-sheet rows are skipped. */
  values: Map<string, Series>;
  labels: Map<string, string>;
  detail: History;
  maps: DetailMaps;
  /** A saved plan used as the basis: its stored detail, keyed like the detail history. */
  sourceDetail?: Map<string, Series>;
  /**
   * Rows whose basis came from volume × price drivers: plan row → detail key (company, profit center, GL) → driver
   * amounts. Those rows start from the drivers' own mix instead of the history's, whatever the spread setting.
   */
  driverDetail?: Map<string, Map<string, Series>>;
}

/** The plan spread to company × profit center × GL rows. */
export function spreadPlan(input: SpreadInput): DetailResult {
  const { plan, values, labels, detail, maps } = input;
  const fy = plan.fiscalYear;
  const spread = plan.settings.detailSpread ?? 'baseline';
  const keys = [...detail.leaves.keys()];
  const byParent = new Map<string, string[]>();
  for (const k of keys) {
    const parent = k.slice(0, k.indexOf(LEAF_SEP));
    let list = byParent.get(parent);
    if (!list) byParent.set(parent, (list = []));
    list.push(k);
  }

  // The mixes: the basis at detail grain, and the history-based alternatives and fallbacks.
  const run = (method: BaselineMethod, params: BaselineParams, source?: Map<string, Series>) => computeBaseline(method, params, detail, fy, keys, source).values;
  const basisMethod: BaselineMethod = plan.baselineMethod === 'blank' ? 'prior-year' : plan.baselineMethod;
  const basisParams: BaselineParams = plan.baselineMethod === 'blank' ? {} : plan.baselineParams;
  const usesSaved = (basisMethod === 'existing-plan' || basisMethod === 'actual-plan') && !basisParams.model && !!basisParams.sourcePlanId;
  const basis = spread === 'baseline' ? run(basisMethod, basisParams, usesSaved ? input.sourceDetail ?? new Map() : undefined) : undefined;
  const py = run('prior-year', {});
  const avg3 = spread === 'multi-year' ? run('multi-year', { years: 3 }) : undefined;
  const actual = (k: string) => detail.act.get(k)?.get(fy) ?? zeros();
  const budget = (k: string) => detail.bgtLeaf.get(k)?.get(fy) ?? zeros();
  const closed = Math.min(plan.actualsThrough, closedThrough(fy, detail.lastClosed));

  const primary = (k: string): Series => {
    switch (spread) {
      case 'baseline':
        return basis!.get(k) ?? zeros();
      case 'py':
        return py.get(k) ?? zeros();
      case 'py-year': {
        const t = sum(py.get(k) ?? zeros());
        return Array.from({ length: 12 }, () => t);
      }
      case 'multi-year':
        return avg3!.get(k) ?? zeros();
      case 'equal':
        return Array.from({ length: 12 }, () => 1);
    }
  };
  // Equal: the rows with any basis or prior-year activity.
  const active = (k: string) => spread !== 'equal' || [basis?.get(k), py.get(k), actual(k), budget(k)].some((s) => s?.some((x) => Math.abs(x) > 0.005));

  const rows: DetailRow[] = [];
  const unallocated: string[] = [];
  for (const [parent, series] of values) {
    if (parent.includes('bs:')) continue;
    const drivers = input.driverDetail?.get(parent);
    const kids = drivers
      ? [...new Set([...(byParent.get(parent) ?? []), ...[...drivers.keys()].map((k) => `${parent}${LEAF_SEP}${k}`)])]
      : (byParent.get(parent) ?? []).filter(active);
    const driverAt = (k: string, i: number) => drivers?.get(k.slice(k.indexOf(LEAF_SEP) + 1))?.[i] ?? 0;
    // A zero row is skipped unless it has rows to carry (e.g. a reclass that nets to zero).
    if (series.every((x) => Math.abs(x) < 0.005) && !kids.length) continue;
    const out = kids.map(() => zeros());
    const orphan = zeros();
    for (let i = 0; i < 12; i++) {
      const v = series[i];
      // Rows start from their basis (closed plan-year periods: their actuals) and take the plan's change from it, so
      // an unchanged cell reproduces the basis row for row — offsetting entries included — and +5% is +5% on each row.
      // The other spreads share the whole value.
      const start = i < closed ? kids.map((k) => actual(k)[i]) : drivers ? kids.map((k) => driverAt(k, i)) : spread === 'baseline' ? kids.map((k) => primary(k)[i]) : null;
      if (Math.abs(v) < 0.005 && !start?.some((x) => Math.abs(x) >= 0.005)) continue;
      const change = start ? v - sum(start) : v;
      const w =
        (start ? weightsOf(start, change) : null) ??
        weightsOf(kids.map((k) => primary(k)[i]), change) ??
        weightsOf(kids.map((k) => sum(primary(k))), change) ??
        weightsOf(kids.map((k) => sum(py.get(k) ?? zeros())), change) ??
        weightsOf(kids.map((k) => sum(budget(k))), change);
      if (!w) {
        orphan[i] = v;
        continue;
      }
      splitCents(v, w, start ?? undefined).forEach((x, j) => (out[j][i] = x));
    }
    kids.forEach((k, j) => {
      if (out[j].every((x) => Math.abs(x) < 0.005)) return;
      const id = keyOf(k.slice(k.indexOf(LEAF_SEP) + 1));
      rows.push({
        companyCode: id.company,
        companyName: maps.company.get(id.company)?.name ?? '',
        profitCenter: id.pc,
        profitCenterName: maps.pc.get(id.pc)?.name ?? '',
        glAccount: id.gl,
        glDescription: maps.gl.get(id.gl)?.description ?? '',
        node: parent,
        values: out[j],
      });
    });
    if (orphan.some((x) => Math.abs(x) >= 0.005)) {
      // Nothing to spread to (no history at all for the row): kept whole so the detail still adds up to the plan.
      const node = parent.slice(parent.indexOf(UNIT_SEP) + 1);
      const leafKey = node.includes(':') ? node.slice(node.indexOf(':') + 1) : '';
      unallocated.push(labels.get(parent) ?? parent);
      rows.push({
        companyCode: '',
        companyName: '(unallocated)',
        profitCenter: '',
        profitCenterName: '(unallocated)',
        glAccount: /^\d{6,}$/.test(leafKey) ? leafKey : '',
        glDescription: (labels.get(parent) ?? parent).slice(0, 120),
        node: parent,
        values: orphan,
      });
    }
  }
  return { rows, unallocated };
}
