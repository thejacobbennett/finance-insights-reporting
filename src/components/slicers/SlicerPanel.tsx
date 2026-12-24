import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

import { useReport } from '@/hooks/ReportContext';
import { useMobileLayout } from '@/hooks/useMobileLayout';
import { LegendToggles } from '@/components/ScopeBar';
import { PRESELECT_ALL } from '@/services/staticData';
import { useDax } from '@/hooks/useDax';
import {
  COMPANY_COLUMNS,
  companyFiltered,
  companyListQuery,
  periodListQuery,
  PROFIT_CENTER_COLUMNS,
  profitCenterArg,
  profitCenterListQuery,
} from '@/services/financials/dax';
import { closeStatusQuery, periodName, stateOf } from '@/services/close/status';
import { DEFAULT_PERIOD } from '@/services/financials/model';

import { SearchSelect } from './SearchSelect';
import { SlicerHeader } from './SlicerHeader';
import { buildTree, toScope, TreeSlicer, type LeafMark } from './TreeSlicer';

interface Props {
  /** Report View radio list; omitted on pages that have no views. */
  views?: { options: string[]; value: string; onChange: (view: string) => void };
  /** Page-specific slicers shown under the period, e.g. the analysis Year basis. */
  children?: ReactNode;
}

/**
 * Left-hand slicer column shared by every page. It sizes itself to fit its
 * content until the user drags its right edge (double-click the edge to fit
 * again), can be collapsed to a narrow rail, and keeps its width, collapsed
 * state, open branches and scroll position as you move between pages.
 */
