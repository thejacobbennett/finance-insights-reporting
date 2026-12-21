import { useEffect, useMemo, useState } from 'react';

import { Busy, Card, Segmented } from '@/components/cfo/ui';
import { FieldList, type DragField, type Shelf } from '@/components/explore/FieldList';
import { ResultView } from '@/components/explore/ResultView';
import { Shelves } from '@/components/explore/Shelves';
import { EXPLORE_HELP } from '@/components/help/pageDefinitions';
import { ReportLayout } from '@/components/ReportLayout';
import { LegendToggles } from '@/components/ScopeBar';
import { SlicerPanel } from '@/components/slicers/SlicerPanel';
import { useReport } from '@/hooks/ReportContext';
import { useDax } from '@/hooks/useDax';
import { dimById, valueById, type DimField, type ValueField } from '@/services/explore/catalog';
import { buildQuery, EMPTY_SPEC, ROW_LIMIT, specTitle, toPivot, type ExploreSpec, type VisualKind } from '@/services/explore/query';
import { loadSaved, storeSaved, TEMPLATES, type SavedExploration } from '@/services/explore/saved';
import { fiscalYearsQuery, lastClosedQuery } from '@/services/planning/dax';

const VISUALS: VisualKind[] = ['table', 'matrix', 'column', 'bar', 'stacked', 'line'];
const VISUAL_LABEL: Record<VisualKind, string> = { table: 'Table', matrix: 'Matrix', column: 'Column', bar: 'Bar', stacked: 'Stacked', line: 'Line' };
const VISUAL_TIP: Record<VisualKind, string> = {
  table: 'One line per row, values side by side; click a header to sort',
  matrix: 'Rows nested by the row fields with subtotals, the column field across',
  column: 'Vertical bars by the first row field',
  bar: 'Horizontal bars — best for long names and rankings',
  stacked: 'Columns stacked by the column field (or the values)',
  line: 'A trend — put a time field in Rows',
};

/** The exploration survives leaving the page and coming back (for this visit). */
let lastSpec: ExploreSpec = EMPTY_SPEC;

/**
 * Explore: self-service tables, matrices and charts over the model's fact and dimension data. Pick values
 * and fields, see the result straight away, switch the visual, save it for later. Every figure is computed
 * by the model in one query (including totals), as the signed-in user.
 */
