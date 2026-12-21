/**
 * Display formatting that matches the report. Many "Display" measures already
 * return text (Balance Sheet ratios, variance %), which is shown verbatim;
 * numbers use the report's `$#,0;($#,0)` currency format.
 */

const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export function currency(v: number): string {
  const s = `$${whole.format(Math.abs(v))}`;
  return v < 0 ? `(${s})` : s;
}

export function percent(v: number, digits = 2): string {
  return `${(v * 100).toFixed(digits)}%`;
}

/** Compact card value: $396.13M, $613.37K, $1.15bn. */
export function compactCurrency(v: number): string {
  const a = Math.abs(v);
  const [div, suffix] =
    a >= 1e9 ? [1e9, 'bn'] : a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'K'] : [1, ''];
  const s = `$${(a / div).toFixed(2)}${suffix}`;
  return v < 0 ? `-${s}` : s;
}

/**
 * Formats a matrix cell. `percentRow` is set for rows such as "Margin %",
 * whose numeric values are ratios rather than amounts.
 */
export function cell(v: unknown, percentRow: boolean): string {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') return percentRow ? percent(v) : currency(v);
  // The model's dollar text writes some negatives as "-$1,234"; show them like every other amount: ($1,234).
  const s = String(v);
  const neg = s.match(/^\s*-\s*(\$[\d,]+(?:\.\d+)?)\s*$/);
  return neg ? `(${neg[1]})` : s;
}

/** Chart value formatter for a row's kind: $32.70M, 27.6%, 3.08x, 61 days. */
export function formatKind(kind: 'currency' | 'percent' | 'ratio' | 'days', v: number): string {
  if (kind === 'percent') return `${(v * 100).toFixed(1)}%`;
  if (kind === 'ratio') return `${v.toFixed(2)}x`;
  if (kind === 'days') return `${Math.round(v)} days`;
  return compactCurrency(v);
}

/**
 * Numeric value of a cell, including the model's pre-formatted text:
 * "$1,234", "($1,234)", "-$22.0M", "3.08x", "61", "27.6%". Null when blank
 * or not a number (e.g. "▲ +0.04x" variance labels are still parsed).
 */
export function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string' || !v.trim()) return null;
  const neg = /^\s*\(.*\)\s*$/.test(v) || /(^|\s)-/.test(v);
  const m = v.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(bn|[KMB])?/);
  if (!m) return null;
  const scale = { K: 1e3, M: 1e6, B: 1e9, bn: 1e9 }[m[2] as 'K'] ?? 1;
  const n = parseFloat(m[1]) * scale * (v.includes('%') ? 0.01 : 1);
  return neg ? -n : n;
}

/**
 * True for blank or zero cells, including the model's pre-formatted text such
 * as "$0", "0.0%", "▲ 0 days" or "$0 | 0.0%".
 */
export function isZeroish(v: unknown): boolean {
  if (v === null || v === undefined || v === '') return true;
  // Exact zero only (allowing float noise from sums like 1e-10) — a 0.3% margin is not zero.
  if (typeof v === 'number') return Math.abs(v) < 1e-6;
  const digits = String(v)
    .replace(/🔺|🔻|▲|▼|days?|pts|[$,()%x+|\s]/gu, '')
    .replace(/^-/, '');
  return digits === '' || /^0*(\.0*)?[KMbn]*$/.test(digits);
}

/**
 * The model flags unfavourable variances with 🔺/🔻 emoji; the report renders
 * them as red triangles. Splits a label into text and an optional flag.
 */
export function splitFlag(text: string): { text: string; flag?: '▲' | '▼' } {
  if (text.includes('🔺')) return { text: text.replace('🔺', '').trim(), flag: '▲' };
  if (text.includes('🔻')) return { text: text.replace('🔻', '').trim(), flag: '▼' };
  return { text };
}

/**
 * Axis ticks on round numbers ($100M, $200M… rather than $297.10M): about
 * `target` steps of 1, 2, 2.5 or 5 × 10ⁿ covering [lo, hi].
 */
export function niceTicks(lo: number, hi: number, target = 4): { ticks: number[]; step: number; lo: number; hi: number } {
  const span = hi - lo || Math.abs(hi) || 1;
  const raw = span / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw * 0.999)!;
  const start = Math.floor(lo / step + 1e-9) * step;
  const end = Math.ceil(hi / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let k = 0; start + k * step <= end + step * 1e-6; k++) ticks.push(Number((start + k * step).toPrecision(12)));
  return { ticks, step, lo: start, hi: Math.max(end, start + step) };
}

/** Short axis label for a round tick: $100M, $1.5bn, -$50K, 25%, 1.5x, 30 days. */
export function axisLabel(kind: 'currency' | 'percent' | 'ratio' | 'days', v: number): string {
  const trim = (n: number) => String(Number(n.toFixed(2)));
  if (kind === 'percent') return `${trim(v * 100)}%`;
  if (kind === 'ratio') return `${trim(v)}x`;
  if (kind === 'days') return `${Math.round(v)}`;
  const a = Math.abs(v);
  const [div, suffix] = a >= 1e9 ? [1e9, 'bn'] : a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'K'] : [1, ''];
  const s = `$${trim(a / div)}${suffix}`;
  return v < 0 ? `-${s}` : s;
}

/**
 * Largest font size (≤ max, ≥ min) at which every line fits `width` and the
 * lines fit `height`; null when even the smallest doesn't. Widths are
 * estimated at 0.56em per character, which is safe for the app's fonts.
 */
export function fitFont(lines: string[], width: number, height: number, max: number, min = 7): number | null {
  const longest = Math.max(...lines.map((l) => l.length), 1);
  for (let fs = max; fs >= min; fs -= 0.5) if (longest * fs * 0.56 <= width && lines.length * fs * 1.2 <= height) return fs;
  return null;
}

/** The first of several label layouts (each a list of lines) that fits the box, with its font size. */
export function fitLabel(layouts: string[][], width: number, height: number, max: number, min = 7): { lines: string[]; fs: number } | null {
  for (const lines of layouts) {
    const fs = fitFont(lines, width, height, max, min);
    if (fs !== null) return { lines, fs };
  }
  return null;
}

/** A label split into two lines at the space nearest its middle (one line when it has no space). */
export function twoLines(text: string): string[] {
  const mid = text.length / 2;
  let at = -1;
  for (let i = 0; i < text.length; i++) if (text[i] === ' ' && (at < 0 || Math.abs(i - mid) < Math.abs(at - mid))) at = i;
  return at < 0 ? [text] : [text.slice(0, at), text.slice(at + 1)];
}
