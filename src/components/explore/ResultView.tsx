import { Fragment, useMemo, useState } from 'react';

import { HScroll } from '@/components/visual/HScroll';
import type { ValueField } from '@/services/explore/catalog';
import { showKey, type Built, type Pivot, type PivotRow, type VisualKind } from '@/services/explore/query';

import { fmtValue, SERIES_MAX } from '@/services/explore/format';

import { ChartLegend, ExploreChart, type ChartSeries } from './ExploreChart';

/** Categories a chart draws at most (the largest; time fields keep the latest). */
const CATEGORY_MAX = 40;

/** A value's header: "Revenue · Actual" for the financial sections, so it isn't confused with an account amount. */
const name = (v: ValueField) => v.fullLabel ?? v.label;

const numCls = (v: number | null | undefined) => `text-right tabular-nums whitespace-nowrap ${v !== null && v !== undefined && v < 0 ? 'text-neg' : ''}`;

export function ResultView({ pivot, built, visual, title }: { pivot: Pivot; built: Built; visual: VisualKind; title: string }) {
  if (!built.rowDims.length && !built.colDim) return <Tiles pivot={pivot} values={built.values} />;
  if (visual === 'table') return <FlatTable pivot={pivot} built={built} />;
  if (visual === 'matrix') return <Matrix pivot={pivot} built={built} />;
  return <Chart pivot={pivot} built={built} kind={visual} title={title} />;
}

/** No grouping: one headline number per value. */
function Tiles({ pivot, values }: { pivot: Pivot; values: ValueField[] }) {
  const cells = pivot.total?.cells.get('') ?? [];
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3 py-1">
      {values.map((v, i) => (
        <div key={v.id} className="rounded-lg border border-line px-3 py-2.5">
          <div className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted">{name(v)}</div>
          <div className={`text-[22px] font-bold leading-tight ${numCls(cells[i]).replace('text-right', '')}`}>{fmtValue(v.unit, cells[i])}</div>
        </div>
      ))}
    </div>
  );
}

type Sort = { col: number; desc: boolean } | null;

