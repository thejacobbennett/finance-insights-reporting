import { STATEMENTS, TOGGLES, type StatementDef, type StatementKey } from './model';

/**
 * A hierarchy-slicer selection expressed the way Power BI filters it: tuples
 * over the hierarchy's columns down to the deepest level actually selected.
 * Selecting a whole Company Group filters (Segment, Group) — not its companies —
 * which is what the model's "Selected…Text" measures read via ISFILTERED.
 */
export interface HierarchyScope {
  /** Hierarchy columns from the top, e.g. [Business Segment, CompanyGroup]; empty = no filter (Select all). */
  columns: string[];
  tuples: string[][];
  /** Every value is selected (even when the filter names each one, as the static build's does). */
  all?: boolean;
}

/** Slicer state shared by every page, applied the same way Power BI applies it. */
export interface Filters {
  /** DATE_FISCALPERIOD[YearMonthDefaultAll] value, e.g. "Prior Period" or "2027001". */
  period: string;
  /** Selected DIM_COMPANY[CompanyNameWithCode] leaves (slicer UI state); empty = all. */
  companies: string[];
  /** How the company selection filters the model; falls back to the leaves when absent. */
  companyScope?: HierarchyScope;
  /** Selected DIM_SAP_HIERARCHY_PCDEMO[ProfitCenter] leaves; empty = all. */
  profitCenters: string[];
  profitCenterScope?: HierarchyScope;
  closedOnly: boolean;
  include013: boolean;
  /**
   * Leave out intercompany ledger lines (FACT_SAP_PCA01[Intercompany]), like a consolidation elimination. Only set
   * by the slicer panel when the profile has the `intercompany` feature.
   */
  excludeIntercompany?: boolean;
  /** Extra SUMMARIZECOLUMNS filter arguments, e.g. dashboard cross-filters. */
  extra?: string[];
}

export const COMPANY_COLUMNS = [
  'DIM_COMPANY[Business Segment]',
  'DIM_COMPANY[CompanyGroup]',
  'DIM_COMPANY[CompanyNameWithCode]',
];
export const PROFIT_CENTER_COLUMNS = [
  'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL2]',
  'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL3]',
  'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenter]',
];

export const str = (s: string) => `"${s.replace(/"/g, '""')}"`;
const list = (values: string[]) => `{${values.map(str).join(', ')}}`;
export const treatas = (values: string[], column: string) => `TREATAS(${list(values)}, ${column})`;

/** Multi-column TREATAS: TREATAS({("SEG", "Granite Paving"), …}, Col1, Col2). */
function scopeFilter(scope: HierarchyScope): string {
  if (scope.columns.length === 1) return treatas(scope.tuples.map((t) => t[0]), scope.columns[0]);
  const rows = scope.tuples.map((t) => `(${t.map(str).join(', ')})`).join(', ');
  return `TREATAS({${rows}}, ${scope.columns.join(', ')})`;
}

/** Normalises a field-parameter reference such as `'DIM_COMPANY'[COMPANY_NAME]`. */
export const unquoteRef = (ref: string) => ref.replace(/^'([^']+)'/, '$1');

/** Filter that leaves out intercompany ledger lines (see Filters.excludeIntercompany). */
export const INTERCOMPANY_ELIMINATION = 'TREATAS({FALSE}, FACT_SAP_PCA01[Intercompany])';

/**
 * Company and Profit Center slicer filters alone (no period or legend toggles), plus the intercompany elimination
 * when it's on: it belongs to the scope, so every query that honours the slicers honours it too.
 */
export function scopeArgs(
  f: Pick<Filters, 'companies' | 'companyScope' | 'profitCenters' | 'profitCenterScope' | 'excludeIntercompany'>
): string[] {
  const args: string[] = [];
  if (f.companyScope) {
    if (f.companyScope.columns.length) args.push(scopeFilter(f.companyScope));
  }
  else if (f.companies.length) args.push(treatas(f.companies, 'DIM_COMPANY[CompanyNameWithCode]'));
  if (f.profitCenterScope) {
    if (f.profitCenterScope.columns.length) args.push(scopeFilter(f.profitCenterScope));
  }
  else if (f.profitCenters.length) args.push(treatas(f.profitCenters, 'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenter]'));
  if (f.excludeIntercompany) args.push(INTERCOMPANY_ELIMINATION);
  return args;
}

/** The Profit Center slicer's filter argument alone, or null when it doesn't filter (nothing or "Select all" selected). */
export function profitCenterArg(f: Pick<Filters, 'profitCenters' | 'profitCenterScope'>): string | null {
  return scopeArgs({ companies: [], profitCenters: f.profitCenters, profitCenterScope: f.profitCenterScope })[0] ?? null;
}

