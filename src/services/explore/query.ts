/**
 * Self-service query: an exploration spec (rows, columns, values, filters) → one SUMMARIZECOLUMNS query
 * with the model computing every total (ROLLUPADDISSUBTOTAL), so totals of ratios and of the model's
 * own measures are right rather than summed in the browser. Then the result → a pivot the page draws.
 */
import { scopeArgs, treatas, type Filters } from '@/services/financials/dax';
import type { DaxRow } from '@/services/financials/runDax';

import { TOGGLES } from '@/services/financials/model';

import { BASE_MEASURES, canonicalValue, dimById, METRICS, metricRef, TABLES, valueById, type DimField, type ValueField } from './catalog';

export type VisualKind = 'table' | 'matrix' | 'column' | 'bar' | 'stacked' | 'line';

export interface ExploreFilter {
  dim: string;
  values: string[];
}

export interface ExploreSpec {
  rows: string[];
  /** At most one dimension across the top (matrix columns / chart series). */
  columns: string[];
  values: string[];
  filters: ExploreFilter[];
  /** Fiscal years in scope; empty = every year. */
  years: number[];
  /** 'ytd': each year's periods up to the As Of period's number (and nothing after the As Of period). */
  periods: 'all' | 'ytd';
  /** Account amounts only — 'pl': revenue and income positive, costs negative. 'posted': as SAP posts it (costs positive). */
  sign: 'pl' | 'posted';
  /** Apply the Filters panel's company and profit-center selection. */
  useScope: boolean;
  visual: VisualKind;
}

export const EMPTY_SPEC: ExploreSpec = {
  rows: [],
  columns: [],
  values: [],
  filters: [],
  years: [],
  periods: 'all',
  sign: 'pl',
  useScope: true,
  visual: 'table',
};

/** Detail rows returned at most (totals always come back). */
export const ROW_LIMIT = 2000;

const { F, H, D } = TABLES;
const NUMERIC_COLS = new Set([`${D}[FiscalYear]`]);

const listOf = (col: string, values: string[]) =>
  NUMERIC_COLS.has(col) ? `TREATAS({${values.map((v) => Number(v)).filter(Number.isFinite).join(', ')}}, ${col})` : treatas(values, col);

/** The report's two legend toggles, shared with every other page (Filters → ReportContext). */
type Toggles = Pick<Filters, 'closedOnly' | 'include013'>;

/**
 * Period 013 (year-end adjustments), as on the other pages:
 * - toggle off: left out everywhere;
 * - toggle on: counted, and folded into period 012 — a P12 cell also takes P13, P13 rows/columns are hidden.
 * The model's own measures follow the same toggle through zHelper_ToggleActiveImages; this wrapper adds the
 * fold for them and applies both rules to the app's own measures.
 */
export function p013(expr: string, include013: boolean): string {
  if (!include013) return `CALCULATE(${expr}, KEEPFILTERS(${D}[FISCALPERIOD] <> "013"))`;
  const periods = `${D}[FiscalYearPeriod]`;
  const withP13 = `UNION(VALUES(${periods}), SELECTCOLUMNS(FILTER(VALUES(${periods}), RIGHT(${periods}, 3) = "012"), "p", LEFT(${periods}, 4) & "013"))`;
  return `CALCULATE(${expr}, REMOVEFILTERS(${D}), TREATAS(${withP13}, ${periods}))`;
}

/** Same periods a year earlier: FiscalYearPeriod "2027006" → "2026006". */
const priorYear = (expr: string) =>
  `CALCULATE(${expr}, REMOVEFILTERS(${D}), TREATAS(SELECTCOLUMNS(VALUES(${D}[FiscalYearPeriod]), "p", FORMAT(VALUE(${D}[FiscalYearPeriod]) - 1000, "0")), ${D}[FiscalYearPeriod]))`;

/** The query's own measures: account amounts (sign, closed books) and the financial sections, P013 rule applied. */
function defineBlock(spec: ExploreSpec, t: Toggles): string {
  const neg = spec.sign === 'pl';
  const flip = (e: string) => (neg ? e : e.replace(/^-/, ''));
  // Income-statement accounts only (the balance sheet's accounts have no Level 2), as the P&L Analysis does.
  const isOnly = `KEEPFILTERS(FILTER(ALL(${H}[AccountL2]), NOT ISBLANK(${H}[AccountL2])))`;
  const closed = t.closedOnly ? `, KEEPFILTERS(${F}[Closed Flag] = "1")` : '';
  const fold = (e: string) => p013(e, t.include013);
  return [
    'DEFINE',
    `  MEASURE ${F}[SS Actual] = ${fold(`CALCULATE(${flip(BASE_MEASURES.act)}, ${isOnly}${closed})`)}`,
    `  MEASURE ${F}[SS Budget] = ${fold(`CALCULATE(${flip(BASE_MEASURES.bgt)}, ${isOnly})`)}`,
    `  MEASURE ${F}[SS Plan] = ${fold(`CALCULATE(${flip(BASE_MEASURES.pln)}, ${isOnly})`)}`,
    `  MEASURE ${F}[SS Actual PY] = ${priorYear('[SS Actual]')}`,
    ...METRICS.flatMap((m) => [
      ...(['act', 'bgt', 'pln'] as const).map((s) => `  MEASURE ${F}${metricRef(m.key, s)} = ${fold(m[s])}`),
      `  MEASURE ${F}${metricRef(m.key, 'py')} = ${priorYear(metricRef(m.key, 'act'))}`,
    ]),
  ].join('\n');
}

