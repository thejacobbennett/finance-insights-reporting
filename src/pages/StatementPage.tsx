import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { FinancialMatrix } from '@/components/FinancialMatrix';
import { LoadingIndicator } from '@/components/LoadingIndicator';
import { KpiStrip } from '@/components/KpiStrip';
import { statementHelp } from '@/components/help/pageDefinitions';
import { ReportLayout } from '@/components/ReportLayout';
import { LegendToggles, ScopeChip } from '@/components/ScopeBar';
import { Visual } from '@/components/visual/Visual';
import { SlicerPanel } from '@/components/slicers/SlicerPanel';
import { mdTable, usePublishInsights } from '@/hooks/InsightsContext';
import { useReport, type PageKey } from '@/hooks/ReportContext';
import { useDax } from '@/hooks/useDax';
import { useMobileLayout } from '@/hooks/useMobileLayout';
import { STICKY_CONTEXT, useStickyContext } from '@/hooks/useStickyContext';
import { hasFeature } from '@/profile';
import type { DrillTarget } from '@/services/drill/dax';
import { describe, filtersFor, type CrossFilter } from '@/services/financials/crossFilter';
import { BS_KPIS, kpiQuery, PNL_KPIS } from '@/services/financials/dashboards';
import { headerQuery, periodListQuery } from '@/services/financials/dax';
import { STATEMENTS, type StatementKey } from '@/services/financials/model';
import { isBsSummaryView, loadViewConfig, withOpeningColumns, type ViewConfig } from '@/services/financials/views';
import { windowsFor } from '@/services/scorecard/calc';

import { BsDashboardCharts } from './BsDashboardCharts';
import { PnlDashboardCharts } from './PnlDashboardCharts';

interface Props {
  statement: StatementKey;
  dashboard?: boolean;
}

/** One report page. Remounts on Reset so expansions and cross-filters return to defaults. */
export function StatementPage(props: Props) {
  const { resetKey } = useReport();
  return <StatementPageContent key={resetKey} {...props} />;
}

