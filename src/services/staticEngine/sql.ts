/**
 * SQL twins of the tagged DAX queries (requests.ts), over the static data the portfolio's build-data script exports
 * (ledger, company, profit_center, gl_is, is_struct, period, meta). The Income Statement matrix is in pnl.ts. Each request is answered with rows keyed the way runDax
 * keys a model result (canonical bare column names, measure names), so pages can't tell the engine from the model.
 *
 * The SQL follows the Finance Demo model's measures:
 * - [Act Base] / [Pln Base]: global currency; period 013 left out unless "Display Period 013 Impact" is on; "Only
 *   Show Closed Periods" keeps closed lines (and with both toggles on, closed lines including 013, as the model does).
 * - Local.IncomeStatement.*: revenue, gross profit, operating expenses, SG&A, EBITDA and net income from the income
 *   statement hierarchy's FinStmtLevel2/3, Level3Text and Level4Text, with the model's signs.
 * - TimeIntelligence.*: MTD, QTD, YTD, R12, current-year total and their prior-year windows, from the As Of period
 *   (the DATE_FISCALPERIOD[YearMonthDefaultAll] pick).
 * - BLANK: a sum over no rows is NULL, and NULL - NULL stays NULL while x - NULL is x, as in DAX; rows whose every
 *   measure is blank are dropped, as SUMMARIZECOLUMNS drops them.
 *
 * Pure (no engine import): the browser engine and the Node parity check both run it.
 */
import type { TimeDisplayed } from '@/services/financials/dashboards';
import { companyScopeText, COMPANY_COLUMNS, type Filters, type HierarchyScope } from '@/services/financials/dax';
import { SUMMARY_LEVELS, SUMMARY_METRICS } from '@/services/summary/dax';

import { bsLines, bsMatrix, bsRoots, bsSideTotals, bsSidesSql, labelMeasures, pnlLines } from './bs';
import { bsDisplay, bsDisplayTotals } from './bsDisplay';
import { drill } from './drill';
import { pnlTrend } from './pnlTrend';
import PARAMS from './statementParams.json';
import { asOfKeySql, ledgerQuery, paretoFlow } from './ledger';
import { planMatchesBudgetSql, pnlMatrix } from './pnl';
import type { ProfitCenterPick, StaticRequest } from './requests';

export type Row = Record<string, unknown>;
/** Runs one SQL statement and returns its rows as plain objects. */
export type Exec = (sql: string) => Promise<Row[]>;

// ---------------------------------------------------------------------------------------------------------------
// Names and filters
// ---------------------------------------------------------------------------------------------------------------

/** Canonical model column → SQL expression over ledger L, company C and profit_center P. */
const COLUMN_SQL: Record<string, string> = {
  'DIM_COMPANY[Business Segment]': 'C.segment',
  'DIM_COMPANY[CompanyGroup]': 'C.company_group',
  'DIM_COMPANY[CompanyNameWithCode]': 'C.name_with_code',
  'DIM_COMPANY[COMPANY_CODE]': 'C.code',
  'DIM_COMPANY[COMPANY_NAME]': 'C.name',
  'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL2]': 'P.l2',
  'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL3]': 'P.l3',
  'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL4]': 'P.l4',
  'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL5]': 'P.l5',
  'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenter]': 'P.full_name',
};
export function columnSql(ref: string): string {
  const c = COLUMN_SQL[ref];
  if (!c) throw new Error(`Static engine: no column for ${ref}`);
  return c;
}
/** `Table[Col]` → `Col`, the key runDax gives a result column. */
const bare = (ref: string) => ref.replace(/^.*\[|\]$/g, '');

export const lit = (v: string) => `'${v.replace(/'/g, "''")}'`;
export const inList = (expr: string, values: string[]) => (values.length ? `${expr} IN (${values.map(lit).join(', ')})` : 'FALSE');

/** A slicer's multi-column pick: one AND per tuple, ORed. */
function scopeSql(s: HierarchyScope): string | null {
  if (!s.columns.length) return null;
  const cols = s.columns.map(columnSql);
  if (cols.length === 1) return inList(cols[0], s.tuples.map((t) => t[0]));
  if (!s.tuples.length) return 'FALSE';
  return `(${s.tuples.map((t) => `(${cols.map((c, i) => `${c} = ${lit(t[i])}`).join(' AND ')})`).join(' OR ')})`;
}