export interface Built {
  dax: string;
  rowDims: DimField[];
  colDim: DimField | undefined;
  values: ValueField[];
  /** Period 013 folded into 012: its own rows and columns are hidden. */
  include013: boolean;
}

/**
 * The query for a spec, or null while it has no values (there is nothing to measure).
 * `asOf` is the As Of period's FiscalYearPeriod (2027003), used by year to date.
 */
export function buildQuery(spec: ExploreSpec, filters: Filters, asOf?: number): Built | null {
  const rowDims = spec.rows.map(dimById).filter((d): d is DimField => !!d);
  const colDim = spec.columns.map(dimById).find((d): d is DimField => !!d);
  const values = [...new Set(spec.values.map(canonicalValue))].map(valueById).filter((v): v is ValueField => !!v);
  if (!values.length) return null;

  const group = (d: DimField) => (d.cols.length > 1 ? `ROLLUPGROUP(${d.cols.join(', ')})` : d.cols[0]);
  const groupBy: string[] = [];
  if (rowDims.length) groupBy.push(`ROLLUPADDISSUBTOTAL(${rowDims.map((d, i) => `${group(d)}, "__r${i}"`).join(', ')})`);
  if (colDim) groupBy.push(`ROLLUPADDISSUBTOTAL(${group(colDim)}, "__c0")`);

  const args = [
    ...(spec.years.length ? [listOf(`${D}[FiscalYear]`, spec.years.map(String))] : []),
    ...(spec.periods === 'ytd' && asOf
      ? [`FILTER(ALL(${D}[FiscalYearPeriod]), VALUE(RIGHT(${D}[FiscalYearPeriod], 3)) <= ${asOf % 1000} && VALUE(${D}[FiscalYearPeriod]) <= ${asOf})`]
      : []),
    ...spec.filters.filter((f) => f.values.length && dimById(f.dim)).map((f) => listOf(dimById(f.dim)!.cols[0], f.values)),
    ...(spec.useScope ? scopeArgs(filters) : []),
    // The model's measures read the legend toggles from this disconnected table.
    ...(filters.closedOnly || filters.include013
      ? [treatas([...(filters.closedOnly ? [TOGGLES.closedOnly] : []), ...(filters.include013 ? [TOGGLES.include013] : [])], 'zHelper_ToggleActiveImages[Stage]')]
      : []),
  ];
  const measures = values.map((v, i) => `"v${i}", ${v.base ? p013(v.base, filters.include013) : v.expr}`);
  const table = `SUMMARIZECOLUMNS(\n    ${[...groupBy, ...args, ...measures].join(',\n    ')}\n  )`;
  // Totals first (their flags are TRUE), then the largest first value, so the row cap drops the smallest rows.
  const flags = [...rowDims.map((_, i) => `[__r${i}]`), ...(colDim ? ['[__c0]'] : [])];
  const order = [...flags.map((f) => `${f}, DESC`), 'ABS([v0]), DESC'].join(', ');
  const body = groupBy.length ? `TOPN(${ROW_LIMIT + 200}, ${table}, ${order})` : table;
  return { dax: `${defineBlock(spec, filters)}\nEVALUATE\n  ${body}`, rowDims, colDim, values, include013: filters.include013 };
}

/** Values of one dimension for the filter picker. */
export const dimValuesQuery = (d: DimField) =>
  `EVALUATE TOPN(1500, SUMMARIZECOLUMNS(${d.cols.join(', ')}), ${d.cols[0]}, ASC) ORDER BY ${d.cols[0]}`;

// ---------------------------------------------------------------------------
// Result → pivot
// ---------------------------------------------------------------------------

const bare = (col: string) => col.replace(/^.*\[/, '').replace(/\]$/, '');
/** A column's value in a result row. executeQueries can rename a column's case (FISCALPERIOD → FiscalPeriod). */
export function colValue(r: DaxRow, col: string): unknown {
  const name = bare(col);
  if (name in r) return r[name];
  const key = Object.keys(r).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? r[key] : undefined;
}
const raw = (r: DaxRow, d: DimField) => d.cols.map((c) => colValue(r, c));
const keyText = (vals: unknown[]) => vals.map((v) => (v === null || v === undefined || v === '' ? '(blank)' : String(v))).join(' · ');
export const showKey = (d: DimField, key: string) => (d.display && key !== '(blank)' ? d.display(key) : key);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : v === null || v === undefined || v === '' ? null : Number(v));

