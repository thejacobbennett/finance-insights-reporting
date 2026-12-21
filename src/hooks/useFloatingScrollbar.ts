import { useEffect, type RefObject } from 'react';

/** Side-scrolling boxes the bar can stand in for (tables, matrices, the planning grid). */
const CANDIDATES = '.overflow-x-auto, .overflow-auto, .overflow-x-scroll';
const BAR_H = 14;

/**
 * A horizontal scrollbar pinned to the bottom of the screen for the wide table or matrix in view, so
 * content to its right is reachable without scrolling down to the table's own scrollbar. It shows only
 * while a table that scrolls sideways is on screen with its own scrollbar below the visible area. It
 * matches the table's visible width and scrolls with it, one to one (same content width).
 */
export function useFloatingScrollbar(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const host = root.current;
    if (!host) return;
    const bar = document.createElement('div');
    bar.className = 'float-hscroll';
    bar.setAttribute('aria-hidden', 'true');
    const spacer = document.createElement('div');
    spacer.style.height = '1px';
    bar.appendChild(spacer);
    document.body.appendChild(bar);

    let target: HTMLElement | null = null;
    let frame = 0;
    /** Which side moved last, so the echo of a synced scroll isn't fed back. */
    let leader: 'bar' | 'table' | null = null;

    /** The bottom of what's visible for an element: its nearest vertically scrolling ancestor's, or the window's. */
    const viewBottom = (el: HTMLElement) => {
      let bottom = window.innerHeight;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const oy = getComputedStyle(p).overflowY;
        if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight + 1) bottom = Math.min(bottom, p.getBoundingClientRect().bottom);
      }
      return bottom;
    };

    const pick = () => {
      let best: { el: HTMLElement; bottom: number; area: number } | null = null;
      for (const el of host.querySelectorAll<HTMLElement>(CANDIDATES)) {
        if (el.scrollWidth <= el.clientWidth + 4 || !el.offsetParent) continue;
        const ox = getComputedStyle(el).overflowX;
        if (ox !== 'auto' && ox !== 'scroll') continue;
        const r = el.getBoundingClientRect();
        const bottom = viewBottom(el);
        // Its own scrollbar is in view, or too little of the table is: nothing to stand in for.
        if (r.bottom <= bottom + 1 || r.top > bottom - 60 || r.bottom < 0) continue;
        const area = (Math.min(r.bottom, bottom) - Math.max(r.top, 0)) * r.width;
        if (!best || area > best.area) best = { el, bottom, area };
      }
      return best;
    };

    const update = () => {
      frame = 0;
      const p = pick();
      if (!p) {
        bar.style.display = 'none';
        target = null;
        return;
      }
      target = p.el;
      const r = p.el.getBoundingClientRect();
      bar.style.display = 'block';
      bar.style.left = `${r.left + p.el.clientLeft}px`;
      bar.style.width = `${p.el.clientWidth}px`;
      bar.style.top = `${p.bottom - BAR_H}px`;
      spacer.style.width = `${p.el.scrollWidth}px`;
      if (Math.abs(bar.scrollLeft - p.el.scrollLeft) > 1) {
        leader = 'table';
        bar.scrollLeft = p.el.scrollLeft;
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    const onBar = () => {
      if (leader === 'table') {
        leader = null;
        return;
      }
      if (!target || Math.abs(target.scrollLeft - bar.scrollLeft) < 0.5) return;
      leader = 'bar';
      target.scrollLeft = bar.scrollLeft;
    };
    /** Any scroll on the page: the table's own (sideways) is mirrored; anything else re-places the bar. */
    const onScroll = (e: Event) => {
      if (e.target === bar) return;
      if (target && e.target === target) {
        if (leader === 'bar') {
          leader = null;
          return;
        }
        if (Math.abs(bar.scrollLeft - target.scrollLeft) >= 0.5) {
          leader = 'table';
          bar.scrollLeft = target.scrollLeft;
        }
      }
      schedule();
    };
    bar.addEventListener('scroll', onBar);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', schedule);
    const ro = new ResizeObserver(schedule);
    ro.observe(host);
    // Tables appear, expand and re-render as data loads and rows open.
    const mo = new MutationObserver(schedule);
    mo.observe(host, { childList: true, subtree: true });
    schedule();

    return () => {
      cancelAnimationFrame(frame);
      mo.disconnect();
      ro.disconnect();
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', schedule);
      bar.remove();
    };
  }, [root]);
}
