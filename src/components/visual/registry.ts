/**
 * Plumbing for focus mode: charts register the data behind them with the
 * visual they sit in (for "Show as table"), and on-screen tables are read
 * back cell by cell for Excel export — so an export is exactly what the
 * visual shows, including expanded rows, the current view and filters.
 */
import { createContext, useContext, useEffect, useId } from 'react';

import type { XlsxCell, XlsxFormat } from '@/lib/xlsx';

/** A chart's data as a table. `kind` sets how numbers are shown and exported. */
export interface TableData {
  title?: string;
  columns: string[];
  rows: (string | number | null)[][];
  kind?: 'currency' | 'percent' | 'ratio' | 'number';
}

export type Registry = Map<string, TableData>;

/** How a chart formats its values, read off its formatter: "50.0%" → percent, "0.50x" → ratio. */
export function kindOf(format?: (v: number) => string): TableData['kind'] {
  if (!format) return 'currency';
  const s = format(0.5);
  return /%$/.test(s) ? 'percent' : /x$/.test(s) ? 'ratio' : /\$/.test(s) ? 'currency' : 'number';
}

export const TableRegistry = createContext<Registry | null>(null);

/** Registers a chart's data with the enclosing visual (a no-op outside one). */
export function useVisualTable(data: TableData | null) {
  const reg = useContext(TableRegistry);
  const id = useId();
  // Every render: the registry is a plain Map read only when the visual is focused, so no re-render loop.
  useEffect(() => {
    if (!reg) return;
    if (data && data.rows.length) reg.set(id, data);
    else reg.delete(id);
  });
  useEffect(() => () => void reg?.delete(id), [reg, id]);
}

// ---------------------------------------------------------------------------
// Reading an HTML table back into cells
// ---------------------------------------------------------------------------

/** Text of a cell without its expand/collapse buttons or metric "?" icons. */
function cellText(el: HTMLElement): string {
  const clone = el.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('button[aria-expanded], [aria-hidden="true"], [data-export-skip], svg').forEach((n) => n.remove());
  return (clone.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** A displayed value as an Excel cell: "$1,234" / "($1,234)" / "$396.13M" / "27.6%" become numbers. */
export function parseCell(text: string, raw?: string): { v: string | number | null; fmt: XlsxFormat } {
  if (raw !== undefined && raw !== '' && Number.isFinite(Number(raw))) {
    const n = Number(raw);
    return { v: n, fmt: /%$/.test(text) ? 'percent' : /\$/.test(text) ? 'currency' : 'number' };
  }
  if (!text) return { v: null, fmt: 'text' };
  const neg = /^\(.*\)$/.test(text) || /^[-−]/.test(text);
  const t = text.replace(/[()]/g, '').replace(/^[-−+]/, '').trim();
  let m = t.match(/^\$([\d,]+(?:\.\d+)?)(bn|[KMB])?$/);
  if (m) {
    const scale = { K: 1e3, M: 1e6, B: 1e9, bn: 1e9 }[m[2] as 'K'] ?? 1;
    const n = parseFloat(m[1].replace(/,/g, '')) * scale;
    return { v: neg ? -n : n, fmt: 'currency' };
  }
  m = t.match(/^([\d,]+(?:\.\d+)?)%$/);
  if (m) {
    const n = parseFloat(m[1].replace(/,/g, '')) / 100;
    return { v: neg ? -n : n, fmt: 'percent' };
  }
  m = t.match(/^[\d,]+(?:\.\d+)?$/);
  if (m && /\d/.test(t)) {
    const n = parseFloat(t.replace(/,/g, ''));
    return { v: neg ? -n : n, fmt: 'number' };
  }
  return { v: text, fmt: 'text' };
}

/**
 * Cells of an HTML table as it is on screen: header rows first, colspans and
 * rowspans laid out on a grid, row labels indented by their depth, bold rows
 * (subtotals, headers) kept bold.
 */
export function tableToCells(table: HTMLTableElement): XlsxCell[][] {
  const grid: XlsxCell[][] = [];
  const taken: boolean[][] = [];
  const rows = [...table.querySelectorAll<HTMLTableRowElement>(':scope > thead > tr, :scope > tbody > tr, :scope > tr')];
  rows.forEach((tr, ri) => {
    if (tr.getAttribute('aria-hidden') === 'true') return;
    grid[ri] ??= [];
    taken[ri] ??= [];
    let ci = 0;
    const header = tr.parentElement?.tagName === 'THEAD';
    const rowBold = header || Number.parseInt(getComputedStyle(tr).fontWeight, 10) >= 600;
    for (const cell of [...tr.cells]) {
      while (taken[ri][ci]) ci++;
      const text = cellText(cell);
      const depth = Number(cell.dataset.depth ?? 0);
      const { v, fmt } = header || cell.tagName === 'TH' ? { v: text || null, fmt: 'text' as XlsxFormat } : parseCell(text, cell.dataset.v);
      const value = typeof v === 'string' && depth ? `${'    '.repeat(depth)}${v}` : v;
      const bold = rowBold || Number.parseInt(getComputedStyle(cell).fontWeight, 10) >= 600;
      const cs = cell.colSpan || 1;
      const rs = cell.rowSpan || 1;
      for (let r = 0; r < rs; r++)
        for (let c = 0; c < cs; c++) {
          grid[ri + r] ??= [];
          taken[ri + r] ??= [];
          taken[ri + r][ci + c] = true;
          grid[ri + r][ci + c] = r === 0 && c === 0 ? { v: value, fmt, bold } : { v: null };
        }
      ci += cs;
    }
  });
  const width = Math.max(0, ...grid.map((r) => r?.length ?? 0));
  return grid.filter(Boolean).map((r) => Array.from({ length: width }, (_, i) => r[i] ?? { v: null }));
}

/** Every visible table inside `root`, stacked with a blank row between them. */
export function visibleTables(root: HTMLElement): XlsxCell[][] {
  const out: XlsxCell[][] = [];
  root.querySelectorAll('table').forEach((t) => {
    if (!t.offsetParent && t.getClientRects().length === 0) return;
    const caption = t.dataset.title;
    if (out.length) out.push([]);
    if (caption) out.push([{ v: caption, bold: true }]);
    out.push(...tableToCells(t));
  });
  return out;
}

export function useTableRegistry() {
  return useContext(TableRegistry);
}
