/** Number formats of the Unit Economics page: per-unit amounts, volumes and counts. */
import { UNITS, type VolumeUnit } from './model';

const MINUS = '−';
const ok = (v: number | null | undefined): v is number => v !== null && v !== undefined && Number.isFinite(v);

/** A per-unit amount: per gallon under $1 in cents ("49¢"), otherwise dollars ("$3.18", "$20.58"). */
export function perUnit(v: number | null | undefined, unit: VolumeUnit): string {
  if (!ok(v)) return '–';
  // Rounded first, so a fraction of a cent shows as 0¢ rather than −0¢.
  const c = Math.round(v * 100);
  if (UNITS[unit].cents && Math.abs(c) < 100) return `${c < 0 ? '-' : ''}${Math.abs(c)}¢`;
  return `${c < 0 ? '-' : ''}$${(Math.abs(c) / 100).toFixed(2)}`;
}

/** A signed change in a per-unit amount: "+13¢", "−$0.42". */
export function perUnitDelta(v: number | null | undefined, unit: VolumeUnit): string {
  if (!ok(v)) return '–';
  const s = perUnit(Math.abs(v), unit);
  // No sign on a change that rounds to nothing.
  return s === '0¢' || s === '$0.00' ? s : `${v < 0 ? MINUS : '+'}${s}`;
}

/** Large counts and volumes: 17.7M, 34.5k, 812. */
export function compact(v: number | null | undefined): string {
  if (!ok(v)) return '–';
  const a = Math.abs(v);
  const s = a >= 1e9 ? `${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e4 ? `${(a / 1e3).toFixed(1)}k` : Math.round(a).toLocaleString('en-US');
  return v < 0 ? `-${s}` : s;
}

/** Whole dollars per customer / invoice: "$1,234". */
export function dollars(v: number | null | undefined): string {
  if (!ok(v)) return '–';
  const s = `$${Math.round(Math.abs(v)).toLocaleString('en-US')}`;
  return v < -0.5 ? `-${s}` : s;
}

/** Signed whole dollars: "+$25", "−$1,200". */
export function sdollars(v: number | null | undefined): string {
  if (!ok(v)) return '–';
  return `${v < 0 ? MINUS : '+'}${dollars(Math.abs(v))}`;
}

/** "17.7M gallons". */
export const volume = (v: number | null | undefined, unit: VolumeUnit) => `${compact(v)} ${UNITS[unit].plural}`;
