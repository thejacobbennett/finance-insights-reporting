import { Children, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';

import { ExportMenu } from '@/components/ExportMenu';
import { rememberHelp } from '@/components/help/helpRegistry';
import type { PageHelp } from '@/components/help/SourceDefinitions';
import { InsightsPanel, Sparkle } from '@/components/insights/InsightsPanel';
import { MobileSectionNav, PageTabs, SideNav, ThemeToggle, useNavCollapsed } from '@/components/modern/ModernChrome';
import { pageHas, sectionOf } from '@/components/navigation';
import { docFor } from '@/docs/content';
import { useReport } from '@/hooks/ReportContext';
import { StaticMissNotice } from '@/components/StaticMissNotice';
import { LoadingIndicator } from '@/components/LoadingIndicator';
import { useColumnResize } from '@/hooks/useColumnResize';
import { useFloatingScrollbar } from '@/hooks/useFloatingScrollbar';
import { usePinnedHeaders } from '@/hooks/usePinnedHeader';
import { useTheme } from '@/hooks/useTheme';
import { useDax } from '@/hooks/useDax';
import { profile } from '@/profile';
import { PRESELECT_ALL, STATIC_DATA } from '@/services/staticData';
import { headerQuery } from '@/services/financials/dax';

/**
 * Insights (Fabric Copilot) is hidden for now — sign-in inside the Fabric portal is unresolved
 * (see HANDOFF.md). Set to true to bring back the header button and panel.
 */
const SHOW_INSIGHTS = false;

/**
 * Report chrome: logo, page title, last refresh date, the page tabs and the page's definitions.
 * `requireSelection={false}` is for pages that carry their own scope (planning works on a plan's stored scope).
 */
export function ReportLayout({
  title,
  help,
  children,
  requireSelection = true,
  heading,
  exportable = true,
  resettable = true,
  eyebrow,
  actions,
  context,
}: {
  title: string;
  help: PageHelp;
  children: ReactNode;
  requireSelection?: boolean;
  /** Modern theme: a heading and subtitle to show instead of the page title (the home page's greeting). */
  heading?: { title: ReactNode; subtitle?: ReactNode };
  /** False hides Export (pages with nothing to report, e.g. the landing page). */
  exportable?: boolean;
  /** False hides Reset (pages without slicers or selections, e.g. the landing page). */
  resettable?: boolean;
  /** Small label above the title (the Budget Builder's "DEMO BUDGET"). */
  eyebrow?: string;
  /** Page-wide buttons before the help tools (e.g. the cycle badge and Generate SAP upload). */
  actions?: ReactNode;
  /** A line under the subtitle with the page's own context (e.g. Financial Summary's period, window and dates). */
  context?: ReactNode;
}) {
  const { filters, reset, initialScope } = useReport();
  // Nothing is queried or shown until the scope is chosen, so no page half-populates across every company.
  const needsSelection = requireSelection && !filters.companies.length && !filters.profitCenters.length;
  const { pathname } = useLocation();
  const section = sectionOf(pathname);
  const informational = pathname === '/' || pathname === '/docs' || pathname.startsWith('/docs/');
  // Home and Docs do not use report figures. Avoid needless fixture or engine requests in the public demo.
  const header = useDax(STATIC_DATA && (informational || needsSelection) ? null : headerQuery(filters));
  // The model returns the label in Unicode bold ("𝗟𝗮𝘀𝘁 𝗥𝗲𝗳𝗿𝗲𝘀𝗵 𝗗𝗮𝘁𝗲:"); show plain text.
  const refresh = String(header.rows?.[0]?.refresh ?? '').replace(/^.*?:\s*/, '');
  const [insightsOpen, setInsightsOpen] = useState(false);
  // The open page's views, while it (or one of them) is open.
  const subs = section?.groups.flatMap((g) => g.pages).find((p) => p.subs && pageHas(p, pathname))?.subs;
  const body = useRef<HTMLDivElement>(null);
  usePinnedHeaders(body);
  useColumnResize(body);
  useFloatingScrollbar(body);
  const { ui } = useTheme();
  const navCollapsed = useNavCollapsed();
  const docsTo = `/docs/${docFor(pathname)?.slug ?? ''}`;
  // The page's sources & definitions are shown in its Documentation entry (no separate "?" panel).
  rememberHelp(pathname, help);
  const content = needsSelection ? (
    <>
      {Children.toArray(children)[0]}
      {PRESELECT_ALL ? (
        <main className="flex-1 min-w-0 overflow-y-auto px-3 py-4" aria-live="polite" data-report-scope-status={initialScope}>
          {initialScope === 'pending' ? <LoadingIndicator label="Loading report…" /> :
            <p className="text-xs text-muted">{initialScope === 'unavailable' ? 'Reporting scope unavailable. Retry in Filters.' : 'No companies or profit centers selected. Use Reset to restore all companies.'}</p>}
        </main>
      ) : <SelectionScrim />}
    </>
  ) : (
    <>
      {!informational && <StaticMissNotice />}
      {children}
    </>
  );
  const exportMenu = exportable && <ExportMenu main={() => body.current?.querySelector('main') ?? null} refreshed={refresh || undefined} title={title} section={section?.label} />;
  const resetButton = resettable && (
    <button
      type="button"
      onClick={reset}
      aria-label="Reset"
      title="Reset all slicers, report views and selections to the report defaults"
      className="h-7 px-2.5 text-[11.5px] font-semibold rounded-md border border-gray-300 bg-white text-gray-700 hover:bg-soft hover:text-ink inline-flex items-center gap-1.5"
    >
      <svg viewBox="0 0 16 16" aria-hidden className="w-3.5 h-3.5">
        <path d="M3 8a5 5 0 1 0 1.5-3.6M3 2.5v2.8h2.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="hidden min-[1400px]:inline">Reset</span>
    </button>
  );

  if (ui === 'modern')
    // Modern: the labelled sidebar on the left; a light top bar with the page title (or the home greeting), the section and data date, and the tools.
    return (
      <div className="h-screen supports-[height:100dvh]:h-dvh min-h-0 overflow-hidden flex bg-paper text-ink">
        <SideNav current={section?.key} docsTo={docsTo} pathname={pathname} />
        <div className="flex-1 min-w-0 flex flex-col">
          <header data-report-chrome className="flex shrink-0 flex-wrap items-end gap-x-5 gap-y-2 px-6 pt-5 pb-4">
            <MobileSectionNav current={section?.key} docsTo={docsTo} pathname={pathname} />
            <div data-report-title className="min-w-0 max-w-full leading-tight">
              {eyebrow && <p className="mb-0.5 text-[10.5px] font-bold uppercase tracking-[0.18em] text-muted">{eyebrow}</p>}
              <h1 className={`text-[26px] max-md:text-[20px] font-bold tracking-[-0.02em] ${heading?.title ? 'overflow-visible' : 'truncate max-md:whitespace-normal'}`} title={title}>
                {heading?.title ?? title}
              </h1>
              {/* An empty subtitle ('') means none: no line under the heading. */}
              <p data-report-subtitle className={`mt-1 text-[13.5px] max-md:text-[12px] text-gray-600 truncate max-md:whitespace-normal ${heading?.subtitle === '' ? 'hidden' : ''} ${!informational && !heading?.subtitle ? 'max-md:hidden' : ''}`}>
                {heading?.subtitle ?? (
                  <>
                    {section ? `${section.label} · ` : ''}
                    {refresh ? `${STATIC_DATA ? 'Recorded data as of' : 'Data as of'} ${refresh.replace(/ Central$/, '')}` : profile.appName}
                  </>
                )}
              </p>
              {!informational && !heading?.subtitle && refresh && <p className="hidden max-md:block text-[10px] text-muted truncate" title={`Data as of ${refresh}`}>{STATIC_DATA ? 'Recorded' : 'Updated'} {refresh.split(' ')[0]}</p>}
              {context && <p className="mt-0.5 text-[13.5px] max-md:text-[12px] font-semibold text-ink truncate max-md:whitespace-normal">{context}</p>}
            </div>
            {/* The narrow rail has no room for the section's pages: they sit here as pills. */}
            {navCollapsed && section && section.key !== 'planning' && (
              <div data-report-tabs className="min-w-0 max-w-full pb-1 max-md:w-full max-md:pb-0">
                <PageTabs section={section} pathname={pathname} />
              </div>
            )}
            <div data-modern-tools className="ml-auto flex flex-wrap items-center justify-end gap-x-2 gap-y-1 pb-1">
              {actions}
              {exportMenu}
              {resetButton}
              <ThemeToggle />
            </div>
          </header>
          <div ref={body} className="pin-heads report-body flex-1 min-h-0 min-w-0 flex gap-5 px-6 pb-6 max-md:flex-col max-md:gap-1.5 max-md:px-2 max-md:pb-2">
            {content}
          </div>
        </div>
        {SHOW_INSIGHTS && <InsightsPanel open={insightsOpen} onClose={() => setInsightsOpen(false)} />}
      </div>
    );

  return (
    <div className="h-screen supports-[height:100dvh]:h-dvh min-h-0 overflow-hidden flex bg-paper text-ink font-[Segoe_UI,system-ui,sans-serif]">
      {/* Navigation is the left rail in both themes. */}
      <SideNav current={section?.key} docsTo={docsTo} pathname={pathname} />
      <div className="flex-1 min-w-0 flex flex-col">
      <header className="bg-white border-b border-line">
        {/* One row: logo and title, the section tabs, then the page tools — all on the tabs' centre line. */}
        <div className="flex items-center gap-3 px-4 py-2 max-md:flex-wrap max-md:px-2 max-md:gap-1">
          <MobileSectionNav current={section?.key} docsTo={docsTo} pathname={pathname} />
          <div className="shrink min-w-0 max-w-[22rem] 2xl:max-w-[36rem] leading-tight">
            <h1 className="text-[19px] font-bold tracking-tight truncate" title={title}>
              {title}
            </h1>
            <p className="text-[11px] text-muted h-4 truncate" title={refresh ? STATIC_DATA ? `Recorded model refresh: ${refresh}` : `Refreshed ${refresh} to display data through yesterday` : undefined}>
              {refresh && <>{STATIC_DATA ? 'Recorded model refresh:' : 'Refreshed'} {refresh}{!STATIC_DATA && ' to display data through yesterday'}</>}
            </p>
            {context && <p className="text-[11.5px] font-semibold text-ink truncate">{context}</p>}
          </div>
          <div className="flex-1" />
          <div className="shrink-0 flex flex-wrap items-center justify-end gap-x-2 gap-y-1 max-w-[60%]">
            {actions}
            {SHOW_INSIGHTS && (
              <button
                type="button"
                onClick={() => setInsightsOpen(true)}
                title="Executive summary, trend deep-dives and questions from Fabric Copilot, scoped to this page's filters"
                className="h-8 px-3 text-xs font-semibold rounded-md bg-ink text-white hover:bg-black inline-flex items-center gap-1.5"
              >
                <Sparkle /> Insights
              </button>
            )}
            {exportMenu}
            {resetButton}
            {/* Help: this page's documentation, which ends with its sources & definitions. */}
            <Link
              to={docsTo}
              aria-label="Docs"
              title={docFor(pathname) ? `How to use ${docFor(pathname)!.title}, and where its numbers come from` : 'Documentation for every page'}
              className="h-7 px-2.5 text-[11.5px] font-semibold rounded-md border border-gray-300 bg-white text-gray-700 hover:bg-soft hover:text-ink inline-flex items-center gap-1.5"
            >
              <svg viewBox="0 0 16 16" aria-hidden className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
                <path d="M2.5 3h4A1.5 1.5 0 0 1 8 4.5V13a1.5 1.5 0 0 0-1.5-1.5h-4zM13.5 3h-4A1.5 1.5 0 0 0 8 4.5V13a1.5 1.5 0 0 1 1.5-1.5h4z" />
              </svg>
              <span className="hidden min-[1400px]:inline">Docs</span>
            </Link>
            <ThemeToggle />
          </div>
        </div>
        {section && section.key !== 'planning' && (
          <nav aria-label={`${section.label} pages`} className="flex flex-wrap items-end gap-y-1 px-4 border-t border-line/60 max-md:flex-nowrap max-md:overflow-x-auto max-md:px-2">
            {section.groups.map((g, gi) => (
              <div key={g.label ?? gi} role="group" aria-label={g.label ?? section.label} className={`flex items-end gap-4 ${gi ? 'ml-5 pl-5 border-l border-line' : ''}`}>
                {g.label && (
                  <span className="mb-[7px] rounded px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.12em] bg-gray-100 text-gray-500">{g.label}</span>
                )}
                {g.pages.map((pg) => (
                  <NavLink
                    key={pg.to}
                    to={pg.to}
                    end
                    title={pg.desc}
                    className={({ isActive }) =>
                      `-mb-px pb-1.5 pt-1.5 text-[12.5px] whitespace-nowrap border-b-[3px] transition-colors ${
                        isActive || pageHas(pg, pathname) ? 'border-brand text-ink font-bold' : 'border-transparent text-gray-600 hover:text-ink hover:border-line'
                      }`
                    }
                  >
                    {pg.label}
                  </NavLink>
                ))}
              </div>
            ))}
            {subs && (
              // The views of the page that has them, always shown to the right of the page tabs.
              <div role="group" aria-label="Views" className="ml-5 pl-5 border-l border-line mb-1 flex flex-wrap items-center gap-1 self-center">
                {subs.map((v) => (
                  <NavLink
                    key={v.to}
                    to={v.to}
                    end
                    title={v.desc}
                    className={({ isActive }) =>
                      `px-2.5 py-0.5 rounded-full text-[11.5px] whitespace-nowrap border transition-colors ${isActive ? 'bg-ink text-white border-ink font-semibold' : 'bg-white text-gray-600 border-line hover:text-ink'}`
                    }
                  >
                    {v.label}
                  </NavLink>
                ))}
              </div>
            )}
          </nav>
        )}
      </header>
      <div ref={body} className="pin-heads report-body flex-1 min-h-0 min-w-0 flex gap-3 p-3 max-md:flex-col max-md:gap-2 max-md:p-2">
        {/* The filter panel always shows; the page itself waits for a segment, company or profit center. */}
        {content}
      </div>
      </div>
      {SHOW_INSIGHTS && <InsightsPanel open={insightsOpen} onClose={() => setInsightsOpen(false)} />}
    </div>
  );
}

/** Stands in for the page until a segment, company or profit center is selected. */
function SelectionScrim() {
  const steps: [string, ReactNode][] = [
    ['Choose a filter', <>Select a <b>company</b> or <b>company grouping</b> (segment or group), or a <b>profit center</b> or <b>profit center grouping</b>, for data to populate.</>],
    [
      'Add more',
      <>
        You can select several (Ctrl/⌘-click) or <b>Select all</b>. Use the <b>Eliminate intercompany</b> filter for combined-company totals; the public demo supports recorded combinations only.
      </>,
    ],
    ['Refine', <>The <b>As Of Fiscal Period</b> defaults to <b>Prior Period</b>; change it to see the report as of a different period.</>],
  ];
  return (
    <main className="flex-1 min-w-0 overflow-y-auto" aria-live="polite">
      <section className="relative max-w-xl overflow-hidden rounded-lg border border-line bg-white shadow-sm">
        <div aria-hidden className="h-1 bg-gradient-to-r from-brand via-brand to-brand/30" />
        <div className="px-6 pt-5 pb-6">
          <div className="flex items-start gap-3.5">
            <span aria-hidden className="grid place-items-center w-10 h-10 shrink-0 rounded-lg bg-ink text-brand">
              <svg viewBox="0 0 16 16" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
                <path d="M2 3h12L9.5 8.5V13l-3 1.5V8.5z" />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-muted">No selection</p>
              <h2 className="text-[17px] font-bold text-ink leading-snug">Select what to report on</h2>
              <p className="mt-1 text-[12.5px] leading-relaxed text-gray-600">This page loads as soon as a company or company grouping, or a profit center or profit center grouping, is chosen in the Filters panel on the left.</p>
            </div>
          </div>
          <ol className="mt-5 space-y-3">
            {steps.map(([title, text], i) => (
              <li key={title} className="flex gap-3">
                <span className="grid place-items-center w-6 h-6 shrink-0 rounded-full border border-line bg-soft text-[11px] font-bold text-ink tabular-nums">{i + 1}</span>
                <div className="text-[12.5px] leading-relaxed">
                  <p className="font-semibold text-ink">{title}</p>
                  <p className="text-gray-600">{text}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-5 pt-3 border-t border-line flex items-center gap-2 text-[11.5px] text-muted">
            <svg viewBox="0 0 16 16" aria-hidden className="w-3.5 h-3.5 text-brand" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 3 5 8l5 5" />
            </svg>
            Start in the Filters panel — Reset clears every selection back to this starting point.
          </p>
        </div>
      </section>
    </main>
  );
}
