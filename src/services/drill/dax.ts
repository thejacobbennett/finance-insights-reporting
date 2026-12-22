/**
 * Drill-through from the P&L Matrix to accounting documents and their journal
 * entry lines, as the Power BI report's "Actuals Detail Drill Through" and
 * "Journal Entry Detail" pages do. Needs a document-grain ledger (profile
 * feature `documentDrill`): the canonical FACT_SAP_PCA01 plus the document
 * columns below, and a GL master (DIM_GLHier_Master) that covers every account
 * a journal entry can hit, balance sheet included.
 */
import { filterArgs, str, treatas, type Filters } from '@/services/financials/dax';
import { STATEMENTS } from '@/services/financials/model';
import { drillColumnKnown, drillMeasureKnown } from '@/services/staticEngine/drillRefs';
import { tagged, type DrillColumn, type StaticRequest } from '@/services/staticEngine/requests';

const F = 'FACT_SAP_PCA01';
const GL = 'DIM_GLHier_Master';

/** Income-statement lines that hold postings; subtotals and ratio rows (GROSS PROFIT, Margin %) have none to list. */
export const POSTING_LINES = ['Revenues', 'Cost of Sales', 'Expenses', 'Other Income (Expense)', 'Provision for Income Taxes'];
export const canDrill = (path: string[]) => POSTING_LINES.some((l) => l.toLowerCase() === path[0]?.toLowerCase());

/** One clicked P&L Matrix cell: its row, its column and every slicer behind it. */
export interface DrillTarget {
  view: string;
  /** Row path from the top (AccountTypeName, FinStmtLevel3, …). */
  path: string[];
  /** The clicked column for views with a column axis (a period, quarter, company…). */
  column?: { label: string; filters: string[] };
  /** The matrix measure clicked (Curr Mth, YTD, Plan, vs. Plan…): the detail shows its amount only. */
  measure?: { label: string; ref: string };
  filters: Filters;
}

export interface DetailValue {
  label: string;
  ref: string;
}

/** Time words that tie a matrix column to its Displayed Value (YTD ↔ YTD Actual Amt, PY QTD ↔ PY QTD…). */
const TIME_WORDS = ['prior ttm', 'ttm', 'py qtd', 'qtd', 'prior ytd', 'pytd', 'ytd', 'prior mth', 'curr mth'];
/** A label's time window; a variance ("QTD vs. PY QTD") is read by its first side. */
const timeOf = (s: string) => {
  const side = s.toLowerCase().split(/\s+vs\.?\s+/)[0];
  return TIME_WORDS.find((w) => side.includes(w));
};

/**
 * The one amount the detail shows for the clicked column. An actual column is its own Displayed Value. A plan,
 * budget or variance column has no documents of its own, so it shows the actuals for the same window (`stand`
 * says what was clicked instead). Trend views have a single drill-thru Displayed Value for every column.
 */
export function pickValue(clicked: DrillTarget['measure'], options: DetailValue[]): { value: DetailValue; standIn?: string } {
  const list = options.length ? options : DEFAULT_VALUES;
  if (!clicked) return { value: list[0] };
  const ref = clicked.ref.replace(/^'[^']*'|^[A-Za-z_]\w*(?=\[)/, '').toLowerCase();
  const same = list.find((o) => o.ref.replace(/^'[^']*'|^[A-Za-z_]\w*(?=\[)/, '').toLowerCase() === ref);
  if (same) return { value: { ...same, label: clicked.label } };
  if (list.length === 1) return { value: list[0] };
  const t = timeOf(clicked.label);
  const byTime = t ? list.find((o) => timeOf(o.label) === t) : undefined;
  return { value: byTime ?? list[0], standIn: clicked.label };
}

/** The scope line of a drill: the row path and the clicked column. */
export const drillTrail = (t: DrillTarget) => [...t.path, ...(t.column ? [t.column.label] : [])].join(' › ');

/** The row and column as filter arguments. */
export const targetArgs = (t: DrillTarget): string[] => [
  ...t.path.map((v, i) => treatas([v], STATEMENTS.pnl.levels[i].column)),
  treatas([t.view], 'zHelper_IncomeStmt_ReportViewSelection[ViewSelection]'),
  ...filterArgs(t.filters),
  ...(t.column?.filters ?? []),
];

/** A clicked column's filters (single-column TREATAS, as drillColumn writes them) read back for the static engine; undefined if any isn't one. */
function columnFilters(t: DrillTarget): DrillColumn[] | undefined {
  const out: DrillColumn[] = [];
  for (const f of t.column?.filters ?? []) {
    const m = /^TREATAS\(\{(.*)\}, ([^,]+)\)$/s.exec(f.trim());
    if (!m || !drillColumnKnown(m[2])) return undefined;
    const values = [...m[1].matchAll(/"((?:[^"]|"")*)"/g)].map((x) => x[1].replace(/""/g, '"'));
    out.push({ ref: m[2].trim(), values });
  }
  return out;
}

