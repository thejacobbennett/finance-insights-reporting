import { Link, useNavigate, useParams } from 'react-router-dom';

import { helpFor } from '@/components/help/helpRegistry';
import type { PageHelp } from '@/components/help/SourceDefinitions';
import { ReportLayout } from '@/components/ReportLayout';
import { profile, routeEnabled } from '@/profile';
import { DOCS as ALL_DOCS, type DocEntry } from '@/docs/content';

/** Entries for this build's pages (and the shared ones without a page). */
const DOCS = ALL_DOCS.filter((d) => !d.to || routeEnabled(d.to));

const HELP: PageHelp = {
  page: 'Documentation',
  sections: [{ title: 'About this documentation', intro: <p>One entry per page plus Getting started, each ending with the page’s sources and definitions. Documentation opens the entry for the page you’re on.</p> }],
};

const SECTION_ORDER: DocEntry['section'][] = ['Start here', 'Executive', 'Income Statement', 'Balance Sheet', 'Cash Flow', 'Planning', 'Self-Service'];

/** A page's sources and definitions, as the last part of its documentation entry. */
function SourcesAndDefinitions({ help }: { help: PageHelp | undefined }) {
  if (!help?.sections.length) return null;
  return (
    <section className="mt-4 pt-3 border-t border-line">
      <h3 className="font-semibold text-ink">Sources &amp; definitions</h3>
      <p className="text-[12px] text-muted">Where the page’s figures come from and how each is calculated.</p>
      <div className="mt-2 grid gap-3 text-[12.5px]">
        {help.sections.map((s) => (
          <div key={s.title}>
            <h4 className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-ink border-l-[3px] border-brand pl-2 mb-1.5">{s.title}</h4>
            {s.intro && <div className="space-y-1.5 mb-1.5">{s.intro}</div>}
            {s.items && (
              <dl className="grid grid-cols-[minmax(110px,30%)_1fr] gap-x-3 gap-y-1.5">
                {s.items.map(([term, def], i) => (
                  <div key={i} className="contents">
                    <dt className="font-semibold text-ink">{term}</dt>
                    <dd>{def}</dd>
                  </div>
                ))}
              </dl>
            )}
            {s.body && <div className="mt-1.5">{s.body}</div>}
          </div>
        ))}
      </div>
    </section>
  );
}

/** Documentation: all pages (`/docs`) or one page (`/docs/:slug`), with a contents list. */
export function DocsPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const one = slug ? DOCS.find((d) => d.slug === slug) : undefined;
  const shown = one ? [one] : DOCS;
  return (
    <ReportLayout title={one ? `Documentation · ${one.title}` : 'Documentation'} help={HELP} requireSelection={false}>
      <aside className="hidden md:block shrink-0 w-60 overflow-y-auto rounded-lg border border-line bg-white p-3 text-[12px]">
        <Link to="/docs" className={`block mb-2 font-bold ${one ? 'text-gray-700 hover:text-ink' : 'text-ink'}`}>
          All documentation
        </Link>
        {SECTION_ORDER.filter((sec) => DOCS.some((d) => d.section === sec)).map((sec) => (
          <div key={sec} className="mb-2">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">{sec}</p>
            <ul>
              {DOCS.filter((d) => d.section === sec).map((d) => (
                <li key={d.slug}>
                  <Link
                    to={`/docs/${d.slug}`}
                    className={`block rounded px-1.5 py-0.5 -mx-1.5 border-l-2 ${one?.slug === d.slug ? 'border-brand bg-soft font-semibold text-ink' : 'border-transparent text-gray-700 hover:bg-soft hover:text-ink'}`}
                  >
                    {d.title}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {routeEnabled('/planning/guide') && (
          <p className="mt-3 pt-2 border-t border-line text-[11px] text-muted">
            Planning in depth: <Link to="/planning/guide" className="underline">Planning Guide</Link>
          </p>
        )}
      </aside>
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden pr-1">
        <div className="max-w-[860px] min-w-0 grid gap-3">
          <label className="md:hidden grid gap-1 text-[12px] font-semibold text-ink">
            Documentation topic
            <select aria-label="Documentation topic" className="w-full min-w-0 rounded-[6px] border border-line bg-white px-2 py-2 text-[13px] font-normal" value={one?.slug ?? ''} onChange={e => navigate(e.target.value ? `/docs/${e.target.value}` : '/docs')}>
              <option value="">All documentation</option>
              {SECTION_ORDER.map(section => <optgroup key={section} label={section}>{DOCS.filter(d => d.section === section).map(d => <option key={d.slug} value={d.slug}>{d.title}</option>)}</optgroup>)}
            </select>
          </label>
          {!one && (
            <header className="rounded-lg border border-line border-t-4 border-t-brand bg-white px-5 py-4">
              <h2 className="text-[20px] font-bold text-ink">{profile.appName} — documentation</h2>
              <p className="text-[13px] text-gray-600">How to use each page: what it shows, its controls and where its numbers come from.</p>
            </header>
          )}
          {slug && !one && <p className="text-[13px] text-neg">No documentation page called “{slug}”.</p>}
          {shown.map((d) => (
            <article key={d.slug} id={d.slug} className="min-w-0 rounded-lg border border-line bg-white px-5 max-md:px-3 py-4 text-[13px] leading-relaxed text-gray-700">
              <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">{d.section}</p>
              <h2 className="text-[17px] font-bold text-ink border-l-4 border-brand pl-2 my-1">{d.title}</h2>
              <p className="text-gray-600">
                {d.summary}
                {d.to && (
                  <>
                    {' '}
                    <Link to={d.to} className="underline text-ink">
                      Open the page ›
                    </Link>
                  </>
                )}
              </p>
              {d.parts.map((p) => (
                <section key={p.heading} className="mt-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5">
                  <h3 className="font-semibold text-ink">{p.heading}</h3>
                  {p.body}
                </section>
              ))}
              {/* Where the page's figures come from and how each is calculated (formerly the header's "?" panel). */}
              {one && <SourcesAndDefinitions help={helpFor(d.to)} />}
            </article>
          ))}
        </div>
      </main>
    </ReportLayout>
  );
}
