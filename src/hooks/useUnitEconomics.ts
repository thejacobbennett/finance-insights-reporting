import { useMemo } from 'react';

import { useReport } from '@/hooks/ReportContext';
import { useDax, type DaxState } from '@/hooks/useDax';
import type { AnalysisScope } from '@/hooks/useAnalysis';
import type { YearWindow } from '@/services/analysis/model';
import { profitCenterArg } from '@/services/financials/dax';
import { toMonths, toPcYears, unitData, type Month, type UnitData } from '@/services/unitEconomics/calc';
import { annualQuery, monthlyQuery } from '@/services/unitEconomics/dax';
import { inPath, nextLevel, type DrillLevel, type DrillStep } from '@/services/unitEconomics/drill';
import { MONTHLY_YEARS, PROFITS } from '@/services/unitEconomics/model';

export interface UnitEconomics {
  states: DaxState[];
  monthly: DaxState;
  data: UnitData | undefined;
  /** Months of the window's last three years (counted profit centers only, under the volume basis). */
  months: Month[];
  monthYears: number[];
  /** True when a profit center filter or the drill narrows the scope below the companies selected. */
  pcFiltered: boolean;
  /** The level the drilled node's breakdowns show (null for a single plant). */
  next: DrillLevel | null;
  /** Profit centers in the slicer scope (before the drill): the ones a ranking can drill into. */
  drillable: Set<string>;
  /** The analysis window from its first year with volume (volume history is shorter than the P&L's). */
  window: YearWindow | undefined;
}

/**
 * The page's data for the slicer scope: every profit center's year (scope and peers), the
 * per-unit economics for the chosen unit and basis, and the months behind the seasonal views.
 * Peers are every profit center of the companies selected, so a single profit center ranks
 * against its company's others. `drill` narrows the scope to one division, rollup or plant (no new
 * query: the annual rows carry the hierarchy); the peers stay the same.
 */
export function useUnitEconomics({ scope, window, drill }: { scope: AnalysisScope['scope']; window: YearWindow | undefined; drill: DrillStep[] }): UnitEconomics {
  const { volumeUnit, pcBasis, profitMeasure } = useReport();
  const slicerFiltered = profitCenterArg(scope) !== null;
  const pcFiltered = slicerFiltered || drill.length > 0;
  const peerScope = useMemo(
    () => ({ companies: scope.companies, companyScope: scope.companyScope, profitCenters: [] as string[], excludeIntercompany: scope.excludeIntercompany }),
    [scope.companies, scope.companyScope, scope.excludeIntercompany]
  );
  const annual = useDax(window ? annualQuery(scope, window) : null);
  const peersQ = useDax(window && slicerFiltered ? annualQuery(peerScope, window) : null);
  const peers = slicerFiltered ? peersQ : annual;

  const slicerRows = useMemo(() => (annual.rows ? toPcYears(annual.rows) : undefined), [annual.rows]);
  const scopeRows = useMemo(() => slicerRows?.filter(inPath(drill)), [slicerRows, drill]);
  const drillable = useMemo(() => new Set(slicerRows?.map((r) => r.pc)), [slicerRows]);
  const peerRows = useMemo(() => (peers.rows ? toPcYears(peers.rows) : undefined), [peers.rows]);
  const shown = useMemo(() => {
    if (!window || !peerRows) return undefined;
    const first = window.years.findIndex((y) => peerRows.some((r) => r.year === y && r.vol[volumeUnit] > 0));
    // At least two years, so every view has a prior year.
    const i = Math.max(0, Math.min(first < 0 ? 0 : first, window.years.length - 2));
    return { ...window, years: window.years.slice(i), labels: window.labels.slice(i), short: window.short.slice(i) };
  }, [window, peerRows, volumeUnit]);
  const data = useMemo(
    () => (scopeRows && peerRows && shown ? unitData(scopeRows, peerRows, shown.years, volumeUnit, pcBasis, PROFITS[profitMeasure]) : undefined),
    [scopeRows, peerRows, shown, volumeUnit, pcBasis, profitMeasure]
  );

  const monthYears = useMemo(() => shown?.years.slice(-MONTHLY_YEARS) ?? [], [shown]);
  // The volume basis asks only for the profit centers counted in one of the years, a drill for its own (sorted, so the query text is stable).
  const pcs = useMemo(() => {
    if (!data || !scopeRows) return null;
    const inScope = new Set(scopeRows.map((r) => r.pc));
    if (pcBasis === 'all') return drill.length ? [...inScope].sort() : null;
    const set = new Set<string>();
    for (const y of monthYears) for (const pc of data.counted.get(y) ?? []) if (inScope.has(pc)) set.add(pc);
    return [...set].sort();
  }, [data, scopeRows, pcBasis, monthYears, drill.length]);
  const monthly = useDax(window && data && (pcs === null || pcs.length) ? monthlyQuery(scope, monthYears, window.throughPeriod, pcs) : null);
  const months = useMemo(
    () => (monthly.rows && data ? toMonths(monthly.rows, pcBasis === 'all' ? undefined : (pc, y) => data.counted.get(y)?.has(pc) ?? false) : []),
    [monthly.rows, data, pcBasis]
  );

  const next = useMemo(() => (data ? nextLevel(data.rows.filter((r) => r.year === data.years[data.years.length - 1]), drill) : null), [data, drill]);

  return { states: slicerFiltered ? [annual, peersQ] : [annual], monthly, data, months, monthYears, pcFiltered, next, drillable, window: shown };
}
