import { Link } from 'react-router-dom';

import { Icon } from '@/components/modern/ModernChrome';
import { IconTile, type IconName, type Tone } from '@/components/modern/icons';
import { useFirstName, useGreeting } from '@/hooks/useFirstName';
import { useTheme } from '@/hooks/useTheme';
import { profile, routeEnabled } from '@/profile';

import type { PageHelp } from '@/components/help/SourceDefinitions';
import { SECTIONS, type NavSection } from '@/components/navigation';
import { docFor } from '@/docs/content';
import { ReportLayout } from '@/components/ReportLayout';

const HOME_HELP: PageHelp = {
  page: 'Home',
  sections: [
    {
      title: 'Where things are',
      items: [
        ['Executive', 'Scorecard, CFO Summary and CFO Insights: the headline view across all three statements.'],
        ['Income Statement', 'The P&L matrix and dashboard, P&L and Expense Analysis, and Period Analysis.'],
        ['Balance Sheet', 'The balance sheet matrix and dashboard, and Balance Sheet Analysis.'],
        ['Cash Flow', 'Cash flow analysis, derived from balance-sheet movements.'],
        ['Planning', 'Budgets, plans and scenarios. Plans are saved in the app’s own database; actuals stay read-only in the semantic model.'],
      ],
      body: (
        <p className="text-[11.5px] text-gray-600">
          Reporting pages share the Filters panel on the left (company, profit center, as-of period); choose a scope there and every report page follows it. The
          logo or <b>Home</b> brings you back here.
        </p>
      ),
    },
  ],
};

/** Icons per section (simple strokes, currentColor). */
const ICON: Record<NavSection['key'], string> = {
  executive: 'M3 13h10M4.5 13V8m3.5 5V5m3.5 8V3',
  income: 'M2.5 12.5 6 8.5l2.5 2 5-6M10 4.5h3.5V8',
  balance: 'M8 2.5v11M4 13.5h8M2.5 6.5h11M4.5 6.5 2.5 10a2 2 0 0 0 4 0zM11.5 6.5 9.5 10a2 2 0 0 0 4 0z',
  cash: 'M2 4.5h12v7H2zM8 6.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6zM4 6.5v3M12 6.5v3',
  sales: 'M2 3h2l1.5 7.5h7L14 5H5M6.5 13a1 1 0 1 0 0 .01M11.5 13a1 1 0 1 0 0 .01',
  planning: 'M2.5 3.5h11v10h-11zM2.5 6.5h11M5.5 2v3M10.5 2v3M5 9h2M9 9h2M5 11h2',
  explore: 'M2.5 2.5h11v11h-11zM2.5 6.5h11M6.5 6.5v7M9 9.5h2.5M9 11.5h1.5',
};

function SectionIcon({ k }: { k: NavSection['key'] }) {
  return (
    <span aria-hidden className="grid place-items-center w-9 h-9 shrink-0 rounded-lg bg-ink text-brand">
      <svg viewBox="0 0 16 16" className="w-[18px] h-[18px]" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d={ICON[k]} />
      </svg>
    </span>
  );
}

