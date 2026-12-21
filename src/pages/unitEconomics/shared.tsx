import type { ReactNode } from 'react';

import type { DaxState } from '@/hooks/useDax';
import type { Comparison } from '@/lib/finance';
import { mm, spct } from '@/services/analysis/format';
import type { YearWindow } from '@/services/analysis/model';
import type { KpiDef, Month, UnitData } from '@/services/unitEconomics/calc';
import type { DrillLevel, DrillStep } from '@/services/unitEconomics/drill';
import { compact, dollars, perUnit, perUnitDelta, sdollars } from '@/services/unitEconomics/format';
import { UNITS, type PcBasis, type UnitDef, type VolumeUnit } from '@/services/unitEconomics/model';

/** What every tab of the page reads. */
export interface View {
  d: UnitData;
  unit: VolumeUnit;
  u: UnitDef;
  labels: string[];
  short: string[];
  /** Index of the latest year. */
  L: number;
  months: Month[];
  monthYears: number[];
  monthly: DaxState;
  pcFiltered: boolean;
  basis: PcBasis;
  window: YearWindow;
  /** The drill from the slicer scope to the node shown. */
  path: DrillStep[];
  /** The level the node's breakdowns show (null for a single plant). */
  next: DrillLevel | null;
  /** Drills one level down, into a member of `next`. */
  onDrill: (step: DrillStep) => void;
  /** Drills straight to a plant (one of `drillable`). */
  onPlant: (pc: string) => void;
  /** Plants in the slicer scope, the ones `onPlant` takes. */
  drillable: Set<string>;
}

/** A KPI value in its own format. */
export function fmtKpi(def: KpiDef, v: number | null | undefined, unit: VolumeUnit): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  switch (def.format) {
    case 'unit':
      return perUnit(v, unit);
    case 'pct':
      return spct(v);
    case 'dollars':
      return dollars(v);
    case 'volume':
      return `${compact(v)} ${UNITS[unit].abbr}`;
  }
}

/** The change between two KPI values: ¢ / $ for amounts, points for percentages. */
export function fmtKpiDelta(def: KpiDef, d: number | null | undefined, unit: VolumeUnit): string {
  if (d === null || d === undefined || !Number.isFinite(d)) return '–';
  switch (def.format) {
    case 'unit':
      return perUnitDelta(d, unit);
    case 'pct':
      return `${d < 0 ? '−' : '+'}${Math.abs(d * 100).toFixed(1)} pts`;
    case 'dollars':
      return sdollars(d);
    case 'volume':
      return `${d < 0 ? '−' : '+'}${compact(Math.abs(d))} ${UNITS[unit].abbr}`;
  }
}

/** "vs FY2025" comparison for a KPI tile. */
export function kpiCompare(def: KpiDef, label: string, v: number | null, base: number | null, unit: VolumeUnit): Comparison {
  if (v === null || base === null) return { label, v: null, good: true, text: '' };
  const d = v - base;
  const text = fmtKpiDelta(def, d, unit);
  // A change that rounds away shows as ±0.
  return { label, v: /^[−+]\$?0(\.0+)?(¢| pts| \w+)?$/.test(text) ? 0 : d, good: def.up ? d >= 0 : d <= 0, text };
}

/** Small-caps panel heading in the briefing's style. */
export function Caps({ children, tone }: { children: ReactNode; tone?: 'good' | 'bad' }) {
  return <h4 className={`text-[10.5px] font-bold uppercase tracking-[0.06em] ${tone === 'good' ? 'text-[#2E7D32]' : tone === 'bad' ? 'text-neg' : 'text-muted'}`}>{children}</h4>;
}

/** The note under a visual (source and basis). */
export function Footnote({ children }: { children: ReactNode }) {
  return <p className="text-[10.5px] text-gray-500 leading-snug mt-2">{children}</p>;
}

/** Status pill: Ahead / In line / Behind, Improving / Worse, Not comparable. */
const PILL: Record<string, string> = {
  good: 'bg-[#3A7D44] text-white',
  bad: 'bg-[#C0504D] text-white',
  mid: 'bg-[#2E6F9E] text-white',
  none: 'bg-gray-400 text-white',
};
export function Pill({ text, tone }: { text: string; tone: keyof typeof PILL }) {
  return <span className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] whitespace-nowrap ${PILL[tone]}`}>{text}</span>;
}

/** What the page counts, for footnotes. */
export function basisNote(v: View): string {
  const { d, L, u } = v;
  const ex = d.excluded[L];
  const left =
    v.basis === 'volume' && ex.pcs > 0
      ? ` ${ex.pcs} profit center${ex.pcs === 1 ? '' : 's'} with little or no volume left out (revenue ${mm(ex.rev)}, ${d.profit.text} ${mm(ex.profit)}).`
      : '';
  return `${d.scope[L].pcs} profit centers ${v.basis === 'all' ? 'in scope (all counted, with or without volume)' : `selling ${u.plural}`} in ${v.labels[L]}.${left}`;
}
