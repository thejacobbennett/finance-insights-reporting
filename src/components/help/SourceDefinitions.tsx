import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

/** Page-specific "Source & Logical Definitions" content, shown from the header's "?" button. */
export interface PageHelp {
  /** Page name shown under the panel title, e.g. "Income Statement · Matrix". */
  page: string;
  sections: HelpSectionDef[];
}

export interface HelpSectionDef {
  title: string;
  /** Lead paragraph(s) above the definitions. */
  intro?: ReactNode;
  /** Term → definition rows. */
  items?: [ReactNode, ReactNode][];
  /** Free-form content under the definitions (tables, notes). */
  body?: ReactNode;
}

/**
 * Circular "?" button in the report header. Opens a panel describing where the
 * page's figures come from and how each visual is calculated.
 */
export function SourceDefinitions({ help, attached = false }: { help: PageHelp; /** Sits inside a joined button group (no border of its own). */ attached?: boolean }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const wrap = useRef<HTMLDivElement>(null);

  // Escape or a click anywhere outside closes it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onDown = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  return (
    <div ref={wrap} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panelId}
        title="Source & Logical Definitions"
        aria-label="Source & Logical Definitions"
        className={`grid place-items-center text-[13px] font-bold leading-none transition-colors ${attached ? 'w-7 h-full rounded-r-md' : 'w-8 h-8 rounded-md border'} ${
          open ? 'bg-ink text-white border-ink' : 'bg-white text-gray-700 border-gray-300 hover:bg-soft hover:text-ink'
        }`}
      >
        ?
      </button>
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Source & Logical Definitions"
          className="absolute right-0 top-full mt-2 z-50 w-[min(560px,calc(100vw-2rem))] max-h-[calc(100vh-6rem)] overflow-y-auto rounded-lg border border-line bg-white shadow-xl text-xs text-gray-700"
        >
          <header className="sticky top-0 bg-white border-b border-line px-4 py-3 flex items-start gap-3">
            <span aria-hidden className="mt-0.5 grid place-items-center w-6 h-6 shrink-0 rounded-full border-2 border-ink text-[12px] font-bold text-ink">
              ?
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-ink">Source &amp; Logical Definitions</h2>
              <p className="text-[11px] text-muted">{help.page}</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close"
              className="ml-auto w-6 h-6 grid place-items-center rounded text-muted hover:bg-soft hover:text-ink"
            >
              ✕
            </button>
          </header>
          <div className="px-4 py-3 space-y-4">
            {help.sections.map((s) => (
              <section key={s.title}>
                <h3 className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-ink border-l-[3px] border-brand pl-2 mb-1.5">
                  {s.title}
                </h3>
                {s.intro && <div className="leading-relaxed space-y-1.5 mb-1.5">{s.intro}</div>}
                {s.items && (
                  <dl className="grid grid-cols-[minmax(110px,34%)_1fr] gap-x-3 gap-y-1.5 leading-relaxed">
                    {s.items.map(([term, def], i) => (
                      <div key={i} className="contents">
                        <dt className="font-semibold text-ink">{term}</dt>
                        <dd>{def}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {s.body && <div className="mt-1.5 leading-relaxed">{s.body}</div>}
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Inline code-style reference to a model table, column or measure. */
export function Ref({ children }: { children: ReactNode }) {
  return <code className="font-mono text-[10.5px] bg-soft border border-line rounded px-1 py-px text-ink break-words">{children}</code>;
}
