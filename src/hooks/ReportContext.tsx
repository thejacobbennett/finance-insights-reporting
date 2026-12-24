import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

import type { MatrixBasis } from '@/lib/matrixBasis';
import type { YearBasis } from '@/services/analysis/model';
import type { TimeDisplayed, ViewBy } from '@/services/financials/dashboards';
import type { Filters } from '@/services/financials/dax';
import type { PcBasis, ProfitKey, VolumeUnit } from '@/services/unitEconomics/model';
import { DEFAULT_PERIOD, STATEMENTS, type StatementKey } from '@/services/financials/model';
import { hasFeature } from '@/profile';
import { PRESELECT_ALL } from '@/services/staticData';

/** One of the four report pages; Report View is per page, as in the Power BI report. */
export type PageKey = `${StatementKey}:${'matrix' | 'dashboard'}`;

const pageDefaults = (): Record<PageKey, string> => ({
  'pnl:matrix': STATEMENTS.pnl.defaultView.matrix,
  'pnl:dashboard': STATEMENTS.pnl.defaultView.dashboard,
  'bs:matrix': STATEMENTS.bs.defaultView.matrix,
  'bs:dashboard': STATEMENTS.bs.defaultView.dashboard,
});

const defaultFilters = (): Filters => ({
  period: DEFAULT_PERIOD,
  // The public demo initializes every company once the fiscal period's company list has loaded.
  companies: [],
  profitCenters: [],
  closedOnly: true,
  include013: false,
  excludeIntercompany: hasFeature('intercompany'),
});

/**
 * Slicer state shared across the four pages, like synced slicers in the
 * Power BI report.
 */
type InitialScope = 'pending' | 'ready' | 'unavailable';
const defaultInitialScope = (): InitialScope => PRESELECT_ALL ? 'pending' : 'ready';

interface ReportState {
  filters: Filters;
  /** Loading the demo's default scope is different from a deliberate empty selection. */
  initialScope: InitialScope;
  setInitialScope: (state: InitialScope) => void;
  setFilters: (patch: Partial<Filters>) => void;
  views: Record<PageKey, string>;
  setView: (page: PageKey, view: string) => void;
  time: TimeDisplayed;
  setTime: (t: TimeDisplayed) => void;
  viewBy: ViewBy;
  setViewBy: (v: ViewBy) => void;
  /** Hide matrix rows whose values are all zero or blank. */
  hideZeroRows: boolean;
  setHideZeroRows: (v: boolean) => void;
  /** How each statement's matrices show numbers ($ actual / millions / thousands, % of revenue / GM / NI / EBITDA / parent, growth); shared by its pages. */
  matrixBasis: Record<StatementKey, MatrixBasis>;
  setMatrixBasis: (statement: StatementKey, b: MatrixBasis) => void;
  /** Analysis pages: full fiscal years, or the same YTD periods of each year. */
  yearBasis: YearBasis;
  setYearBasis: (b: YearBasis) => void;
  /** Unit Economics: the volume unit the per-unit figures use, and which profit centers they count. */
  volumeUnit: VolumeUnit;
  setVolumeUnit: (u: VolumeUnit) => void;
  pcBasis: PcBasis;
  setPcBasis: (b: PcBasis) => void;
  /** Unit Economics: the profit measure reported per unit. */
  profitMeasure: ProfitKey;
  setProfitMeasure: (p: ProfitKey) => void;
  /** Restores every slicer, view and selection to the report's defaults. */
  reset: () => void;
  /** Changes on reset; pages key their local state (expansions, cross-filters) on it. */
  resetKey: number;
}

const ReportContext = createContext<ReportState | null>(null);

export function ReportProvider({ children }: { children: ReactNode }) {
  const [filters, setAll] = useState<Filters>(defaultFilters);
  const [initialScope, setInitialScope] = useState<InitialScope>(defaultInitialScope);
  const [views, setViews] = useState<Record<PageKey, string>>(pageDefaults);
  const [time, setTime] = useState<TimeDisplayed>('YTD');
  const [viewBy, setViewBy] = useState<ViewBy>('Company');
  const [hideZeroRows, setHideZeroRows] = useState(true);
  const [yearBasis, setYearBasis] = useState<YearBasis>('fy');
  const [volumeUnit, setVolumeUnit] = useState<VolumeUnit>('gal');
  const [pcBasis, setPcBasis] = useState<PcBasis>('volume');
  const [profitMeasure, setProfitMeasure] = useState<ProfitKey>('ebitda');
  const [matrixBasis, setBasis] = useState<Record<StatementKey, MatrixBasis>>({ pnl: 'd', bs: 'd' });
  const [resetKey, setResetKey] = useState(0);

  const reset = useCallback(() => {
    setAll(defaultFilters());
    setInitialScope(defaultInitialScope());
    setViews(pageDefaults());
    setTime('YTD');
    setViewBy('Company');
    setHideZeroRows(true);
    setYearBasis('fy');
    setVolumeUnit('gal');
    setPcBasis('volume');
    setProfitMeasure('ebitda');
    setBasis({ pnl: 'd', bs: 'd' });
    setResetKey((k) => k + 1);
  }, []);

  const value = useMemo<ReportState>(
    () => ({
      filters,
      initialScope,
      setInitialScope,
      setFilters: (patch) =>
        setAll((f) => ({
          ...f,
          ...patch,
          // A company change invalidates profit centers picked under the old one.
          ...(patch.companies && !patch.profitCenters ? { profitCenters: [], profitCenterScope: undefined } : {}),
        })),
      views,
      setView: (page, view) => setViews((v) => ({ ...v, [page]: view })),
      time,
      setTime,
      viewBy,
      setViewBy,
      hideZeroRows,
      setHideZeroRows,
      yearBasis,
      setYearBasis,
      volumeUnit,
      setVolumeUnit,
      pcBasis,
      setPcBasis,
      profitMeasure,
      setProfitMeasure,
      matrixBasis,
      setMatrixBasis: (statement, b) => setBasis((x) => ({ ...x, [statement]: b })),
      reset,
      resetKey,
    }),
    [filters, initialScope, views, time, viewBy, hideZeroRows, yearBasis, volumeUnit, pcBasis, profitMeasure, matrixBasis, reset, resetKey]
  );

  return <ReportContext.Provider value={value}>{children}</ReportContext.Provider>;
}

export function useReport(): ReportState {
  const ctx = useContext(ReportContext);
  if (!ctx) throw new Error('useReport must be used within ReportProvider');
  return ctx;
}
