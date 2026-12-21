/**
 * Formatting for the Overview / CFO pages: compact currency with negatives in
 * parentheses (as in the matrices), and signed changes for comparisons.
 */
import { compactCurrency } from './format';

export type Kind = 'money' | 'pct' | 'days' | 'ratio';

/** $396.13M, ($1.20M), — for blank. */
export const money = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : v < 0 ? `(${compactCurrency(-v)})` : compactCurrency(v);

/** Compact chart label: $1.44bn, $52.3M, ($998.0M). */
export function short(v: number): string {
  const a = Math.abs(v);
  const s = a >= 1e9 ? `$${(a / 1e9).toFixed(2)}bn` : a >= 1e6 ? `$${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `$${(a / 1e3).toFixed(1)}K` : `$${a.toFixed(0)}`;
  return v < 0 ? `(${s})` : s;
}

/** A value of the given kind: $396.13M · 29.9% · 61 d · 3.08x (ratios past 100x read ">100x"). */
export function fmtKind(kind: Kind, v: number | null | undefined): string {
  if (v === null || v === undefined) return '—';
  if (kind === 'pct') return `${(v * 100).toFixed(1)}%`;
  if (kind === 'days') return `${Math.round(v)} d`;
  if (kind === 'ratio') return Math.abs(v) >= 100 ? `${v < 0 ? '−' : ''}>100x` : `${v.toFixed(2)}x`;
  return money(v);
}

/** A signed change: +3.2pp · −17 d · +0.21x · −$9.94M. */
export function fmtDelta(kind: Kind, d: number): string {
  const sign = d > 0 ? '+' : d < 0 ? '−' : '';
  const a = Math.abs(d);
  if (kind === 'pct') return `${sign}${(a * 100).toFixed(1)}pp`;
  if (kind === 'days') return `${sign}${Math.round(a)} d`;
  if (kind === 'ratio') return `${sign}${a.toFixed(2)}x`;
  return `${sign}${compactCurrency(a)}`;
}

/** Relative change, e.g. "+3.4%"; empty when the base is zero. */
export function fmtPct(d: number, base: number | null | undefined): string {
  if (!base) return '';
  const p = (d / Math.abs(base)) * 100;
  return `${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p).toFixed(1)}%`;
}

/** True when a formatted change rounds to nothing ("+0 d", "+0.0pp", "$0.00"). */
export const roundsToZero = (text: string) => /^[+−]?\$?0(\.0+)?(pp| d|x|K|M)?$/.test(text);

/** Status against a comparison, as the CFO reports colour it: on track (≥ 0%), watchlist (−5%…0%), attention (< −5%). */
export type Status = 'on-track' | 'watch' | 'attention';

export function statusOf(actual: number | null | undefined, target: number | null | undefined, lowerIsBetter = false): Status | undefined {
  if (actual === null || actual === undefined || !target) return undefined;
  const pct = ((actual - target) / Math.abs(target)) * (lowerIsBetter ? -1 : 1);
  return pct >= 0 ? 'on-track' : pct >= -0.05 ? 'watch' : 'attention';
}

export const STATUS_LABEL: Record<Status, string> = { 'on-track': 'On track', watch: 'Watchlist', attention: 'Attention' };

/** A comparison line on a KPI tile: label, the change, whether it's favourable, and its text. */
export interface Comparison {
  label: string;
  v: number | null | undefined;
  good: boolean;
  text: string;
}

/** Change of `v` against `base`, as a percentage of the base (`pct`) or in the value's own unit. */
export function compare(
  label: string,
  v: number | null | undefined,
  base: number | null | undefined,
  kind: Kind,
  opts: { lowerIsBetter?: boolean; pct?: boolean } = {}
): Comparison {
  if (v === null || v === undefined || base === null || base === undefined) return { label, v: null, good: true, text: '' };
  const d = v - base;
  return { label, v: d, good: opts.lowerIsBetter ? d <= 0 : d >= 0, text: opts.pct ? fmtPct(d, base) || fmtDelta(kind, d) : fmtDelta(kind, d) };
}

/**
 * Plan is the same as Budget (to the cent, or for ratios to a negligible amount): a "vs Plan" callout would
 * only repeat "vs Budget", so it is left out. Unknown values never count as the same.
 */
export function samePlan(budget: number | null | undefined, plan: number | null | undefined, kind: Kind = 'money'): boolean {
  if (budget === null || budget === undefined || plan === null || plan === undefined) return false;
  return Math.abs(budget - plan) < (kind === 'money' ? 0.5 : 1e-6);
}
