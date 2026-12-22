/**
 * The P&L Matrix's drill-through over the static data (request kinds "drillValues", "drillDocuments", "drillHeader"
 * and "journalEntry"; services/drill/dax.ts builds the DAX they stand for):
 * - drillValues: the model's "Displayed Value" field parameter for a Report View (zParameter_IncomeStmt_ActDetailDisplay,
 *   snapshotted in drillValues.json like statementParams.json).
 * - drillDocuments: one row per accounting document × GL account (and the other document columns) beneath the clicked
 *   row and column, with each Displayed Value's amount, as the model's SUMMARIZECOLUMNS returns them:
 *   - "items" counts the lines in the As Of month (the DATE_FISCALPERIOD filter); a document with lines in that month
 *     is listed even when its amounts are blank, as the model lists it.
 *   - Each amount is [Act (P&L)] over its window, signed as the clicked row's account type is (revenue and other
 *     income negated, costs as booked); blank without a company or profit center filter ([Company PC Blank Filter]).
 *   - Windows: the comparison measures' (pnlMeasures.ts), the projected total's actuals (the As Of year to date), the
 *     "Curr Yr Trend" drill (also the year to date), and the trend views' drills, which take the clicked column's
 *     periods (pnlTrend.ts's columns) or, on the total column, the view's whole window; a Curr Yr / Projected Yr-End
 *     column (zHelper_*Scenario[YearPeriodType]) its month's actuals when it's an actuals column, else nothing.
 *   - The largest DOC_LIMIT rows by |first amount| (TOPN), any order.
 * - drillHeader: the header lines ([SelectedCompanyText] … [SelectedFiscalYearVariant]).
 * - journalEntry: every line of one document, balance sheet lines included, with both currencies.
 *
 * Pure (no engine import), like sql.ts.
 */
import { DOC_LIMIT } from '@/services/drill/dax';
import type { Filters } from '@/services/financials/dax';

import DRILL_VALUES from './drillValues.json';
import { COSTS, PNL_LEVELS } from './pnl';
import { drillWindowKind } from './drillRefs';
import { pnlDim, pnlMeasure, type PnlWindow, type Version } from './pnlMeasures';
import { columnsOf } from './pnlTrend';
import { trendField, type TrendField } from './pnlTrendRefs';
import type { DrillColumn, StaticRequest } from './requests';
import { baseCond, companySql, lit, profitCenterSql, scopeConds, windowCond, type Exec, type Row } from './sql';

const DIM_SQL = { company: 'C.name_with_code', segment: 'C.segment', profitCenter: 'P.full_name' } as const;

interface Period {
  fy: number;
  fp: number;
  fq: number;
  mi: number;
}

/** One Displayed Value's period condition (over `D`, the ledger line's fiscal period, and `L.fp`), or null (blank). */
function windowOf(ref: string, columns: DrillColumn[], plan: Period & { periods: Period[] }, f: Filters): string | null {
  const kind = drillWindowKind(ref);
  // A Curr Yr / Projected Yr-End trend column ("2027-02⏎ACT"): its month's actuals; a budget or plan column has none.
  const scenario = columns.find((c) => trendField(c.ref) === 'YearPeriodType');
  if (kind && scenario) {
    const m = /^(\d{4})-(\d{2})\n(\w+)$/.exec(scenario.values[0] ?? '');
    return m && m[3] === 'ACT' ? `D.fy = ${Number(m[1])} AND L.fp = ${Number(m[2])}` : null;
  }
  if (kind === 'ytd') return windowCond('YTD');
  if (kind) {
    const trend = columns.filter((c) => trendField(c.ref));
    const fields = trend.map((c) => trendField(c.ref)!) as TrendField[];
    const expanded = trend.filter((c) => trendField(c.ref) === 'Year').flatMap((c) => c.values);
    const cols = columnsOf(kind, fields, { ...plan, periods: plan.periods }, f, expanded);
    if (!fields.length) return cols[0]?.cond ?? null;
    const key = fields.length === 2 ? `${trend[0].values[0]}|${trend[1].values[0]}` : trend[0].values[0];
    return cols.find((c) => c.key === key)?.cond ?? null;
  }
  const m = pnlMeasure(ref);
  if (!m || m.expr.k !== 'val') return null;
  const { w, back } = m.expr as { w: PnlWindow; back: number; ver: Version };
  return w === 'PM' ? 'D.month_index = a.mi - 1' : windowCond(w, back);
}