export function SlicerPanel({ views, children }: Props) {
  const { filters, setFilters, initialScope, setInitialScope } = useReport();
  const { width, asideRef, handleProps } = useResizableWidth();
  const [collapsed, setCollapsed] = useCollapsed();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [autoMin, setAutoMin] = useState(sessionAutoMin);
  const mobile = useMobileLayout();

  const periods = useDax(periodListQuery());
  // The period defaults to "Prior Period", which the model re-points at each refresh. Should a
  // chosen period ever drop out of the list, fall back to that default rather than show a stale value.
  const periodRows = periods.rows;
  useEffect(() => {
    if (!periodRows?.length) return;
    const offered = periodRows.map((r) => String(r.YearMonthDefaultAll));
    if (!offered.includes(filters.period)) setFilters({ period: offered.includes(DEFAULT_PERIOD) ? DEFAULT_PERIOD : offered[0] });
  }, [periodRows, filters.period, setFilters]);
  // Companies whose As Of month is still open (Closed Flag 0): their actuals for it may still change.
  const asOfKey = Number(periodRows?.find((r) => String(r.YearMonthDefaultAll) === filters.period)?.key) || null;
  // Only companies / profit centers with actual GL postings in the As Of period's fiscal year to date are offered.
  const companies = useDax(asOfKey ? companyListQuery(asOfKey) : null);
  const closes = useDax(asOfKey ? closeStatusQuery(asOfKey) : null);
  const closeMarks = useMemo(() => {
    const marks = new Map<string, LeafMark>();
    const month = asOfKey ? periodName(asOfKey) : '';
    for (const r of closes.rows ?? []) {
      const st = stateOf(r.minF, r.maxF);
      if (st === 'open')
        marks.set(String(r.CompanyNameWithCode), { text: 'Open', color: '#B07A00', title: `${month}${asOfKey && asOfKey % 1000 === 13 ? ' (year-end adjustments)' : ''} is still open for this company — its actuals may change, so reporting may not be final.` });
      if (st === 'mixed')
        marks.set(String(r.CompanyNameWithCode), { text: 'Mixed', color: '#B42318', title: `${month} has both closed and open postings for this company — check the source.` });
    }
    return marks;
  }, [closes.rows, asOfKey]);
  // Hover on a company: its last closed period (FACT_SAP_PCA01[Closed Flag] = "1"), from the same query.
  const closeHints = useMemo(
    () =>
      new Map(
        (closes.rows ?? []).map((r) => {
          const last = typeof r.lastClosed === 'number' ? r.lastClosed : Number(r.lastClosed) || null;
          const st = stateOf(r.minF, r.maxF);
          // A year-end As Of (e.g. 2026012) is keyed P13: the year-end adjustments can be open after P12 has closed.
          const asOf = asOfKey ? `${periodName(asOfKey)}${asOfKey % 1000 === 13 ? ' (year-end adjustments)' : ''}` : '';
          const now = st === 'open' ? `
${asOf}: still open` : st === 'mixed' ? `
${asOf}: closed and open postings` : '';
          return [String(r.CompanyNameWithCode), `${String(r.CompanyNameWithCode)}
Last closed period: ${last ? periodName(last) : 'none'}${now}`] as [string, string];
        })
      ),
    [closes.rows, asOfKey]
  );
  // A company group or segment: its last closed period when every company under it has the same one.
  const lastClosedOf = useMemo(
    () =>
      new Map(
        (closes.rows ?? []).map((r) => {
          const last = typeof r.lastClosed === 'number' ? r.lastClosed : Number(r.lastClosed) || null;
          return [String(r.CompanyNameWithCode), last ? periodName(last) : 'none'] as [string, string];
        })
      ),
    [closes.rows]
  );
  const closeBranchHint = useCallback(
    (label: string, leaves: string[]) => {
      const periods = new Set(leaves.map((l) => lastClosedOf.get(l)).filter((x): x is string => !!x));
      return periods.size === 1 && leaves.every((l) => lastClosedOf.has(l))
        ? `${label}
Last closed period: ${[...periods][0]} (all ${leaves.length} compan${leaves.length === 1 ? 'y' : 'ies'})`
        : undefined;
    },
    [lastClosedOf]
  );
  const pcQuery = useMemo(() => (asOfKey ? profitCenterListQuery(filters.companies, asOfKey) : null), [filters.companies, asOfKey]);
  const pcs = useDax(pcQuery);
  // Profit centers picked without a company filter: highlight the companies they post to. (Picking
  // companies still narrows the profit center list instead, and clears the profit center selection.)
  const pcFilter = companyFiltered(filters) ? null : profitCenterArg(filters);
  const pcCompanies = useDax(asOfKey && pcFilter ? companyListQuery(asOfKey, pcFilter, filters) : null);
  // The lists wait for the As Of period: while it resolves they count as loading, and if it (or the list itself)
  // fails they say so with a Retry instead of showing an empty "Select all".
  const waitingForPeriod = !asOfKey && (periods.loading || !periodRows);
  const companiesError = (!asOfKey ? periods.error : undefined) ?? companies.error;
  const pcsError = (!asOfKey ? periods.error : undefined) ?? pcs.error;
  const retryLists = () => {
    if (periods.error) periods.retry();
    if (companies.error) companies.retry();
    if (pcs.error) pcs.retry();
  };
  const pcCompanySet = useMemo(
    () => (pcFilter && pcCompanies.rows ? new Set(pcCompanies.rows.map((r) => String(r.CompanyNameWithCode))) : undefined),
    [pcFilter, pcCompanies.rows]
  );

  const companyTree = useMemo(
    () =>
      buildTree(
        (companies.rows ?? []).map((r) => [
          String(r['Business Segment']),
          String(r.CompanyGroup),
          String(r.CompanyNameWithCode),
        ])
      ),
    [companies.rows]
  );
  const pcTree = useMemo(
    () =>
      buildTree(
        (pcs.rows ?? []).map((r) => [String(r.ProfitCenterL2), String(r.ProfitCenter)])
      ),
    [pcs.rows]
  );

  // Static build and recording (PRESELECT_ALL): every company selected is a filter naming each one, not "Select
  // all" (no filter), because the model's statement measures blank out unless companies are filtered, and so the
  // static build's "Select all" asks the queries that were recorded. It starts there on first load and after
  // Reset; clearing the selection ("Select all" again) leaves it empty, as in the live app.
  const companyScopeOf = useCallback(
    (companies: string[]) => {
      const all = companyTree.flatMap((n) => n.leaves);
      return PRESELECT_ALL && companies.length && companies.length === all.length
        ? { columns: [COMPANY_COLUMNS[2]], tuples: companies.map((c) => [c]), all: true }
        : toScope(companyTree, companies, COMPANY_COLUMNS);
    },
    [companyTree]
  );
  useEffect(() => {
    if (!PRESELECT_ALL || initialScope === 'ready') return;
    if (filters.companies.length || filters.profitCenters.length) {
      setInitialScope('ready');
      return;
    }
    if (companyTree.length && !companies.loading && !companies.error) {
      const all = companyTree.flatMap((n) => n.leaves);
      setFilters({ companies: all, companyScope: companyScopeOf(all) });
      setInitialScope('ready');
      return;
    }
    // A real error or empty default list is actionable, not a request to choose a filter.
    const unavailable = !!companiesError || (periodRows?.length === 0 && !periods.loading)
      || (!!asOfKey && companies.rows?.length === 0 && !companies.loading);
    setInitialScope(unavailable ? 'unavailable' : 'pending');
  }, [initialScope, companyTree, filters.companies.length, filters.profitCenters.length, setFilters, companyScopeOf, setInitialScope, companies.loading, companies.error, companies.rows, companiesError, periodRows, periods.loading, asOfKey]);

  // Fitting the content never shrinks the panel between pages: the widest fit so far is its floor.
  useEffect(() => {
    const el = asideRef.current;
    if (!el || width !== null || collapsed || mobile) return;
    const ro = new ResizeObserver(() => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > sessionAutoMin) {
        sessionAutoMin = Math.min(w, MAX_WIDTH);
        setAutoMin(sessionAutoMin);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [asideRef, width, collapsed, mobile]);

  // Same scroll position on every page.
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = sessionScroll;
  }, [collapsed, companyTree, pcTree]);

  if (collapsed)
    return (
      <>
      <button data-mobile-filters type="button" aria-label="Expand filters" aria-expanded={false} onClick={() => setCollapsed(false)} className="hidden max-md:flex shrink-0 w-full items-center justify-between gap-2 px-3 py-2 border border-line bg-white rounded-[6px] text-[12px] font-semibold text-ink">
        <span>Filters{filters.companies.length || filters.profitCenters.length ? ' · filtered' : ''}</span>
        <span aria-hidden className="rotate-90"><Chevron dir="right" /></span>
      </button>
      <aside data-slicer-panel="collapsed" className="shrink-0 w-10 flex flex-col items-center bg-white rounded-lg border border-line py-2 gap-3 max-md:hidden">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-label="Expand filters"
          title="Expand filters"
          className="grid place-items-center w-7 h-7 rounded-md border border-line text-muted hover:text-ink hover:bg-soft"
        >
          <Chevron dir="right" />
        </button>
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="[writing-mode:vertical-rl] rotate-180 text-[10.5px] font-bold uppercase tracking-[0.12em] text-muted hover:text-ink"
        >
          Filters{filters.companies.length || filters.profitCenters.length ? ' · filtered' : ''}
        </button>
      </aside>
      </>
    );

  return (
    <aside
      ref={asideRef}
      data-slicer-panel="expanded"
      style={width === null ? { width: 'max-content', minWidth: Math.max(MIN_WIDTH, autoMin), maxWidth: MAX_WIDTH } : { width }}
      className="relative shrink-0 flex flex-col bg-white rounded-lg border border-line min-h-0"
    >
      <div className="flex items-center justify-between gap-2 px-3 pt-2 pb-1 border-b border-line">
        <span className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-muted">Filters</span>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          aria-label="Collapse filters"
          aria-expanded={true}
          title="Collapse filters"
          className="grid place-items-center w-6 h-6 max-md:w-9 max-md:h-9 rounded-md text-muted hover:text-ink hover:bg-soft"
        >
          <span className="max-md:rotate-90"><Chevron dir="left" /></span>
        </button>
      </div>
      {/* Slicers take their natural height (no clipped inner boxes); the column scrolls only if it must. */}
      <div
        ref={scrollRef}
        onScroll={(e) => (sessionScroll = e.currentTarget.scrollTop)}
        className="flex-1 min-h-0 overflow-y-auto [scrollbar-gutter:stable] px-3 py-3 flex flex-col gap-4"
      >
        <section>
          <SlicerHeader loading={periods.loading}>As Of Fiscal Period</SlicerHeader>
          <SearchSelect
            value={filters.period}
            onChange={(period) => setFilters({ period })}
            label="As Of Fiscal Period"
            className={SELECT}
            options={(periods.rows ?? [{ YearMonthDefaultAll: filters.period }]).map((r) => {
              const label = String(r.YearMonthDefaultAll);
              const key = r.key ? String(r.key) : '';
              return { value: label, label: /^\d+$/.test(label) || !key ? label : `${label} (${key})` };
            })}
          />
        </section>

        <section data-accounting-options aria-label="Accounting options">
          <SlicerHeader>Accounting options</SlicerHeader>
          <div className="mt-1.5">
            <LegendToggles />
          </div>
        </section>

        {views && (
          <section>
            <SlicerHeader loading={!views.options.length}>Report View</SlicerHeader>
            <SearchSelect
              value={views.value}
              onChange={views.onChange}
              label="Report View"
              className={SELECT}
              options={(views.options.length ? views.options : [views.value]).map((v) => ({ value: v, label: v }))}
            />
          </section>
        )}

        {children}

        <TreeSlicer
          title="Segment › Group › Co."
          searchLabel="Search companies"
          tree={companyTree}
          selected={filters.companies}
          onChange={(companies) => setFilters({ companies, companyScope: companyScopeOf(companies) })}
          loading={companies.loading || (waitingForPeriod && !periods.error)}
          error={companiesError}
          onRetry={retryLists}
          emptyText={asOfKey ? 'No companies with actual postings this fiscal year.' : undefined}
          marks={closeMarks}
          hints={closeHints}
          branchHint={closeBranchHint}
          related={pcCompanySet}
          relatedHint="Has postings under the selected profit centers"
        />
        <TreeSlicer
          title="Profit Center Group › Profit Center"
          searchLabel="Search profit centers"
          tree={pcTree}
          selected={filters.profitCenters}
          onChange={(profitCenters) =>
            setFilters({ profitCenters, profitCenterScope: toScope(pcTree, profitCenters, PROFIT_CENTER_COLUMNS) })
          }
          loading={pcs.loading || (waitingForPeriod && !periods.error)}
          error={pcsError}
          onRetry={retryLists}
          emptyText={asOfKey ? 'No profit centers with actual postings this fiscal year.' : undefined}
        />
      </div>

      <div className="px-3 py-2.5 border-t border-line">
        <button
          type="button"
          onClick={() =>
            setFilters({ companies: [], companyScope: undefined, profitCenters: [], profitCenterScope: undefined })
          }
          className="w-full whitespace-normal border border-gray-300 rounded-md py-1.5 px-3 text-xs font-semibold hover:bg-soft"
        >
          Clear company &amp; hierarchy filters
        </button>
      </div>

      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize filter panel"
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        aria-valuenow={width ?? undefined}
        tabIndex={0}
        title="Drag to resize · double-click to fit the filters"
        {...handleProps}
        className="group absolute top-0 bottom-0 -right-[9px] w-3 cursor-col-resize outline-none z-10 flex justify-center max-md:hidden"
      >
        <span className="w-[3px] h-full rounded-full bg-transparent transition-colors group-hover:bg-brand group-focus-visible:bg-brand group-active:bg-brand" />
      </div>
    </aside>
  );
}