/** One line per row (and column value), values side by side, a total line; click a header to sort. */
function FlatTable({ pivot, built }: { pivot: Pivot; built: Built }) {
  const { rowDims, colDim, values } = built;
  const [sort, setSort] = useState<Sort>(null);
  const keyCols = [...rowDims.map((d) => d.label), ...(colDim ? [colDim.label] : [])];
  const lines = useMemo(() => {
    const out: { keys: string[]; vals: (number | null)[] }[] = [];
    for (const r of pivot.rows.filter((r) => r.level === 0)) {
      const keys = r.keys.map((k, i) => showKey(rowDims[i], k));
      if (colDim) {
        for (const c of pivot.colKeys) if (r.cells.has(c)) out.push({ keys: [...keys, showKey(colDim, c)], vals: r.cells.get(c)! });
      } else out.push({ keys, vals: r.cells.get('') ?? [] });
    }
    if (!sort) return out;
    const k = sort.col;
    return [...out].sort((a, z) => {
      const x = k < keyCols.length ? a.keys[k] : a.vals[k - keyCols.length];
      const y = k < keyCols.length ? z.keys[k] : z.vals[k - keyCols.length];
      const c = typeof x === 'number' || typeof y === 'number' ? (Number(x ?? -Infinity) - Number(y ?? -Infinity)) : String(x).localeCompare(String(y), undefined, { numeric: true });
      return sort.desc ? -c : c;
    });
  }, [pivot, rowDims, colDim, sort, keyCols.length]);
  const total = pivot.total?.cells.get('');
  const head = (label: string, i: number, right: boolean) => (
    <th key={i} className={`px-2 py-1.5 font-semibold whitespace-nowrap ${right ? 'text-right' : 'text-left'}`}>
      <button type="button" onClick={() => setSort(sort?.col === i ? (sort.desc ? { col: i, desc: false } : null) : { col: i, desc: right })} className="hover:underline">
        {label}
        {sort?.col === i ? (sort.desc ? ' ↓' : ' ↑') : ''}
      </button>
    </th>
  );
  return (
    <HScroll>
      <table className="w-full text-[12px]">
        <thead className="bg-ink text-white">
          <tr>
            {keyCols.map((l, i) => head(l, i, false))}
            {values.map((v, i) => head(name(v), keyCols.length + i, true))}
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i} className="border-b border-line/70">
              {l.keys.map((k, j) => (
                <td key={j} className="px-2 py-1 whitespace-nowrap">
                  {k}
                </td>
              ))}
              {values.map((v, j) => (
                <td key={j} className={`px-2 py-1 ${numCls(l.vals[j])}`} data-v={l.vals[j] ?? ''}>
                  {fmtValue(v.unit, l.vals[j])}
                </td>
              ))}
            </tr>
          ))}
          {total && (
            <tr className="bg-soft font-bold">
              <td className="px-2 py-1.5" colSpan={keyCols.length}>
                Total
              </td>
              {values.map((v, j) => (
                <td key={j} className={`px-2 py-1.5 ${numCls(total[j])}`} data-v={total[j] ?? ''}>
                  {fmtValue(v.unit, total[j])}
                </td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
    </HScroll>
  );
}

/** Rows nested by the row fields (each group's subtotal heads it; click to collapse), the column field across. */
function Matrix({ pivot, built }: { pivot: Pivot; built: Built }) {
  const { rowDims, colDim, values } = built;
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const cols = [...pivot.colKeys, ''];
  const multi = values.length > 1;
  const nR = rowDims.length;
  const id = (r: PivotRow) => r.keys.join('\u0001');
  const hidden = (r: PivotRow) => r.keys.some((_, i) => i < r.keys.length - 1 && closed.has(r.keys.slice(0, i + 1).join('\u0001')));
  const toggle = (k: string) => setClosed((s) => (s.has(k) ? new Set([...s].filter((x) => x !== k)) : new Set([...s, k])));
  const rowCells = (r: PivotRow | undefined, bold: boolean) =>
    cols.map((c) => (
      <Fragment key={c || '__total'}>
        {values.map((v, j) => {
          const x = r?.cells.get(c)?.[j] ?? null;
          return (
            <td key={j} className={`px-2 py-1 ${numCls(x)} ${c === '' && colDim ? 'bg-soft' : ''} ${bold ? 'font-semibold' : ''}`} data-v={x ?? ''}>
              {fmtValue(v.unit, x)}
            </td>
          );
        })}
      </Fragment>
    ));
  return (
    <HScroll>
      <table className="w-full text-[12px]">
        <thead className="bg-ink text-white">
          <tr>
            <th rowSpan={multi && colDim ? 2 : 1} className="px-2 py-1.5 text-left font-semibold whitespace-nowrap">
              {rowDims.map((d) => d.label).join(' › ') || ' '}
            </th>
            {colDim
              ? cols.map((c) => (
                  <th key={c || '__t'} colSpan={values.length} className={`px-2 py-1.5 font-semibold text-right whitespace-nowrap ${c === '' ? 'bg-[#2e2d2a]' : ''}`}>
                    {c === '' ? 'Total' : showKey(colDim, c)}
                  </th>
                ))
              : values.map((v) => (
                  <th key={v.id} className="px-2 py-1.5 font-semibold text-right whitespace-nowrap">
                    {name(v)}
                  </th>
                ))}
          </tr>
          {multi && colDim && (
            <tr>
              {cols.map((c) =>
                values.map((v) => (
                  <th key={`${c}|${v.id}`} className="px-2 py-1 text-[10.5px] font-normal text-right opacity-80 whitespace-nowrap">
                    {name(v)}
                  </th>
                )),
              )}
            </tr>
          )}
        </thead>
        <tbody>
          {pivot.rows
            .filter((r) => !hidden(r))
            .map((r) => {
              const group = r.level > 0;
              const depth = r.keys.length - 1;
              const name = showKey(rowDims[depth], r.keys[depth]);
              return (
                <tr key={`${r.level}|${id(r)}`} className={`border-b border-line/70 ${group && depth === 0 && nR > 1 ? 'bg-soft/70' : ''}`}>
                  <td className="px-2 py-1 whitespace-nowrap" style={{ paddingLeft: 8 + depth * 16 }} data-depth={depth}>
                    {group ? (
                      <button type="button" onClick={() => toggle(id(r))} aria-expanded={!closed.has(id(r))} className="font-semibold text-ink">
                        <span className="inline-block w-3 text-muted">{closed.has(id(r)) ? '▸' : '▾'}</span> {name}
                      </button>
                    ) : (
                      <span className="text-gray-800">{name}</span>
                    )}
                  </td>
                  {rowCells(r, group)}
                </tr>
              );
            })}
          {pivot.total && (
            <tr className="bg-brand-soft font-bold">
              <td className="px-2 py-1.5">Total</td>
              {rowCells(pivot.total, true)}
            </tr>
          )}
        </tbody>
      </table>
    </HScroll>
  );
}

/**
 * Categories = the first row field (subtotals when rows are nested). Series = the column field's values for
 * the first value, else every value sharing the first value's unit (one axis only). Past eight series, the
 * smallest fold into "Other".
 */
function Chart({ pivot, built, kind, title }: { pivot: Pivot; built: Built; kind: 'column' | 'bar' | 'stacked' | 'line'; title: string }) {
  const { rowDims, colDim, values } = built;
  const first = rowDims[0];
  let cats = first ? pivot.rows.filter((r) => r.keys.length === 1) : pivot.total ? [pivot.total] : [];
  let dropped = 0;
  if (cats.length > CATEGORY_MAX) {
    dropped = cats.length - CATEGORY_MAX;
    cats = first?.ordered ? cats.slice(-CATEGORY_MAX) : cats.slice(0, CATEGORY_MAX);
  }
  const categories = cats.map((r) => (first ? showKey(first, r.keys[0]) : 'Total'));
  const unit = values[0].unit;
  let series: ChartSeries[];
  let note = '';
  if (colDim) {
    series = pivot.colKeys.map((c) => ({ name: showKey(colDim, c), values: cats.map((r) => r.cells.get(c)?.[0] ?? null) }));
    if (values.length > 1) note = `Charting ${name(values[0])} only; the other values are in the table and matrix.`;
  } else {
    const same = values.filter((v) => v.unit === unit);
    series = same.map((v) => ({ name: name(v), values: cats.map((r) => r.cells.get('')?.[values.indexOf(v)] ?? null) }));
    if (same.length < values.length) note = `One axis per chart: showing the ${unit === 'currency' ? '$' : unit === 'points' ? 'percentage-point' : unit} values; ${values.filter((v) => v.unit !== unit).map(name).join(', ')} ${values.length - same.length > 1 ? 'are' : 'is'} in the table.`;
  }
  if (series.length > SERIES_MAX) {
    const keep = series.slice(0, SERIES_MAX - 1);
    const rest = series.slice(SERIES_MAX - 1);
    const additive = unit === 'currency' || unit === 'number';
    series = additive ? [...keep, { name: `Other (${rest.length})`, values: cats.map((_, i) => rest.reduce<number | null>((s, x) => (x.values[i] === null ? s : (s ?? 0) + x.values[i]!), null)) }] : keep;
    note = [note, additive ? `The smallest ${rest.length} series are combined as Other.` : `Showing the first ${SERIES_MAX - 1} series.`].filter(Boolean).join(' ');
  }
  if (rowDims.length > 1) note = [note, `Charting by ${first.label.toLowerCase()}; deeper row fields are in the matrix.`].filter(Boolean).join(' ');
  if (dropped) note = [note, `${first.ordered ? 'Latest' : 'Largest'} ${CATEGORY_MAX} of ${CATEGORY_MAX + dropped} ${first.label.toLowerCase()} values shown.`].filter(Boolean).join(' ');
  return (
    <div className="explore-viz">
      <ChartLegend names={series.map((s) => s.name)} />
      <ExploreChart kind={kind} categories={categories} series={series} unit={unit} title={title} />
      {note && <p className="mt-1.5 text-[10.5px] text-muted">{note}</p>}
    </div>
  );
}