/** Document lines joined to their dimensions and fiscal period, with the As Of period's coordinates as `a`. */
const docFrom = (f: Filters) => `documents L
  JOIN period D ON D.fyp = L.fyp
  LEFT JOIN company C ON C.code = L.company
  LEFT JOIN profit_center P ON P.code = L.pc
  LEFT JOIN gl_is G ON G.acct = L.acct
  LEFT JOIN is_struct S ON S.name = G.fs2
  LEFT JOIN gl_master M ON M.acct = L.acct
  CROSS JOIN (SELECT MAX(fy) AS fy, MAX(pn) AS pn, MAX(fq) AS fq, MAX(month_index) AS mi FROM period WHERE ymda = ${lit(f.period)}) a`;

/** The clicked column's company / segment / profit center filters (trend columns pick periods instead). */
const columnConds = (columns: DrillColumn[]) =>
  columns.filter((c) => pnlDim(c.ref)).map((c) => `${DIM_SQL[pnlDim(c.ref)!]} IN (${c.values.map(lit).join(', ')})`);

async function documents(r: Extract<StaticRequest, { kind: 'drillDocuments' }>, exec: Exec): Promise<Row[]> {
  const f = r.f;
  const [a] = await exec(`SELECT MAX(fy) AS fy, MAX(fp) AS fp, MAX(fq) AS fq, MAX(month_index) AS mi FROM period WHERE ymda = ${lit(f.period)}`);
  if (!a || a.fy === null || a.fy === undefined) return [];
  const periods = (await exec('SELECT fy, fp, fq, month_index AS mi FROM period ORDER BY fyp')).map((p) => ({ fy: Number(p.fy), fp: Number(p.fp), fq: Number(p.fq), mi: Number(p.mi) }));
  const plan = { fy: Number(a.fy), fp: Number(a.fp), fq: Number(a.fq), mi: Number(a.mi), periods };

  const blank = !companySql(f) && !profitCenterSql(f); // [Company PC Blank Filter]: amounts blank, lines still counted
  const sign = COSTS.has(r.path[0]) ? 1 : -1;
  const base = baseCond('A', f).replace(/L\.ver = 'A'( AND )?/, '').trim() || 'TRUE';
  const amounts = r.refs.map((ref, i) => {
    const w = blank ? null : windowOf(ref, r.column, plan, f);
    return w === null
      ? `CAST(NULL AS DOUBLE) AS "m${i}"`
      : `CAST(${sign} * SUM(CASE WHEN ${base} AND (${w}) THEN CAST(L.amt AS DECIMAL(38, 2)) END) AS DOUBLE) AS "m${i}"`;
  });
  const where = [
    ...scopeConds(f).map((c) => c.replace("NOT (L.ver = 'A' AND L.ic)", 'NOT L.ic')),
    ...r.path.map((v, i) => `${PNL_LEVELS[i].expr} = ${lit(v)}`),
    ...columnConds(r.column),
  ];
  const rows = await exec(`
SELECT * FROM (
  SELECT C.name_with_code AS "CompanyNameWithCode", P.full_name AS "ProfitCenter", L.ref AS "ReferenceDocument",
         L.dtype AS "AccountingDocumentType", L.dtype_name AS "AccountingDocumentTypeName",
         strftime(L.posting, '%Y-%m-%dT%H:%M:%S') AS "PostingDate", L.doc AS "AccountingDocument", L.ledger AS "SourceLedger",
         L.fy_text AS "FiscalYear", L.fp_text AS "FiscalPeriod", M.code AS "GLAcctCode", M.name AS "GLAccountName",
         L.clearing AS "ClearingJournalEntry", L.segment AS "Segment",
         CAST(COUNT(CASE WHEN D.ymda = ${lit(f.period)} THEN 1 END) AS DOUBLE) AS items,
         ${amounts.join(',\n         ')}
  FROM ${docFrom(f)}
  ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
  GROUP BY ALL
) t
WHERE items > 0${r.refs.map((_, i) => ` OR "m${i}" IS NOT NULL`).join('')}
ORDER BY ABS("m0") DESC NULLS LAST
LIMIT ${DOC_LIMIT}`);
  return rows.map((x) => ({ ...x, items: x.items ? Number(x.items) : null }));
}

