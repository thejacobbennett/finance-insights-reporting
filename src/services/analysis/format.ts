/** Number formats of the analysis pages ($M, signed dollars, signed percents). */

const MINUS = '−';

/** $12.3M, −$12.3M; billions as $1.23B. */
export function mm(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  const a = Math.abs(v);
  const s = a >= 1e9 ? `$${(a / 1e9).toFixed(2)}B` : `$${(a / 1e6).toFixed(digits)}M`;
  return v < -0.5 ? `-${s}` : s;
}

/** Table cell in $M: 12.3 / (12.3). */
export function mmn(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  const s = (Math.abs(v) / 1e6).toFixed(1);
  return v < -5e4 ? `(${s})` : s;
}

/** Whole dollars: 1,234,567 / (1,234,567). */
export function dol(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  const s = Math.round(Math.abs(v)).toLocaleString('en-US');
  return v < -0.5 ? `(${s})` : s;
}

/** Signed change: +$1.2M / −$1.2M. */
export function sdol(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  return `${v < 0 ? MINUS : '+'}${mm(Math.abs(v))}`;
}

/** 12.3% (– when undefined). */
export function pf(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  return `${(v * 100).toFixed(digits)}%`;
}

/** Signed percentage: +12.3% / −12.3%. */
export function spct(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  return `${v < 0 ? MINUS : '+'}${Math.abs(v * 100).toFixed(1)}%`;
}

/** Change in a ratio, as percentage points: +1.6 pts. */
export function pts(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  return `${v < 0 ? MINUS : '+'}${Math.abs(v * 100).toFixed(1)} pts`;
}

/** Axis tick in $M without decimals when whole. */
export const tickM = (v: number) => `${Math.round(v / 1e5) / 10}`.replace(/\.0$/, '');

/** Tone class for a signed amount where up is good (or, with `invert`, bad). */
export const tone = (v: number | null | undefined, invert = false) =>
  v === null || v === undefined || Math.abs(v) < 1e-9 ? 'text-gray-700' : (v > 0) !== invert ? 'text-[#1F7A4D]' : 'text-neg';
