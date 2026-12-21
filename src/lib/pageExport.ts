import { toCanvas } from 'html-to-image';

import { profile } from '@/profile';

import { buildPdf, type PdfPage } from './pdf';

export type ExportFormat = 'pdf' | 'png' | 'jpg';

/** Letter, landscape, in points. */
const PAGE_W = 792;
const PAGE_H = 612;
const MARGIN = 24;
const HEAD = 34;
/** Extra header height for the line of selections. */
const PICKS = 16;
/** Largest canvas edge browsers reliably draw. */
const MAX_PX = 16000;

/**
 * Saves a page — its whole content area (`main`), including what is scrolled out of view — as a PDF
 * (Letter-landscape pages) or as one PNG / JPG image. Each page or image is headed by the Summit Ridge logo, the
 * data's refresh time and the export time; the page's button slicers are left out and their choices listed
 * under the header. Wide tables that scroll sideways inside their card come out as they are shown.
 */
export async function exportPage(
  main: HTMLElement,
  format: ExportFormat,
  { refreshed, filename, section, page }: { refreshed?: string; filename: string; section?: string; page?: string }
): Promise<void> {
  const { canvas, picks } = await capture(main);
  const mark = await loadImage(profile.logo).catch(() => null);
  const stamp = new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  // The header is sized as on a PDF page, relative to the picture's width.
  const scale = (PAGE_W - 2 * MARGIN) / canvas.width;
  const headPx = Math.round(HEAD / scale);
  const picksPx = picks.length ? Math.round(PICKS / scale) : 0;
  const head = { mark, refreshed, stamp, picks, headPx, picksPx, section, page };

  if (format !== 'pdf') {
    // One image: header, then the whole page.
    const out = document.createElement('canvas');
    out.width = canvas.width;
    out.height = headPx + picksPx + canvas.height;
    const ctx = out.getContext('2d')!;
    drawHeader(ctx, out.width, head, '');
    ctx.drawImage(canvas, 0, headPx + picksPx);
    const blob = await toBlob(out, format === 'png' ? 'image/png' : 'image/jpeg');
    return download(blob, `${filename}.${format}`);
  }

  // PDF: the picture sliced into page-height strips, each under the header.
  const contentW = PAGE_W - 2 * MARGIN;
  const contentH = PAGE_H - 2 * MARGIN - HEAD - (picks.length ? PICKS : 0);
  const strip = Math.floor(contentH / scale);
  const count = Math.max(1, Math.ceil(canvas.height / strip));
  const pages: PdfPage[] = [];
  for (let i = 0; i < count; i++) {
    const h = Math.min(strip, canvas.height - i * strip);
    const part = document.createElement('canvas');
    part.width = canvas.width;
    part.height = headPx + picksPx + h;
    const ctx = part.getContext('2d')!;
    drawHeader(ctx, part.width, head, `  ·  Page ${i + 1} of ${count}`);
    ctx.drawImage(canvas, 0, i * strip, canvas.width, h, 0, headPx + picksPx, canvas.width, h);
    const jpeg = new Uint8Array(await (await toBlob(part, 'image/jpeg')).arrayBuffer());
    const drawH = part.height * scale;
    pages.push({ jpeg, width: part.width, height: part.height, x: MARGIN, y: PAGE_H - MARGIN - drawH, w: contentW, h: drawH, text: [] });
  }
  download(buildPdf(pages, PAGE_W, PAGE_H), `${filename}.pdf`);
}

/** The page's whole content as one picture, and the choices of its button slicers (which are left out). */
async function capture(main: HTMLElement): Promise<{ canvas: HTMLCanvasElement; picks: string[] }> {
  // From the top, so headers pinned to the scroll position sit in place.
  const scrollTop = main.scrollTop;
  main.scrollTop = 0;
  const picks = [...main.querySelectorAll<HTMLElement>('[role="group"][aria-label]')]
    .filter((g) => g.offsetParent !== null)
    .map((g) => {
      const on = g.querySelector('[aria-pressed="true"]');
      return on ? `${g.getAttribute('aria-label')}: ${(on.textContent ?? '').replace(/\s+/g, ' ').trim()}` : null;
    })
    .filter((x): x is string => !!x);
  main.classList.add('pdf-capture');
  // Exports are always light (printable), whatever the screen's mode.
  const root = document.documentElement;
  const mode = root.dataset.mode;
  root.dataset.mode = 'light';
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  // Chart text styled by CSS classes (size, weight, colour) loses them in the picture; pin them on the
  // elements themselves for the capture, then put things back.
  const restore = pinSvgText(main);
  const width = main.scrollWidth;
  const height = main.scrollHeight;
  const ratio = Math.max(0.5, Math.min(2, MAX_PX / height, MAX_PX / width));
  try {
    const canvas = await toCanvas(main, {
      width,
      height,
      pixelRatio: ratio,
      backgroundColor: getComputedStyle(root).getPropertyValue('--color-paper').trim() || '#F4F3EE',
      skipFonts: true,
      style: { height: `${height}px`, maxHeight: 'none', overflow: 'visible' },
      // Help icons, scroll bars and other screen-only bits stay out.
      filter: (n) => !(n instanceof HTMLElement && (n.dataset.exportSkip !== undefined || (n.getAttribute('aria-hidden') === 'true' && n.classList.contains('sticky')))),
    });
    return { canvas, picks };
  } finally {
    restore();
    if (mode) root.dataset.mode = mode;
    main.classList.remove('pdf-capture');
    main.scrollTop = scrollTop;
  }
}