/** [SelectedCompanyText] and the rest of the drill's header, under the clicked column's company filter. */
async function header(r: Extract<StaticRequest, { kind: 'drillHeader' }>, exec: Exec, headerText: (f: Filters) => Promise<Row>): Promise<Row[]> {
  const company = r.column.find((c) => pnlDim(c.ref) === 'company');
  const f: Filters = company ? { ...r.f, companies: company.values, companyScope: undefined } : r.f;
  const text = await headerText(f);
  const [m] = await exec('SELECT MIN(ledger) AS ledger, MIN(fy_variant) AS variant FROM documents');
  // [SelectedCompanyText]: the filtered companies, first five in the model's (case-insensitive) order, or "*".
  const cond = companySql(f);
  const names = cond ? (await exec(`SELECT DISTINCT name_with_code AS v FROM company C WHERE ${cond}`)).map((x) => String(x.v)) : [];
  names.sort((x, y) => (x.toLowerCase() < y.toLowerCase() ? -1 : x.toLowerCase() > y.toLowerCase() ? 1 : 0));
  const companyText = names.length ? `Company(s): ${names.slice(0, 5).join(', ')}${names.length > 5 ? ` +${names.length - 5} more` : ''}` : 'Company(s): *';
  return [
    {
      company: companyText,
      pc: text.pc,
      period: text.period,
      currency: 'Displayed Currency(s): USD',
      ledger: `Selected Source Ledger: ${String(m?.ledger ?? '')}`,
      variant: `Selected Fiscal Yr Variant: ${String(m?.variant ?? '')}`,
    },
  ];
}

const journalEntrySql = (r: Extract<StaticRequest, { kind: 'journalEntry' }>) => `
SELECT L.item AS "AccountingDocumentItem", L.line AS "LedgerGLLineItem", L.dtype_name AS "AccountingDocumentTypeName",
       M.grp AS "GLAccountGroup", M.code AS "GLAcctCode", M.name AS "GLAccountName",
       strftime(L.posting, '%Y-%m-%dT%H:%M:%S') AS "PostingDate", P.full_name AS "ProfitCenter",
       CAST(SUM(CAST(L.amt_cc AS DECIMAL(38, 2))) AS DOUBLE) AS lc, CAST(SUM(CAST(L.amt AS DECIMAL(38, 2))) AS DOUBLE) AS gc
FROM documents L
  LEFT JOIN company C ON C.code = L.company
  LEFT JOIN profit_center P ON P.code = L.pc
  LEFT JOIN gl_master M ON M.acct = L.acct
WHERE L.doc = ${lit(r.key.document)} AND L.ledger = ${lit(r.key.ledger)} AND C.name_with_code = ${lit(r.key.company)} AND L.fy_text = ${lit(r.key.fiscalYear)}
GROUP BY ALL
ORDER BY "AccountingDocumentItem"`;

export async function drill(r: Extract<StaticRequest, { kind: 'drillValues' | 'drillDocuments' | 'drillHeader' | 'journalEntry' }>, exec: Exec, headerText: (f: Filters) => Promise<Row>): Promise<Row[]> {
  switch (r.kind) {
    case 'drillValues':
      return (DRILL_VALUES as { view: string; label: string; fields: string; order: number }[])
        .filter((v) => v.view === r.view)
        .map(({ label, fields, order }) => ({ label, fields, order }));
    case 'drillDocuments':
      return documents(r, exec);
    case 'drillHeader':
      return header(r, exec, headerText);
    case 'journalEntry':
      return exec(journalEntrySql(r));
  }
}
