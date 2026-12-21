import { useMemo, useState } from 'react';

import { useDax } from '@/hooks/useDax';
import { DIMS, METRICS, modelMeasuresQuery, modelValue, VALUES, type DimField, type DimGroup, type ValueField } from '@/services/explore/catalog';

/** What a drag carries between the field list and the shelves. */
export const DRAG_TYPE = 'application/x-explore-field';
export type DragField = { kind: 'dim' | 'value'; id: string; from?: Shelf };
export type Shelf = 'rows' | 'columns' | 'values' | 'filters';

const DIM_GROUPS: DimGroup[] = ['Company', 'Profit center', 'Region', 'Account', 'Time', 'Data'];

const onDragStart = (e: React.DragEvent, f: DragField) => {
  e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(f));
  e.dataTransfer.effectAllowed = 'copyMove';
};

/**
 * The field list: values (what to measure) and fields (what to group or filter by), searchable.
 * Drag onto a shelf, or use the buttons: values toggle into Values; fields go to Rows, Columns or Filters.
 */
export function FieldList({
  used,
  onValue,
  onDim,
}: {
  /** Ids already on a shelf (shown ticked). */
  used: Set<string>;
  onValue: (v: ValueField) => void;
  onDim: (d: DimField, shelf: Shelf) => void;
}) {
  const [q, setQ] = useState('');
  const [more, setMore] = useState(false);
  const [openSections, setOpenSections] = useState<Set<string>>(() => new Set(['rev']));
  const toggleSection = (k: string) => setOpenSections((s) => (s.has(k) ? new Set([...s].filter((x) => x !== k)) : new Set([...s, k])));
  const match = (s: string) => !q.trim() || q.toLowerCase().split(/\s+/).every((w) => s.toLowerCase().includes(w));

  return (
    <aside className="w-[248px] shrink-0 bg-white rounded-lg border border-line flex flex-col min-h-0 max-h-[calc(100vh-150px)] sticky top-0">
      <div className="p-2.5 border-b border-line">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search fields"
          aria-label="Search fields"
          className="w-full h-7 rounded-md border border-line bg-white px-2 text-[11.5px] placeholder:text-muted"
        />
        <p className="mt-1.5 text-[10.5px] leading-snug text-muted">Drag onto Rows, Columns, Values or Filters — or use the buttons.</p>
      </div>
      <div className="overflow-y-auto px-2.5 pb-3">
        <Heading>Financials</Heading>
        {/* One collapsible section per statement line (the model's measures); open while searching or in use. */}
        {METRICS.map((m) => {
          const items = VALUES.filter((v) => v.group === m.label && match(`${v.label} ${m.label}`));
          if (!items.length) return null;
          const inUse = items.some((v) => used.has(v.id));
          return (
            <Section key={m.key} label={m.label} title={m.desc} open={!!q.trim() || inUse || openSections.has(m.key)} count={items.filter((v) => used.has(v.id)).length} onToggle={() => toggleSection(m.key)}>
              {items.map((v) => (
                <ValueItem key={v.id} v={v} used={used.has(v.id)} onClick={() => onValue(v)} />
              ))}
            </Section>
          );
        })}
        <Heading>Other values</Heading>
        {(['Account amounts', 'Volume'] as const).map((g) => {
          const items = VALUES.filter((v) => v.group === g && match(`${v.label} ${g}`));
          return items.length ? (
            <Group key={g} label={g} title={g === 'Account amounts' ? 'Income-statement postings that split by any account field — use these with Statement section / line / GL account in Rows.' : undefined}>
              {items.map((v) => (
                <ValueItem key={v.id} v={v} used={used.has(v.id)} onClick={() => onValue(v)} />
              ))}
            </Group>
          ) : null;
        })}
        <button type="button" onClick={() => setMore(!more)} className="mt-1 text-[11px] font-semibold text-muted hover:text-ink" aria-expanded={more}>
          {more ? '▾' : '▸'} More model measures
        </button>
        {more && <ModelMeasures q={q} used={used} onValue={onValue} />}

        <Heading>Fields</Heading>
        {DIM_GROUPS.map((g) => {
          const items = DIMS.filter((d) => d.group === g && match(`${d.label} ${g}`));
          return items.length ? (
            <Group key={g} label={g}>
              {items.map((d) => (
                <li
                  key={d.id}
                  draggable
                  onDragStart={(e) => onDragStart(e, { kind: 'dim', id: d.id })}
                  title={d.desc ?? d.cols.join(', ')}
                  className="group flex items-center gap-1 rounded px-1.5 py-[3px] text-[11.5px] hover:bg-soft cursor-grab"
                >
                  <span className={`flex-1 truncate ${used.has(d.id) ? 'font-semibold text-ink' : 'text-gray-700'}`}>
                    <span aria-hidden className="mr-1 text-muted">⋮⋮</span>
                    {d.label}
                  </span>
                  <span className="hidden group-hover:flex group-focus-within:flex gap-0.5">
                    {(['rows', 'columns', 'filters'] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => onDim(d, s)}
                        title={`Add ${d.label} to ${s[0].toUpperCase()}${s.slice(1)}`}
                        className="h-5 px-1 rounded border border-line bg-white text-[9.5px] font-semibold text-muted hover:text-ink hover:border-gray-400"
                      >
                        {s === 'rows' ? 'Row' : s === 'columns' ? 'Col' : 'Filter'}
                      </button>
                    ))}
                  </span>
                </li>
              ))}
            </Group>
          ) : null;
        })}
      </div>
    </aside>
  );
}

