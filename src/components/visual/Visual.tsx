import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import { axisLabel, formatKind } from '@/lib/format';
import { downloadXlsx } from '@/lib/xlsx';

import { TableRegistry, visibleTables, type Registry, type TableData } from './registry';

/**
 * A visual's frame with focus mode: a button in the header's top-right opens
 * the visual full screen; there, "Table" shows the data behind any chart, and
 * "Export" (also offered outside focus mode whenever the visual shows a table)
 * downloads what is on screen as an Excel workbook.
 *
 * The same element grows to fill the window rather than being re-rendered in
 * a dialog, so expanded rows, selections and scroll position carry over.
 */
export function Visual({
  title,
  className = '',
  bodyClassName = '',
  header,
  children,
}: {
  /** Used for the export file and sheet name. */
  title: string;
  className?: string;
  bodyClassName?: string;
  /** Renders the header, given the action buttons to place at its top-right. */
  header: (actions: ReactNode) => ReactNode;
  children: ReactNode;
}) {
  const [focused, setFocused] = useState(false);
  const [asTable, setAsTable] = useState(false);
  const registry = useRef<Registry>(new Map()).current;
  const body = useRef<HTMLDivElement>(null);
  const [hasTable, setHasTable] = useState(false);

  // Whether the visual currently shows an HTML table (matrices, statements) — then Export is offered inline too.
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const check = () => setHasTable(!!el.querySelector('table'));
    check();
    const mo = new MutationObserver(check);
    mo.observe(el, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);

  useEffect(() => {
    if (!focused) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFocused(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [focused]);

  const tables = [...registry.values()];
  const showTable = focused && asTable && tables.length > 0;
  const canExport = hasTable || showTable;

  const exportNow = () => {
    if (!body.current) return;
    const rows = visibleTables(body.current);
    if (!rows.length) return;
    const stamp = new Date().toISOString().slice(0, 10);
    downloadXlsx(`${title.replace(/[\\/:*?"<>|]/g, ' ').trim()} ${stamp}`, title, rows);
  };

  const actions = (
    <span className="ml-auto flex items-center gap-1 shrink-0">
      {canExport && (
        <IconButton label="Export to Excel" onClick={exportNow}>
          <path d="M8 2v8m0 0 3-3m-3 3L5 7M3 12.5h10" />
        </IconButton>
      )}
      {focused && tables.length > 0 && (
        <IconButton label={asTable ? 'Show as chart' : 'Show as table'} pressed={asTable} onClick={() => setAsTable((t) => !t)}>
          <path d="M2.5 3.5h11v9h-11zM2.5 6.5h11M2.5 9.5h11M6.5 3.5v9" />
        </IconButton>
      )}
      {focused ? (
        <IconButton label="Close focus mode" onClick={() => setFocused(false)}>
          <path d="M4 4l8 8M12 4l-8 8" />
        </IconButton>
      ) : (
        <IconButton label="Focus mode" onClick={() => setFocused(true)}>
          <path d="M2.5 6V2.5H6M13.5 6V2.5H10M2.5 10v3.5H6M13.5 10v3.5H10" />
        </IconButton>
      )}
    </span>
  );

  return (
    <>
      {focused && <div aria-hidden className="fixed inset-0 z-40 bg-black/40" onClick={() => setFocused(false)} />}
      <section
        aria-label={title}
        className={`${className} ${focused ? `visual-focused ${showTable ? 'visual-with-table' : ''} fixed! inset-4 z-50 flex! flex-col shadow-2xl max-h-none! max-w-none! min-w-0! w-auto! h-auto!` : ''}`}
      >
        {header(actions)}
        <TableRegistry.Provider value={registry}>
          <div ref={body} className={`${bodyClassName} ${focused ? 'flex-1 min-h-0 overflow-auto' : ''}`}>
            {/* Table view: the visual stays on top (compressed a little), its data underneath. */}
            <div className="contents">{children}</div>
            {showTable && (
              <div className="mt-4 pt-3 border-t border-line">
                <DataTables tables={tables} />
              </div>
            )}
          </div>
        </TableRegistry.Provider>
      </section>
    </>
  );
}

function IconButton({ label, pressed, onClick, children }: { label: string; pressed?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      className={`grid place-items-center w-6 h-6 rounded-md border transition-colors ${
        pressed ? 'bg-ink text-white border-ink' : 'bg-white text-muted border-line hover:text-ink hover:border-gray-400'
      }`}
    >
      <svg viewBox="0 0 16 16" aria-hidden className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        {children}
      </svg>
    </button>
  );
}

const fmt = (kind: TableData['kind'], v: number) =>
  kind === 'percent' ? formatKind('percent', v) : kind === 'ratio' ? formatKind('ratio', v) : kind === 'number' ? axisLabel('ratio', v).replace(/x$/, '') : formatKind('currency', v);

/** The data behind the visual's charts, one table per chart. */
function DataTables({ tables }: { tables: TableData[] }) {
  return (
    <div className="space-y-4">
      {tables.map((t, i) => (
        <table key={i} data-title={t.title} className="w-full border-collapse text-[12.5px] tabular-nums text-ink">
          {t.title && <caption className="text-left text-[12px] font-bold pb-1">{t.title}</caption>}
          <thead className="bg-ink text-white">
            <tr>
              {t.columns.map((c, ci) => (
                <th key={c} className={`px-2.5 py-1.5 font-bold whitespace-nowrap ${ci ? 'text-right' : 'text-left'}`}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r, ri) => (
              <tr key={ri} className="border-t border-line">
                {r.map((v, ci) =>
                  ci === 0 ? (
                    <th key={ci} scope="row" className="text-left font-normal px-2.5 py-[5px] whitespace-nowrap">
                      {v ?? ''}
                    </th>
                  ) : (
                    <td key={ci} data-v={typeof v === 'number' ? v : undefined} className={`px-2.5 py-[5px] text-right whitespace-nowrap ${typeof v === 'number' && v < 0 ? 'text-neg' : ''}`}>
                      {typeof v === 'number' ? fmt(t.kind, v) : (v ?? '—')}
                    </td>
                  )
                )}
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}

/**
 * One visual inside a larger section (e.g. the bridge and each table under
 * Variance & Waterfall): its own title and focus / table / export buttons.
 */
export function SubVisual({ title, note, className = '', children }: { title: string; note?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <Visual
      title={title}
      className={`min-w-0 bg-white [&.visual-focused]:p-4 [&.visual-focused]:rounded-lg ${className}`}
      header={(actions) => (
        <div className="flex items-center gap-2 mb-1">
          <h3 className="text-xs font-semibold">{title}</h3>
          {note}
          {actions}
        </div>
      )}
    >
      {children}
    </Visual>
  );
}