/** True when the Company slicer filters the model (anything short of nothing / "Select all"). */
export const companyFiltered = (f: Pick<Filters, 'companies' | 'companyScope'>) =>
  scopeArgs({ companies: f.companies, companyScope: f.companyScope, profitCenters: [] }).length > 0;

/** Filter arguments for SUMMARIZECOLUMNS, one TREATAS per active slicer. */
export function filterArgs(f: Filters): string[] {
  const args = [treatas([f.period], 'DATE_FISCALPERIOD[YearMonthDefaultAll]'), ...scopeArgs(f)];
  const stages: string[] = [];
  if (f.closedOnly) stages.push(TOGGLES.closedOnly);
  if (f.include013) stages.push(TOGGLES.include013);
  if (stages.length) args.push(treatas(stages, 'zHelper_ToggleActiveImages[Stage]'));
  return [...args, ...(f.extra ?? [])];
}

/** {@link filterArgs} without the As Of period, for queries that pick their own periods. */
export const nonPeriodArgs = (f: Filters): string[] => filterArgs(f).slice(1);

// ---------------------------------------------------------------------------
// Report View configuration (read from the model's field parameters)
// ---------------------------------------------------------------------------

export const viewListQuery = (s: StatementDef) =>
  `EVALUATE SELECTCOLUMNS(${s.viewTable}, "view", ${s.viewTable}[ViewSelection], "sort", ${s.viewTable}[Sort]) ORDER BY [sort]`;

const paramQuery = (p: StatementDef['measuresParam']) =>
  `EVALUATE SELECTCOLUMNS(${p.table}, "label", ${p.table}[${p.label}], "fields", ${p.table}[${p.fields}], "order", ${p.table}[${p.order}], "view", ${p.table}[Value4]) ORDER BY [order]`;

export const measuresParamQuery = (s: StatementDef) => paramQuery(s.measuresParam);
export const dimensionsParamQuery = (s: StatementDef) => paramQuery(s.dimensionsParam);
export const dimensionsLevel2ParamQuery = (s: StatementDef) =>
  s.dimensionsLevel2Param ? paramQuery(s.dimensionsLevel2Param) : null;

// ---------------------------------------------------------------------------
// Matrix
// ---------------------------------------------------------------------------

export interface MatrixColumns {
  /** `variance`: a difference column, coloured favourable/unfavourable (costs reversed). */
  measures: { label: string; ref: string; variance?: boolean }[];
  /** Column-axis field for trend/by-company views; absent for plain views. */
  dimension?: string;
  /** Column field a `dimension` value can be expanded into (e.g. Year → YearPeriod). */
  dimension2?: string;
}

export interface MatrixQuery {
  key: StatementKey;
  view: string;
  /** Ancestor values the result is restricted to (level 0 first). */
  under: string[];
  /** Hierarchy level returned; every level from 0 to here is grouped. */
  depth: number;
  cols: MatrixColumns;
  filters: Filters;
  /** Column-axis fields to group by, e.g. [dimension] or [dimension, dimension2]. */
  dims: string[];
  /** Extra filter arguments, e.g. which `dimension` values are expanded. */
  extraFilters?: string[];
}

/**
 * All rows at hierarchy level `depth` beneath `under`. Every ancestor level is
 * grouped too — the way the Power BI matrix groups a drilled row — so the
 * model's ISINSCOPE logic (subtotals, blanked calculated rows) is identical,
 * and one query returns the children of several parents at once.
 */
export function matrixQuery(q: MatrixQuery): string {
  const s = STATEMENTS[q.key];
  const level = s.levels[q.depth];
  const maxLevel = `CALCULATE(MAX(${s.hierarchyTable}[MaxHierLevel]))`;
  const gl =
    level.depth === undefined
      ? 'BLANK()'
      : `IF(${maxLevel} = ${level.depth}, CALCULATE(SELECTEDVALUE(${s.hierarchyTable}[RACCT])))`;

  // Rows on hierarchy-table levels must exist in the hierarchy. Ratio rows
  // (Current Ratio, DSO…) ignore it, so without this guard every Level 4
  // member would appear as a phantom child of each ratio.
  const onHierarchy = level.column.startsWith(`${s.hierarchyTable}[`);
  const measure = (ref: string) => (onHierarchy ? `IF(NOT ISEMPTY(${s.hierarchyTable}), ${ref})` : ref);

  return [
    'EVALUATE',
    'SUMMARIZECOLUMNS(',
    '  ' +
      [
        ...s.levels.slice(0, q.depth + 1).map((l) => l.column),
        ...q.dims,
        ...q.under.map((v, i) => treatas([v], s.levels[i].column)),
        treatas([q.view], `${s.viewTable}[ViewSelection]`),
        ...filterArgs(q.filters),
        ...(q.extraFilters ?? []),
        `"sort", IGNORE(${level.sortExpr})`,
        `"gl", IGNORE(${gl})`,
        ...q.cols.measures.map((m, i) => `"m${i}", ${measure(m.ref)}`),
      ].join(',\n  '),
    ')',
  ].join('\n');
}