export function ExplorePage() {
  const { filters } = useReport();
  const [spec, setSpecState] = useState<ExploreSpec>(lastSpec);
  const setSpec = (s: ExploreSpec) => setSpecState((lastSpec = s));
  const [saved, setSaved] = useState<SavedExploration[]>(loadSaved);
  const [showDax, setShowDax] = useState(false);

  const prior = useDax(lastClosedQuery());
  const priorKey = Number(prior.rows?.[0]?.key) || 0;
  const fy = priorKey ? Math.floor(priorKey / 1000) : new Date().getFullYear();
  const yearsQ = useDax(fiscalYearsQuery());
  const years = useMemo(() => (yearsQ.rows ?? []).map((r) => Number(r.FiscalYear)).filter((y) => y && y <= fy + 1).slice(-8), [yearsQ.rows, fy]);

  // The As Of slicer: "Prior Period" (the default) or a FiscalYearPeriod key such as "2027001".
  const asOf = /^\d{7}$/.test(filters.period) ? Number(filters.period) : priorKey || undefined;
  const built = useMemo(() => buildQuery(spec, filters, asOf), [spec, filters, asOf]);
  const result = useDax(built?.dax ?? null);
  const pivot = useMemo(() => (built && result.rows ? toPivot(result.rows, built) : null), [built, result.rows]);
  const title = specTitle(spec);
  // The sign switch only changes the account amounts (the model's measures keep their own signs).
  const usesAccounts = spec.values.some((id) => valueById(id)?.group === 'Account amounts');

  const used = new Set([...spec.rows, ...spec.columns, ...spec.values, ...spec.filters.map((f) => f.dim)]);
  const without = (s: ExploreSpec, id: string): ExploreSpec => ({ ...s, rows: s.rows.filter((x) => x !== id), columns: s.columns.filter((x) => x !== id) });
  const addDim = (d: DimField, shelf: Shelf, from?: Shelf) => {
    let s = from && from !== 'filters' ? without(spec, d.id) : spec;
    if (shelf === 'filters') {
      if (!s.filters.some((f) => f.dim === d.id)) s = { ...s, filters: [...s.filters, { dim: d.id, values: [] }] };
    } else if (shelf === 'rows') s = { ...without(s, d.id), rows: [...without(s, d.id).rows, d.id] };
    else if (shelf === 'columns') s = { ...without(s, d.id), columns: [d.id] }; // one column field
    else return;
    setSpec(s);
  };
  const toggleValue = (v: ValueField) =>
    setSpec({ ...spec, values: spec.values.includes(v.id) ? spec.values.filter((x) => x !== v.id) : [...spec.values, v.id] });
  const onDrop = (f: DragField, shelf: Shelf) => {
    if (f.kind === 'value') {
      if (shelf === 'values' && !spec.values.includes(f.id) && valueById(f.id)) setSpec({ ...spec, values: [...spec.values, f.id] });
      return;
    }
    const d = dimById(f.id);
    if (d && shelf !== 'values') addDim(d, shelf, f.from);
  };

  const save = () => {
    const name = window.prompt('Name this exploration', title)?.trim();
    if (!name) return;
    const list = [{ id: crypto.randomUUID(), name, spec, savedAt: new Date().toISOString() }, ...saved.filter((s) => s.name !== name)];
    setSaved(list);
    if (!storeSaved(list)) window.alert('This browser blocks saving; the exploration is kept until you close the app.');
  };
  const removeSaved = (id: string) => {
    const list = saved.filter((s) => s.id !== id);
    setSaved(list);
    storeSaved(list);
  };

  const scopeText = filters.companies.length || filters.profitCenters.length
    ? [filters.companies.length && `${filters.companies.length} compan${filters.companies.length === 1 ? 'y' : 'ies'}`, filters.profitCenters.length && `${filters.profitCenters.length} profit center${filters.profitCenters.length === 1 ? '' : 's'}`].filter(Boolean).join(', ')
    : 'everything you can see';

  return (
    <ReportLayout title="Explore" help={EXPLORE_HELP} requireSelection={false}>
      <SlicerPanel />
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden flex flex-col gap-3 pr-1">
        <section className="bg-white rounded-lg border border-line px-4 py-3 flex flex-wrap items-start gap-x-6 gap-y-2">
          <div className="min-w-[min(100%,340px)] flex-1">
            <h2 className="text-[16px] font-bold text-ink">Explore your data</h2>
            <p className="mt-0.5 text-[11.5px] text-muted max-w-[760px]">
              Build your own table, matrix or chart from the model’s actuals, budget, plan and volumes. Pick values to measure and fields to group by;
              the result updates as you go. Start from a template, or from scratch.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SavedMenu saved={saved} onOpen={(s) => setSpec(s.spec)} onRemove={removeSaved} />
            <button type="button" onClick={save} disabled={!spec.values.length} className="h-7 px-3 rounded-md bg-ink text-white text-[11.5px] font-semibold disabled:opacity-40">
              Save
            </button>
            <button type="button" onClick={() => setSpec({ ...EMPTY_SPEC, useScope: spec.useScope })} className="h-7 px-3 rounded-md border border-gray-300 bg-white text-[11.5px] font-semibold text-gray-700 hover:bg-soft">
              Clear
            </button>
          </div>
          <div className="basis-full flex flex-wrap items-center gap-1.5">
            <span className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted mr-1">Start from</span>
            {TEMPLATES.map((t) => (
              <button
                key={t.name}
                type="button"
                title={t.desc}
                onClick={() => setSpec({ ...t.spec(fy), useScope: spec.useScope })}
                className="h-6 px-2.5 rounded-full border border-line bg-soft text-[11px] text-gray-700 hover:bg-white hover:border-gray-400 hover:text-ink"
              >
                {t.name}
              </button>
            ))}
          </div>
        </section>

        <div className="flex gap-3 items-start min-h-0">
          <FieldList used={used} onValue={toggleValue} onDim={(d, s) => addDim(d, s)} />
          <div className="flex-1 min-w-0 flex flex-col gap-3 @container">
            <section className="bg-white rounded-lg border border-line px-3 py-2.5 flex flex-col gap-2">
              <Shelves spec={spec} onChange={setSpec} onDrop={onDrop} />
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-[11.5px]">
                <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Fiscal years">
                  <span className="text-[10.5px] font-bold uppercase tracking-[0.06em] text-muted mr-1">Years</span>
                  <YearChip label="All" on={!spec.years.length} onClick={() => setSpec({ ...spec, years: [] })} />
                  {years.map((y) => (
                    <YearChip
                      key={y}
                      label={`FY${y}`}
                      on={spec.years.includes(y)}
                      onClick={() => setSpec({ ...spec, years: spec.years.includes(y) ? spec.years.filter((x) => x !== y) : [...spec.years, y].sort() })}
                    />
                  ))}
                </div>
                <Segmented<ExploreSpec['periods']>
                  label="Periods"
                  options={['all', 'ytd']}
                  value={spec.periods}
                  onChange={(periods) => setSpec({ ...spec, periods })}
                  labels={{ all: 'Full year', ytd: `YTD to P${String((asOf ?? 0) % 1000).padStart(2, '0')}` }}
                  titles={{ all: 'Every period of each chosen year (budget and plan cover the whole year)', ytd: 'Each year’s periods up to the As Of period’s number — like-for-like with actuals to date' }}
                />
                {usesAccounts && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="text-[10.5px] font-bold uppercase tracking-[0.06em] text-muted">Account signs</span>
                    <Segmented<ExploreSpec['sign']>
                      label="Account signs"
                      options={['pl', 'posted']}
                      value={spec.sign}
                      onChange={(sign) => setSpec({ ...spec, sign })}
                      labels={{ pl: 'Revenue +', posted: 'Costs +' }}
                      titles={{
                        pl: 'Account amounts as on the income statement: −SUM of the postings, so revenue and income are positive and costs negative',
                        posted: 'Account amounts as posted in SAP: SUM of the postings, so costs are positive and revenue negative',
                      }}
                    />
                  </span>
                )}
                <label className="inline-flex items-center gap-1.5" title="Apply the company and profit-center selection from the Filters panel">
                  <input type="checkbox" checked={spec.useScope} onChange={(e) => setSpec({ ...spec, useScope: e.target.checked })} />
                  Filters panel scope <span className="text-muted">({spec.useScope ? scopeText : 'off'})</span>
                </label>
                <LegendToggles />
              </div>
            </section>

            <Busy value={result.loading}>
              <Card title={title} note={pivot ? resultNote(pivot, built!.rowDims.length > 0) : undefined}>
                <div className="flex flex-wrap items-center gap-2 mb-2.5">
                  <Segmented<VisualKind> label="Visual" options={VISUALS} value={spec.visual} onChange={(visual) => setSpec({ ...spec, visual })} labels={VISUAL_LABEL} titles={VISUAL_TIP} />
                  {built && (
                    <button type="button" onClick={() => setShowDax(!showDax)} aria-pressed={showDax} className="ml-auto h-7 px-2.5 rounded-md border border-gray-300 bg-white text-[11px] font-semibold text-gray-700 hover:bg-soft" data-export-skip>
                      {showDax ? 'Hide DAX' : 'Show DAX'}
                    </button>
                  )}
                </div>
                {showDax && built && <DaxBlock dax={built.dax} />}
                {!built ? (
                  <EmptyState onTemplate={(i) => setSpec({ ...TEMPLATES[i].spec(fy), useScope: spec.useScope })} />
                ) : result.error ? (
                  <p className="text-[12px] text-red-700">
                    {result.error.message}{' '}
                    <button type="button" onClick={result.retry} className="underline font-semibold">
                      Retry
                    </button>
                  </p>
                ) : !pivot ? (
                  <p className="py-16 text-center text-[12px] text-muted">Running…</p>
                ) : !pivot.rows.length && !pivot.total ? (
                  <p className="py-16 text-center text-[12px] text-muted">No data for this selection. Try more years, or fewer filters.</p>
                ) : (
                  <ResultView pivot={pivot} built={built} visual={spec.visual} title={title} />
                )}
              </Card>
            </Busy>

            <NextSteps />
          </div>
        </div>
      </main>
    </ReportLayout>
  );
}