/** Logo and the section (and page) on the left; refresh and export times on the right; a rule; then the slicer choices. */
function drawHeader(
  ctx: CanvasRenderingContext2D,
  width: number,
  {
    mark,
    refreshed,
    stamp,
    picks,
    headPx,
    picksPx,
    section,
    page,
  }: { mark: HTMLImageElement | null; refreshed?: string; stamp: string; picks: string[]; headPx: number; picksPx: number; section?: string; page?: string },
  pageText: string
) {
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, headPx + picksPx);
  const inset = Math.round(headPx * 0.1);
  let left = inset;
  if (mark) {
    const lh = headPx * 0.62;
    const lw = (mark.width / mark.height) * lh;
    ctx.drawImage(mark, inset, (headPx - lh) / 2 - headPx * 0.04, lw, lh);
    left = inset + lw;
  }
  const fs = Math.max(10, Math.round(headPx * 0.25));
  const mid = headPx * 0.47;
  if (section || page) {
    // "│ Income Statement  Trend Analysis": a divider, the section in bold, then the page in grey.
    left += headPx * 0.3;
    ctx.fillStyle = '#C9C7BF';
    ctx.fillRect(left, mid - headPx * 0.24, Math.max(1, headPx * 0.03), headPx * 0.48);
    left += headPx * 0.3;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    if (section) {
      ctx.fillStyle = '#1C1C1C';
      ctx.font = `700 ${Math.round(fs * 1.3)}px "Segoe UI", Arial, sans-serif`;
      ctx.fillText(section, left, mid);
      left += ctx.measureText(section).width + headPx * 0.25;
    }
    if (page && page !== section) {
      ctx.fillStyle = '#53565A';
      ctx.font = `${Math.round(fs * 1.05)}px "Segoe UI", Arial, sans-serif`;
      ctx.fillText(page, left, mid);
    }
  }
  ctx.fillStyle = '#53565A';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.font = `${fs}px "Segoe UI", Arial, sans-serif`;
  if (refreshed) ctx.fillText(`Data refreshed ${refreshed}`, width - inset, headPx * 0.3);
  ctx.fillText(`Exported ${stamp}${pageText}`, width - inset, refreshed ? headPx * 0.66 : headPx * 0.45);
  ctx.fillStyle = '#E4E2DA';
  ctx.fillRect(0, headPx - Math.max(1, headPx * 0.03) - headPx * 0.06, width, Math.max(1, headPx * 0.03));
  if (picks.length) {
    // "Measure: Gross Profit  ·  View By: Profit Center  ·  Time Displayed: YTD".
    ctx.textAlign = 'left';
    ctx.fillStyle = '#1C1C1C';
    ctx.font = `600 ${Math.max(9, Math.round(fs * 0.9))}px "Segoe UI", Arial, sans-serif`;
    ctx.fillText(picks.join('   ·   '), inset, headPx + picksPx * 0.42, width - 2 * inset);
  }
}

/** Copies each SVG text element's computed font and fill onto its own style; returns the undo. */
function pinSvgText(root: HTMLElement): () => void {
  const undo: (() => void)[] = [];
  for (const el of root.querySelectorAll<SVGElement>('svg text, svg tspan')) {
    const cs = getComputedStyle(el);
    const before = el.getAttribute('style');
    el.style.fontSize = cs.fontSize;
    el.style.fontWeight = cs.fontWeight;
    el.style.fontFamily = cs.fontFamily;
    el.style.fontStyle = cs.fontStyle;
    el.style.fill = cs.fill;
    undo.push(() => (before === null ? el.removeAttribute('style') : el.setAttribute('style', before)));
  }
  return () => undo.forEach((f) => f());
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('logo'));
    img.src = src;
  });
}

function toBlob(c: HTMLCanvasElement, type: 'image/png' | 'image/jpeg'): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not draw the page'))), type, 0.92));
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