/** Slicers, the statement matrix, and — on dashboards — KPIs and charts. */
function StatementPageContent({ statement, dashboard = false }: Props) {
  const def = STATEMENTS[statement];
  const { filters, views, setView, time, viewBy, hideZeroRows } = useReport();
  const page: PageKey = `${statement}:${dashboard ? 'dashboard' : 'matrix'}`;
  const [cross, setCross] = useState<CrossFilter>({});
  const [config, setConfig] = useState<ViewConfig>();
  const [configError, setConfigError] = useState<string>();
  const [configAttempt, setConfigAttempt] = useState(0);
  const contextRef = useRef<HTMLElement>(null);
  const mobile = useMobileLayout();
  useStickyContext(contextRef);

  useEffect(() => {
    setConfigError(undefined);
    loadViewConfig(statement).then(setConfig, (e: Error) => setConfigError(e.message));
  }, [statement, configAttempt]);

  // The page's saved view, or the first one if the model no longer offers it.
  const saved = views[page];
  const view = config ? (config.views.find((v) => v.toLowerCase() === saved.toLowerCase()) ?? config.views[0] ?? '') : saved;

  // Balance Sheet Summary View also shows the fiscal-year opening balance (prior year-end close) and the change since.
  const summary = isBsSummaryView(statement, view);
  const periods = useDax(summary ? periodListQuery() : null);
  const opening = useMemo(() => {
    const rows = (periods.rows ?? []).map((r) => ({ label: String(r.YearMonthDefaultAll), key: Number(r.key) }));
    const open = windowsFor(rows, filters.period, 'YTD')?.cur.open;
    const close = rows.find((r) => r.label === filters.period);
    return open && close ? { label: open, name: `FY${Math.floor(close.key / 1000)} Opening` } : undefined;
  }, [periods.rows, filters.period]);
  const columns = useMemo(() => {
    if (!config || !view) return undefined;
    const base = config.columnsFor(view);
    if (!summary) return base;
    if (periods.loading && !periods.rows) return undefined; // wait, so the matrix loads once with every column
    return opening ? withOpeningColumns(base, opening.label, opening.name) : base;
  }, [config, view, summary, periods.loading, periods.rows, opening]);

  // Cross-filtering (dashboards only). A bar category belongs to one View By
  // dimension, so switching View By drops it.
  useEffect(() => setCross((c) => (c.category ? { ...c, category: undefined } : c)), [viewBy]);
  const active = useMemo<CrossFilter>(() => (dashboard ? cross : {}), [dashboard, cross]);
  const matrixFilters = useMemo(
    () => filtersFor('matrix', filters, active, viewBy, statement),
    [filters, active, viewBy, statement]
  );
  const kpiFilters = useMemo(
    () => filtersFor('kpi', filters, active, viewBy, statement),
    [filters, active, viewBy, statement]
  );

  // Drill-through to accounting documents: the P&L Matrix of a model with a document-grain ledger.
  const drill = statement === 'pnl' && !dashboard && hasFeature('documentDrill');
  const navigate = useNavigate();

  const header = useDax(headerQuery(matrixFilters));
  const h = header.rows?.[0];

  const kpis = statement === 'pnl' ? PNL_KPIS : BS_KPIS;
  const kpi = useDax(dashboard ? kpiQuery(kpis, kpiFilters, statement === 'pnl' ? time : undefined) : null);
  const chips = describe(active);

  // Insights context: the page, its filters and (on dashboards) the KPI cards;
  // the agent queries the model for the matrix detail itself.
  const kpiRow = kpi.rows?.[0];
  usePublishInsights(
    h
      ? [
          `Page: ${def.title}${dashboard ? ' Dashboard' : ' Matrix'} — Report View "${view}"${dashboard && statement === 'pnl' ? `, Time Displayed ${time}` : ''}`,
          `As of: ${String(h.asOf ?? filters.period)}`,
          `Filters: ${[h.company, h.pc, h.period].filter(Boolean).map(String).join(' | ')}`,
          `Legend: ${filters.closedOnly ? 'only closed periods in actuals' : 'open periods included'}; period 013 ${filters.include013 ? 'included in period 012' : 'excluded'}.`,
          ...(chips.length ? [`Cross-filters: ${chips.map((c) => c.label).join(', ')}`] : []),
          ...(dashboard && kpiRow
            ? [
                '',
                'KPI cards:',
                mdTable(
                  ['KPI', 'Value', ...kpis[0].lines.map((l) => l.prefix.replace(/:$/, ''))],
                  kpis.map((k, i) => [k.title, String(kpiRow[`k${i}`] ?? '–'), ...k.lines.map((_, j) => String(kpiRow[`k${i}_l${j}`] ?? '–'))])
                ),
              ]
            : []),
          '',
          `Statement lines come from ${statement === 'pnl' ? 'the income statement hierarchy (DIM_SAP_HIERARCHY_1INCSTMT)' : 'the balance sheet hierarchy (DIM_SAP_HIERARCHY_7BALSHEET)'}; query the model for detail.`,
        ].join('\n')
      : ''
  );

  const scopeChips = [h?.company, h?.pc, h?.period].filter((t) => t !== null && t !== undefined && t !== '').map(String);

  return (
    <ReportLayout title={`${def.title}${dashboard ? ' Dashboard' : ''}`} help={statementHelp(statement, dashboard)}>
      <SlicerPanel views={{ options: config?.views ?? [], value: view, onChange: (v) => setView(page, v) }} />

      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden flex flex-col gap-3 pr-1 max-md:pr-0">
        {dashboard && <KpiStrip kpis={kpis} row={kpi.rows?.[0]} loading={kpi.loading} />}

        <div className="flex gap-3 items-start max-md:flex-col max-md:items-stretch">
          <Visual
            title={`${def.title} — ${view}`}
            className="statement-visual flex-1 min-w-0 flex flex-col bg-white rounded-lg border border-line"
            bodyClassName="flex flex-col"
            header={(actions) => (
            <header ref={contextRef} data-statement-context className={`${STICKY_CONTEXT} bg-white rounded-t-lg flex flex-wrap items-start gap-x-6 gap-y-2 px-4 pt-3 pb-2.5 max-md:px-2 max-md:py-1.5 max-md:gap-1`}>
              {mobile && (
                <>
                  <div className="flex w-full min-w-0 items-center gap-2">
                    <h2 className="text-[14px] font-bold text-ink flex-1 min-w-0">{view || def.matrixTitle}</h2>
                    {actions}
                  </div>
                  <details className="w-full min-w-0 text-xs">
                    <summary className="cursor-pointer text-gray-600 py-1.5 font-medium">Scope &amp; report options</summary>
                    <div className="flex flex-wrap items-center gap-1.5 pb-2 text-[11px]">
                      {scopeChips.map(t => <ScopeChip key={t} text={t}/>)}
                      {chips.map(c => <button key={c.key} type="button" onClick={() => setCross(x => ({ ...x, [c.key]: undefined }))} aria-label={`Remove filter ${c.label}`} className="rounded bg-brand-soft border border-line px-2 py-1">{c.label} ✕</button>)}
                    </div>
                    <LegendToggles />
                  </details>
                </>
              )}
              {!mobile && <>
              <div className="min-w-0 flex-1 space-y-1.5">
                <h2 className="text-[16px] font-bold text-ink flex items-center gap-2">
                  {header.loading && <LoadingIndicator label="" />}
                  {view || def.matrixTitle}
                </h2>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {scopeChips.map((t) => (
                    <ScopeChip key={t} text={t} />
                  ))}
                  {chips.map((c) => (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => setCross((x) => ({ ...x, [c.key]: undefined }))}
                      aria-label={`Remove filter ${c.label}`}
                      title="Remove this chart filter"
                      className="inline-flex items-center gap-1 rounded bg-brand-soft border border-[#E0B400] px-2 py-0.5 font-semibold hover:bg-[#FFE88A]"
                    >
                      {c.label} <span aria-hidden className="text-muted">✕</span>
                    </button>
                  ))}
                  {chips.length > 1 && (
                    <button type="button" onClick={() => setCross({})} className="underline text-muted hover:text-ink">
                      Clear all
                    </button>
                  )}
                </div>
              </div>
              <LegendToggles />
              <div className="self-start">{actions}</div>
              </>}
            </header>
            )}
          >

            <div className="mx-3 mb-3 max-md:mx-0 max-md:mb-0 rounded-md border border-line">
              {configError ? (
                <p className="p-6 text-sm text-red-700">
                  {configError}{' '}
                  <button type="button" onClick={() => setConfigAttempt((a) => a + 1)} className="underline font-semibold">
                    Retry
                  </button>
                </p>
              ) : columns ? (
                <FinancialMatrix
                  statement={statement}
                  view={view}
                  columns={columns}
                  filters={matrixFilters}
                  hideZeroRows={hideZeroRows}
                  {...(dashboard && {
                    selectedRow: cross.row,
                    onSelectRow: (row?: string[]) => setCross((c) => ({ ...c, row })),
                  })}
                  {...(drill && {
                    onDrill: (path: string[], column: DrillTarget['column'], measure: DrillTarget['measure']) =>
                      navigate('/pnl/detail', { state: { view, path, column, measure, filters: matrixFilters } satisfies DrillTarget }),
                  })}
                />
              ) : (
                <p className="p-6"><LoadingIndicator label="Loading report views…" /></p>
              )}
            </div>
          </Visual>

          {dashboard && (
            <aside className="w-[420px] max-md:w-full shrink-0 flex flex-col gap-3">
              {statement === 'pnl' ? (
                <PnlDashboardCharts cross={cross} setCross={setCross} />
              ) : (
                <BsDashboardCharts cross={cross} setCross={setCross} />
              )}
            </aside>
          )}
        </div>
      </main>
    </ReportLayout>
  );
}