export function companySql(f: Pick<Filters, 'companies' | 'companyScope'>): string | null {
  if (f.companyScope) return scopeSql(f.companyScope);
  return f.companies.length ? inList('C.name_with_code', f.companies) : null;
}
export function profitCenterSql(f: ProfitCenterPick): string | null {
  if (f.profitCenterScope) return scopeSql(f.profitCenterScope);
  return f.profitCenters.length ? inList('P.full_name', f.profitCenters) : null;
}

/** The slicers (company, profit center, intercompany elimination) as SQL conditions. */
export function scopeConds(f: Filters): string[] {
  const out = [companySql(f), profitCenterSql(f)].filter((x): x is string => !!x);
  // TREATAS({FALSE}, FACT[Intercompany]): only the ledger's actual lines carry the flag.
  if (f.excludeIntercompany) out.push("NOT (L.ver = 'A' AND L.ic)");
  return out;
}

/** [Act Base] / [Pln Base] / [Bgt Base] line filters for the legend toggles. */
export function baseCond(ver: 'A' | 'P' | 'B', f: Pick<Filters, 'closedOnly' | 'include013'>): string {
  if (ver === 'A') {
    if (f.closedOnly && f.include013) return "L.ver = 'A' AND L.closed = 1";
    if (f.closedOnly) return "L.ver = 'A' AND L.closed = 1 AND L.fp <> 13";
    if (f.include013) return "L.ver = 'A'";
    return "L.ver = 'A' AND L.fp <> 13";
  }
  // Plan and budget: the 013 toggle only (on its own; with both toggles on the model's SELECTEDVALUE is blank).
  return f.include013 && !f.closedOnly ? `L.ver = '${ver}'` : `L.ver = '${ver}' AND L.fp <> 13`;
}

/** Ledger lines joined to their dimensions and fiscal period, with the As Of period's coordinates as `a`. */
function factFrom(f: Filters): string {
  return `ledger L
  JOIN period D ON D.fyp = L.fyp
  LEFT JOIN company C ON C.code = L.company
  LEFT JOIN profit_center P ON P.code = L.pc
  LEFT JOIN gl_is G ON G.acct = L.acct
  CROSS JOIN (SELECT MAX(fy) AS fy, MAX(pn) AS pn, MAX(fq) AS fq, MAX(month_index) AS mi FROM period WHERE ymda = ${lit(f.period)}) a`;
}

// ---------------------------------------------------------------------------------------------------------------
// Time windows and measures
// ---------------------------------------------------------------------------------------------------------------

export type Window = 'MTD' | 'QTD' | 'YTD' | 'R12' | 'CY';
export const WINDOW_OF: Record<TimeDisplayed, Window> = { 'Current Month': 'MTD', QTD: 'QTD', YTD: 'YTD', 'Rolling 12 Months': 'R12' };

/** TimeIntelligence.* as a condition on the line's period D, `back` fiscal years before the As Of period a. */
export function windowCond(w: Window, back = 0): string {
  const fy = `D.fy = a.fy - ${back}`;
  switch (w) {
    case 'MTD':
      return `${fy} AND D.pn = a.pn`;
    case 'QTD':
      return `${fy} AND D.fq = a.fq AND D.pn <= a.pn`;
    case 'YTD':
      return `${fy} AND D.pn <= a.pn`;
    case 'CY':
      return fy;
    case 'R12':
      return `D.month_index BETWEEN a.mi - ${11 + 12 * back} AND a.mi - ${12 * back}`;
  }
}

/** Income statement buckets the Local.IncomeStatement functions sum. */
export const CLASSES: Record<string, string> = {
  rev: "G.l3 = 'Revenues'",
  fsrev: "G.fs2 = 'Revenues'",
  cos: "G.fs2 = 'Cost of Sales'",
  exp: "G.fs2 = 'Expenses'",
  oie: "G.fs2 = 'Other Income (Expense)'",
  opex: "G.fs3 = 'Operating Expenses'",
  ga: "G.fs3 = 'General & Administrative'",
  mkt: "G.fs3 = 'Marketing Expenses'",
  da: "G.fs3 = 'Depreciation & Amortization'",
  tax: "G.l4 = 'Provision for Income Taxes'",
};

/** DAX arithmetic on blanks: blank op blank = blank, otherwise a blank counts as 0. */
const sub = (x: string, y: string) => `(CASE WHEN (${x}) IS NULL AND (${y}) IS NULL THEN NULL ELSE COALESCE(${x}, 0) - COALESCE(${y}, 0) END)`;
const add = (x: string, y: string) => `(CASE WHEN (${x}) IS NULL AND (${y}) IS NULL THEN NULL ELSE COALESCE(${x}, 0) + COALESCE(${y}, 0) END)`;
const neg = (x: string) => `(-(${x}))`;