export interface PivotRow {
  /** One key per row dimension (raw text); a subtotal row has keys up to its level only. */
  keys: string[];
  /** 0 = detail; n = subtotal of the first `rowDims.length - n` keys. */
  level: number;
  /** Column key → values (one per value field); '' is the total column. */
  cells: Map<string, (number | null)[]>;
}

export interface Pivot {
  /** Detail and subtotal rows in display order (each subtotal heads its rows). */
  rows: PivotRow[];
  total: PivotRow | undefined;
  /** Column keys in order (none without a column dimension). */
  colKeys: string[];
  /** Detail rows returned before the cap. */
  detailCount: number;
  capped: boolean;
}

/** Sort keys: time fields by value, others by the first value of their total (largest first). */
export function toPivot(rows: DaxRow[], b: Built, hideZero = true): Pivot {
  const { rowDims, colDim, values } = b;
  const nR = rowDims.length;
  const byRow = new Map<string, PivotRow>();
  const colTotals = new Map<string, number>();
  let detailCount = 0;
  // With period 013 folded into 012, its own rows and columns would count it twice.
  const p13 = (d: DimField, key: string) => !!b.include013 && !!d.isP13?.(key);
  for (const r of rows) {
    const flags = rowDims.map((_, i) => r[`__r${i}`] === true);
    const depth = flags.indexOf(true) === -1 ? nR : flags.indexOf(true);
    const keys = rowDims.slice(0, depth).map((d) => keyText(raw(r, d)));
    const colTotal = !colDim || r.__c0 === true;
    const colKey = colTotal ? '' : keyText(raw(r, colDim!));
    if ((!colTotal && p13(colDim!, colKey)) || keys.some((k, i) => p13(rowDims[i], k))) continue;
    const id = `${depth}|${keys.join('\u0001')}`;
    let row = byRow.get(id);
    if (!row) byRow.set(id, (row = { keys, level: nR - depth, cells: new Map() }));
    row.cells.set(colKey, values.map((_, i) => num(r[`v${i}`])));
    if (depth === nR && colTotal) detailCount++;
    if (depth === 0 && !colTotal) colTotals.set(colKey, Math.abs(num(r.v0) ?? 0));
  }
  const total = byRow.get(`0|`);
  const sizeOf = (row: PivotRow) => Math.abs(row.cells.get('')?.[0] ?? 0);
  // Accounts with no postings in scope come back as 0 rather than blank; leave out rows that are all zero.
  const empty = (row: PivotRow) => [...row.cells.values()].every((vs) => vs.every((v) => v === null || Math.abs(v) < 0.005));
  const all = [...byRow.values()].filter((r) => r !== total && !(hideZero && empty(r)));

  // Order level by level: children under their parent, each level sorted on its own dimension's rule.
  const ordered: PivotRow[] = [];
  const place = (prefix: string[], depth: number) => {
    const kids = all.filter((r) => r.keys.length === depth + 1 && prefix.every((k, i) => r.keys[i] === k));
    const d = rowDims[depth];
    kids.sort((a, z) => (d.ordered ? a.keys[depth].localeCompare(z.keys[depth], undefined, { numeric: true }) : sizeOf(z) - sizeOf(a)));
    for (const k of kids) {
      ordered.push(k);
      if (depth + 1 < nR) place(k.keys, depth + 1);
    }
  };
  if (nR) place([], 0);

  const colKeys = colDim
    ? [...colTotals.keys()].sort((a, z) => (colDim.ordered ? a.localeCompare(z, undefined, { numeric: true }) : (colTotals.get(z) ?? 0) - (colTotals.get(a) ?? 0)))
    : [];
  return { rows: ordered, total, colKeys, detailCount, capped: detailCount >= ROW_LIMIT };
}

/** A short title for the spec: "Actual by Company and Fiscal year". */
export function specTitle(spec: ExploreSpec): string {
  const vals = spec.values.map((v) => { const f = valueById(v); return f?.fullLabel ?? f?.label; }).filter(Boolean);
  // "Company" → "company", but "Profit center L3" keeps its "L3".
  const dims = [...spec.rows, ...spec.columns].map((d) => dimById(d)?.label.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())).filter(Boolean);
  if (!vals.length) return 'New exploration';
  const v = vals.length > 2 ? `${vals.slice(0, 2).join(', ')} +${vals.length - 2}` : vals.join(' and ');
  return dims.length ? `${v} by ${dims.join(' and ')}` : v;
}
