import { useEffect, useMemo, useRef, useState } from 'react';

import { useDax } from '@/hooks/useDax';
import { dimById, valueById, type DimGroup } from '@/services/explore/catalog';
import { colValue, dimValuesQuery, showKey, type ExploreFilter, type ExploreSpec } from '@/services/explore/query';

import { DRAG_TYPE, type DragField, type Shelf } from './FieldList';

const SHELF_LABEL: Record<Shelf, string> = { rows: 'Rows', columns: 'Columns', values: 'Values', filters: 'Filters' };
const SHELF_HINT: Record<Shelf, string> = {
  rows: 'Drop fields to group by',
  columns: 'One field across the top (or chart series)',
  values: 'Drop values to measure',
  filters: 'Drop fields to filter on',
};

/**
 * The four shelves. Chips can be dragged between shelves and reordered with ‹ ›; a value that doesn't split by
 * a field in Rows or Columns is flagged (it repeats its total down that field).
 */
export function Shelves({ spec, onChange, onDrop }: { spec: ExploreSpec; onChange: (s: ExploreSpec) => void; onDrop: (f: DragField, shelf: Shelf) => void }) {
  const groups = new Set<DimGroup>([...spec.rows, ...spec.columns].map((d) => dimById(d)?.group).filter((g): g is DimGroup => !!g));
  const move = (shelf: 'rows' | 'columns' | 'values', i: number, by: number) => {
    const list = [...spec[shelf]];
    const j = i + by;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    onChange({ ...spec, [shelf]: list });
  };
  const remove = (shelf: 'rows' | 'columns' | 'values', id: string) => onChange({ ...spec, [shelf]: spec[shelf].filter((x) => x !== id) });

  return (
    <div className="grid grid-cols-1 @3xl:grid-cols-2 gap-2">
      {(['rows', 'columns', 'values'] as const).map((shelf) => (
        <Drop key={shelf} shelf={shelf} onDrop={onDrop} empty={!spec[shelf].length}>
          {spec[shelf].map((id, i) => {
            const isValue = shelf === 'values';
            const label = isValue ? (valueById(id)?.fullLabel ?? valueById(id)?.label) : dimById(id)?.label;
            const ignored = isValue ? (valueById(id)?.ignores ?? []).filter((g) => groups.has(g)) : [];
            return (
              <Chip
                key={id}
                drag={{ kind: isValue ? 'value' : 'dim', id, from: shelf }}
                tone={isValue ? 'value' : 'dim'}
                warn={ignored.length ? `Doesn't split by ${ignored.join(' or ').toLowerCase()} — it repeats its total on each ${ignored[0].toLowerCase()} row.` : undefined}
                onLeft={i > 0 ? () => move(shelf, i, -1) : undefined}
                onRight={i < spec[shelf].length - 1 ? () => move(shelf, i, 1) : undefined}
                onRemove={() => remove(shelf, id)}
              >
                {label ?? id}
              </Chip>
            );
          })}
        </Drop>
      ))}
      <Drop shelf="filters" onDrop={onDrop} empty={!spec.filters.length}>
        {spec.filters.map((f, i) => (
          <FilterChip
            key={f.dim}
            filter={f}
            onChange={(values) => onChange({ ...spec, filters: spec.filters.map((x, k) => (k === i ? { ...x, values } : x)) })}
            onRemove={() => onChange({ ...spec, filters: spec.filters.filter((_, k) => k !== i) })}
          />
        ))}
      </Drop>
    </div>
  );
}

function Drop({ shelf, onDrop, empty, children }: { shelf: Shelf; onDrop: (f: DragField, shelf: Shelf) => void; empty: boolean; children: React.ReactNode }) {
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        const raw = e.dataTransfer.getData(DRAG_TYPE);
        if (!raw) return;
        e.preventDefault();
        onDrop(JSON.parse(raw) as DragField, shelf);
      }}
      className={`flex items-start gap-2 rounded-md border px-2 py-1.5 min-h-[38px] transition-colors ${over ? 'border-brand bg-brand-soft' : 'border-dashed border-line bg-soft/60'}`}
    >
      <span className="w-[58px] shrink-0 pt-1 text-[10.5px] font-bold uppercase tracking-[0.06em] text-muted">{SHELF_LABEL[shelf]}</span>
      <div className="flex flex-wrap gap-1.5 min-w-0 flex-1">{empty ? <span className="pt-1 text-[11px] text-muted italic">{SHELF_HINT[shelf]}</span> : children}</div>
    </div>
  );
}