/** A metric from its buckets' sums (`col(k)` names bucket k's column for one version and window). */
const METRIC_SQL: Record<string, (col: (k: string) => string) => string> = {
  Revenue: (c) => neg(c('rev')),
  'Gross Margin': (c) => grossProfit(c),
  'Operating Expenses': (c) => c('opex'),
  'SG&A Expenses': (c) => add(c('ga'), c('mkt')),
  EBITDA: (c) => add(operatingIncome(c), c('da')),
  'Net Income': (c) => sub(add(operatingIncome(c), neg(c('oie'))), c('tax')),
  // The Pareto's SelectedTime measures (model names).
  'Gross Profit': (c) => grossProfit(c),
  'Operating Income': (c) => operatingIncome(c),
  'Operating Expense': (c) => c('opex'),
  COGS: (c) => c('cos'),
  'Expenses Before Taxes & Interest': (c) => c('exp'),
};
function grossProfit(c: (k: string) => string) {
  return sub(neg(c('fsrev')), c('cos'));
}
function operatingIncome(c: (k: string) => string) {
  return sub(grossProfit(c), c('exp'));
}
export const METRICS = Object.keys(METRIC_SQL);
/** A metric's SQL from its buckets' column names (undefined for a metric the engine doesn't know). */
export const metricSql = (metric: string, col: (k: string) => string): string | undefined => METRIC_SQL[metric]?.(col);
export { sub as blankSub };

/** One version over one window (`back` years earlier), e.g. actuals YTD, plan YTD, actuals prior-year YTD. */
export interface Slice {
  id: string;
  ver: 'A' | 'P' | 'B';
  w: Window;
  back: number;
}

/**
 * SELECT of `keys` with each slice's metrics: an inner query sums each slice's buckets by the keys, and the outer
 * query combines buckets into metrics. `measures` names each output column → [slice id, metric label].
 */