const SELECT =
  'mt-1.5 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-[13px] font-semibold text-ink outline-none focus:border-gray-500';

function Chevron({ dir }: { dir: 'left' | 'right' }) {
  return (
    <svg viewBox="0 0 12 12" aria-hidden className={`w-3 h-3 ${dir === 'right' ? 'rotate-180' : ''}`}>
      <path d="M7.5 2.5 4 6l3.5 3.5M10.5 2.5 7 6l3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Session-wide panel state, so every page opens the panel the way the last one left it. */
let sessionAutoMin = 0;
let sessionScroll = 0;
/** The panel opens expanded on every load; collapsing it lasts for the session (across pages). */
let sessionCollapsed = false;
let mobileCollapsed = true;

function useCollapsed(): [boolean, (v: boolean) => void] {
  const mobile = useMobileLayout();
  const [desktop, setDesktop] = useState(sessionCollapsed);
  const [phone, setPhone] = useState(mobileCollapsed);
  const update = (v: boolean) => {
    if (mobile) {
      mobileCollapsed = v;
      setPhone(v);
    } else {
      sessionCollapsed = v;
      setDesktop(v);
    }
  };
  return [mobile ? phone : desktop, update];
}

const MIN_WIDTH = 220;
const MAX_WIDTH = 640;
const STORAGE_KEY = 'ecc-insights.slicerPanelWidth';
const clamp = (w: number) => Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, w)));

