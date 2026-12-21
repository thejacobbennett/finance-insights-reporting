import { useEffect, type RefObject } from 'react';

/** The nearest ancestor that scrolls vertically (the page's <main>, or a focused visual's body). */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    // A box that scrolls sideways also reports overflow-y: auto, so require real vertical overflow.
    const oy = getComputedStyle(p).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight + 1) return p;
    // A focused visual floats over the page; if its body doesn't scroll, the page's scroll
    // position is irrelevant to it, so don't pin against the page behind it.
    if (p.classList.contains('visual-focused')) return null;
  }
  return null;
}

/**
 * Keeps every table's header row in view while its page (or focused visual)
 * scrolls, just below the frozen filter context (`--context-h`, see
 * useStickyContext). `position: sticky` can't do this for tables that also
 * scroll sideways inside their card, so the header cells are shifted down by
 * how far the table's top has scrolled past the top of the visible area,
 * stopping at the table's last row. Applied to all tables under `root`.
 */
export function usePinnedHeaders(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      el.querySelectorAll('table').forEach((table) => {
        // Tables with their own frozen panes (the planning grid) pin with position: sticky instead.
        if (table.dataset.pin === 'off') return;
        const head = table.tHead;
        if (!head) return;
        const page = scrollParent(table);
        if (!page) {
          table.style.removeProperty('--pinned-head');
          head.dataset.pinned = 'false';
          return;
        }
        // Read --context-h from the scroller's own inline style, not the computed value: a focused
        // visual's body sits inside the page scroller and would inherit the page's filter-bar height,
        // pinning the header that far down over the first rows.
        const top = page.getBoundingClientRect().top + (parseFloat(page.style.getPropertyValue('--context-h')) || 0);
        const t = table.getBoundingClientRect();
        const offset = Math.max(0, Math.min(top - t.top, t.height - head.getBoundingClientRect().height));
        table.style.setProperty('--pinned-head', `${offset}px`);
        head.dataset.pinned = offset > 0 ? 'true' : 'false';
      });
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    // Scroll events don't bubble; listen in the capture phase for any scroller under the root.
    el.addEventListener('scroll', schedule, { capture: true, passive: true });
    window.addEventListener('resize', schedule);
    const mo = new MutationObserver(schedule);
    mo.observe(el, { childList: true, subtree: true });
    return () => {
      el.removeEventListener('scroll', schedule, { capture: true });
      window.removeEventListener('resize', schedule);
      mo.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [root]);
}
