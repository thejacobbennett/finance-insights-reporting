import { useDax } from '@/hooks/useDax';
import { scopeArgs, type Filters } from '@/services/financials/dax';
import { tagged } from '@/services/staticEngine/requests';

/** GL account × fiscal period pairs of fiscal year `fy` in the report's scope whose budget and plan differ ("diff"). */
export const planMatchesBudgetQuery = (filters: Filters, fy: number) =>
  tagged(
    [
      'DEFINE',
      '  MEASURE FACT_SAP_PCA01[_b] = SUM(FACT_SAP_PCA01[BUDGET])',
      '  MEASURE FACT_SAP_PCA01[_p] = SUM(FACT_SAP_PCA01[PLAN])',
      'EVALUATE ROW("diff", SUMX(SUMMARIZECOLUMNS(',
      '  ' +
        [
          'DIM_SAP_HIERARCHY_1INCSTMT[RACCT]',
          'DATE_FISCALPERIOD[FISCALPERIOD]',
          `TREATAS({${fy}}, DATE_FISCALPERIOD[FiscalYear])`,
          ...scopeArgs(filters),
          '"b", [_b]',
          '"p", [_p]',
        ].join(',\n  '),
      '), IF(ABS([b] - [p]) > 0.005, 1, 0)))',
    ].join('\n'),
    { kind: 'planMatchesBudget', f: filters, fy }
  );

/**
 * Whether the model's Plan equals its Budget for every GL account and period of fiscal year `fy` in the
 * report's scope (true), differs anywhere (false), or isn't known yet (undefined). Pages use it to leave out
 * Plan columns that would only repeat Budget.
 */
export function usePlanMatchesBudget(filters: Filters, fy: number | undefined): boolean | undefined {
  const s = useDax(fy ? planMatchesBudgetQuery(filters, fy) : null);
  if (!s.rows || s.loading) return undefined;
  return !Number(s.rows[0]?.diff ?? 0);
}
