/**
 * The parts of the "ECC Financials Model" the app queries, mirroring the
 * "Summit Ridge ECC Financials Report" matrices. Views, their measures and their
 * column dimensions are NOT listed here — they are read at runtime from the
 * model's field-parameter tables, so the app follows the model when it changes.
 */

export type StatementKey = 'pnl' | 'bs';

export interface HierarchyLevel {
  /** Row column, e.g. `DIM_SAP_HIERARCHY_1INCSTMT[FinStmtLevel3]`. */
  column: string;
  /** DAX that orders siblings; evaluated per row under IGNORE(). */
  sortExpr: string;
  /**
   * Account hierarchy depth this level represents, compared against
   * `MaxHierLevel` to know whether a row can expand further. Undefined for
   * the structure-table levels, whose children are decided by `hasChildrenExpr`.
   */
  depth?: number;
}

export interface StatementDef {
  key: StatementKey;
  title: string;
  /** Table holding the Report View slicer values (ViewSelection, Sort). */
  viewTable: string;
  /** Field parameter tables filtered by the view via `Value4`. */
  measuresParam: { table: string; label: string; fields: string; order: string };
  dimensionsParam: { table: string; label: string; fields: string; order: string };
  /** Second column level a view can drill into (e.g. Year → Period), when the model defines one. */
  dimensionsLevel2Param?: { table: string; label: string; fields: string; order: string };
  /** Report View each page opens with (the Report View slicer is per page, as in the Power BI report). */
  defaultView: { matrix: string; dashboard: string };
  levels: HierarchyLevel[];
  hierarchyTable: string;
  /** Rows expanded on first load, matching the Power BI matrix defaults (level-0 keys). */
  defaultExpanded: 'all' | string[];
  /** Matrix title prefix, e.g. "Income Statement - Curr Mth / YTD". */
  matrixTitle: string;
  /**
   * Mirrors the report matrix's "column subtotals" setting. When off, views
   * with a column dimension get no Total column — and must not, because the
   * trend measures return misleading values with no period in scope.
   */
  columnTotals: boolean;
  /** Sibling order that overrides the model's sort at a depth (e.g. Balance Sheet lines in statement order). */
  levelOrder?: Record<number, string[]>;
}

const PNL_DIM = 'DIM_SAP_HIERARCHY_1INCSTMT';
const PNL_STRUCT = 'zHelper_IncomeStmt_FinancialsStructure';
const BS_DIM = 'DIM_SAP_HIERARCHY_7BALSHEET';
const BS_STRUCT = 'zHelper_BalSheet_FinancialsStructure';

export const STATEMENTS: Record<StatementKey, StatementDef> = {
  pnl: {
    key: 'pnl',
    title: 'Income Statement',
    matrixTitle: 'Income Statement',
    viewTable: 'zHelper_IncomeStmt_ReportViewSelection',
    measuresParam: {
      table: 'zParameter_IncomeStmtMeasures',
      label: 'Parameter',
      fields: 'Parameter Fields',
      order: 'Parameter Order',
    },
    dimensionsParam: {
      table: 'zParameter_IncomeStmtDimensions',
      label: 'Parameter',
      fields: 'Parameter Fields',
      order: 'Parameter Order',
    },
    dimensionsLevel2Param: {
      table: 'zParameter_IncomeStmtDimensions_Level2',
      label: 'Parameter',
      fields: 'Parameter Fields',
      order: 'Parameter Order',
    },
    defaultView: { matrix: 'Curr Mth / YTD with Plan', dashboard: 'Curr Mth / YTD with Plan' },
    hierarchyTable: PNL_DIM,
    levels: [
      { column: `${PNL_STRUCT}[AccountTypeName]`, sortExpr: `MIN(${PNL_STRUCT}[AcctSortNum])`, depth: 2 },
      { column: `${PNL_DIM}[FinStmtLevel3]`, sortExpr: `MIN(${PNL_DIM}[FinStmtLevel3Sort])`, depth: 3 },
      { column: `${PNL_DIM}[FinStmtLevel4]`, sortExpr: `MIN(${PNL_DIM}[FinStmtLevel4Sort])`, depth: 4 },
      { column: `${PNL_DIM}[FinStmtLevel5]`, sortExpr: `MIN(${PNL_DIM}[FinStmtLevel5Sort])`, depth: 5 },
    ],
    defaultExpanded: ['Expenses', 'Other Income (Expense)'],
    columnTotals: true,
  },
  bs: {
    key: 'bs',
    title: 'Balance Sheet',
    matrixTitle: 'Balance Sheet',
    viewTable: 'zHelper_BalSheet_ReportViewSelection',
    defaultView: { matrix: 'Summary View', dashboard: 'Summary View' },
    measuresParam: {
      table: 'zParameter_BalSheetMeasures',
      label: 'Parameter',
      fields: 'Parameter Fields',
      order: 'Parameter Order',
    },
    dimensionsParam: {
      table: 'zParameter_BalSheetDimensions',
      label: 'zParameter_BalSheetDimensions',
      fields: 'zParameter_BalSheetDimensions Fields',
      order: 'zParameter_BalSheetDimensions Order',
    },
    hierarchyTable: BS_DIM,
    levels: [
      { column: `${BS_STRUCT}[AccountTypeGroupName]`, sortExpr: `MIN(${BS_STRUCT}[GroupSort])` },
      { column: `${BS_STRUCT}[AccountTypeName]`, sortExpr: `MIN(${BS_STRUCT}[AcctSortNum])`, depth: 3 },
      { column: `${BS_DIM}[FinStmtLevel4]`, sortExpr: `MIN(${BS_DIM}[RACCTSort])`, depth: 4 },
      { column: `${BS_DIM}[FinStmtLevel5]`, sortExpr: `MIN(${BS_DIM}[RACCTSort])`, depth: 5 },
    ],
    defaultExpanded: 'all',
    columnTotals: false,
    // Same order as the Balance Sheet Analysis statement: current, then fixed, then other.
    levelOrder: {
      1: [
        'Current Assets',
        'Property, Plant & Equipment',
        'Investments',
        'Other Assets',
        'Current Liabilities',
        'Long-Term Debt',
        'Other Liabilities',
        'Common Stock',
        'Additional Paid in Capital',
        "Partners' Capital",
        "Members' Capital",
        'Accumulated Other Compre. Income',
        'Retained Earnings',
        'Current Earnings',
      ],
    },
  },
};

/** The two "Legend" toggles; filtering the Stage column is how the model reads them. */
export const TOGGLES = {
  closedOnly: 'Only Show Closed Periods in Actuals',
  include013: 'Display Period 013 Impact in Period 012 & Calculations',
} as const;

/**
 * Report Views the model defines but the app doesn't offer: the empty
 * "24 Mth Balance Trend by Period", the Balance Sheet's "3 Yr Comparative"
 * (the Income Statement's "3 Yr Comparative - …" views stay) and every Cost Center view.
 */
export const HIDDEN_VIEWS: RegExp[] = [/^24 Mth Balance Trend by Period$/i, /^3 Yr Comparative$/i, /cost center/i];


/** Default "As Of Fiscal Period" slicer value in the report. */
export const DEFAULT_PERIOD = 'Prior Period';