/** Columns of the Actuals Detail table, in the report's order. `col` is the result column (bare name). */
export const DOC_COLUMNS = [
  { ref: 'DIM_COMPANY[CompanyNameWithCode]', col: 'CompanyNameWithCode', label: 'Company' },
  { ref: 'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenter]', col: 'ProfitCenter', label: 'Profit center' },
  { ref: `${F}[ReferenceDocument]`, col: 'ReferenceDocument', label: 'Reference' },
  { ref: `${F}[AccountingDocumentType]`, col: 'AccountingDocumentType', label: 'Doc type' },
  { ref: `${F}[AccountingDocumentTypeName]`, col: 'AccountingDocumentTypeName', label: 'Doc type name' },
  { ref: `${F}[PostingDate]`, col: 'PostingDate', label: 'Posting date' },
  { ref: `${F}[AccountingDocument]`, col: 'AccountingDocument', label: 'Accounting document' },
  { ref: `${F}[SourceLedger]`, col: 'SourceLedger', label: 'Ledger' },
  { ref: `${F}[FiscalYear]`, col: 'FiscalYear', label: 'Fiscal year' },
  { ref: `${F}[FiscalPeriod]`, col: 'FiscalPeriod', label: 'Period' },
  { ref: `${GL}[GLAcctCode]`, col: 'GLAcctCode', label: 'GL account' },
  { ref: `${GL}[GLAccountName]`, col: 'GLAccountName', label: 'GL account name' },
  { ref: `${F}[ClearingJournalEntry]`, col: 'ClearingJournalEntry', label: 'Clearing entry' },
  { ref: `${F}[Segment]`, col: 'Segment', label: 'Segment' },
] as const;

/** Most document rows one query returns (largest amounts first); the page says when the list is cut. */
export const DOC_LIMIT = 5000;

/**
 * The amounts the report shows for a Report View: the model's "Displayed Value"
 * field parameter (zParameter_IncomeStmt_ActDetailDisplay) for that view, e.g.
 * "Actual Amt" + "YTD Actual Amt", or the period trend's drill-thru measure.
 */
export const displayedValuesQuery = (view: string) =>
  tagged(`EVALUATE SELECTCOLUMNS(FILTER(zParameter_IncomeStmt_ActDetailDisplay, zParameter_IncomeStmt_ActDetailDisplay[Value4] = ${str(view)}), "label", zParameter_IncomeStmt_ActDetailDisplay[Parameter], "fields", zParameter_IncomeStmt_ActDetailDisplay[_a Fields], "order", zParameter_IncomeStmt_ActDetailDisplay[_a Order]) ORDER BY [order]`, { kind: 'drillValues', view });

/** Used when the model's parameter has nothing for the view. */
export const DEFAULT_VALUES = [
  { label: 'Actual Amt', ref: '[Act (P&L) Display]' },
  { label: 'YTD Actual Amt', ref: '[Act YTD (P&L) Display]' },
];

