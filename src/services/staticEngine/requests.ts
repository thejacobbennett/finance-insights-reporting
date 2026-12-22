/**
 * Typed requests for the static build's in-browser engine (see engine.ts and sql.ts).
 *
 * A query builder that the engine can answer tags the DAX it returns with a request: the parameters it was built
 * from (filters, time window, rows…). In the static build, runDax looks the tag up and has DuckDB answer it from the
 * exported data instead of replaying a recorded result, so any combination of filters works. Untagged queries
 * still fall back to the recorded fixtures. Outside the static build tagging does nothing.
 *
 * Kept tiny and free of engine imports: the query builders that import it ship in every build.
 */
import type { TimeDisplayed } from '@/services/financials/dashboards';
import type { Filters } from '@/services/financials/dax';
import { STATIC_DATA } from '@/services/staticData';

import type { FlowTerm, LedgerSpec } from './ledgerSpec';

/** The profit center part of the slicer state (a company list's cross-filter). */
export type ProfitCenterPick = Pick<Filters, 'profitCenters' | 'profitCenterScope'>;

export type StaticRequest =
  /** Financial Summary matrix rows at `depth` (null = the total) beneath `under`. */
  | { kind: 'summaryMatrix'; f: Filters; t: TimeDisplayed; compare: 'Plan' | 'PY'; depth: number | null; under: string[] }
  /** Financial Summary trend: one metric by fiscal period, optionally for one matrix row. */
  | { kind: 'summaryTrend'; f: Filters; metric: string; row: string[] }
  /** Financial Summary heading: As Of year, period, calendar month and segments. */
  | { kind: 'summaryHeader'; f: Filters }
  /** The heading shared by most pages: refresh, As Of, scope texts. */
  | { kind: 'header'; f: Filters }
  /** A statement's Report View list or field parameter (statementParams.json, the model's own tables). */
  | { kind: 'statementParam'; key: 'pnl' | 'bs'; table: 'views' | 'measures' | 'dims' | 'dims2' }
  /** As Of period slicer list. */
  | { kind: 'periodList' }
  /** Company slicer list; `pc`: only companies the picked profit centers post to. */
  | { kind: 'companyList'; asOf: number | null; pc: ProfitCenterPick | null }
  /** Profit center slicer list, narrowed to the picked companies. */
  | { kind: 'profitCenterList'; companies: string[]; asOf: number | null }
  /** Each company's close state in the As Of period. */
  | { kind: 'closeStatus'; key: number }
  /**
   * Income Statement matrix rows at hierarchy `depth` beneath `under`, one value per column reference in `refs`
   * (pnlMeasures.ts), by the column fields `dims`; `expanded`: the first field's values drilled into the second.
   */
  | { kind: 'pnlMatrix'; f: Filters; under: string[]; depth: number; refs: string[]; dims: string[]; expanded: string[] }
  /** Income Statement trend report views (pnlTrend.ts): rows by zHelper_DisconnectedDateView fields `dims`; `expanded`: years drilled into periods. */
  | { kind: 'pnlTrend'; f: Filters; under: string[]; depth: number; refs: string[]; dims: string[]; expanded: string[] }
  /** Whether plan equals budget for every GL account and period of fiscal year `fy` (usePlanMatchesBudget). */
  | { kind: 'planMatchesBudget'; f: Filters; fy: number }
  /**
   * Model measures at each As Of label (SUMMARIZECOLUMNS by YearMonthDefaultAll): `measures` pairs an output column
   * with a measure key of bs.ts LABEL_MEASURES; `time`: the Time Displayed of the SelectedTime measures.
   */
  | { kind: 'labelMeasures'; f: Filters; labels: string[]; time: TimeDisplayed | null; measures: [string, string][] }
  /** [Act (Balance Sheet)] by FinStmtLevel3 (› FinStmtLevel4 with `detail`) at each label. */
  | { kind: 'bsLines'; f: Filters; labels: string[]; detail: boolean }
  /** The balance sheet's FinStmtLevel2 › FinStmtLevel3 pairs. */
  | { kind: 'bsSides' }
  /** CFO Summary: sign-corrected P&L by account type × FinStmtLevel3 for Time Displayed at one label. */
  | { kind: 'pnlLines'; f: Filters; label: string; time: TimeDisplayed }
  /** Balance sheet matrix rows at `depth` beneath `under` (null: the blank group), numeric columns (bs.ts bsColumn). */
  | { kind: 'bsMatrix'; f: Filters; under: (string | null)[]; depth: number; refs: string[] }
  /** The Balance Sheet sides' totals for numeric columns. */
  | { kind: 'bsSideTotals'; f: Filters; refs: string[]; sides: string[] }
  /** Balance Sheet matrix (/bs) rows with the report views' text "… Display" columns (bsDisplay.ts), by `dims` (YearPeriod) for trends. */
  | { kind: 'bsDisplay'; f: Filters; under: (string | null)[]; depth: number; refs: string[]; dims: string[] }
  /** The /bs sides' totals for the Display columns' numeric twins (bsDisplay.ts). */
  | { kind: 'bsDisplayTotals'; f: Filters; refs: string[]; sides: string[]; dims: string[] }
  /** The balance sheet's top-level groups (rootMembersQuery). */
  | { kind: 'bsRoots' }
  /** The analysis pages' As Of key: the As Of pick's last FiscalYearPeriod (asOfQuery). */
  | { kind: 'asOfKey'; period: string }
  /** A ledger / sales-summary SUMMARIZECOLUMNS (ledgerSpec.ts): P&L and Expense Analysis, Unit Economics, Pareto ledger and volume. */
  | { kind: 'ledger'; spec: LedgerSpec }
  /** A Pareto flow measure ([… SelectedTime], or a variance of two) by the ranked field `dims`, at As Of `label`. */
  | { kind: 'paretoFlow'; f: Filters; label: string; time: TimeDisplayed; dims: string[]; segment?: string; terms: FlowTerm[] }
  /** The P&L drill-through's Displayed Values for a Report View (zParameter_IncomeStmt_ActDetailDisplay). */
  | { kind: 'drillValues'; view: string }
  /** The documents beneath a clicked P&L Matrix cell: its row `path`, its column's filters and the Displayed Values `refs`. */
  | { kind: 'drillDocuments'; f: Filters; view: string; path: string[]; column: DrillColumn[]; refs: string[] }
  /** The drill-through's header lines. */
  | { kind: 'drillHeader'; f: Filters; column: DrillColumn[] }
  /** Every line of one accounting document. */
  | { kind: 'journalEntry'; key: { document: string; ledger: string; company: string; fiscalYear: string } };

/** One filter of a clicked matrix column: a column-axis field and its value(s). */
export interface DrillColumn {
  ref: string;
  values: string[];
}

const tags = new Map<string, StaticRequest>();

/** Returns `dax` unchanged; in the static build, remembers that `request` answers it. */
export function tagged(dax: string, request: StaticRequest): string {
  // Extra filter arguments (dashboard cross-filters) are raw DAX the engine can't read: leave those to the fixtures.
  if (STATIC_DATA && !('f' in request && request.f.extra?.length)) tags.set(dax, request);
  return dax;
}

/** The request a query was tagged with, if any. */
export const requestFor = (dax: string): StaticRequest | undefined => tags.get(dax);