function Heading({ children }: { children: React.ReactNode }) {
  return <h3 className="mt-3 mb-1 text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted">{children}</h3>;
}

function Section({ label, title, open, count, onToggle, children }: { label: string; title: string; open: boolean; count: number; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div className="mb-0.5">
      <button type="button" onClick={onToggle} aria-expanded={open} title={title} className="w-full flex items-center gap-1 rounded px-1 py-[3px] text-[11.5px] font-semibold text-ink hover:bg-soft">
        <span aria-hidden className="w-3 text-[10px] text-muted">{open ? '▾' : '▸'}</span>
        <span className="flex-1 text-left">{label}</span>
        {count > 0 && <span className="rounded-full bg-ink text-white text-[9.5px] px-1.5">{count}</span>}
      </button>
      {open && <ul className="pl-2">{children}</ul>}
    </div>
  );
}

function Group({ label, title, children }: { label: string; title?: string; children: React.ReactNode }) {
  return (
    <div className="mb-1.5">
      <div className="px-1.5 text-[10.5px] font-semibold text-gray-500" title={title}>{label}</div>
      <ul>{children}</ul>
    </div>
  );
}

function ValueItem({ v, used, onClick }: { v: ValueField; used: boolean; onClick: () => void }) {
  return (
    <li
      draggable
      onDragStart={(e) => onDragStart(e, { kind: 'value', id: v.id })}
      title={[v.desc, v.ignores?.length ? `Doesn't split by ${v.ignores.join(' or ').toLowerCase()}.` : ''].filter(Boolean).join(' ')}
      className="flex items-center gap-1 rounded px-1.5 py-[3px] text-[11.5px] hover:bg-soft cursor-grab"
    >
      <span aria-hidden className="text-muted">⋮⋮</span>
      <button type="button" onClick={onClick} aria-pressed={used} className={`flex-1 text-left truncate ${used ? 'font-semibold text-ink' : 'text-gray-700'}`}>
        <span aria-hidden className={`mr-1 inline-block w-3 text-[10px] ${used ? 'text-[#1F7A4D]' : 'text-transparent'}`}>✓</span>
        {v.label}
      </button>
      <span className="text-[9.5px] text-muted">{v.unit === 'percent' ? '%' : v.unit === 'currency' ? '$' : v.unit === 'ratio' ? '÷' : '#'}</span>
    </li>
  );
}

/** The model's full measure list, loaded when opened; searched with the box above. */
function ModelMeasures({ q, used, onValue }: { q: string; used: Set<string>; onValue: (v: ValueField) => void }) {
  const list = useDax(modelMeasuresQuery());
  const items = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (list.rows ?? [])
      .map((r) => ({ name: String(r.name ?? ''), folder: r.folder ? String(r.folder) : undefined }))
      .filter((m) => m.name && words.every((w) => `${m.name} ${m.folder ?? ''}`.toLowerCase().includes(w)));
  }, [list.rows, q]);
  if (list.error) return <p className="px-1.5 py-1 text-[10.5px] text-neg">Couldn’t read the model’s measure list ({list.error.message}).</p>;
  if (!list.rows) return <p className="px-1.5 py-1 text-[10.5px] text-muted">Loading the model’s measures…</p>;
  return (
    <div className="mb-1.5">
      <p className="px-1.5 py-1 text-[10.5px] leading-snug text-muted">
        {items.length.toLocaleString()} of {list.rows.length.toLocaleString()} measures{q ? ' match' : ''}. Time-intelligence measures (YTD, SPLY…) follow the model’s
        As Of logic, not the years chosen here.
      </p>
      <ul>
        {items.slice(0, 80).map((m) => {
          const v = modelValue(m.name, m.folder);
          return <ValueItem key={v.id} v={v} used={used.has(v.id)} onClick={() => onValue(v)} />;
        })}
      </ul>
      {items.length > 80 && <p className="px-1.5 text-[10.5px] text-muted">Showing 80 — search to narrow.</p>}
    </div>
  );
}