/**
 * Numeric twin of a Balance Sheet view measure: the views show text
 * "… Display" measures, which fail on a whole side (Assets, Liabilities…);
 * the numbers behind them don't. `[Act vs. LY (Balance Sheet) Variance Display]`
 * → `[Act vs. LY Variance (Balance Sheet)]`, otherwise " Display" is dropped.
 */
export function numericRef(ref: string): string {
  if (/\(Balance Sheet\) Variance Display\]$/.test(ref)) return ref.replace(/\(Balance Sheet\) Variance Display\]$/, 'Variance (Balance Sheet)]');
  return ref.replace(/ Display\]$/, ']');
}

/** Balance Sheet sides that get a "Total …" row (the other top-level groups are ratio headings). */
export const BS_SIDES = ['Assets', 'Liabilities', 'Minority Interests', "Stockholders' Equity"];

/** Each Balance Sheet side's totals for the view's (numeric) measures, by the column axis when it has one. */
export function sideTotalsQuery(q: { view: string; cols: MatrixColumns; filters: Filters; dims: string[] }): string {
  const s = STATEMENTS.bs;
  const level = s.levels[0].column;
  return [
    'EVALUATE',
    'SUMMARIZECOLUMNS(',
    '  ' +
      [
        level,
        ...q.dims,
        treatas(BS_SIDES, level),
        treatas([q.view], `${s.viewTable}[ViewSelection]`),
        ...filterArgs(q.filters),
        ...q.cols.measures.map((m, i) => `"m${i}", ${numericRef(m.ref)}`),
      ].join(',\n  '),
    ')',
  ].join('\n');
}

/**
 * Every top-level member of a statement whose top level is a heading
 * (Balance Sheet groups like "Liquidity" carry no values of their own, so the
 * level query alone would drop them).
 */
export function rootMembersQuery(key: StatementKey): string {
  const level = STATEMENTS[key].levels[0];
  return `EVALUATE SUMMARIZECOLUMNS(${level.column}, "sort", ${level.sortExpr})`;
}

// ---------------------------------------------------------------------------
// Slicer lists
// ---------------------------------------------------------------------------

/** Periods the "As Of Fiscal Period" slicer offers, newest first. */
export const periodListQuery = () => `
EVALUATE
FILTER(
  SUMMARIZECOLUMNS(
    DATE_FISCALPERIOD[YearMonthDefaultAll],
    FILTER(ALL(DATE_FISCALPERIOD[IsCurrMthOrPrior]), DATE_FISCALPERIOD[IsCurrMthOrPrior] = 1),
    "key", MAX(DATE_FISCALPERIOD[FiscalYearPeriod]),
    "f", [z_SlicerFilter]
  ),
  [f] <> BLANK()
)
ORDER BY [key] DESC`;

/**
 * Actual GL postings (FACT_SAP_PCA01 rows with ActPlanStatus "Actual") in the As Of period's fiscal year, up to that
 * period (`asOf` = FISCPER, e.g. 2027003). Budget and plan rows don't count: every unit has those for the whole year.
 */
const postingsIn = (asOf?: number | null) =>
  asOf
    ? `,
    "n", CALCULATE(COUNTROWS(FACT_SAP_PCA01), TREATAS({${Math.floor(asOf / 1000)}}, DATE_FISCALPERIOD[FiscalYear]), FACT_SAP_PCA01[FISCPER] <= ${Math.round(asOf)}, FACT_SAP_PCA01[ActPlanStatus] = "Actual")`
    : '';
const withPostings = (asOf?: number | null) => (asOf ? ' && [n] > 0' : '');

/**
 * Business Segment > Company Group > Company, as the Company slicer shows it. With `asOf` (the As Of period's
 * FISCPER), only companies with actual GL postings in that fiscal year to date. With `filter` (e.g. the Profit
 * Center slicer's), only companies whose postings fall under it.
 */