/** One row per accounting document (and GL account) under the clicked cell, largest first. */
export function documentsQuery(t: DrillTarget, values: { ref: string }[]): string {
  const cols = DOC_COLUMNS.map((c) => c.ref);
  const measures = values.map((v, i) => `"m${i}", ${v.ref}`);
  const request = documentsRequest(t, values);
  const dax = [
    'EVALUATE',
    `TOPN(${DOC_LIMIT}, SUMMARIZECOLUMNS(`,
    '  ' + [...cols, ...targetArgs(t), `"items", COUNT(${F}[AccountingDocumentItem])`, ...measures].join(',\n  '),
    `), ABS([m0]), DESC)`,
  ].join('\n');
  return request ? tagged(dax, request) : dax;
}

/** The static engine's request for documentsQuery, when it can answer it. */
export function documentsRequest(t: DrillTarget, values: { ref: string }[]): StaticRequest | undefined {
  const column = columnFilters(t);
  if (!column || !values.length || !values.every((v) => drillMeasureKnown(v.ref))) return undefined;
  return { kind: 'drillDocuments', f: t.filters, view: t.view, path: t.path, column, refs: values.map((v) => v.ref) };
}

/** The static engine's request for drillHeaderQuery, when it can answer it. */
export function drillHeaderRequest(t: DrillTarget): StaticRequest | undefined {
  const column = columnFilters(t);
  return column ? { kind: 'drillHeader', f: t.filters, column } : undefined;
}

/** The report's header lines for the drill (company, profit center, period, currency, ledger, fiscal year variant). */
export const drillHeaderQuery = (t: DrillTarget) => {
  const dax = `
EVALUATE
SUMMARIZECOLUMNS(
  ${[...filterArgs(t.filters), ...(t.column?.filters ?? [])].join(',\n  ')},
  "company", [SelectedCompanyText],
  "pc", [SelectedProfitCenterText],
  "period", [SelectedFiscalPeriodsText],
  "currency", [SelectedCurrencyText],
  "ledger", [SelectedSourceLedger],
  "variant", [SelectedFiscalYearVariant]
)`;
  const request = drillHeaderRequest(t);
  return request ? tagged(dax, request) : dax;
};

/** A document is unique within its company, fiscal year and ledger (document numbers repeat across companies). */
export interface DocumentKey {
  document: string;
  ledger: string;
  company: string;
  fiscalYear: string;
}

/**
 * The currency the matrix showed the clicked amount in, so the journal entry lists that one amount column. The
 * model's actuals follow zHelper_CurrencySelection and default to Global when nothing picks a currency.
 */
export function drillCurrency(f?: Filters): { key: 'lc' | 'gc'; label: string } {
  const pick = (f?.extra ?? []).find((a) => a.includes('zHelper_CurrencySelection[Description]'));
  return pick && /"Company Code"/i.test(pick) ? { key: 'lc', label: 'Amount (company code currency)' } : { key: 'gc', label: 'Amount (global currency)' };
}

/** Every line of one journal entry, balance-sheet lines included: no statement, period or slicer filters apply. */
export const journalEntryQuery = (d: DocumentKey) => tagged(`
EVALUATE
SUMMARIZECOLUMNS(
  ${F}[AccountingDocumentItem], ${F}[LedgerGLLineItem], ${F}[AccountingDocumentTypeName],
  ${GL}[GLAccountGroup], ${GL}[GLAcctCode], ${GL}[GLAccountName],
  ${F}[PostingDate], DIM_SAP_HIERARCHY_PCDEMO[ProfitCenter],
  ${treatas([d.document], `${F}[AccountingDocument]`)},
  ${treatas([d.ledger], `${F}[SourceLedger]`)},
  ${treatas([d.company], 'DIM_COMPANY[CompanyNameWithCode]')},
  ${treatas([d.fiscalYear], `${F}[FiscalYear]`)},
  "lc", [Amt (Company Code Currency)],
  "gc", [Amt (Global Currency)]
)
ORDER BY ${F}[AccountingDocumentItem]`, { kind: 'journalEntry', key: d });
