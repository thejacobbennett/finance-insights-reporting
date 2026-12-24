import { useEffect, type RefObject } from 'react';

/** How close (px) to a header cell's right edge the pointer must be to grab it. */
const EDGE = 5;
const MIN = 28;
const HOT = 'col-resize-hot';

/**
 * Drag the right edge of any table header cell inside `root` to resize that column; double-click the
 * edge to put the table back to its own widths. Tables keep their natural widths until a column is
 * dragged: the first drag fixes every column at its current width (a `<colgroup>` and
 * `table-layout: fixed`), so a column can then be made narrower than its contents (they clip) or wider.
 * A table whose header changes (another view, drilled columns) goes back to natural widths.
 */
export function useColumnResize(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const host = root.current;
    if (!host) return;

    /** The header cell whose right edge is under the pointer, if any. */
    const edgeCell = (e: PointerEvent | MouseEvent): HTMLTableCellElement | null => {
      const th = (e.target as Element | null)?.closest?.('thead th') as HTMLTableCellElement | null;
      if (!th || !host.contains(th) || th.closest('[data-resize="off"]')) return null;
      const r = th.getBoundingClientRect();
      return r.right - e.clientX <= EDGE && r.right - e.clientX >= -1 ? th : null;
    };

    let hot: HTMLElement | null = null;
    const setHot = (th: HTMLElement | null) => {
      if (hot === th) return;
      hot?.classList.remove(HOT);
      th?.classList.add(HOT);
      hot = th;
    };

    let drag: { col: HTMLTableColElement; table: HTMLTableElement; x: number; w: number } | null = null;

    const onDrag = (e: PointerEvent) => {
      if (!drag) return;
      {
        const w = Math.max(MIN, Math.round(drag.w + e.clientX - drag.x));
        const before = parseFloat(drag.col.style.width) || 0;
        drag.col.style.width = `${w}px`;
        drag.table.style.width = `${(parseFloat(drag.table.style.width) || 0) + w - before}px`;
      }
    };
    const onMove = (e: PointerEvent) => {
      if (drag || e.buttons) return;
      setHot(edgeCell(e));
    };

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || e.pointerType === "touch") return;
      const th = edgeCell(e);
      if (!th) return;
      const table = th.closest('table') as HTMLTableElement;
      const cols = fixWidths(table);
      if (!cols) return;
      // The column whose right edge this is (the last one a spanning header covers).
      const right = th.getBoundingClientRect().right;
      let best = -1;
      let bestD = Infinity;
      cols.edges.forEach((x, i) => {
        const d = Math.abs(x - right);
        if (d < bestD) [best, bestD] = [i, d];
      });
      if (best < 0 || bestD > 4) return;
      // Don't let the header's own click (sorting, drilling, focus) run.
      e.preventDefault();
      e.stopPropagation();
      const col = cols.cols[best];
      drag = { col, table, x: e.clientX, w: parseFloat(col.style.width) || 0 };
      document.body.classList.add('col-resizing');
      // Follow the pointer anywhere on the page while dragging (no pointer capture, so a double-click still lands on the header).
      window.addEventListener('pointermove', onDrag);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    };

    const onUp = () => {
      if (!drag) return;
      drag = null;
      document.body.classList.remove('col-resizing');
      window.removeEventListener('pointermove', onDrag);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    const onClick = (e: MouseEvent) => {
      // A click that ends a resize on a header must not toggle anything.
      if (edgeCell(e)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const onDbl = (e: MouseEvent) => {
      const th = edgeCell(e);
      if (!th) return;
      e.preventDefault();
      e.stopPropagation();
      resetWidths(th.closest('table') as HTMLTableElement);
    };

    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerdown', onDown, true);
    host.addEventListener('click', onClick, true);
    host.addEventListener('dblclick', onDbl, true);
    host.addEventListener('pointerleave', () => !drag && setHot(null));
    return () => {
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerdown', onDown, true);
      host.removeEventListener('click', onClick, true);
      onUp();
      host.removeEventListener('dblclick', onDbl, true);
      setHot(null);
    };
  }, [root]);
}

const fixed = new WeakMap<HTMLTableElement, { cols: HTMLTableColElement[]; observer: MutationObserver; style: { width: string; minWidth: string; layout: string } }>();

/**
 * Fixes every column of `table` at its current width (once per table): a `<colgroup>` with one `<col>`
 * per column and `table-layout: fixed`. Returns the columns and their right edges (screen x).
 */
function fixWidths(table: HTMLTableElement): { cols: HTMLTableColElement[]; edges: number[] } | null {
  const done = fixed.get(table);
  if (done) return { cols: done.cols, edges: edgesOf(done.cols, table) };
  // Column geometry from a body row whose cells span one column each (else the header's last row).
  const rows = [...table.querySelectorAll<HTMLTableRowElement>(':scope > tbody > tr, :scope > thead > tr')];
  const row = rows.find((r) => r.cells.length && [...r.cells].every((c) => c.colSpan === 1) && r.parentElement?.tagName === 'TBODY') ?? rows.filter((r) => r.parentElement?.tagName === 'THEAD').pop();
  if (!row) return null;
  // The row may skip leading columns covered by a header rowSpan; count from the table's widest row instead.
  const count = Math.max(...rows.map((r) => [...r.cells].reduce((t, c) => t + c.colSpan, 0)));
  if (row.cells.length !== count) return null;
  const widths = [...row.cells].map((c) => c.getBoundingClientRect().width);
  const group = document.createElement('colgroup');
  group.dataset.resize = 'cols';
  const cols = widths.map((w) => {
    const col = document.createElement('col');
    col.style.width = `${w}px`;
    group.appendChild(col);
    return col;
  });
  const style = { width: table.style.width, minWidth: table.style.minWidth, layout: table.style.tableLayout };
  table.insertBefore(group, table.firstChild);
  table.style.width = `${widths.reduce((a, b) => a + b, 0)}px`;
  table.style.minWidth = '0';
  table.style.tableLayout = 'fixed';
  table.classList.add('cols-fixed');
  // Another view or drilled columns: the fixed widths no longer fit; go back to natural widths.
  const observer = new MutationObserver(() => {
    const now = Math.max(0, ...[...table.querySelectorAll<HTMLTableRowElement>(':scope > thead > tr, :scope > tbody > tr')].map((r) => [...r.cells].reduce((t, c) => t + c.colSpan, 0)));
    if (now !== count) resetWidths(table);
  });
  observer.observe(table, { childList: true, subtree: true });
  fixed.set(table, { cols, observer, style });
  return { cols, edges: edgesOf(cols, table) };
}

function edgesOf(cols: HTMLTableColElement[], table: HTMLTableElement): number[] {
  let x = table.getBoundingClientRect().left;
  return cols.map((c) => (x += parseFloat(c.style.width) || 0));
}

function resetWidths(table: HTMLTableElement) {
  const f = fixed.get(table);
  if (!f) return;
  f.observer.disconnect();
  table.querySelector(':scope > colgroup[data-resize="cols"]')?.remove();
  table.style.width = f.style.width;
  table.style.minWidth = f.style.minWidth;
  table.style.tableLayout = f.style.layout;
  table.classList.remove('cols-fixed');
  fixed.delete(table);
}
