import { useEffect, useState } from 'react';

/**
 * The drawn width of an element, kept current (so a chart is laid out at its on-screen size and its text stays
 * readable). `ref` is a callback ref, so it also works for an element that appears after the first render.
 */
export function useElementWidth<T extends HTMLElement = HTMLDivElement>() {
  const [el, setEl] = useState<T | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return { ref: setEl, width };
}