export const companyListQuery = (asOf?: number | null, filter?: string | null) => `
EVALUATE
FILTER(
  SUMMARIZECOLUMNS(
    DIM_COMPANY[Business Segment], DIM_COMPANY[CompanyGroup], DIM_COMPANY[CompanyNameWithCode],
    ${filter ? filter + ',' : ''}
    "f", [z_SlicerFilter]${postingsIn(asOf)}
  ),
  [f] <> BLANK() && NOT ISBLANK(DIM_COMPANY[Business Segment])${withPostings(asOf)}
)
ORDER BY DIM_COMPANY[Business Segment], DIM_COMPANY[CompanyGroup], DIM_COMPANY[CompanyNameWithCode]`;

/** Profit Center L2 > L3 > PC, cross-filtered by the selected companies; with `asOf`, only those with actual GL postings that fiscal year to date. */
export const profitCenterListQuery = (companies: string[], asOf?: number | null) => `
EVALUATE
FILTER(
  SUMMARIZECOLUMNS(
    DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL2], DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL3], DIM_SAP_HIERARCHY_PCDEMO[ProfitCenter],
    ${companies.length ? treatas(companies, 'DIM_COMPANY[CompanyNameWithCode]') + ',' : ''}
    "f", [z_SlicerFilter]${postingsIn(asOf)}
  ),
  [f] <> BLANK()${withPostings(asOf)}
)
ORDER BY DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL2], DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL3], DIM_SAP_HIERARCHY_PCDEMO[ProfitCenter]`;

/**
 * Company chip text when only profit centers are filtered: the companies those profit centers post to
 * (actuals in the As Of period's fiscal year to date, the rule the Company slicer uses), instead of "*".
 */
const PC_COMPANIES_SHOWN = 6;
const PC_COMPANIES_TEXT = `
    VAR asOf = MAX(DATE_FISCALPERIOD[FiscalYearPeriod])
    VAR cos = FILTER(
      VALUES(DIM_COMPANY[CompanyNameWithCode]),
      NOT ISBLANK(DIM_COMPANY[CompanyNameWithCode])
        && CALCULATE(
          COUNTROWS(FACT_SAP_PCA01),
          REMOVEFILTERS(DATE_FISCALPERIOD),
          DATE_FISCALPERIOD[FiscalYear] = INT(asOf / 1000),
          FACT_SAP_PCA01[FISCPER] <= asOf,
          FACT_SAP_PCA01[ActPlanStatus] = "Actual"
        ) > 0
    )
    VAR n = COUNTROWS(cos)
    RETURN "Company(s): "
      & IF(n = 0, "(none)", CONCATENATEX(TOPN(${PC_COMPANIES_SHOWN}, cos, DIM_COMPANY[CompanyNameWithCode], ASC), DIM_COMPANY[CompanyNameWithCode], ", ", DIM_COMPANY[CompanyNameWithCode], ASC))
      & IF(n > ${PC_COMPANIES_SHOWN}, " +" & (n - ${PC_COMPANIES_SHOWN}) & " more")`;

/** Header text measures shown above each matrix. */
/** Slicer level → its label in the scope chip. */
const SCOPE_LEVELS = ['Segment(s)', 'Company Group(s)', 'Company(s)'];

/**
 * The Company slicer's selection as the scope chip's text, at the level it was picked: "Segment(s): *" for everything,
 * else the segments, company groups or companies chosen ("+N more" past five). Null without a company selection.
 */
export function companyScopeText(f: Pick<Filters, 'companyScope'>): string | null {
  const s = f.companyScope;
  if (!s) return null;
  if (s.all || !s.columns.length) return str('Segment(s): *');
  const names = [...new Set(s.tuples.map((t) => t[t.length - 1]))];
  const shown = names.length > 5 ? `${names.slice(0, 5).join(', ')} +${names.length - 5} more` : names.join(', ');
  return str(`${SCOPE_LEVELS[s.columns.length - 1] ?? 'Company(s)'}: ${shown}`);
}

export const headerQuery = (filters: Filters) => `
EVALUATE
SUMMARIZECOLUMNS(
  ${filterArgs(filters).join(',\n  ')},
  "refresh", [z_LastRefreshDate],
  "asOf", [SelectedFiscalYearPeriodTitle],
  "company", ${companyScopeText(filters) ?? (!companyFiltered(filters) && profitCenterArg(filters) ? PC_COMPANIES_TEXT : '[SelectedCompanyText]')},
  "pc", [SelectedProfitCenterText],
  "period", [SelectedFiscalPeriodsText]
)`;
