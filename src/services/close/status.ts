/**
 * Period close status by company code, from the model's FACT_SAP_PCA01[Closed Flag]: "1" closed, "0" open.
 * Companies close on their own calendars, so a period can be closed for one company and still open for
 * another. A company should carry one flag per period; MIN and MAX of the flag show it, and a company with
 * both is reported as mixed. Rows with no flag (budget / plan only) don't count.
 */
import type { DaxRow } from '@/services/financials/runDax';
import { tagged } from '@/services/staticEngine/requests';

/** Each company's flag range at `key` (FISCPER, e.g. 2027003) and its last closed period. */
export const closeStatusQuery = (key: number) => tagged(`
EVALUATE
SUMMARIZECOLUMNS(
  DIM_COMPANY[Business Segment], DIM_COMPANY[CompanyGroup], DIM_COMPANY[COMPANY_CODE], DIM_COMPANY[COMPANY_NAME], DIM_COMPANY[CompanyNameWithCode],
  "minF", CALCULATE(MIN(FACT_SAP_PCA01[Closed Flag]), FACT_SAP_PCA01[FISCPER] = ${Math.round(key)}, FACT_SAP_PCA01[Closed Flag] IN {"0", "1"}),
  "maxF", CALCULATE(MAX(FACT_SAP_PCA01[Closed Flag]), FACT_SAP_PCA01[FISCPER] = ${Math.round(key)}, FACT_SAP_PCA01[Closed Flag] IN {"0", "1"}),
  "lastClosed", CALCULATE(MAX(FACT_SAP_PCA01[FISCPER]), FACT_SAP_PCA01[Closed Flag] = "1")
)
ORDER BY DIM_COMPANY[COMPANY_CODE]`, { kind: 'closeStatus', key });

/** Each company's flag range in each of the given periods (FISCPER), for the close strip. */
export const closeStripQuery = (keys: number[]) => `
EVALUATE
SUMMARIZECOLUMNS(
  DIM_COMPANY[CompanyNameWithCode], FACT_SAP_PCA01[FISCPER],
  TREATAS({${keys.map((k) => Math.round(k)).join(', ')}}, FACT_SAP_PCA01[FISCPER]),
  "minF", CALCULATE(MIN(FACT_SAP_PCA01[Closed Flag]), FACT_SAP_PCA01[Closed Flag] IN {"0", "1"}),
  "maxF", CALCULATE(MAX(FACT_SAP_PCA01[Closed Flag]), FACT_SAP_PCA01[Closed Flag] IN {"0", "1"})
)`;

/** closed: every flag "1"; open: every flag "0"; mixed: both (shouldn't happen); none: no flagged rows in the period. */
export type CloseState = 'closed' | 'open' | 'mixed' | 'none';

export interface CompanyClose {
  segment: string;
  group: string;
  code: string;
  name: string;
  /** DIM_COMPANY[CompanyNameWithCode], the company slicer's value. */
  nameWithCode: string;
  /** Last closed FISCPER (2027002), or null when no period is flagged closed. */
  lastClosed: number | null;
  state: CloseState;
  /** Months between the last closed period and `key` (P013 counts as P12); 0 when closed, null when never closed. */
  behind: number | null;
}

/** Month number for period arithmetic; P013 (year-end adjustments) sits on P12. */
export const monthOf = (key: number) => Math.floor(key / 1000) * 12 + Math.min(key % 1000, 12) - 1;
export const keyOf = (month: number) => Math.floor(month / 12) * 1000 + (month % 12) + 1;
/** "FY2027 P03" */
export const periodName = (key: number) => `FY${Math.floor(key / 1000)} P${String(key % 1000).padStart(2, '0')}`;

export const stateOf = (minF: unknown, maxF: unknown): CloseState =>
  minF === null || minF === undefined || minF === '' ? 'none' : minF !== maxF ? 'mixed' : String(minF) === '1' ? 'closed' : 'open';

export function companyCloses(rows: DaxRow[], key: number): CompanyClose[] {
  const at = monthOf(key);
  return rows.map((r) => {
    const last = typeof r.lastClosed === 'number' ? r.lastClosed : null;
    const state = stateOf(r.minF, r.maxF);
    return {
      segment: String(r['Business Segment'] ?? '') || 'Unassigned',
      group: String(r.CompanyGroup ?? ''),
      code: String(r.COMPANY_CODE ?? ''),
      name: String(r.COMPANY_NAME ?? ''),
      nameWithCode: String(r.CompanyNameWithCode ?? ''),
      lastClosed: last,
      state,
      behind: state === 'closed' ? 0 : last === null ? null : Math.max(0, at - monthOf(last)),
    };
  });
}
