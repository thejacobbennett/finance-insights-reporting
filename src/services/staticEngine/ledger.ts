/**
 * SQL twins of the ledger and sales-summary queries (ledgerSpec.ts): P&L Analysis, Expense Analysis, Unit Economics
 * and the Pareto "ledger" / "volume" measures, plus the analysis pages' As Of key.
 *
 * Follows the queries' own DEFINEd measures, read through the Finance Demo profile:
 * - FACT_SAP_PCA01[ACTUAL] is FACT_Financials[AmountInCompanyCodeCurrency]: actual lines only, company currency, no
 *   legend toggles (the queries sum the column directly).
 * - The income-statement hierarchy sits one level deeper here: ECC AccountL2Key/AccountL2 = Level3Text, L3 =
 *   Level4Text, L4 = Level5Text, L5 = Level6Text, RACCT = GLAccount; node keys map to level text through the
 *   profile's literals (a key with no counterpart matches nothing).
 * - FACT_SALES_ORDER_SUMMARY is FACT_SalesSummary (company × profit center × fiscal period); the intercompany filter
 *   is on the ledger's own column and doesn't reach it.
 * - SUMMARIZECOLUMNS: a row per combination with any non-blank measure; a sum over no rows is blank.
 *
 * Result columns come back under the names runDax gives a model result (the profile's reverse mapping), so a
 * hierarchy column read as both its key and its name (AccountL3Key / AccountL3) fills both.
 *
 * Pure (no engine import), like sql.ts.
 */
import { financeDemo } from '@/profile/financeDemo';
import { createTranslator } from '@/profile/translate';

import type { AcctFilter, LedgerMeasure, LedgerSpec } from './ledgerSpec';
import type { StaticRequest } from './requests';
import { blankSub, columnSql, companySql, inList, lit, metricSql, metricsQuery, profitCenterSql, WINDOW_OF, type Exec, type Row, type Slice } from './sql';

const translator = createTranslator(financeDemo);
/** A canonical literal (node key, "SEG") as the model holds it. */
const literal = (v: string) => financeDemo.literals[v] ?? v;

/** Canonical column → its SQL (over ledger L / sales S, company C, profit_center P, gl_is G, period D) and the model column it reads. */
const COLUMNS: Record<string, { sql: string; model: string; is?: boolean }> = {
  'DIM_COMPANY[Business Segment]': { sql: 'C.segment', model: 'DIM_Company[BusinessSegment]' },
  'DIM_COMPANY[CompanyGroup]': { sql: 'C.company_group', model: 'DIM_COMPANY[CompanyGroup]' },
  'DIM_COMPANY[CompanyNameWithCode]': { sql: 'C.name_with_code', model: 'DIM_COMPANY[CompanyNameWithCode]' },
  'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL2]': { sql: 'P.l2', model: 'DIM_ProfitCenterHier[Level2Text]' },
  'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL3]': { sql: 'P.l3', model: 'DIM_ProfitCenterHier[Level3Text]' },
  'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL4]': { sql: 'P.l4', model: 'DIM_ProfitCenterHier[Level4Text]' },
  'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL5]': { sql: 'P.l5', model: 'DIM_ProfitCenterHier[Level5Text]' },
  'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenter]': { sql: 'P.full_name', model: 'DIM_ProfitCenterHier[ProfitCenterFull]' },
  'DIM_SAP_HIERARCHY_1INCSTMT[AccountL2Key]': { sql: 'G.l3', model: 'DIM_GLHier_IncStmt[Level3Text]', is: true },
  'DIM_SAP_HIERARCHY_1INCSTMT[AccountL2]': { sql: 'G.l3', model: 'DIM_GLHier_IncStmt[Level3Text]', is: true },
  'DIM_SAP_HIERARCHY_1INCSTMT[AccountL3Key]': { sql: 'G.l4', model: 'DIM_GLHier_IncStmt[Level4Text]', is: true },
  'DIM_SAP_HIERARCHY_1INCSTMT[AccountL3]': { sql: 'G.l4', model: 'DIM_GLHier_IncStmt[Level4Text]', is: true },
  'DIM_SAP_HIERARCHY_1INCSTMT[AccountL4Key]': { sql: 'G.l5', model: 'DIM_GLHier_IncStmt[Level5Text]', is: true },
  'DIM_SAP_HIERARCHY_1INCSTMT[AccountL4]': { sql: 'G.l5', model: 'DIM_GLHier_IncStmt[Level5Text]', is: true },
  'DIM_SAP_HIERARCHY_1INCSTMT[AccountL5Key]': { sql: 'G.l6', model: 'DIM_GLHier_IncStmt[Level6Text]', is: true },
  'DIM_SAP_HIERARCHY_1INCSTMT[AccountL5]': { sql: 'G.l6', model: 'DIM_GLHier_IncStmt[Level6Text]', is: true },
  'DIM_SAP_HIERARCHY_1INCSTMT[RACCT]': { sql: 'G.gl_account', model: 'DIM_GLHier_IncStmt[GLAccount]', is: true },
  'DIM_SAP_HIERARCHY_1INCSTMT[RACCTSort]': { sql: 'G.gl_account', model: 'DIM_GLHier_IncStmt[GLAccount]', is: true },
  'DIM_SAP_HIERARCHY_1INCSTMT[MaxHierLevelValue]': { sql: 'COALESCE(G.l6, G.l5, G.l4, G.l3, G.l2)', model: 'DIM_GLHier_IncStmt[MaxHierLevelValue]', is: true },
  'DATE_FISCALPERIOD[FiscalYear]': { sql: 'D.fy', model: 'DATE_FISCALPERIOD[FiscalYear]' },
  'DATE_FISCALPERIOD[FiscalYearPeriod]': { sql: 'CAST(D.fyp AS VARCHAR)', model: 'DATE_FISCALPERIOD[FiscalYearPeriod]' },
};
const column = (ref: string) => {
  const c = COLUMNS[ref];
  if (!c) throw new Error(`Static engine: no ledger column for ${ref}`);
  return c;
};

