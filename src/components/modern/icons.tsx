import type { ReactNode } from 'react';

import { useTheme } from '@/hooks/useTheme';

/**
 * Modern theme: soft tinted icon tiles beside KPI and card titles (green for income, red for costs, gold
 * for profit, steel for balances and ratios). Picked from the title, so pages don't each choose one.
 */
export type Tone = 'green' | 'red' | 'gold' | 'steel' | 'slate';
export type IconName = 'bars' | 'pulse' | 'coins' | 'wallet' | 'card' | 'percent' | 'bank' | 'scale' | 'flow' | 'clock' | 'shield' | 'spark' | 'target' | 'layers' | 'doc';

const PATHS: Record<IconName, ReactNode> = {
  bars: <path d="M3 13V9M6.5 13V6M10 13V8M13.5 13V3.5M2 13.5h12.5" />,
  pulse: <path d="M1.5 8.5h3l1.5-4 3 8 1.8-4.5h3.7" />,
  coins: (
    <>
      <ellipse cx="6" cy="5" rx="3.8" ry="1.8" />
      <path d="M2.2 5v3c0 1 1.7 1.8 3.8 1.8M2.2 8v3c0 1 1.7 1.8 3.8 1.8" />
      <ellipse cx="10.5" cy="9.5" rx="3.3" ry="1.6" />
      <path d="M7.2 9.5v2.3c0 .9 1.5 1.6 3.3 1.6s3.3-.7 3.3-1.6V9.5" />
    </>
  ),
  wallet: (
    <>
      <path d="M2.5 4.5h9.5a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H3.5a1 1 0 0 1-1-1z" />
      <path d="M2.5 4.5 10 2.5v2M10.5 9h3" />
    </>
  ),
  card: (
    <>
      <rect x="1.8" y="3.5" width="12.4" height="9" rx="1.6" />
      <path d="M1.8 6.5h12.4M4.5 10h2.5" />
    </>
  ),
  percent: <path d="M3.5 12.5 12.5 3.5M5 6.2a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6zM11 12.4a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6z" />,
  bank: <path d="M2 6 8 2.5 14 6M3 6.5v5M6.3 6.5v5M9.7 6.5v5M13 6.5v5M2 13.5h12" />,
  scale: (
    <>
      <path d="M8 2.5v11M4.5 13.5h7M3 5h10" />
      <path d="M3 5 1.5 9h3zM13 5l-1.5 4h3z" />
    </>
  ),
  flow: <path d="M2 10.5c2-3 4-3 6 0s4 3 6 0M2 6c2-3 4-3 6 0s4 3 6 0" />,
  clock: (
    <>
      <circle cx="8" cy="8" r="5.8" />
      <path d="M8 4.8V8l2.2 1.6" />
    </>
  ),
  shield: <path d="M8 1.8 13 3.8v4c0 3.2-2.2 5.3-5 6.4-2.8-1.1-5-3.2-5-6.4v-4zM5.8 8.2 7.4 9.8l3-3.2" />,
  spark: <path d="M8 1.8v3M8 11.2v3M1.8 8h3M11.2 8h3M3.6 3.6l2 2M10.4 10.4l2 2M3.6 12.4l2-2M10.4 5.6l2-2" />,
  target: (
    <>
      <circle cx="8" cy="8" r="5.8" />
      <circle cx="8" cy="8" r="2.8" />
      <path d="M8 8l5-5M11 3h2v2" />
    </>
  ),
  layers: <path d="M8 2 14 5 8 8 2 5zM2 8l6 3 6-3M2 11l6 3 6-3" />,
  doc: <path d="M4 1.8h5.5L12.5 5v9.2H4zM9.5 1.8V5h3M6 8.5h4.5M6 11h4.5" />,
};

/** Tile colours from the brand palette: a soft tint behind a stronger stroke. */
const TONE: Record<Tone, string> = {
  green: 'bg-[var(--modern-tile-green-bg)] text-[var(--modern-tile-green)]',
  red: 'bg-[var(--modern-tile-red-bg)] text-[var(--modern-tile-red)]',
  gold: 'bg-[var(--modern-tile-gold-bg)] text-[var(--modern-tile-gold)]',
  steel: 'bg-[var(--modern-tile-steel-bg)] text-[var(--modern-tile-steel)]',
  slate: 'bg-[var(--modern-tile-slate-bg)] text-[var(--modern-tile-slate)]',
};

export function IconGlyph({ name, className = 'w-[18px] h-[18px]' }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className={className} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {PATHS[name]}
    </svg>
  );
}

export function IconTile({ name, tone, size = 'md' }: { name: IconName; tone: Tone; size?: 'sm' | 'md' | 'lg' }) {
  const box = size === 'lg' ? 'w-11 h-11 rounded-xl' : size === 'sm' ? 'w-7 h-7 rounded-lg' : 'w-9 h-9 rounded-[10px]';
  const glyph = size === 'lg' ? 'w-[22px] h-[22px]' : size === 'sm' ? 'w-[15px] h-[15px]' : 'w-[18px] h-[18px]';
  return (
    <span aria-hidden data-icon-tile className={`grid place-items-center shrink-0 ${box} ${TONE[tone]}`}>
      <IconGlyph name={name} className={glyph} />
    </span>
  );
}

/** Words in a title → icon and tone (first match wins). */
const RULES: [RegExp, IconName, Tone][] = [
  [/net income|profit build|net margin/i, 'coins', 'gold'],
  [/ebitda|operating income|terminal/i, 'pulse', 'steel'],
  [/gross (profit|margin)/i, 'percent', 'green'],
  [/margin/i, 'percent', 'green'],
  [/revenue|sales|income statement/i, 'bars', 'green'],
  [/expense|cost|cogs|capex|capital expenditure/i, 'card', 'red'],
  [/cash conversion|cycle|dso|dpo|efficiency|days/i, 'clock', 'steel'],
  [/free cash|cash|liquidity/i, 'wallet', 'steel'],
  [/solvency|ratio|coverage|leverage|equity/i, 'shield', 'slate'],
  [/asset|balance|liabilit/i, 'bank', 'slate'],
  [/bridge|movement|waterfall|contribution/i, 'flow', 'steel'],
  [/brief|insight|commentary|finding/i, 'spark', 'gold'],
  [/plan|budget|target|goal/i, 'target', 'green'],
  [/comparison|vs\b/i, 'layers', 'steel'],
];

export function autoIcon(title: string): { name: IconName; tone: Tone } | null {
  for (const [re, name, tone] of RULES) if (re.test(title)) return { name, tone };
  return null;
}

/** The title's icon tile, in the Modern theme only. */
export function AutoIcon({ title, size }: { title: string; size?: 'sm' | 'md' | 'lg' }) {
  const { ui } = useTheme();
  const icon = ui === 'modern' ? autoIcon(title) : null;
  return icon ? <IconTile {...icon} size={size} /> : null;
}
