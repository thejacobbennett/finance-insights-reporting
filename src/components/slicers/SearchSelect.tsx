import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * A dropdown slicer with a search box, like Power BI's slicer search: open it, type to narrow the
 * list, ↑/↓ and Enter to choose, Escape to close.
 */
export function SearchSelect({
  value,
  options,
  onChange,
  label,
  className = '',
}: {
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
  /** Accessible name, e.g. "As Of Fiscal Period". */
  label: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; maxH: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const current = options.find((o) => o.value === value);
  const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = terms.length ? options.filter((o) => terms.every((t) => o.label.toLowerCase().includes(t))) : options;

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const place = () => {
      const r = btn.current!.getBoundingClientRect();
      const width = Math.max(r.width, 220);
      setPos({ top: r.bottom + 4, left: Math.min(r.left, window.innerWidth - width - 8), width, maxH: Math.max(180, window.innerHeight - r.bottom - 60) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btn.current?.contains(t) && !panel.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active]);

  const show = () => {
    setQ('');
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const choose = (o: { value: string } | undefined) => {
    setOpen(false);
    btn.current?.focus();
    if (o && o.value !== value) onChange(o.value);
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            show();
          }
        }}
        className={`flex items-center justify-between gap-2 text-left ${className}`}
      >
        <span className="min-w-0 truncate">{current?.label ?? value}</span>
        <svg viewBox="0 0 10 10" aria-hidden className={`w-2.5 h-2.5 shrink-0 text-gray-500 transition-transform ${open ? 'rotate-180' : ''}`}>
          <path d="M1.5 3.5 5 7l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: pos?.width }}
            className="fixed z-[200] flex flex-col rounded-md border border-line bg-white shadow-lg overflow-hidden"
          >
            <div className="p-1.5 border-b border-line">
              <input
                autoFocus
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setActive(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setOpen(false);
                    btn.current?.focus();
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActive((a) => Math.min(shown.length - 1, a + 1));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActive((a) => Math.max(0, a - 1));
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    choose(shown[active]);
                  }
                }}
                placeholder="Search"
                aria-label={`Search ${label}`}
                aria-controls={id}
                className="w-full rounded border border-gray-300 px-2 py-1 text-[12px] outline-none focus:border-gray-500"
              />
            </div>
            <ul ref={list} id={id} role="listbox" aria-label={label} style={{ maxHeight: pos?.maxH }} className="overflow-y-auto py-1 text-[12.5px]">
              {shown.map((o, i) => (
                <li
                  key={o.value}
                  data-i={i}
                  role="option"
                  aria-selected={o.value === value}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(o)}
                  className={`cursor-pointer px-2.5 py-1 border-l-[3px] ${i === active ? 'bg-soft' : ''} ${o.value === value ? 'border-brand font-bold text-ink' : 'border-transparent text-gray-800'}`}
                >
                  {o.label}
                </li>
              ))}
              {!shown.length && <li className="px-2.5 py-1.5 text-gray-500">No matches for “{q}”</li>}
            </ul>
          </div>,
          document.body
        )}
    </>
  );
}