function resultNote(p: ReturnType<typeof toPivot>, grouped: boolean) {
  if (!grouped) return undefined;
  const n = p.rows.filter((r) => r.level === 0).length;
  return p.capped ? `largest ${ROW_LIMIT.toLocaleString()} rows — add a filter to see the rest` : `${n.toLocaleString()} row${n === 1 ? '' : 's'}`;
}

function YearChip({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`h-6 px-2 rounded-full border text-[11px] font-semibold ${on ? 'border-ink bg-ink text-white' : 'border-line bg-white text-gray-600 hover:text-ink'}`}
    >
      {label}
    </button>
  );
}

function SavedMenu({ saved, onOpen, onRemove }: { saved: SavedExploration[]; onOpen: (s: SavedExploration) => void; onRemove: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [open]);
  return (
    <span className="relative" onClick={(e) => e.stopPropagation()}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="h-7 px-3 rounded-md border border-gray-300 bg-white text-[11.5px] font-semibold text-gray-700 hover:bg-soft">
        Saved ({saved.length}) ▾
      </button>
      {open && (
        <div className="absolute right-0 top-8 z-30 w-[320px] rounded-lg border border-line bg-white shadow-xl p-1.5">
          {!saved.length && <p className="p-2 text-[11.5px] text-muted">Nothing saved yet. Build something and press Save — it’s kept in this browser.</p>}
          {saved.map((s) => (
            <div key={s.id} className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-soft">
              <button type="button" className="flex-1 text-left min-w-0" onClick={() => (onOpen(s), setOpen(false))}>
                <span className="block text-[12px] font-semibold text-ink truncate">{s.name}</span>
                <span className="block text-[10.5px] text-muted truncate">
                  {specTitle(s.spec)} · {new Date(s.savedAt).toLocaleDateString()}
                </span>
              </button>
              <button type="button" aria-label={`Delete ${s.name}`} title="Delete" onClick={() => onRemove(s.id)} className="text-[11px] text-muted hover:text-neg">
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </span>
  );
}

function DaxBlock({ dax }: { dax: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative mb-3" data-export-skip>
      <pre className="max-h-[260px] overflow-auto rounded-md bg-soft border border-line p-3 text-[11px] leading-relaxed text-gray-800 whitespace-pre">{dax}</pre>
      <button
        type="button"
        onClick={() => navigator.clipboard?.writeText(dax).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))}
        className="absolute top-2 right-2 h-6 px-2 rounded border border-line bg-white text-[10.5px] font-semibold text-gray-700 hover:bg-soft"
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

function EmptyState({ onTemplate }: { onTemplate: (i: number) => void }) {
  return (
    <div className="py-6">
      <p className="text-[12.5px] text-gray-700 mb-3">
        Pick at least one <b>value</b> from the list on the left (e.g. Actual, Short tons, Net income), then add fields to <b>Rows</b> and{' '}
        <b>Columns</b>. Or start from one of these:
      </p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-2">
        {TEMPLATES.map((t, i) => (
          <button key={t.name} type="button" onClick={() => onTemplate(i)} className="text-left rounded-lg border border-line px-3 py-2.5 hover:border-gray-400 hover:bg-soft">
            <span className="block text-[12.5px] font-semibold text-ink">{t.name}</span>
            <span className="block mt-0.5 text-[11px] text-muted">{t.desc}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The module's direction, shown on the page while it is a starting point. */
const ROADMAP: { title: string; text: string; state: 'Here now' | 'Next' | 'Later' }[] = [
  { state: 'Here now', title: 'Ad-hoc tables, matrices and charts', text: 'Any value by any field, model-computed totals, six visuals, Excel / PDF export, saved in this browser.' },
  { state: 'Next', title: 'Shared, saved explorations', text: 'Save to the app’s Fabric SQL database (as Planning does) so a team can open, copy and own each other’s views.' },
  { state: 'Next', title: 'Calculated values', text: 'Simple formulas over values (e.g. Gross profit ÷ Short tons, Actual × FX) with a picker instead of DAX.' },
  { state: 'Next', title: 'Balance-sheet balances', text: 'Point-in-time values (closing, opening, average) that don’t add across periods.' },
  { state: 'Later', title: 'Pin to a personal dashboard', text: 'Arrange saved visuals on a page of your own, refreshed with the model.' },
  { state: 'Later', title: 'Ask in plain English', text: 'Describe the table you want and have the data agent fill the shelves for you.' },
  { state: 'Later', title: 'Conditional formatting and alerts', text: 'Heat-map cells, flag variances over a threshold, get told when they change.' },
];

function NextSteps() {
  const tone = { 'Here now': 'bg-[#E6F2EA] text-[#1F7A4D]', Next: 'bg-[#FFF4D6] text-[#8A5A00]', Later: 'bg-soft text-muted' } as const;
  return (
    <details className="bg-white rounded-lg border border-line px-4 py-3" data-export-skip>
      <summary className="cursor-pointer text-[13px] font-bold text-ink">Where Explore goes next</summary>
      <ul className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-2">
        {ROADMAP.map((r) => (
          <li key={r.title} className="rounded-md border border-line px-3 py-2">
            <span className={`inline-block rounded-full px-2 py-px text-[10px] font-bold ${tone[r.state]}`}>{r.state}</span>
            <span className="block mt-1 text-[12px] font-semibold text-ink">{r.title}</span>
            <span className="block text-[11px] text-muted">{r.text}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
