import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

/**
 * A tooltip panel anchored to an element: placed below it (above when there's no room), kept inside the
 * viewport, portalled to the body so scroll boxes don't clip it. Closes on Escape or a click elsewhere.
 */
function useTip(anchor: RefObject<HTMLElement | null>) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const tip = useRef<HTMLDivElement>(null);

  const close = () => {
    setOpen(false);
    setPinned(false);
    setPos(null);
  };

  useLayoutEffect(() => {
    if (!open || !anchor.current) return;
    const place = () => {
      const r = anchor.current!.getBoundingClientRect();
      const w = tip.current?.offsetWidth ?? 280;
      const h = tip.current?.offsetHeight ?? 120;
      const above = r.bottom + 8 + h > window.innerHeight && r.top - 8 - h > 0;
      const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
      setPos({ top: above ? r.top - 8 - h : r.bottom + 8, left });
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, anchor]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!anchor.current?.contains(t) && !tip.current?.contains(t)) close();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open, anchor]);

  return { open, pinned, pos, tip, setOpen, setPinned, close };
}

/** The tooltip panel (portalled). */
export function TipPanel({
  id,
  tip,
  pos,
  title,
  children,
  width = 300,
  onMouseEnter,
  onMouseLeave,
}: {
  id: string;
  tip: RefObject<HTMLDivElement | null>;
  pos: { top: number; left: number } | null;
  title?: ReactNode;
  children: ReactNode;
  width?: number;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}) {
  return createPortal(
    <div
      ref={tip}
      id={id}
      role="tooltip"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: `min(${width}px, calc(100vw - 1rem))` }}
      className="fixed z-[200] rounded-md border border-line bg-white shadow-lg px-3 py-2 text-left text-[11.5px] leading-snug font-normal not-italic normal-case tracking-normal text-gray-700 whitespace-normal"
    >
      {title && <p className="font-bold text-ink text-[12px] border-l-[3px] border-brand pl-1.5 mb-1">{title}</p>}
      {children}
    </div>,
    document.body
  );
}

/**
 * Small "?" (or custom trigger text) that shows an explanation on hover, focus or tap; a click pins it open.
 * The icon is left out of Excel exports.
 */
export function InfoTip({
  label,
  title,
  children,
  trigger,
  width,
  className = '',
}: {
  /** Accessible name of the trigger, e.g. "About Basis". */
  label: string;
  title?: ReactNode;
  children: ReactNode;
  /** Visible trigger; defaults to a small circled "?". */
  trigger?: ReactNode;
  width?: number;
  className?: string;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  const t = useTip(btn);
  const id = useId();
  return (
    <>
      <button
        ref={btn}
        type="button"
        data-export-skip
        aria-label={label}
        aria-describedby={t.open ? id : undefined}
        onClick={(e) => {
          // Inside clickable rows and labels: show the explanation, don't trigger the row.
          e.stopPropagation();
          e.preventDefault();
          if (t.pinned) t.close();
          else {
            t.setPinned(true);
            t.setOpen(true);
          }
        }}
        onMouseEnter={() => t.setOpen(true)}
        onMouseLeave={() => !t.pinned && t.close()}
        onFocus={() => t.setOpen(true)}
        onBlur={() => !t.pinned && t.close()}
        className={
          trigger
            ? `cursor-help ${className}`
            : `inline-grid place-items-center shrink-0 w-3.5 h-3.5 rounded-full border border-current text-[9px] font-bold leading-none not-italic normal-case tracking-normal align-middle ${t.open ? 'opacity-100' : 'opacity-50'} hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-brand cursor-help ${className}`
        }
      >
        {trigger ?? '?'}
      </button>
      {t.open && (
        <TipPanel id={id} tip={t.tip} pos={t.pos} title={title} width={width} onMouseEnter={() => t.setOpen(true)} onMouseLeave={() => !t.pinned && t.close()}>
          {children}
        </TipPanel>
      )}
    </>
  );
}
