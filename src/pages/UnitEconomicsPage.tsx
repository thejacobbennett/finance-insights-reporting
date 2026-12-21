import { useCallback, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { Select, Toggle } from '@/components/analysis/ui';
import { Busy, Guard, PageHeader } from '@/components/cfo/ui';
import { UNIT_ECONOMICS_HELP } from '@/components/help/pageDefinitions';
import { ReportLayout } from '@/components/ReportLayout';
import { SlicerHeader } from '@/components/slicers/SlicerHeader';
import { SlicerPanel } from '@/components/slicers/SlicerPanel';
import { usePublishInsights } from '@/hooks/InsightsContext';
import { useAnalysisScope } from '@/hooks/useAnalysis';
import { useDax } from '@/hooks/useDax';
import { useReport } from '@/hooks/ReportContext';
import { useUnitEconomics } from '@/hooks/useUnitEconomics';
import { headerQuery } from '@/services/financials/dax';
import { memberLabel, type DrillStep } from '@/services/unitEconomics/drill';
import { PROFIT_KEYS, PROFITS, SEGMENT_EXAMPLE, SEGMENT_NAME, UNIT_KEYS, UNITS } from '@/services/unitEconomics/model';
import { unitContext } from '@/services/unitEconomics/narrative';
import { unitEconomicsPathOf, unitEconomicsTabOf, type UnitEconomicsTab } from '@/services/unitEconomics/views';

import { DrillBar } from './unitEconomics/Breakdown';
import { CostToServeView } from './unitEconomics/CostToServeView';
import { FindingsView } from './unitEconomics/FindingsView';
import { KpiView, ScorecardView } from './unitEconomics/KpiViews';
import { OpportunityView } from './unitEconomics/OpportunityView';
import { PerformanceView } from './unitEconomics/PerformanceView';
import { ProfitCentersView } from './unitEconomics/ProfitCentersView';
import { SummaryView } from './unitEconomics/SummaryView';
import type { View } from './unitEconomics/shared';

type Tab = UnitEconomicsTab;

/**
 * Unit Economics (SEG): revenue per unit − cost per unit = profit per unit (EBITDA by default; the Profit
 * Measure slicer picks gross margin, operating income or net income instead), for the slicer
 * scope, in gallons, barrels or short tons (the Unit of Measure slicer). Every visual drills from the scope to
 * a division (product line), rollup and plant; the drill clears when the slicers change the scope. Each view (Summary,
 * Performance, …) has its own address, listed under the page in the navigation.
 */
export function UnitEconomicsPage() {
  const { resetKey } = useReport();
  return <Content key={resetKey} />;
}

function Content() {
  const { filters, yearBasis, setYearBasis, volumeUnit, setVolumeUnit, pcBasis, setPcBasis, profitMeasure, setProfitMeasure } = useReport();
  const P = PROFITS[profitMeasure];
  // Each view has its own address (a page under Unit Economics in the navigation).
  const tab: Tab = unitEconomicsTabOf(useLocation().pathname);
  const navigate = useNavigate();
  const a = useAnalysisScope();
  const header = useDax(headerQuery(filters));
  // The drill belongs to the slicer scope it was made in.
  const scopeKey = JSON.stringify(a.scope);
  const [drillState, setDrillState] = useState<{ key: string; path: DrillStep[] }>({ key: scopeKey, path: [] });
  const path = useMemo(() => (drillState.key === scopeKey ? drillState.path : []), [drillState, scopeKey]);
  const setPath = useCallback((p: DrillStep[]) => setDrillState({ key: scopeKey, path: p }), [scopeKey]);
  const ue = useUnitEconomics({ scope: a.scope, window: a.window, drill: path });
  const u = UNITS[volumeUnit];
  const w = ue.window;
  const d = ue.data;
  const L = (w?.years.length ?? 1) - 1;

  const onDrill = useCallback((s: DrillStep) => setPath([...path, s]), [path, setPath]);
  const onPlant = useCallback((pc: string) => setPath([{ level: 'pc', value: pc }]), [setPath]);
  const view = useMemo<View | null>(
    () =>
      w && d
        ? {
            d,
            unit: volumeUnit,
            u,
            labels: w.labels,
            short: w.short,
            L,
            months: ue.months,
            monthYears: ue.monthYears,
            monthly: ue.monthly,
            pcFiltered: ue.pcFiltered,
            basis: pcBasis,
            window: w,
            path,
            next: ue.next,
            onDrill,
            onPlant,
            drillable: ue.drillable,
          }
        : null,
    [w, d, volumeUnit, u, L, ue.months, ue.monthYears, ue.monthly, ue.pcFiltered, ue.next, ue.drillable, pcBasis, path, onDrill, onPlant]
  );
  const drillText = path.length ? `Drilled to ${path.map((s) => memberLabel(s.level, s.value)).join(' › ')}.` : '';
  usePublishInsights(
    useMemo(() => (view ? [unitContext(view, String(header.rows?.[0]?.company ?? ''), String(header.rows?.[0]?.pc ?? '')), drillText].filter(Boolean).join('\n') : ''), [view, header.rows, drillText])
  );

  const loading = a.asOf.loading || ue.states.some((s) => s.loading);
  const hasVolume = !!d && d.scope[L]?.volume > 0;

  return (
    <ReportLayout title="Unit Economics" help={UNIT_ECONOMICS_HELP}>
      <SlicerPanel>
        <section>
          <SlicerHeader>Unit of Measure</SlicerHeader>
          <div className="mt-1">
            <Toggle label="Unit of measure" value={volumeUnit} onChange={setVolumeUnit} options={UNIT_KEYS.map((k) => ({ value: k, label: UNITS[k].button }))} />
            <p className="text-[10.5px] text-gray-500 mt-1 leading-snug">Every “per {u.singular}” figure on the page; {SEGMENT_NAME} volume only.</p>
          </div>
        </section>
        <section>
          <SlicerHeader>Profit Measure</SlicerHeader>
          <div className="mt-1">
            <Select label="Per unit" value={profitMeasure} onChange={setProfitMeasure} options={PROFIT_KEYS.map((k) => ({ value: k, label: PROFITS[k].label }))} />
            <p className="text-[10.5px] text-gray-500 mt-1 leading-snug">
              Revenue − {P.costText} = {P.text}.
            </p>
          </div>
        </section>
        <section>
          <SlicerHeader>Years Compared</SlicerHeader>
          <div className="mt-1">
            <Toggle
              label="Year basis"
              value={yearBasis}
              onChange={setYearBasis}
              options={[
                { value: 'fy', label: 'Full fiscal years' },
                { value: 'ytd', label: 'YTD to As Of period' },
              ]}
            />
            <p className="text-[10.5px] text-gray-500 mt-1 leading-snug">{w ? `${w.labels[0]} – ${w.labels[L]}` : 'Resolving period…'}</p>
          </div>
        </section>
        <section>
          <SlicerHeader>Profit Centers Counted</SlicerHeader>
          <div className="mt-1">
            <Toggle
              label="Profit centers counted"
              value={pcBasis}
              onChange={setPcBasis}
              options={[
                { value: 'volume', label: 'Selling volume' },
                { value: 'all', label: 'All in scope' },
              ]}
            />
            <p className="text-[10.5px] text-gray-500 mt-1 leading-snug">
              {pcBasis === 'volume' ? 'Profit centers with no or little volume (overheads, service centers) are left out of the per-unit figures.' : 'Every profit center’s P&L over the scope’s volume.'}
            </p>
          </div>
        </section>
      </SlicerPanel>

      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden flex flex-col gap-3 pr-1">
        <Busy value={loading}>
          <PageHeader
            title={tab === 'Summary' ? `${w?.labels[L] ?? ''} at a glance` : tab}
            subtitle={`${SEGMENT_NAME} · ${P.text} per ${u.singular} · ${w ? `${w.labels[0]} – ${w.labels[L]}` : ''}`}
            header={header}
            loading={loading}
            time={false}
            legend={false}
            chips={[`Segment: ${SEGMENT_NAME} (volume reporting)`, ...(path.length ? [`Drilled to: ${memberLabel(path[path.length - 1].level, path[path.length - 1].value)}`] : [])]}
          />
          {(path.length > 0 || ue.next) && (
            <DrillBar root={`All ${SEGMENT_NAME} in scope`} path={path} next={ue.next} onJump={(depth) => setPath(path.slice(0, depth))} />
          )}
          <Guard states={[a.asOf, ...ue.states]}>
            {view && !hasVolume && (
              <p className="bg-white rounded-lg border border-line p-4 text-[12.5px] text-gray-700 leading-relaxed">
                No {SEGMENT_NAME} volume in this selection for {w?.labels[L]}. Unit economics cover the {SEGMENT_NAME} segment’s profit centers that sell volume
                (FACT_SALES_ORDER_SUMMARY): select a {SEGMENT_NAME} company (e.g. {SEGMENT_EXAMPLE}) or profit center in the Filters.
              </p>
            )}
            {view && hasVolume && (
              <>
                {P.companyLevel && (
                  <p className="rounded-lg bg-brand-soft border border-[#EBD27A] px-4 py-2 text-[11.5px] text-gray-800 leading-snug">
                    <b>{P.label} per {u.singular}:</b> interest, other income and taxes are mostly booked at company level, on few profit centers. The scope total is right; profit-center rankings
                    and comparisons mostly show where those costs are booked, not how a profit center performs.
                  </p>
                )}
                {tab === 'Summary' && <SummaryView v={view} />}
                {tab === 'Performance' && <PerformanceView v={view} />}
                {tab === 'Cost to Serve' && <CostToServeView v={view} />}
                {tab === 'KPIs' && <KpiView v={view} />}
                {tab === 'Scorecard' && <ScorecardView v={view} />}
                {tab === 'Profit Centers' && <ProfitCentersView v={view} />}
                {tab === 'Opportunity' && <OpportunityView v={view} />}
                {tab === 'Findings' && <FindingsView v={view} onOpen={(t) => navigate(unitEconomicsPathOf(t))} />}
              </>
            )}
          </Guard>
        </Busy>
      </main>
    </ReportLayout>
  );
}