/** FACT_SALES_ORDER_SUMMARY columns (canonical) → FACT_SalesSummary's. */
const SALES: Record<string, string> = {
  'Total QTY Gallons': 'TotalInvoiceQuantity_GAL',
  'Total QTY Barrels': 'TotalInvoiceQuantity_BBL',
  'Total QTY Short Ton': 'TotalInvoiceQuantity_ST',
  'Total Sales No Freight Amt': 'TotalInvoiceAmountNoFreight_USD',
  'Total Thruput Cost': 'TotalThruCost_USD',
  'Invoice Count': 'InvoiceCount',
  'Sold To Customer Count': 'SoldToCustomerCount',
  'Ship To Customer Count': 'ShipToCustomerCount',
};

const IS_LEVEL: Record<string, string> = { AccountL2Key: 'G.l3', AccountL3Key: 'G.l4', AccountL4Key: 'G.l5', AccountL5Key: 'G.l6', FinStmtLevel2: 'G.fs2' };

/** An account filter as a condition on the hierarchy row G (null when G has no row: the line isn't an income statement account). */
function acctCond(a: AcctFilter): string {
  if ('rest' in a) return `(G.l3 = 'Expenses' AND COALESCE(G.l4, '') NOT IN (${a.rest.map((k) => lit(literal(k))).join(', ')}))`;
  const values = a.col === 'FinStmtLevel2' ? a.keys : a.keys.map(literal);
  return `(G.acct IS NOT NULL AND ${inList(IS_LEVEL[a.col], values)})`;
}

/** The period condition on D. */
function periodCond(s: LedgerSpec): string {
  const p = s.periods;
  if ('open' in p) return `D.fyp > ${Math.round(p.open)} AND D.fyp <= ${Math.round(p.close)}`;
  const years = `D.fy IN (${p.years.map((y) => Math.round(y)).join(', ') || 'NULL'})`;
  return `${years} AND D.fp <= ${Math.round(p.through)}`;
}

