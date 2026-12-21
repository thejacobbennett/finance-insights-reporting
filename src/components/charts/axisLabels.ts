/**
 * Category-axis names for bar charts: whether they fit flat (wrapped) under their bars, and what slanted
 * names need. Widths are estimated from the font size (no DOM measuring), on the generous side.
 */

/** Average glyph width as a share of the font size (Segoe UI / Inter, mixed case). */
const CHAR = 0.56;
/** Slanted names longer than this wrap onto more lines (at spaces; never shortened). */
export const SLANT_LINE = 28;
/** Line height of wrapped slanted names, in em. */
export const SLANT_LINE_EM = 1.1;

const widthOf = (s: string, fontPx: number) => s.length * fontPx * CHAR;

/** Whether every name wraps into at most `lines` lines inside its band, with no word wider than the band. */
export function labelsFit(labels: string[], bandPx: number, fontPx: number, lines: number): boolean {
  const room = bandPx * 0.94;
  const space = fontPx * CHAR;
  return labels.every((label) => {
    let n = 1;
    let line = 0;
    for (const word of label.split(/\s+/).filter(Boolean)) {
      const w = widthOf(word, fontPx);
      if (w > room) return false;
      if (line && line + space + w > room) {
        n++;
        line = w;
      } else line += (line ? space : 0) + w;
    }
    return n <= lines;
  });
}

/** A slanted name as lines of at most SLANT_LINE characters, wrapped at spaces (a longer word keeps a line of its own). */
export function slantLines(label: string): string[] {
  const lines: string[] = [];
  for (const word of label.split(/\s+/).filter(Boolean)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && last.length + 1 + word.length <= SLANT_LINE) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines.length ? lines : [label];
}

/** How far a name slanted at 45° reaches, down and sideways: its longest line × sin 45°, plus the extra lines' height. */
export const slantReach = (label: string, fontPx: number) => {
  const lines = slantLines(label);
  return Math.ceil((Math.max(...lines.map((l) => widthOf(l, fontPx))) + (lines.length - 1) * fontPx * SLANT_LINE_EM) * 0.71);
};

/** How far a slanted name reaches left of where it ends: its longest line × cos(angle), plus the extra lines' spread. */
const slantSideReach = (label: string, fontPx: number, angle: number) => {
  const lines = slantLines(label);
  const a = (Math.abs(angle) * Math.PI) / 180;
  return Math.ceil(Math.max(...lines.map((l) => widthOf(l, fontPx))) * Math.cos(a) + (lines.length - 1) * fontPx * SLANT_LINE_EM * Math.sin(a));
};

/**
 * The left margin that keeps every slanted name on the chart. Each name ends under the centre of its band (plus
 * `dx`) and reaches back from there, so with narrow bands the second or third name can overrun the edge, not
 * only the first. The bands narrow as the margin grows, so it settles over a few passes.
 */
export function slantPadLeft(labels: string[], fontPx: number, { width, right, min, angle = 45, dx = 0, gap = 6 }: { width: number; right: number; min: number; angle?: number; dx?: number; gap?: number }): number {
  const reach = labels.map((l) => slantSideReach(l, fontPx, angle));
  let l = min;
  for (let pass = 0; pass < 4; pass++) {
    const band = (width - l - right) / labels.length;
    l = Math.max(min, ...reach.map((r, i) => r - (i * band + band / 2 + dx) + gap));
  }
  return Math.ceil(l);
}
