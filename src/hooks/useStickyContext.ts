import { useEffect, type RefObject } from 'react';

/**
 * The page's filter context (scope chips, legend toggles, time buttons) is
 * frozen at the top of the page's scroll area. This publishes its height as
 * `--context-h` on that scroll area, so table headers pinned while scrolling
 * sit just below it rather than underneath it.
 */
export function useStickyContext(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let page: HTMLElement | null = el.parentElement;
    while (page && !/(auto|scroll)/.test(getComputedStyle(page).overflowY)) page = page.parentElement;
    if (!page) return;
    const scroller = page;
    const set = () => scroller.style.setProperty('--context-h', getComputedStyle(el).position === 'sticky' ? `${Math.ceil(el.getBoundingClientRect().height)}px` : '0px');
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    window.addEventListener('resize', set);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', set);
      scroller.style.removeProperty('--context-h');
    };
  }, [ref]);
}

/** Classes for the frozen filter-context bar. */
export const STICKY_CONTEXT = 'report-context sticky top-0 z-40 shadow-[0_6px_10px_-8px_rgba(0,0,0,0.25)]';