function Chip({
  drag,
  tone,
  warn,
  onLeft,
  onRight,
  onRemove,
  children,
}: {
  drag: DragField;
  tone: 'dim' | 'value';
  warn?: string;
  onLeft?: () => void;
  onRight?: () => void;
  onRemove: () => void;
  children: React.ReactNode;
}) {
  return (
    <span
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(drag));
        e.dataTransfer.effectAllowed = 'move';
      }}
      title={warn}
      className={`inline-flex items-center gap-0.5 h-[26px] rounded-full border pl-1 pr-1 text-[11.5px] font-semibold cursor-grab bg-white ${
        tone === 'value' ? 'border-[#9DB6D3] text-[#1E4F86]' : 'border-gray-300 text-ink'
      }`}
    >
      <ChipBtn label="Move left" onClick={onLeft}>‹</ChipBtn>
      <span className="px-0.5">
        {warn && <span aria-label="Note" className="mr-0.5 text-[#B26A00]">⚠</span>}
        {children}
      </span>
      <ChipBtn label="Move right" onClick={onRight}>›</ChipBtn>
      <ChipBtn label="Remove" onClick={onRemove}>✕</ChipBtn>
    </span>
  );
}

function ChipBtn({ label, onClick, children }: { label: string; onClick?: () => void; children: React.ReactNode }) {
  if (!onClick) return <span className="w-3" />;
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="w-4 h-4 grid place-items-center rounded-full text-[10px] text-muted hover:bg-soft hover:text-ink">
      {children}
    </button>
  );
}

/** A filter on one field: "Company · 2 of 75 ▾", opening a searchable checklist of the field's values. */
function FilterChip({ filter, onChange, onRemove }: { filter: ExploreFilter; onChange: (values: string[]) => void; onRemove: () => void }) {
  const d = dimById(filter.dim);
  const [open, setOpen] = useState(!filter.values.length);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  if (!d) return null;
  const n = filter.values.length;
  const text = n === 0 ? 'all' : n === 1 ? showKey(d, filter.values[0]) : `${n} selected`;
  return (
    <span ref={ref} className="relative">
      <span className="inline-flex items-center gap-1 h-[26px] rounded-full border border-gray-300 bg-white pl-2.5 pr-1 text-[11.5px]">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="font-semibold text-ink">
          {d.label}: <span className={`font-normal ${n ? 'text-ink' : 'text-muted'}`}>{text}</span> ▾
        </button>
        <ChipBtn label="Remove filter" onClick={onRemove}>✕</ChipBtn>
      </span>
      {open && <FilterPicker dimId={filter.dim} values={filter.values} onChange={onChange} />}
    </span>
  );
}

function FilterPicker({ dimId, values, onChange }: { dimId: string; values: string[]; onChange: (v: string[]) => void }) {
  const d = dimById(dimId)!;
  const list = useDax(dimValuesQuery(d));
  const [q, setQ] = useState('');
  const options = useMemo(
    () =>
      (list.rows ?? [])
        .map((r) => {
          const key = colValue(r, d.cols[0]);
          const label = d.cols.map((c) => colValue(r, c)).filter((v) => v !== null && v !== '').join(' · ');
          return key === null || key === undefined || key === '' ? null : { key: String(key), label: d.display ? d.display(String(key)) : label };
        })
        .filter((o): o is { key: string; label: string } => !!o),
    [list.rows, d],
  );
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = options.filter((o) => words.every((w) => o.label.toLowerCase().includes(w)));
  const chosen = new Set(values);
  const toggle = (k: string) => onChange(chosen.has(k) ? values.filter((v) => v !== k) : [...values, k]);
  return (
    <div className="absolute left-0 top-[30px] z-30 w-[300px] rounded-lg border border-line bg-white shadow-xl p-2">
      <input
        autoFocus
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={`Search ${d.label.toLowerCase()}`}
        aria-label={`Search ${d.label}`}
        className="w-full h-7 rounded-md border border-line px-2 text-[11.5px]"
      />
      <div className="flex gap-3 py-1.5 text-[10.5px]">
        <button type="button" className="text-muted hover:text-ink" onClick={() => onChange([...new Set([...values, ...shown.map((o) => o.key)])])}>
          Select {q ? 'matches' : 'all'}
        </button>
        <button type="button" className="text-muted hover:text-ink" onClick={() => onChange([])}>
          Clear
        </button>
        <span className="ml-auto text-muted">{values.length} selected</span>
      </div>
      <ul className="max-h-[260px] overflow-y-auto">
        {list.loading && !list.rows && <li className="py-2 text-[11px] text-muted">Loading values…</li>}
        {list.error && <li className="py-2 text-[11px] text-neg">{list.error.message}</li>}
        {shown.slice(0, 300).map((o) => (
          <li key={o.key}>
            <label className="flex items-center gap-2 px-1 py-[3px] rounded text-[11.5px] hover:bg-soft cursor-pointer">
              <input type="checkbox" checked={chosen.has(o.key)} onChange={() => toggle(o.key)} />
              <span className="truncate" title={o.label}>
                {o.label}
              </span>
            </label>
          </li>
        ))}
        {shown.length > 300 && <li className="py-1 text-[10.5px] text-muted">Showing 300 of {shown.length} — search to narrow.</li>}
      </ul>
    </div>
  );
}
