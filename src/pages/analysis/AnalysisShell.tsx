import { useMemo, useRef, type ReactNode } from 'react';

import { Loaded, Toggle } from '@/components/analysis/ui';
import type { PageHelp } from '@/components/help/SourceDefinitions';
import { LoadingIndicator } from '@/components/LoadingIndicator';
import { ReportLayout } from '@/components/ReportLayout';
import { ScopeChip } from '@/components/ScopeBar';
import { SlicerHeader } from '@/components/slicers/SlicerHeader';
import { SlicerPanel } from '@/components/slicers/SlicerPanel';
import { useAnalysisScope, type AnalysisScope } from '@/hooks/useAnalysis';
import { useReport } from '@/hooks/ReportContext';
import { useDax } from '@/hooks/useDax';
import { STICKY_CONTEXT, useStickyContext } from '@/hooks/useStickyContext';
import { unitLinesQuery } from '@/services/analysis/dax';
import { toUnits, type Unit } from '@/services/analysis/calc';
import { UNIT_LEVEL, type DrillStep, type UnitLevel, type YearWindow } from '@/services/analysis/model';
import { headerQuery } from '@/services/financials/dax';

export interface ShellInfo extends AnalysisScope {
  window: YearWindow;
  /** Header text from the model, e.g. "Company: GRANITE PAVING, INC. (136)". */
  companyText: string;
  pcText: string;
  /** Level one step beneath the scope: companies when several are in scope, else divisions. */
  topLevel: UnitLevel;
}

/**
 * Layout shared by the two analysis pages: the report slicers (plus Year
 * basis), a scope strip, and a scrolling column of sections.
 */
export function AnalysisShell({
  title,
  help,
  children,
}: {
  title: string;
  help: PageHelp;
  children: (info: ShellInfo) => ReactNode;
}) {
  const { filters, yearBasis, setYearBasis } = useReport();
  const a = useAnalysisScope();
  const header = useDax(headerQuery(filters));
  const h = header.rows?.[0];
  // Breakdowns start at the highest level the scope holds more than one of (with activity): segment, company group,
  // company, else division.
  const segments = useDax(a.window ? unitLinesQuery(a.scope, a.window, 'segment', []) : null);
  const groups = useDax(a.window ? unitLinesQuery(a.scope, a.window, 'group', []) : null);
  const companies = useDax(a.window ? unitLinesQuery(a.scope, a.window, 'company', []) : null);
  const count = (rows: typeof companies.rows, col: string) => new Set((rows ?? []).map((r) => r[col])).size;
  const topLevel: UnitLevel =
    count(segments.rows, 'Business Segment') > 1
      ? 'segment'
      : count(groups.rows, 'CompanyGroup') > 1
        ? 'group'
        : count(companies.rows, 'CompanyNameWithCode') > 1
          ? 'company'
          : 'division';
  const contextRef = useRef<HTMLDivElement>(null);
  useStickyContext(contextRef);

  return (
    <ReportLayout title={title} help={help}>
      <SlicerPanel>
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
            <p className="text-[10.5px] text-gray-500 mt-1 leading-snug">
              {a.window
                ? `${a.window.labels[0]} – ${a.window.labels[a.window.labels.length - 1]}${yearBasis === 'fy' ? ' (last complete years)' : ''}`
                : 'Resolving period…'}
            </p>
          </div>
        </section>
      </SlicerPanel>

      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden flex flex-col gap-3 pr-1">
        {/* The model's own filter text (company, profit center, As Of period), as on the other pages. */}
        <div ref={contextRef} className={`${STICKY_CONTEXT} bg-white rounded-lg border border-line px-3 py-2 flex flex-wrap items-center gap-1.5 text-[11px]`}>
          {header.loading && <LoadingIndicator label="" />}
          {[h?.company, h?.pc, h?.period]
            .filter((t) => t !== null && t !== undefined && t !== '')
            .map((t) => (
              <ScopeChip key={String(t)} text={String(t)} />
            ))}
        </div>
        <Loaded state={[a.asOf, companies]}>
          {a.window && companies.rows ? children({ ...a, window: a.window, companyText: String(h?.company ?? ''), pcText: String(h?.pc ?? ''), topLevel }) : null}
        </Loaded>
      </main>
    </ReportLayout>
  );
}

/** Units at `level` beneath `drill`, with their P&L. */
export function useUnits(info: Pick<ShellInfo, 'scope' | 'window'>, level: UnitLevel, drill: DrillStep[] = [], withAllocations = true) {
  const state = useDax(unitLinesQuery(info.scope, info.window, level, drill));
  const col = UNIT_LEVEL[level].column.replace(/^.*\[|\]$/g, '');
  const units = useMemo<Unit[]>(
    () => (state.rows ? toUnits(state.rows, col, info.window.years, withAllocations) : []),
    [state.rows, col, info.window.years, withAllocations]
  );
  return { state, units };
}

/** Next level down the unit hierarchy (profit center is the bottom). */
export const nextLevel = (level: UnitLevel): UnitLevel =>
  level === 'segment' ? 'group' : level === 'group' ? 'company' : level === 'company' ? 'division' : level === 'division' ? 'rollup' : 'pc';
