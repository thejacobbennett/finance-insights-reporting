import { useEffect, useRef, useState } from 'react';

import { exportPage, type ExportFormat } from '@/lib/pageExport';

const FORMATS: { value: ExportFormat; label: string; hint: string }[] = [
  { value: 'pdf', label: 'PDF', hint: 'Letter, landscape pages' },
  { value: 'png', label: 'PNG image', hint: 'One image of the whole page, sharp text' },
  { value: 'jpg', label: 'JPG image', hint: 'One image of the whole page, smaller file' },
];

/**
 * Header "Export" menu: saves the page's whole content (the parts scrolled out of view included) as a PDF or
 * a PNG / JPG image, headed by the logo, the section and page, and the refresh and export times.
 */
export function ExportMenu({ main, refreshed, title, section }: { main: () => HTMLElement | null; refreshed?: string; title: string; section?: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<ExportFormat>();
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const save = async (format: ExportFormat) => {
    const el = main();
    setOpen(false);
    if (!el || busy) return;
    setBusy(format);
    try {
      await exportPage(el, format, { refreshed, filename: `${title} ${new Date().toISOString().slice(0, 10)}`, section, page: title });
    } catch (e) {
      alert(`The export couldn't be made: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <div ref={wrap} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-label="Export"
        aria-expanded={open}
        disabled={!!busy}
        onClick={() => setOpen((o) => !o)}
        title="Save this whole page — including the parts scrolled out of view — as a PDF or an image"
        className="h-7 px-2.5 text-[11.5px] font-semibold rounded-md border border-gray-300 bg-white text-gray-700 hover:bg-soft hover:text-ink inline-flex items-center gap-1.5 disabled:opacity-60 disabled:cursor-wait"
      >
        <svg viewBox="0 0 16 16" aria-hidden className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 2v8M5 7l3 3 3-3M2.5 11.5v2h11v-2" />
        </svg>
        {/* The label hides on narrower screens so the header stays on one line. */}
        <span className={busy ? '' : 'hidden min-[1400px]:inline'}>{busy ? `Saving ${busy.toUpperCase()}…` : 'Export'}</span>
        {!busy && (
          <svg viewBox="0 0 10 10" aria-hidden className={`w-2.5 h-2.5 transition-transform ${open ? 'rotate-180' : ''}`}>
            <path d="M1.5 3.5 5 7l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        )}
      </button>
      {open && (
        <div role="menu" aria-label="Export as" className="absolute right-0 top-full mt-1 z-[150] w-56 rounded-md border border-line bg-white py-1 shadow-lg">
          {FORMATS.map((f) => (
            <button key={f.value} type="button" role="menuitem" onClick={() => void save(f.value)} className="w-full text-left px-3 py-1.5 hover:bg-soft">
              <span className="block text-[12px] font-semibold text-ink">{f.label}</span>
              <span className="block text-[10.5px] text-muted">{f.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
