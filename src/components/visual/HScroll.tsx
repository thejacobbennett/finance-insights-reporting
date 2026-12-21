import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Sideways-scrolling box whose scrollbar stays in view: when the content is
 * wider than the box, a scrollbar sits frozen at the bottom of the screen
 * (like the frozen filter context at the top) for as long as any of the box
 * is on screen, and settles in place under the content at its end. It and
 * the box scroll together.
 */
export function HScroll({ children, className = '' }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      setWidth(el.scrollWidth);
      setOverflows(el.scrollWidth > el.clientWidth + 1);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const mo = new MutationObserver(measure);
    mo.observe(el, { childList: true, subtree: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, []);

  // Keep the two scroll positions in step; the guard stops them echoing each other.
  const syncing = useRef(false);
  const follow = (from: HTMLDivElement | null, to: HTMLDivElement | null) => {
    if (!from || !to || syncing.current) return;
    syncing.current = true;
    to.scrollLeft = from.scrollLeft;
    requestAnimationFrame(() => (syncing.current = false));
  };

  return (
    <>
      <div
        ref={box}
        onScroll={() => follow(box.current, bar.current)}
        className={`overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}
      >
        {children}
      </div>
      {overflows && (
        <div
          ref={bar}
          onScroll={() => follow(bar.current, box.current)}
          aria-hidden
          className="sticky bottom-0 z-30 overflow-x-scroll overflow-y-hidden bg-white/95 border-t border-line"
        >
          <div style={{ width, height: 1 }} />
        </div>
      )}
    </>
  );
}