/** Width chosen this session, so it survives page changes even when browser storage is unavailable. */
let sessionWidth: number | null | undefined;

function storedWidth(): number | null {
  if (sessionWidth !== undefined) return sessionWidth;
  try {
    const v = Number(localStorage.getItem(STORAGE_KEY));
    return v ? clamp(v) : null;
  } catch {
    return null;
  }
}

/**
 * Width of the slicer panel: `null` fits the content (the default); dragging
 * the handle or using ←/→ on it sets a fixed width, remembered per viewer.
 */
function useResizableWidth() {
  const [width, setWidth] = useState<number | null>(storedWidth);
  const asideRef = useRef<HTMLElement>(null);

  useEffect(() => {
    sessionWidth = width;
    try {
      if (width === null) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, String(width));
    } catch {
      // Storage blocked (private window, embedded frame): the session value still applies.
    }
  }, [width]);

  const current = () => asideRef.current?.getBoundingClientRect().width ?? MIN_WIDTH;

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = current();
    const move = (ev: globalThis.PointerEvent) => setWidth(clamp(startW + ev.clientX - startX));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.style.removeProperty('cursor');
      document.body.style.removeProperty('user-select');
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 48 : 16;
    if (e.key === 'ArrowLeft') setWidth(clamp(current() - step));
    else if (e.key === 'ArrowRight') setWidth(clamp(current() + step));
    else if (e.key === 'Enter' || e.key === 'Home') setWidth(null);
    else return;
    e.preventDefault();
  };

  return { width, asideRef, handleProps: { onPointerDown, onKeyDown, onDoubleClick: () => setWidth(null) } };
}
