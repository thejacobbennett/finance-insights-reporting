import { Fragment, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';

import { pageHas, SECTIONS, type NavSection } from '@/components/navigation';
import { useTheme } from '@/hooks/useTheme';
import { useMobileLayout } from '@/hooks/useMobileLayout';
import { appVariant, profile } from '@/profile';
import { WorkflowNav } from '@/components/planning/WorkflowNav';
import { HOME_ROUTE } from '@/services/planning/workflow';

/** Line icons (16px grid, 1.6 stroke) for the rail. */
const ICONS: Record<NavSection['key'] | 'home' | 'docs', ReactNode> = {
  home: <path d="M2.5 7.5 8 3l5.5 4.5V13H10V9.5H6V13H2.5z" />,
  executive: (
    <>
      <path d="M2.5 11.5a5.5 5.5 0 1 1 11 0" />
      <path d="M8 11.5 10.6 7" />
      <circle cx="8" cy="11.5" r="0.9" />
    </>
  ),
  income: <path d="M3 13V8.5M6.3 13V5.5M9.7 13V7.5M13 13V3.5M2 13.5h12" />,
  balance: (
    <>
      <path d="M8 2.5v11M4.5 13.5h7M3 5h10" />
      <path d="M3 5 1.5 9h3zM13 5l-1.5 4h3z" />
    </>
  ),
  cash: (
    <>
      <path d="M2 10.5c2-3 4-3 6 0s4 3 6 0" />
      <path d="M2 6c2-3 4-3 6 0s4 3 6 0" />
    </>
  ),
  sales: (
    <>
      <path d="M2 3h2l1.5 7.5h7L14 5H5" />
      <circle cx="6.5" cy="13" r="0.9" />
      <circle cx="11.5" cy="13" r="0.9" />
    </>
  ),
  planning: (
    <>
      <rect x="2.5" y="3.5" width="11" height="10" rx="1.5" />
      <path d="M2.5 6.5h11M5.5 2v3M10.5 2v3M5 9.5h2M5 11.5h4" />
    </>
  ),
  explore: (
    <>
      <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" />
      <path d="M2.5 6.5h11M6.5 6.5v7M9 9.5h2.5M9 11.5h1.5" />
    </>
  ),
  docs: <path d="M2.5 3h4A1.5 1.5 0 0 1 8 4.5V13a1.5 1.5 0 0 0-1.5-1.5h-4zM13.5 3h-4A1.5 1.5 0 0 0 8 4.5V13a1.5 1.5 0 0 1 1.5-1.5h4z" />,
};

/** A section's (or home's / docs') icon — the same one the navigation and the landing page show. */
export const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg viewBox="0 0 16 16" aria-hidden className="w-[18px] h-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    {ICONS[name]}
  </svg>
);

/**
 * The sidebar's width: the narrow rail (icon over a short label; the default) or the labelled sidebar.
 * Kept per browser and shared, so the top bar shows the page pills only while the rail is narrow.
 */
const SIDE_KEY = 'ecc-sidenav-collapsed';
const navListeners = new Set<() => void>();
let navCollapsed = (() => {
  try {
    return localStorage.getItem(SIDE_KEY) !== '0';
  } catch {
    return true;
  }
})();
function setNavCollapsed(v: boolean) {
  navCollapsed = v;
  try {
    localStorage.setItem(SIDE_KEY, v ? '1' : '0');
  } catch {
    // Private windows: for this visit only.
  }
  navListeners.forEach((l) => l());
}
export function useNavCollapsed(): boolean {
  const mobile = useMobileLayout();
  const preferred = useSyncExternalStore(
    (l) => {
      navListeners.add(l);
      return () => navListeners.delete(l);
    },
    () => navCollapsed
  );
  return mobile || preferred;
}

/** The labelled sidebar's width (drag its right edge), remembered per browser. */
const NAV_WIDTH_KEY = 'ui.navWidth';
const NAV_DEFAULT = 232;
const NAV_MIN = 200;
const NAV_MAX = 440;
function readWidth(): number {
  try {
    const n = Number(localStorage.getItem(NAV_WIDTH_KEY));
    return n >= NAV_MIN && n <= NAV_MAX ? n : NAV_DEFAULT;
  } catch {
    return NAV_DEFAULT;
  }
}

const SHORT: Record<NavSection['key'], string> = { executive: 'Executive', income: 'Income', balance: 'Balance', cash: 'Cash', sales: 'Sales', planning: 'Planning', explore: 'Explore' };

