import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface Option<T extends string> {
  value: T;
  label: string;
  /** Shown beside the label in the list (e.g. "model (SAP)"). */
  sub?: string;
  /** What choosing it means; shown under the option in the list and as its tooltip. */
  help?: ReactNode;
}

/**
 * A select whose options explain themselves: the open list shows each option's description under it.
 * Keyboard: ↑/↓ move, Enter/Space choose, Escape closes.
 */
export function OptionSelect<T extends string>({
  value,
  options,
  onChange,
  label,
  className = '',
  width = 380,
}: {
  value: T | undefined;
  options: Option<T>[];
  onChange: (v: T) => void;
  /** Accessible name. */
  label: string;
  className?: string;
  /** Width of the open list. */
  width?: number;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ top: number; left: number; maxH: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const current = options.find((o) => o.value === value);

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const place = () => {
      const r = btn.current!.getBoundingClientRect();
      const w = Math.min(width, window.innerWidth - 16);
      const left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
      const below = window.innerHeight - r.bottom - 12;
      setPos({ top: r.bottom + 4, left, maxH: Math.max(160, below) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, width]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btn.current?.contains(t) && !list.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active]);

  const choose = (i: number) => {
    const o = options[i];
    setOpen(false);
    btn.current?.focus();
    if (o && o.value !== value) onChange(o.value);
  };
  const show = () => {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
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
        title={current?.help && typeof current.help === 'string' ? current.help : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(e) => {
          if (!open) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              show();
            }
            return;
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            setOpen(false);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(options.length - 1, a + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            choose(active);
          } else if (e.key === 'Tab') setOpen(false);
        }}
        className={`inline-flex items-center gap-1.5 border border-gray-300 rounded px-2 py-1 text-[12px] text-left focus:outline-none focus:ring-2 focus:ring-brand/60 ${className}`}
      >
        <span className="min-w-0 truncate">
          {current ? current.label : '—'}
          {current?.sub && <span className="font-normal text-gray-500"> — {current.sub}</span>}
        </span>
        <svg viewBox="0 0 10 10" aria-hidden className={`w-2.5 h-2.5 shrink-0 text-gray-500 transition-transform ${open ? 'rotate-180' : ''}`}>
          <path d="M1.5 3.5 5 7l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      </button>
      {open &&
        createPortal(
          <ul
            ref={list}
            id={id}
            role="listbox"
            aria-label={label}
            style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: `min(${width}px, calc(100vw - 1rem))`, maxHeight: pos?.maxH }}
            className="fixed z-[200] overflow-y-auto rounded-md border border-line bg-white py-1 shadow-lg text-[12px]"
          >
            {options.map((o, i) => (
              <li
                key={o.value}
                data-i={i}
                role="option"
                aria-selected={o.value === value}
                title={typeof o.help === 'string' ? o.help : undefined}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(i)}
                className={`cursor-pointer px-3 py-1.5 border-l-[3px] ${i === active ? 'bg-soft' : ''} ${o.value === value ? 'border-brand' : 'border-transparent'}`}
              >
                <div className={`text-ink ${o.value === value ? 'font-bold' : 'font-semibold'}`}>
                  {o.label}
                  {o.sub && <span className="font-normal text-gray-500"> — {o.sub}</span>}
                </div>
                {o.help && <div className="mt-0.5 text-[11px] leading-snug text-gray-600">{o.help}</div>}
              </li>
            ))}
          </ul>,
          document.body
        )}
    </>
  );
}
