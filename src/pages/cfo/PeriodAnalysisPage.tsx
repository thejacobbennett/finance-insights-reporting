import { useMemo } from 'react';

import { Busy, Card, PageHeader } from '@/components/cfo/ui';
import { FinancialMatrix } from '@/components/FinancialMatrix';
import { PERIOD_ANALYSIS_HELP } from '@/components/help/pageDefinitions';
import { ReportLayout } from '@/components/ReportLayout';
import { SlicerPanel } from '@/components/slicers/SlicerPanel';
import { useReport } from '@/hooks/ReportContext';
import { useFinancialWindow } from '@/hooks/useFinancialWindow';
import { usePlanMatchesBudget } from '@/hooks/usePlanMatchesBudget';
import { Visual } from '@/components/visual/Visual';
import type { MatrixColumns } from '@/services/financials/dax';

export function PeriodAnalysisPage() {
  const { resetKey } = useReport();
  return <Content key={resetKey} />;
}

/** The model's projections make no sense on the "Margin %" row (a ratio), so it is blanked there. */
const noMargin = (ref: string) => `IF(SELECTEDVALUE(zHelper_IncomeStmt_FinancialsStructure[AccountTypeName]) = "Margin %", BLANK(), ${ref})`;

/**
 * Month · YTD · Full Year, each against the prior year, budget and plan — all
 * the model's own line-level measures. Variances are actual − comparison.
 */
const COLUMNS: MatrixColumns = {
  measures: [
    { label: 'Actual', ref: '[Act (P&L)]' },
    { label: 'PY', ref: '[Act SPLY (P&L)]' },
    { label: 'vs PY', ref: '[Curr Mth vs. SPLY Variance (P&L)]', variance: true },
    { label: 'Budget', ref: '[Bgt (P&L)]' },
    { label: 'vs Bud', ref: '[Curr Mth vs. Bgt Variance (P&L)]', variance: true },
    { label: 'Plan', ref: '[Pln (P&L)]' },
    { label: 'vs Plan', ref: '[Curr Mth vs. Pln Variance (P&L)]', variance: true },

    { label: 'Actual', ref: '[Act YTD (P&L)]' },
    { label: 'PY', ref: '[Act PYTD (P&L)]' },
    { label: 'vs PY', ref: '[YTD vs. Prior YTD Variance (P&L)]', variance: true },
    { label: 'Budget', ref: '[Bgt YTD (P&L)]' },
    { label: 'vs Bud', ref: '[YTD vs. Bgt Variance (P&L)]', variance: true },
    { label: 'Plan', ref: '[Pln YTD (P&L)]' },
    { label: 'vs Plan', ref: '[YTD vs. Pln Variance (P&L)]', variance: true },

    { label: 'Proj. (Bud)', ref: noMargin('[Act & Budget (P&L - Projected Total Yr Total)]') },
    { label: 'Budget', ref: '[Bgt CY Total (P&L)]' },
    { label: 'vs Bud', ref: noMargin('[Projected Total vs. Bgt Variance]'), variance: true },
    { label: 'Proj. (Plan)', ref: noMargin('[Act & Plan (P&L - Projected Total Yr Total)]') },
    { label: 'Plan', ref: '[Pln CY Total (P&L)]' },
    { label: 'vs Plan', ref: noMargin('[Projected Total vs. Pln Variance]'), variance: true },
  ],
};

/**
 * Income Statement Analysis — month vs YTD vs full year as a drillable matrix
 * (account type → Level 3 → 4 → 5 / GL account), like the Income Statement
 * Matrix: actual against the prior year, budget and plan, and the full-year
 * projection (actuals to date + budget, or plan, for the remaining months).
 */
function Content() {
  const { filters, hideZeroRows } = useReport();
  // Only the window and header: the matrix asks for its own figures.
  const w = useFinancialWindow(undefined, { periodsOnly: true });
  const close = w.win?.cur.close;
  const r = w.rows.find((x) => x.label === close);
  const year = r ? Math.floor(r.key / 1000) : undefined;
  const period = r ? String(Math.min(r.key % 1000, 12)).padStart(2, '0') : '';
  // Plan columns only repeat Budget when the model's Plan equals it for the whole year in this scope.
  const planSame = usePlanMatchesBudget(filters, year) === true;
  const columns = useMemo<MatrixColumns>(() => (planSame ? { measures: COLUMNS.measures.filter((m) => !/Plan/.test(m.label)) } : COLUMNS), [planSame]);
  const groups = useMemo(
    () => [
      { title: `Month — ${w.periodText(close)}`, span: planSame ? 5 : 7 },
      { title: `YTD — P01 to P${period} FY${year ?? ''}`, span: planSame ? 5 : 7 },
      { title: `Full Year FY${year ?? ''}`, span: planSame ? 3 : 6 },
    ],
    [w, close, period, year, planSame]
  );

  return (
    <ReportLayout title="Income Statement Period Analysis" help={PERIOD_ANALYSIS_HELP}>
      <SlicerPanel />
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden flex flex-col gap-3 pr-1">
        <Busy value={w.header.loading}>
          <PageHeader
            title="Income Statement Analysis"
            subtitle={`month vs YTD vs full year · actual vs prior year and budget${planSame ? ' (plan equals budget this year, so it isn’t repeated)' : ' and plan'}`}
            header={w.header}
            loading={w.header.loading}
            time={false}
          />
          <Visual
            title="Income Statement Period Analysis"
            className="min-w-0 flex flex-col bg-white rounded-lg border border-line px-3 pb-3"
            bodyClassName="flex flex-col"
            header={(actions) => (
              <header className="flex items-center gap-2 py-2">
                <h3 className="text-[13px] font-bold text-ink">Statement</h3>
                <span className="text-[10.5px] text-muted">expand any line to GL account</span>
                {actions}
              </header>
            )}
          >
            <div className="rounded-md border border-line">
              <FinancialMatrix
                statement="pnl"
                view="Curr Mth / YTD with Plan"
                columns={columns}
                filters={filters}
                hideZeroRows={hideZeroRows}
                columnGroups={groups}
              />
            </div>
          </Visual>
          <Card title="Notes">
            <dl className="grid gap-x-6 gap-y-1 text-[11.5px] text-gray-700 md:grid-cols-3">
              <div>
                <dt className="font-semibold text-ink">Month · YTD</dt>
                <dd>The As Of month, and the fiscal year to the As Of month.</dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Full year</dt>
                <dd>Projected = actuals to date + budget (or plan) for the remaining months.</dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Variances</dt>
                <dd>Actual − comparison; green is favourable (for costs, a decrease). Costs are positive amounts.</dd>
              </div>
            </dl>
          </Card>
        </Busy>
      </main>
    </ReportLayout>
  );
}