/** DAX blank arithmetic for a - b - c …: blank only when every operand is. */
function minusSql(base: string, minus: string[]): string {
  const all = [base, ...minus].map((m) => `"${m}"`);
  return `(CASE WHEN ${all.map((c) => `${c} IS NULL`).join(' AND ')} THEN NULL ELSE ${all.map((c, i) => (i ? ` - COALESCE(${c}, 0)` : `COALESCE(${c}, 0)`)).join('')} END)`;
}

/** The query: ledger and sales sums by the group keys, combined, with blank rows dropped. */
export function ledgerSql(s: LedgerSpec): string {
  const keys = [...new Map(s.groupBy.map((ref) => [column(ref).model, column(ref)])).values()];
  const usesIs = keys.some((k) => k.is);
  const ledger = s.measures.filter((m): m is Extract<LedgerMeasure, { src: 'ledger' | 'glSort' }> => m.src === 'ledger' || m.src === 'glSort');
  const sales = s.measures.filter((m) => m.src === 'sales' || m.src === 'salesPeriods');
  const computed = s.measures.filter((m): m is Extract<LedgerMeasure, { src: 'minus' }> => m.src === 'minus');
  const keyCols = keys.map((_, i) => `k${i}`);
  const org = [companySql(s.scope), profitCenterSql(s.scope), s.segment ? `C.segment = ${lit(literal(s.segment))}` : null, s.pcs ? inList('P.full_name', s.pcs) : null, ...(s.where ?? []).map(([ref, v]) => `${column(ref).sql} = ${lit(v)}`)].filter(
    (x): x is string => !!x
  );
  const selectKeys = keys.map((k, i) => `${k.sql} AS k${i}`);
  const nullOf = (ms: LedgerMeasure[]) => ms.map((m) => `NULL AS "${m.as}"`);
  const parts: string[] = [];
  if (ledger.length) {
    const where = ["L.ver = 'A'", periodCond(s), ...org, ...(s.scope.excludeIntercompany ? ['NOT L.ic'] : []), ...(s.acct ?? []).map(acctCond)];
    if (usesIs) where.push('G.acct IS NOT NULL');
    const sums = ledger.map((m) =>
      m.src === 'glSort'
        ? `MIN(G.gl_account) AS "${m.as}"`
        : `SUM(CASE WHEN ${[...(m.acct ?? []).map(acctCond), 'TRUE'].join(' AND ')} THEN ${m.sign === 1 ? '' : '-'}L.amt_cc END) AS "${m.as}"`
    );
    parts.push(`SELECT ${[...selectKeys, ...sums, ...nullOf(sales)].join(', ')}
  FROM ledger L JOIN period D ON D.fyp = L.fyp
  LEFT JOIN company C ON C.code = L.company LEFT JOIN profit_center P ON P.code = L.pc LEFT JOIN gl_is G ON G.acct = L.acct
  WHERE ${where.join(' AND ')}
  ${keys.length ? `GROUP BY ${keyCols.map((_, i) => i + 1).join(', ')}` : ''}`);
  }
  if (sales.length && !usesIs) {
    const sums = sales.map((m) =>
      m.src === 'salesPeriods'
        ? `NULLIF(COUNT(DISTINCT S.FiscalYrPeriod), 0) AS "${m.as}"`
        : `SUM(TRY_CAST(S."${SALES[(m as { col: string }).col]}" AS DOUBLE)) AS "${m.as}"`
    );
    parts.push(`SELECT ${[...selectKeys, ...nullOf(ledger), ...sums].join(', ')}
  FROM sales_summary S JOIN period D ON D.fyp = CAST(S.FiscalYrPeriod AS INT)
  LEFT JOIN company C ON C.code = S.CompanyCode LEFT JOIN profit_center P ON P.code = S.ProfitCenterCode
  WHERE ${[periodCond(s), ...org].join(' AND ')}
  ${keys.length ? `GROUP BY ${keyCols.map((_, i) => i + 1).join(', ')}` : ''}`);
  }
  const base = [...ledger, ...sales];
  const agg = base.map((m) => (m.src === 'glSort' ? `MIN("${m.as}") AS "${m.as}"` : `SUM("${m.as}") AS "${m.as}"`));
  const counted = [...base.filter((m) => m.src !== 'glSort').map((m) => `"${m.as}"`), ...computed.map((m) => minusSql(m.base, m.minus))];
  const order = s.orderBy?.map((n) => {
    const i = keys.findIndex((k) => translator.resultNames(k.model).some((r) => r.name === n));
    return i < 0 ? null : `k${i}`;
  }).filter((x): x is string => !!x);
  return `SELECT ${[...keyCols, ...base.map((m) => `"${m.as}"`), ...computed.map((m) => `${minusSql(m.base, m.minus)} AS "${m.as}"`)].join(', ')}
FROM (
  SELECT ${[...keyCols, ...agg].join(', ')} FROM (
  ${parts.join('\n  UNION ALL\n  ')}
  ) u ${keys.length ? `GROUP BY ${keyCols.join(', ')}` : ''}
) g
WHERE ${counted.length ? counted.map((c) => `${c} IS NOT NULL`).join(' OR ') : 'TRUE'}${order?.length ? `\nORDER BY ${order.join(', ')}` : ''}`;
}