export function metricsQuery(f: Filters, keys: { expr: string; as: string }[], conds: string[], slices: Slice[], measures: [string, string, string][] | ((col: (s: string, k: string) => string) => [string, string][]), order?: string): string {
  const sums = slices.flatMap((s) =>
    Object.entries(CLASSES).map(([k, cls]) => `SUM(CASE WHEN ${baseCond(s.ver, f)} AND ${windowCond(s.w, s.back)} AND ${cls} THEN L.amt END) AS "${s.id}_${k}"`)
  );
  const col = (s: string, k: string) => `"${s}_${k}"`;
  const outs: [string, string][] = Array.isArray(measures)
    ? measures.map(([as, s, m]) => [as, METRIC_SQL[m]((k) => col(s, k))])
    : measures(col);
  const where = ['G.acct IS NOT NULL', ...scopeConds(f), ...conds];
  const keyCols = keys.map((k) => `"${k.as}"`);
  return `SELECT ${[...keyCols, ...outs.map(([as, e]) => `CAST(${e} AS DOUBLE) AS "${as}"`)].join(', ')}
FROM (
  SELECT ${[...keys.map((k) => `${k.expr} AS "${k.as}"`), ...sums].join(',\n    ')}
  FROM ${factFrom(f)}
  WHERE ${where.join(' AND ')}
  ${keys.length ? `GROUP BY ${keys.map((k) => k.expr).join(', ')}` : ''}
) s
WHERE ${outs.map(([as]) => `"${as}" IS NOT NULL`).join(' OR ')}${order ? `\nORDER BY ${order}` : ''}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------------------------------------------

/** summaryMatrixQuery: each metric's actual (a<i>) and plan or prior-year comparison (c<i>) by the row levels. */
export function summaryMatrixSql(r: Extract<StaticRequest, { kind: 'summaryMatrix' }>): string {
  const w = WINDOW_OF[r.t];
  const keys = r.depth === null ? [] : SUMMARY_LEVELS.slice(0, r.depth + 1).map((ref) => ({ expr: columnSql(ref), as: bare(ref) }));
  const conds = r.under.map((v, i) => `${columnSql(SUMMARY_LEVELS[i])} = ${lit(v)}`);
  const slices: Slice[] = [
    { id: 'act', ver: 'A', w, back: 0 },
    r.compare === 'Plan' ? { id: 'cmp', ver: 'P', w, back: 0 } : { id: 'cmp', ver: 'A', w, back: 1 },
  ];
  const measures = SUMMARY_METRICS.flatMap((m, i): [string, string, string][] => [
    [`a${i}`, 'act', m.label],
    [`c${i}`, 'cmp', m.label],
  ]);
  return metricsQuery(r.f, keys, conds, slices, measures, keys.map((k) => `"${k.as}"`).join(', ') || undefined);
}

/**
 * summaryTrendQuery: by fiscal period of the line (DATE_FISCALPERIOD_TRENDS), the metric's YTD actual (so blank
 * after the As Of period), current-year plan, prior three years' average and prior year.
 */
export function summaryTrendSql(r: Extract<StaticRequest, { kind: 'summaryTrend' }>): string {
  const m = METRIC_SQL[r.metric];
  if (!m) throw new Error(`Static engine: unknown metric ${r.metric}`);
  const slices: Slice[] = [
    { id: 'ytd', ver: 'A', w: 'YTD', back: 0 },
    { id: 'pln', ver: 'P', w: 'CY', back: 0 },
    { id: 'y1', ver: 'A', w: 'CY', back: 1 },
    { id: 'y2', ver: 'A', w: 'CY', back: 2 },
    { id: 'y3', ver: 'A', w: 'CY', back: 3 },
  ];
  const conds = r.row.map((v, i) => `${columnSql(SUMMARY_LEVELS[i])} = ${lit(v)}`);
  return metricsQuery(
    r.f,
    [{ expr: 'D.pn', as: 'PeriodNum' }],
    conds,
    slices,
    (col) => {
      const of = (s: string) => m((k) => col(s, k));
      const sum3 = add(add(of('y1'), of('y2')), of('y3'));
      return [
        ['a', of('ytd')],
        ['p', of('pln')],
        ['avg', `(${sum3}) / 3`],
        ['py', of('y1')],
      ];
    },
    '"PeriodNum"'
  );
}

const asOfRows = (f: Filters) => `(SELECT * FROM period WHERE ymda = ${lit(f.period)})`;
/** Business segments in the company selection (the dimension alone, as VALUES reads it), in the dimension's order. */
const segmentsSql = (f: Filters) => {
  const c = companySql(f);
  return `(SELECT string_agg(segment, '|' ORDER BY pos) FROM (SELECT segment, MIN(rowid) AS pos FROM company C WHERE segment IS NOT NULL${c ? ` AND ${c}` : ''} GROUP BY segment))`;
};

/** summaryHeaderQuery. */
export const summaryHeaderSql = (r: Extract<StaticRequest, { kind: 'summaryHeader' }>) => `
SELECT CAST(MAX(fy) AS DOUBLE) AS fy, CAST(MAX(pn) AS DOUBLE) AS p,
       strftime(MAX(month_calendar), '%Y-%m-%dT00:00:00') AS month, ${segmentsSql(r.f)} AS segments
FROM ${asOfRows(r.f)} d`;

const MAX_ITEMS = 5;
/** "a, b, c, d, e +N more": the model's text-measure lists (first five ascending). */
function listText(names: string[]): string {
  const sorted = [...new Set(names)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const shown = sorted.slice(0, MAX_ITEMS).join(', ');
  return sorted.length > MAX_ITEMS ? `${shown} +${sorted.length - MAX_ITEMS} more` : shown;
}

/** [SelectedProfitCenterText]: the picked profit centers (or groups), "Profit Center(s): *" without a pick. */
async function profitCenterText(f: Filters, exec: Exec): Promise<string> {
  const cond = profitCenterSql(f);
  if (!cond) return 'Profit Center(s): *';
  const cols = f.profitCenterScope?.columns ?? ['DIM_SAP_HIERARCHY_PCDEMO[ProfitCenter]'];
  const pcPicked = cols.includes('DIM_SAP_HIERARCHY_PCDEMO[ProfitCenter]');
  const rows = await exec(`SELECT DISTINCT ${pcPicked ? 'full_name' : 'l2'} AS v FROM profit_center P WHERE ${cond} AND ${pcPicked ? 'full_name' : 'l2'} IS NOT NULL`);
  // The model labels its Level2Text pick "Profit Center L3(s)" (ECC's numbering).
  return `${pcPicked ? 'Profit Center(s)' : 'Profit Center L3(s)'}: ${listText(rows.map((x) => String(x.v)))}`;
}

/** [SelectedCompanyText] without a scope pick: the companies, or every segment. */
async function companyText(f: Filters, exec: Exec): Promise<string> {
  const scoped = companyScopeText(f);
  if (scoped) return scoped.slice(1, -1).replace(/""/g, '"');
  if (!f.companies.length) {
    const pc = profitCenterSql(f);
    if (!pc) return 'Segment(s): *';
    // Only profit centers picked: the companies they post actuals to in the As Of year to date.
    const rows = await exec(`SELECT DISTINCT C.name_with_code AS v FROM ${factFrom(f)}
      WHERE L.ver = 'A' AND D.fy = a.fy AND L.fyp <= (SELECT MAX(fyp) FROM ${asOfRows(f)} x) AND C.name_with_code IS NOT NULL AND ${pc}`);
    const names = rows.map((x) => String(x.v)).sort();
    return `Company(s): ${names.length ? names.slice(0, 6).join(', ') : '(none)'}${names.length > 6 ? ` +${names.length - 6} more` : ''}`;
  }
  return `Company(s): ${listText(f.companies)}`;
}

/** headerQuery: refresh line, As Of title and the scope and period texts. */
async function header(r: Extract<StaticRequest, { kind: 'header' }>, exec: Exec): Promise<Row[]> {
  const [p] = await exec(`SELECT MAX(fyp) AS fyp, MAX(fy) AS fy, MAX(fp) AS fp, (SELECT value FROM meta WHERE key = 'refreshed') AS refreshed FROM ${asOfRows(r.f)} d`);
  const fy = Number(p?.fy);
  const fp = Number(p?.fp);
  const asOf = p?.fyp == null ? null : fp === 13 ? `${fy}012` : String(p.fyp);
  const no13 = p?.fyp == null ? '' : fp === 13 ? `${fy}012` : String(p.fyp);
  const { closedOnly, include013 } = r.f;
  const how =
    closedOnly && include013
      ? 'Display Period 013 Impact in Calc Output; Closed Activity Only'
      : closedOnly
        ? 'No Period 013 Impact Included; Closed Activity Only'
        : include013
          ? 'Display Period 013 Impact in Calc Output; Open Period Values Included'
          : 'No Period 013 Impact Included; Open Period Values Included';
  return [
    {
      refresh: `𝗟𝗮𝘀𝘁 𝗥𝗲𝗳𝗿𝗲𝘀𝗵 𝗗𝗮𝘁𝗲: ${String(p?.refreshed ?? '')} Central`,
      asOf,
      company: await companyText(r.f, exec),
      pc: await profitCenterText(r.f, exec),
      period: `As Of Period: ${no13} (${how})`,
    },
  ];
}

/** [z_SlicerFilter] (= Act + Bgt + Pln base) is non-blank: any line of any version, toggles off. */
const anyVersion = "(L.ver IN ('A', 'P', 'B') AND L.fp <> 13)";

/** periodListQuery: the As Of choices up to the current month, latest first (a year end's key is its period 013). */
export const periodListSql = () => `
SELECT D.ymda AS "YearMonthDefaultAll", CAST((SELECT MAX(x.fyp) FROM period x WHERE x.ymda = D.ymda AND x.is_curr_or_prior = 1) AS VARCHAR) AS key, CAST(SUM(L.amt) AS DOUBLE) AS f
FROM ledger L JOIN period D ON D.fyp = L.fyp
WHERE D.is_curr_or_prior = 1 AND ${anyVersion}
GROUP BY D.ymda
ORDER BY key DESC`;

/** Actual lines in the As Of key's fiscal year up to it ("n" in the slicer lists). */
const postings = (asOf: number | null) =>
  asOf ? `, CAST(COUNT(CASE WHEN L.ver = 'A' AND L.fyp // 1000 = ${Math.floor(asOf / 1000)} AND L.fyp <= ${Math.round(asOf)} THEN 1 END) AS DOUBLE) AS n` : '';

/** companyListQuery. */
export function companyListSql(r: Extract<StaticRequest, { kind: 'companyList' }>): string {
  const pc = r.pc ? profitCenterSql(r.pc) : null;
  const cols = COMPANY_COLUMNS.map((ref) => `${columnSql(ref)} AS "${bare(ref)}"`);
  return `SELECT * FROM (
  SELECT ${cols.join(', ')}, CAST(SUM(CASE WHEN ${anyVersion} THEN L.amt END) AS DOUBLE) AS f${postings(r.asOf)}
  FROM ledger L JOIN company C ON C.code = L.company LEFT JOIN profit_center P ON P.code = L.pc
  WHERE C.segment IS NOT NULL${pc ? ` AND ${pc}` : ''}
  GROUP BY ALL
) WHERE f IS NOT NULL${r.asOf ? ' AND n > 0' : ''}
ORDER BY 1, 2, 3`;
}

/** profitCenterListQuery. */
export function profitCenterListSql(r: Extract<StaticRequest, { kind: 'profitCenterList' }>): string {
  return `SELECT * FROM (
  SELECT P.l2 AS "ProfitCenterL2", P.full_name AS "ProfitCenter", CAST(SUM(CASE WHEN ${anyVersion} THEN L.amt END) AS DOUBLE) AS f${postings(r.asOf)}
  FROM ledger L LEFT JOIN profit_center P ON P.code = L.pc LEFT JOIN company C ON C.code = L.company
  ${r.companies.length ? `WHERE ${inList('C.name_with_code', r.companies)}` : ''}
  GROUP BY ALL
) WHERE f IS NOT NULL${r.asOf ? ' AND n > 0' : ''}
ORDER BY 1, 2`;
}

/** closeStatusQuery: each company's closed-flag range in the period, and its last closed period. */
export const closeStatusSql = (r: Extract<StaticRequest, { kind: 'closeStatus' }>) => `
SELECT * FROM (
  SELECT C.segment AS "Business Segment", C.company_group AS "CompanyGroup", C.code AS "COMPANY_CODE", C.name AS "COMPANY_NAME", C.name_with_code AS "CompanyNameWithCode",
         CAST(MIN(CASE WHEN L.fyp = ${Math.round(r.key)} THEN L.closed END) AS DOUBLE) AS "minF",
         CAST(MAX(CASE WHEN L.fyp = ${Math.round(r.key)} THEN L.closed END) AS DOUBLE) AS "maxF",
         CAST(MAX(CASE WHEN L.closed = 1 THEN L.fyp END) AS DOUBLE) AS "lastClosed"
  FROM ledger L JOIN company C ON C.code = L.company
  WHERE L.ver = 'A'
  GROUP BY ALL
) WHERE "minF" IS NOT NULL OR "maxF" IS NOT NULL OR "lastClosed" IS NOT NULL
ORDER BY "COMPANY_CODE"`;

/** Answers one request with result rows keyed as runDax keys a model result. */
export async function answer(r: StaticRequest, exec: Exec): Promise<Row[]> {
  switch (r.kind) {
    case 'summaryMatrix':
      return exec(summaryMatrixSql(r));
    case 'summaryTrend':
      return exec(summaryTrendSql(r));
    case 'summaryHeader': {
      const rows = await exec(summaryHeaderSql(r));
      return rows.filter((x) => x.fy != null || x.segments != null);
    }
    case 'header':
      return header(r, exec);
    case 'periodList':
      return exec(periodListSql());
    case 'companyList':
      return exec(companyListSql(r));
    case 'profitCenterList':
      return exec(profitCenterListSql(r));
    case 'closeStatus':
      return exec(closeStatusSql(r));
    case 'pnlMatrix':
      return pnlMatrix(r, exec);
    case 'statementParam':
      return (PARAMS[r.key][r.table] ?? []) as Row[];
    case 'pnlTrend':
      return pnlTrend(r, exec);
    case 'planMatchesBudget':
      return exec(planMatchesBudgetSql(r));
    case 'labelMeasures':
      return labelMeasures(r, exec);
    case 'bsLines':
      return bsLines(r, exec);
    case 'bsSides':
      return exec(bsSidesSql());
    case 'pnlLines':
      return pnlLines(r, exec);
    case 'bsMatrix':
      return bsMatrix(r, exec);
    case 'bsSideTotals':
      return bsSideTotals(r, exec);
    case 'bsDisplay':
      return bsDisplay(r, exec);
    case 'bsDisplayTotals':
      return bsDisplayTotals(r, exec);
    case 'bsRoots':
      return bsRoots();
    case 'asOfKey':
      return exec(asOfKeySql(r));
    case 'ledger':
      return ledgerQuery(r.spec, exec);
    case 'paretoFlow':
      return paretoFlow(r, exec);
    case 'drillValues':
    case 'drillDocuments':
    case 'drillHeader':
    case 'journalEntry':
      return drill(r, exec, async (f) => (await header({ kind: 'header', f }, exec))[0]);
  }
}
