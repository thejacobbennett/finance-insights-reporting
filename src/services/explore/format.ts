import type { ValueUnit } from './catalog';

/** Most series a chart draws: the eight fixed-order colours in styles/explore.css (light and dark steps). */
export const SERIES_MAX = 8;

export function fmtValue(unit: ValueUnit, v: number | null | undefined, compact = false): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  if (unit === 'percent') return `${(v * 100).toFixed(1)}%`;
  if (unit === 'points') return `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)} pts`;
  if (unit === 'ratio') return v.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
  const a = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  const cur = unit === 'currency' ? '$' : '';
  if (compact) {
    const [d, s] = a >= 1e9 ? [1e9, 'B'] : a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'K'] : [1, ''];
    return `${sign}${cur}${(a / d).toFixed(a >= 1e3 && a / d < 10 ? 1 : 0)}${s}`;
  }
  const s = `${cur}${a.toLocaleString('en-US', { maximumFractionDigits: unit === 'currency' ? 0 : 1 })}`;
  return v < 0 ? (unit === 'currency' ? `(${s})` : `-${s}`) : s;
}