const navRow = (active: boolean, collapsed: boolean) =>
  `relative flex max-md:rounded-[6px] rounded-xl transition-colors ${
    collapsed ? 'flex-col items-center justify-center gap-1 w-[60px] max-md:w-[52px] py-2 max-md:py-1.5 text-[10px] font-medium' : 'items-center gap-3 px-3 h-10 text-[13.5px]'
  } ${active ? `bg-[var(--modern-nav-active)] text-ink ${collapsed ? '' : 'font-semibold'}` : 'text-gray-600 hover:bg-soft hover:text-ink'}`;

/**
 * Modern theme: the labelled sidebar — home, the five sections (the current one lists its pages), then
 * docs, appearance and the signed-in user. Collapses to an icon rail (remembered per browser).
 */
export function SideNav({ current, docsTo, pathname }: { current?: NavSection['key']; docsTo: string; pathname: string }) {
  // The Budget Builder app has one section: the sidebar is its step navigation, always labelled.
  const workflowOnly = appVariant === 'planning';
  const narrow = useNavCollapsed();
  const collapsed = narrow && !workflowOnly;
  const [width, setWidth] = useState(readWidth);
  const saveWidth = (w: number) => {
    const v = Math.round(Math.min(NAV_MAX, Math.max(NAV_MIN, w)));
    setWidth(v);
    try {
      localStorage.setItem(NAV_WIDTH_KEY, String(v));
    } catch {
      /* private window: this visit only */
    }
  };
  /** Drag the right edge: the width follows the pointer, saved when released. */
  const startResize = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const left = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect().left;
    let last = width;
    const move = (ev: MouseEvent) => {
      last = Math.min(NAV_MAX, Math.max(NAV_MIN, ev.clientX - left));
      setWidth(last);
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      document.body.style.cursor = '';
      saveWidth(last);
    };
    document.body.style.cursor = 'col-resize';
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  };
  const toggle = () => setNavCollapsed(!collapsed);
  return (
    <nav
      aria-label="Sections"
      style={collapsed ? undefined : { width }}
      className={`${workflowOnly ? '' : 'max-md:hidden'} relative min-h-0 shrink-0 flex flex-col bg-white border-r border-line py-4 max-md:overflow-y-auto max-md:py-3 ${collapsed ? 'w-[76px] max-md:w-[60px] items-center px-2 max-md:px-1' : 'px-3'}`}
    >
      {!collapsed && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize the sidebar"
          title="Drag to resize · double-click to reset"
          onMouseDown={startResize}
          onDoubleClick={() => saveWidth(NAV_DEFAULT)}
          className="absolute top-0 right-[-3px] z-10 h-full w-[6px] cursor-col-resize hover:bg-[var(--modern-accent-soft)]"
        />
      )}
      <Link to={workflowOnly ? HOME_ROUTE : '/'} title={workflowOnly ? `${profile.productName} home` : 'Home: all reporting and planning sections'} className={`flex items-center gap-2.5 mb-5 max-md:mb-3 ${collapsed ? '' : 'px-1.5'}`}>
        <span className="modern-logo-tile grid place-items-center w-10 h-10 max-md:w-9 max-md:h-9 shrink-0 rounded-xl max-md:rounded-[6px]">
          <img src={profile.logo} alt={`${profile.orgName} — home`} className="w-8 h-8 max-md:w-7 max-md:h-7 object-contain" />
        </span>
        {!collapsed && (
          <span className="leading-tight">
            <span className="block text-[18px] leading-tight font-bold text-ink tracking-[-0.015em]">{profile.productName}</span>
            {/* No organisation line when the name already carries it ("Summit Ridge Budget Builder"). */}
            {!profile.productName.includes(profile.orgName) && <span className="block text-[11px] text-muted">{profile.orgName}</span>}
          </span>
        )}
      </Link>
      {workflowOnly ? (
        <WorkflowNav embedded />
      ) : (
      <div className="flex flex-col gap-1">
        <NavLink to="/" end className={({ isActive }) => navRow(isActive, collapsed)} title="Home">
          <Icon name="home" />
          Home
        </NavLink>
        {SECTIONS.map((s) => {
          const on = current === s.key;
          const pages = s.groups.flatMap((g) => g.pages);
          return (
            <div key={s.key}>
              <Link to={pages[0].to} aria-current={on ? 'true' : undefined} title={s.label} className={navRow(on, collapsed)}>
                {on && <span aria-hidden className={`absolute top-2 bottom-2 w-[3px] rounded-full bg-brand ${collapsed ? '-left-2 max-md:-left-1' : 'left-0'}`} />}
                <Icon name={s.key} />
                {collapsed ? SHORT[s.key] : s.label}
              </Link>
              {on && !collapsed && pages.length > 1 && s.key !== 'planning' && (
                <ul className="mt-1 mb-1 ml-[22px] pl-3 border-l border-line flex flex-col gap-0.5">
                  {pages.map((p) => (
                    <li key={p.to}>
                      <NavLink
                        to={p.to}
                        end
                        title={p.desc}
                        className={({ isActive }) =>
                          `block rounded-lg px-2.5 py-1.5 text-[12.5px] ${isActive || pageHas(p, pathname) ? 'text-ink font-semibold bg-soft' : 'text-gray-600 hover:text-ink hover:bg-soft'}`
                        }
                      >
                        {p.label}
                      </NavLink>
                      {p.subs && pageHas(p, pathname) && (
                        // The page's views, listed under it while it (or one of them) is open.
                        <ul className="mt-0.5 mb-1 ml-3 pl-2.5 border-l border-line flex flex-col gap-0.5">
                          {p.subs.map((v) => (
                            <li key={v.to}>
                              <NavLink
                                to={v.to}
                                end
                                title={v.desc}
                                className={({ isActive }) =>
                                  `block rounded-md px-2 py-1 text-[12px] ${isActive ? 'text-ink font-semibold bg-[var(--modern-accent-soft)]' : 'text-gray-600 hover:text-ink hover:bg-soft'}`
                                }
                              >
                                {v.label}
                              </NavLink>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
      )}
      <div className={`mt-auto flex flex-col gap-1 pt-4 ${collapsed ? 'items-center' : ''}`}>
        <Link to={docsTo} title="Documentation" aria-current={pathname.startsWith('/docs') ? 'page' : undefined} className={navRow(pathname.startsWith('/docs'), collapsed)}>
          <Icon name="docs" />
          {collapsed ? 'Docs' : 'Documentation'}
        </Link>
        {!workflowOnly && (
          <button type="button" onClick={toggle} title={collapsed ? 'Expand the sidebar' : 'Collapse to icons'} aria-label={collapsed ? 'Expand the sidebar' : 'Collapse the sidebar'} className={`${navRow(false, collapsed)} max-md:hidden`}>
            <svg viewBox="0 0 16 16" aria-hidden className={`w-[18px] h-[18px] transition-transform ${collapsed ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 3.5 5.5 8l4.5 4.5" />
            </svg>
            {collapsed ? 'Expand' : 'Collapse'}
          </button>
        )}
      </div>
    </nav>
  );
}

/** Phone navigation occupies a single header button, keeping the report full-width. */
export function MobileSectionNav({ current, docsTo, pathname }: { current?: NavSection['key']; docsTo: string; pathname: string }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setOpen(false);
  }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  if (appVariant === 'planning') return null;
  const item = (active: boolean) => `flex items-center gap-3 px-3 py-2.5 rounded-[4px] text-sm ${active ? 'bg-soft font-semibold text-ink' : 'text-gray-700 hover:bg-soft'}`;
  return (
    <div ref={wrap} data-mobile-section-nav className="hidden max-md:block relative shrink-0 z-[80]">
      <button ref={trigger} type="button" aria-label="Open sections" aria-expanded={open} onClick={() => setOpen(o => !o)}
        className="grid place-items-center w-9 h-9 rounded-[6px] bg-white border border-line text-ink">
        <svg viewBox="0 0 24 24" aria-hidden className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
      </button>
      {open && (
        <nav aria-label="Sections" className="absolute top-full left-0 mt-1.5 w-56 max-w-[calc(100vw-16px)] max-h-[70dvh] overflow-y-auto bg-white border border-line rounded-[8px] shadow-xl p-1.5">
          <Link to="/" onClick={() => setOpen(false)} aria-current={pathname === '/' ? 'page' : undefined} className={item(pathname === '/')}><Icon name="home"/>Home</Link>
          {SECTIONS.map(s => <Link key={s.key} to={s.groups[0].pages[0].to} onClick={() => setOpen(false)} aria-current={current === s.key ? 'page' : undefined} className={item(current === s.key)}><Icon name={s.key}/>{s.label}</Link>)}
          <Link to={docsTo} onClick={() => setOpen(false)} aria-current={pathname.startsWith('/docs') ? 'page' : undefined} className={item(pathname.startsWith('/docs'))}><Icon name="docs"/>Documentation</Link>
        </nav>
      )}
    </div>
  );
}

/** One-click light / dark switch for the top right of the header (from Classic, it goes to Modern dark). */
export function ThemeToggle() {
  const { ui, mode, set } = useTheme();
  const dark = ui === 'modern' && mode === 'dark';
  const next = dark ? 'light' : 'dark';
  return (
    <button
      type="button"
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      onClick={() => set({ ui: 'modern', mode: next })}
      className="h-8 w-8 shrink-0 grid place-items-center rounded-md text-gray-600 hover:bg-soft hover:text-ink"
    >
      {/* The icon shows the mode you'd switch to: a moon in light mode, a sun in dark. */}
      <svg viewBox="0 0 16 16" aria-hidden className="w-[18px] h-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        {dark ? <><circle cx="8" cy="8" r="3" /><path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" /></> : <path d="M13 9.5A5.5 5.5 0 0 1 6.5 3a5.5 5.5 0 1 0 6.5 6.5z" />}
      </svg>
    </button>
  );
}

/** Modern theme: the current section's pages as a pill switcher, and the open page's views (if it has any) as a lighter switcher to its right. */
export function PageTabs({ section, pathname }: { section: NavSection; pathname: string }) {
  const pages = section.groups.flatMap((g) => g.pages);
  const open = pages.find((p) => pageHas(p, pathname));
  const tabs = useRef<HTMLElement>(null);
  useEffect(() => {
    const strip = tabs.current;
    const active = strip?.querySelector<HTMLElement>('[aria-current="page"]') ?? strip?.querySelector<HTMLElement>('[data-active="true"]');
    if (!strip || !active || strip.scrollWidth <= strip.clientWidth) return;
    const a = active.getBoundingClientRect();
    const b = strip.getBoundingClientRect();
    if (a.left < b.left || a.right > b.right) strip.scrollLeft += a.left - b.left - 4;
  }, [pathname]);
  if (pages.length < 2 && !open?.subs) return null;
  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
    <nav aria-label={`${section.label} pages`} ref={tabs} data-page-tabs className="inline-flex min-w-0 max-w-full flex-wrap max-md:flex-nowrap max-md:overflow-x-auto items-center gap-0.5 rounded-full max-md:rounded-[6px] bg-white border border-line p-1 shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
      {pages.map((p) => (
        <NavLink
          key={p.to}
          to={p.to}
          end
          title={p.desc}
          data-active={p === open}
          className={({ isActive }) =>
            `shrink-0 px-3 py-1 max-md:py-2 max-md:px-2.5 rounded-full max-md:rounded-[4px] text-[12px] whitespace-nowrap transition-colors ${isActive || p === open ? 'bg-ink text-white font-semibold' : 'text-gray-600 hover:text-ink hover:bg-[var(--modern-accent-soft)]'}`
          }
        >
          {p.label}
        </NavLink>
      ))}
    </nav>
    {pages
      .filter((p) => p.subs && p === open)
      .map((parent) => (
      <Fragment key={parent.to}>
        <span aria-hidden className="text-[15px] leading-none text-gray-400">›</span>
        <nav aria-label={`${parent.label} views`} className="inline-flex min-w-0 max-w-full flex-wrap max-md:flex-nowrap max-md:overflow-x-auto items-center gap-0.5 rounded-full max-md:rounded-[6px] bg-[var(--modern-accent-soft)] border border-line p-1">
          <span className="pl-2 pr-1 text-[11px] font-semibold text-gray-500">{parent.label}</span>
          {parent.subs!.map((v) => (
            <NavLink
              key={v.to}
              to={v.to}
              end
              title={v.desc}
              className={({ isActive }) =>
                `shrink-0 px-2.5 py-1 max-md:py-2 rounded-full max-md:rounded-[4px] text-[11.5px] whitespace-nowrap transition-colors ${isActive ? 'bg-white text-ink font-semibold shadow-sm' : 'text-gray-600 hover:text-ink hover:bg-white/70'}`
              }
            >
              {v.label}
            </NavLink>
          ))}
        </nav>
      </Fragment>
      ))}
    </div>
  );
}