/** Result rows keyed as runDax keys the model's: key columns under their canonical name(s), measures as named. */
export async function ledgerQuery(s: LedgerSpec, exec: Exec): Promise<Row[]> {
  const keys = [...new Map(s.groupBy.map((ref) => [column(ref).model, column(ref)])).values()];
  const rows = await exec(ledgerSql(s));
  return rows.map((r) => {
    const out: Row = {};
    keys.forEach((k, i) => {
      for (const n of translator.resultNames(k.model)) out[n.name] = translator.resultValue(r[`k${i}`] ?? null, n.value);
    });
    for (const m of s.measures) {
      const v = r[m.as];
      out[m.as] = v === null || v === undefined ? null : m.src === 'glSort' ? v : Number(v);
    }
    return out;
  });
}

/** asOfQuery: the As Of pick's last FiscalYearPeriod key (text, as the model holds it). */
export const asOfKeySql = (r: Extract<StaticRequest, { kind: 'asOfKey' }>) =>
  `SELECT CAST(MAX(fyp) AS VARCHAR) AS key FROM period WHERE ymda = ${lit(r.period)}`;

/**
 * paretoQuery for a flow measure: [<ver> <metric> SelectedTime] (or the difference of two) for the Time Displayed
 * window at the As Of label, by the ranked field, under the slicers and legend toggles.
 */
export function paretoFlowSql(r: Extract<StaticRequest, { kind: 'paretoFlow' }>): string {
  const w = WINDOW_OF[r.time];
  const slices: Slice[] = r.terms.map((t, i) => ({ id: `t${i}`, ver: t.ver, w, back: 0 }));
  const keys = r.dims.map((ref) => ({ expr: COLUMNS[ref]?.sql ?? columnSql(ref), as: ref.replace(/^.*\[|\]$/g, '') }));
  const conds = r.segment ? [`C.segment = ${lit(literal(r.segment))}`] : [];
  const f = { ...r.f, period: r.label };
  return metricsQuery(f, keys, conds, slices, (col) => {
    const terms = r.terms.map((t, i) => {
      const e = metricSql(t.metric, (k) => col(`t${i}`, k));
      if (!e) throw new Error(`Static engine: unknown metric ${t.metric}`);
      return e;
    });
    return [['v', terms.length === 2 ? blankSub(terms[0], terms[1]) : terms[0]]];
  });
}

/** paretoFlowSql's rows, a hierarchy field read back under every canonical name it stands for (AccountL4Key / AccountL4). */
export async function paretoFlow(r: Extract<StaticRequest, { kind: 'paretoFlow' }>, exec: Exec): Promise<Row[]> {
  const rows = await exec(paretoFlowSql(r));
  return rows.map((row) => {
    const out: Row = { ...row };
    for (const ref of r.dims) {
      const c = COLUMNS[ref];
      if (!c?.is) continue;
      const v = row[ref.replace(/^.*\[|\]$/g, '')];
      for (const n of translator.resultNames(c.model)) out[n.name] = translator.resultValue(v ?? null, n.value);
    }
    return out;
  });
}