function SectionCard({ s, wide = false }: { s: NavSection; wide?: boolean }) {
  return (
    <section aria-labelledby={`sec-${s.key}`} className="flex flex-col rounded-lg border border-line bg-white shadow-sm overflow-hidden">
      <div aria-hidden className="h-1 bg-brand" />
      <div className="p-4 flex flex-col gap-3 flex-1">
        <Link to={s.groups[0].pages[0].to} className="group flex items-start gap-3">
          <SectionIcon k={s.key} />
          <div className="min-w-0">
            <h2 id={`sec-${s.key}`} className="text-[15px] font-bold text-ink leading-tight group-hover:underline decoration-brand decoration-2 underline-offset-2">
              {s.label}
            </h2>
            <p className="mt-0.5 text-[12px] leading-snug text-gray-600">{s.blurb}</p>
          </div>
        </Link>
        <div className={`grid gap-3 border-t border-line pt-3 ${wide ? 'gap-x-6 sm:grid-cols-2' : ''}`}>
          {s.groups.map((g, gi) => (
            <div key={g.label ?? gi}>
              {g.label && <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.12em] text-muted">{g.label}</p>}
              {/* Each page: its name, and its description underneath on the same left edge. */}
              <ul className="grid gap-1">
                {g.pages.map((p) => (
                  <li key={p.to} className="relative">
                    <Link to={p.to} className="group block rounded px-2 py-1 -mx-2 pr-12 border-l-2 border-transparent hover:border-brand hover:bg-soft">
                      <span className="block text-[12.5px] font-semibold text-ink leading-tight group-hover:underline decoration-brand decoration-2 underline-offset-2">{p.label}</span>
                      <span className="block mt-0.5 text-[11.5px] text-gray-500 leading-snug">{p.desc}</span>
                    </Link>
                    {docFor(p.to) && (
                      <Link to={`/docs/${docFor(p.to)!.slug}`} title={`How to use ${p.label}`} className="absolute right-0 top-1 text-[10.5px] text-muted underline hover:text-ink">
                        Docs
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Landing page: the four reporting sections and Planning side by side. */
export function HomePage() {
  const { ui } = useTheme();
  const firstName = useFirstName();
  if (ui === 'modern') return <ModernHome firstName={firstName} />;
  return (
    <ReportLayout title={profile.appName} help={HOME_HELP} requireSelection={false} exportable={false} resettable={false}>
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden pr-1">
        <div className="max-w-[1500px] mx-auto grid gap-4 py-1">
          <p className="text-[12.5px] text-gray-600">
            <b className="text-ink">Reporting</b> — actuals from the {profile.modelName}, against budget, plan and history ·{' '}
            <b className="text-ink">Planning</b> — budgets and plans built on top of the actuals.
            <Link to="/docs" className="ml-3 inline-flex items-center gap-1 rounded border border-line bg-white px-2 py-0.5 text-[12px] font-semibold text-ink hover:bg-soft">
              Documentation ›
            </Link>{' '}
            <Link to="/docs/getting-started" className="text-[12px] underline text-gray-600 hover:text-ink">
              Getting started
            </Link>{' '}
            <Link to="/docs/analytical-defensibility" className="text-[12px] underline text-gray-600 hover:text-ink">Sensitivity analysis</Link>{' '}
            {routeEnabled('/close-status') && <Link to="/close-status" className="ml-2 text-[12px] underline text-gray-600 hover:text-ink">
              Close status
            </Link>}
          </p>
          <div className={`grid gap-4 md:grid-cols-2 lg:grid-cols-3 ${WIDE_COLS}`}>
            {SECTIONS.map((s) => (
              <SectionCard key={s.key} s={s} />
            ))}
          </div>
        </div>
      </main>
    </ReportLayout>
  );
}

// ---------------------------------------------------------------------------
// Modern theme
// ---------------------------------------------------------------------------

/** Each section's colour on the landing page (its icon is the navigation's, so the two always match). */
const SECTION_TONE: Record<NavSection['key'], Tone> = { executive: 'gold', income: 'green', balance: 'slate', cash: 'steel', sales: 'gold', planning: 'red', explore: 'steel' };


/** Modern landing page: a greeting, headline numbers for the chosen scope, the sections, and where to start. */
function ModernHome({ firstName }: { firstName?: string }) {
  const greeting = useGreeting();
  return (
    <ReportLayout
      title={profile.appName}
      help={HOME_HELP}
      requireSelection={false}
      exportable={false} resettable={false}
      heading={{
        // The app's name leads; the greeting sits under it.
        title: (
          <span className="flex items-center gap-3.5">
            <span className="text-[32px] max-md:text-[24px] leading-[1.2] pb-0.5 font-bold tracking-[-0.025em]">
              {profile.id === 'ecc' ? (
                <>
                  Summit Ridge <span className="text-[var(--modern-accent)]">Financial Insights</span>
                </>
              ) : (
                <span className="text-[var(--modern-accent)]">{profile.appName}</span>
              )}
            </span>
          </span>
        ),
        subtitle: (
          <span className="block mt-1.5 text-[14.5px] max-md:text-[12px]">
            {greeting}
            {firstName ? `, ${firstName}` : ''} — here’s your financial analytics and planning space.
          </span>
        ),
      }}
    >
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden pr-1">
        {/* Fills the page at any zoom: the section cards take the height left above the start tiles. */}
        <div className="min-h-full grid grid-rows-[auto_1fr_auto] gap-5 max-md:gap-3 pb-2">
          <Link to="/docs/analytical-defensibility" className="inline-flex w-fit max-w-full items-center gap-2 text-[12.5px] font-semibold text-ink underline underline-offset-4 hover:text-gray-600">
            Sensitivity analysis <Chevron />
          </Link>
          {/* Cards span two shared rows (subgrid), so every header band in a row is the same height; on one row (2xl) the page lists stretch to the bottom. */}
          <div className={`grid gap-x-5 gap-y-5 md:grid-cols-2 xl:grid-cols-3 ${WIDE_COLS} 2xl:grid-rows-[auto_1fr]`}>
            {SECTIONS.map((s) => (
              <ModernSectionCard key={s.key} s={s} />
            ))}
          </div>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <StartTile to="/docs/getting-started" icon="doc" tone="steel" title="Getting started" text="Filters, toggles, exports and how every page reads." />
            <StartTile to="/docs" icon="layers" tone="gold" title="Documentation" text="One entry per page: what it shows, its controls and its sources." />
            {routeEnabled('/planning/guide') && <StartTile to="/planning/guide" icon="target" tone="green" title="Planning guide" text="Build a budget or plan in the Budget Builder, then save and submit it." />}
            {routeEnabled('/close-status') && <StartTile to="/close-status" icon="clock" tone="slate" title="Close status" text="Which months each company code has closed, and which are still open." />}
          </div>
        </div>
      </main>
    </ReportLayout>
  );
}



/** On wide screens every section sits on one row, as many columns as the build has sections (the lean app has no Self-Service). Literal classes so Tailwind keeps them. */
const WIDE_COLS =
  ({ 3: '2xl:grid-cols-3', 4: '2xl:grid-cols-4', 5: '2xl:grid-cols-5', 6: '2xl:grid-cols-6', 7: '2xl:grid-cols-7' } as Record<number, string>)[SECTIONS.length] ?? '2xl:grid-cols-6';

const Chevron = () => (
  <svg viewBox="0 0 16 16" aria-hidden className="w-4 h-4 shrink-0 text-gray-400 group-hover:text-ink" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
    <path d="m6 3.5 4.5 4.5L6 12.5" />
  </svg>
);

function ModernSectionCard({ s }: { s: NavSection }) {
  const pages = s.groups.flatMap((g) => g.pages);
  const tone = SECTION_TONE[s.key];
  return (
    <section aria-labelledby={`msec-${s.key}`} className="bg-white rounded-lg border border-line overflow-hidden grid grid-rows-subgrid row-span-2 gap-0">
      {/* A shaded header band in the section's colour: icon and name on one line, the description under them. */}
      <Link to={pages[0].to} className="group block px-5 pt-4 pb-4" style={{ background: `var(--modern-band-${tone}, var(--modern-tile-${tone}-bg))` }}>
        <span className="flex items-center gap-2.5">
          <span aria-hidden className="grid place-items-center w-9 h-9 shrink-0 rounded-[10px] bg-white/80" style={{ color: `var(--modern-tile-${tone})` }}>
            <Icon name={s.key} />
          </span>
          <h2 id={`msec-${s.key}`} className="text-[16px] font-bold leading-tight group-hover:underline decoration-2 underline-offset-4" style={{ color: `var(--modern-tile-${tone})` }}>
            {s.label}
          </h2>
        </span>
        <p className="mt-2.5 text-[12.5px] leading-snug text-gray-700">{s.blurb}</p>
      </Link>
      <ul className="grid content-start px-5 pt-1 pb-3">
        {pages.map((p) => (
          <li key={p.to} className="relative border-t border-line first:border-t-0">
            <Link to={p.to} title={p.desc} className="group flex items-center gap-3 py-2.5 pr-10">
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold text-ink leading-tight">{p.label}</span>
                <span className="block mt-0.5 text-[11.5px] text-muted leading-snug">{p.desc}</span>
              </span>
              {!docFor(p.to) && <Chevron />}
            </Link>
            {docFor(p.to) && (
              <Link to={`/docs/${docFor(p.to)!.slug}`} title={`How to use ${p.label}`} className="absolute right-0 top-2.5 text-[11px] text-muted hover:text-ink">
                Docs
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function StartTile({ to, icon, tone, title, text }: { to: string; icon: IconName; tone: Tone; title: string; text: string }) {
  return (
    <Link to={to} className="group bg-white rounded-lg border border-line px-4 py-3.5 flex items-center gap-3 hover:shadow-md transition-shadow">
      <IconTile name={icon} tone={tone} />
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-semibold text-ink">{title}</span>
        <span className="block text-[12px] text-muted leading-snug">{text}</span>
      </span>
      <Chevron />
    </Link>
  );
}
