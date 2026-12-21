import { useState } from 'react';
import { createPortal } from 'react-dom';

import { axisLabel, niceTicks } from '@/lib/format';
import { MONTH_NAMES, pp } from '@/services/planning/calendar';
import { money } from '@/services/planning/format';
import { cumulate } from '@/services/planning/subtotals';

export interface TrendSeries {
  name: string;
  color: string;
  dashed?: boolean;
  /** Drawn heavier (the budget / plan being built). */
  primary?: boolean;
  values: number[];
}

/**
 * Each line gets its own dash pattern and marker shape as well as its colour, so lines stay tellable
 * apart where they cross or overlap (and for colour-blind readers). By position: the budget / plan, the
 * basis, then the other series.
 */
const STYLES: { dash?: string; marker: Marker }[] = [
  { marker: 'circle' },
  { dash: '7 4', marker: 'square' },
  { dash: '2 3', marker: 'triangle' },
  { dash: '10 3 2 3', marker: 'diamond' },
  { marker: 'down' },
  { dash: '4 2', marker: 'cross' },
  { dash: '1 2', marker: 'circle' },
  { dash: '12 4', marker: 'square' },
];
type Marker = 'circle' | 'square' | 'triangle' | 'diamond' | 'down' | 'cross';

/** A marker shape centred on (cx, cy). */
function Mark({ shape, cx, cy, r, color }: { shape: Marker; cx: number; cy: number; r: number; color: string }) {
  const common = { fill: color, stroke: '#fff', strokeWidth: 1 };
  switch (shape) {
    case 'circle':
      return <circle cx={cx} cy={cy} r={r} {...common} />;
    case 'square':
      return <rect x={cx - r * 0.9} y={cy - r * 0.9} width={r * 1.8} height={r * 1.8} {...common} />;
    case 'triangle':
      return <path d={`M${cx},${cy - r * 1.15}L${cx + r * 1.1},${cy + r * 0.8}L${cx - r * 1.1},${cy + r * 0.8}Z`} {...common} />;
    case 'down':
      return <path d={`M${cx},${cy + r * 1.15}L${cx + r * 1.1},${cy - r * 0.8}L${cx - r * 1.1},${cy - r * 0.8}Z`} {...common} />;
    case 'diamond':
      return <path d={`M${cx},${cy - r * 1.25}L${cx + r * 1.1},${cy}L${cx},${cy + r * 1.25}L${cx - r * 1.1},${cy}Z`} {...common} />;
    case 'cross':
      return <path d={`M${cx - r},${cy - r}L${cx + r},${cy + r}M${cx + r},${cy - r}L${cx - r},${cy + r}`} stroke={color} strokeWidth={2} />;
  }
}

/** A legend / tooltip key: a short stretch of the line with its marker. */
function Key({ color, i, primary }: { color: string; i: number; primary?: boolean }) {
  const st = STYLES[i % STYLES.length];
  return (
    <svg width="26" height="10" aria-hidden className="shrink-0">
      <line x1="0" x2="26" y1="5" y2="5" stroke={color} strokeWidth={primary ? 3 : 2} strokeDasharray={st.dash} />
      <Mark shape={st.marker} cx={13} cy={5} r={3.2} color={color} />
    </svg>
  );
}

const W = 620;
const H = 230;
const PAD = { l: 56, r: 12, t: 12, b: 28 };

/**
 * Budget Builder chart pop-out: one row (or subtotal) by period — the budget / plan, its basis and the
 * in-view series — floating over the page so it can stay open while the grid is edited. Kept out of
 * page exports (it is rendered outside the page).
 */
export function TrendPanel({
  title,
  picks,
  pick,
  onPick,
  series,
  note,
  actualThrough = 0,
  cumulative,
  onCumulative,
  onClose,
}: {
  title: string;
  /** What can be charted: "" = follow the selected row, or a subtotal key. */
  picks: { value: string; label: string }[];
  pick: string;
  onPick: (v: string) => void;
  series: TrendSeries[];
  note?: string;
  /** Periods of the plan that are closed actuals (shaded). */
  actualThrough?: number;
  /** Running (year-to-date) totals instead of each period's amount: the year's projected path to its total. */
  cumulative: boolean;
  onCumulative: (v: boolean) => void;
  onClose: () => void;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [big, setBig] = useState(false);
  const [min, setMin] = useState(false);
  /** A series picked out by hovering its legend entry: the others fade. */
  const [focus, setFocus] = useState<string | null>(null);
  const shown = cumulative ? series.map((s) => ({ ...s, values: cumulate(s.values) })) : series;
  const all = shown.flatMap((s) => s.values).filter((v) => Number.isFinite(v));
  const nice = niceTicks(Math.min(0, ...all), Math.max(0, ...all));
  const lo = nice.lo;
  const hi = nice.hi;
  const x = (i: number) => PAD.l + (i / 11) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + ((hi - v) / (hi - lo || 1)) * (H - PAD.t - PAD.b);
  const colW = (W - PAD.l - PAD.r) / 11;
  const path = (vs: number[]) => vs.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const plan = shown.find((s) => s.primary);
  const basis = shown.find((s) => s.name.startsWith('Basis'));

  return createPortal(
    <section
      role="dialog"
      aria-label="Trend chart"
      className={`fixed right-4 bottom-4 z-[120] rounded-lg border border-line bg-white shadow-2xl flex flex-col ${big ? 'w-[min(960px,calc(100vw-2rem))]' : 'w-[min(640px,calc(100vw-2rem))]'}`}
    >
      <div className="h-1 bg-brand rounded-t-lg" />
      <header className="flex items-center gap-2 px-3 py-1.5 border-b border-line text-[12px]">
        <span className="font-bold text-ink shrink-0">Trend</span>
        <select aria-label="Chart row" value={pick} onChange={(e) => onPick(e.target.value)} className="min-w-0 flex-1 truncate rounded border border-gray-300 px-1 py-0.5 bg-white font-semibold">
          {picks.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
        <span role="group" aria-label="Chart values" className="inline-flex shrink-0 rounded border border-gray-300 overflow-hidden text-[11px]">
          {(
            [
              [false, 'By month', 'Each period on its own'],
              [true, 'Cumulative', 'Running year-to-date totals: how each series builds toward its full-year total'],
            ] as const
          ).map(([v, l, t]) => (
            <button
              key={l}
              type="button"
              aria-pressed={cumulative === v}
              title={t}
              onClick={() => onCumulative(v)}
              className={`px-2 py-0.5 ${cumulative === v ? 'bg-[#53565A] text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}
            >
              {l}
            </button>
          ))}
        </span>
        <button type="button" onClick={() => setBig((b) => !b)} title={big ? 'Smaller chart' : 'Larger chart'} aria-label={big ? 'Smaller chart' : 'Larger chart'} className="px-1.5 text-gray-600 hover:text-ink">
          {big ? '⤡' : '⤢'}
        </button>
        <button type="button" onClick={() => setMin((m) => !m)} title={min ? 'Show the chart' : 'Minimise'} aria-label={min ? 'Show the chart' : 'Minimise'} className="px-1.5 text-gray-600 hover:text-ink">
          {min ? '▴' : '▾'}
        </button>
        <button type="button" onClick={onClose} title="Close the chart" aria-label="Close the chart" className="px-1.5 text-gray-600 hover:text-neg">
          ✕
        </button>
      </header>
      {!min && (
        <div className="px-3 pt-2 pb-2.5">
          <p className="text-[11px] text-gray-600 mb-1 truncate" title={title}>
            {title} · {cumulative ? 'cumulative, year to date — each line ends at its full-year total' : 'by period'} · model sign (costs negative)
          </p>
          <div className="relative" onMouseLeave={() => setHover(null)}>
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`${title} by period`}>
              {actualThrough > 0 && (
                <rect x={x(0) - colW / 2} y={PAD.t} width={Math.min(actualThrough, 12) * colW} height={H - PAD.t - PAD.b} fill="#F4F3EE">
                  <title>Closed periods (actuals)</title>
                </rect>
              )}
              {nice.ticks.map((t) => (
                <g key={t}>
                  <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? '#BDBBB4' : '#EEE'} />
                  <text x={PAD.l - 5} y={y(t)} textAnchor="end" dominantBaseline="middle" fontSize={10} fill="#6B6A66">
                    {axisLabel('currency', t)}
                  </text>
                </g>
              ))}
              {MONTH_NAMES.map((m, i) => (
                <text key={m} x={x(i)} y={H - PAD.b + 14} textAnchor="middle" fontSize={10} fill="#53565A">
                  {pp(i + 1)}
                  <tspan x={x(i)} dy={11} fontSize={9} fill="#8A8E93">
                    {m}
                  </tspan>
                </text>
              ))}
              {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={H - PAD.b} stroke="#53565A" strokeWidth={0.75} strokeDasharray="2 2" />}
              {/* The budget / plan underneath, so a basis it still equals shows dashed on top of it. */}
              {[...shown.filter((s) => s.primary), ...shown.filter((s) => !s.primary).reverse()].map((s) => {
                const i = shown.indexOf(s);
                const st = STYLES[i % STYLES.length];
                const on = !focus || focus === s.name;
                return (
                  <g key={s.name} opacity={on ? 1 : 0.15}>
                    <path d={path(s.values)} fill="none" stroke={s.color} strokeWidth={s.primary || focus === s.name ? 2.8 : 1.9} strokeDasharray={st.dash} strokeLinejoin="round" />
                    {s.values.map((v, m) => (
                      <Mark key={m} shape={st.marker} cx={x(m)} cy={y(v)} r={hover === m ? 4.2 : s.primary ? 3.2 : 2.8} color={s.color} />
                    ))}
                  </g>
                );
              })}
              {MONTH_NAMES.map((m, i) => (
                <rect key={`hit-${m}`} x={x(i) - colW / 2} y={PAD.t} width={colW} height={H - PAD.t - PAD.b} fill="transparent" onMouseEnter={() => setHover(i)} />
              ))}
            </svg>
            {hover !== null && (
              <div
                role="tooltip"
                className="absolute top-1 z-10 pointer-events-none rounded border border-gray-300 bg-white px-2 py-1.5 text-[11px] shadow-md whitespace-nowrap tabular-nums"
                style={hover < 6 ? { left: `${(x(hover) / W) * 100 + 2}%` } : { right: `${100 - (x(hover) / W) * 100 + 2}%` }}
              >
                <div className="font-semibold text-ink mb-0.5">
                  {cumulative && hover > 0 ? 'P01–' : ''}
                  {pp(hover + 1)} {MONTH_NAMES[hover]}
                  {cumulative ? ' year to date' : ''}
                  {hover < actualThrough ? ' · closed' : ''}
                </div>
                {shown.map((s, i) => (
                  <div key={s.name} className="flex items-center gap-1.5">
                    <Key color={s.color} i={i} primary={s.primary} />
                    <span className="text-gray-600">{s.name}</span>
                    <b className="ml-auto pl-3">{money(s.values[hover])}</b>
                  </div>
                ))}
                {plan && basis && Math.abs(plan.values[hover] - basis.values[hover]) >= 0.5 && (
                  <div className="mt-0.5 pt-0.5 border-t border-line text-gray-600">
                    {plan.name.split(' ')[0]} vs basis: <b className="text-ink">{money(plan.values[hover] - basis.values[hover])}</b>
                  </div>
                )}
              </div>
            )}
          </div>
          <ul aria-label="Chart legend" className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px]" onMouseLeave={() => setFocus(null)}>
            {shown.map((s, i) => (
              <li
                key={s.name}
                onMouseEnter={() => setFocus(s.name)}
                title="Hover to pick this line out"
                className={`inline-flex items-center gap-1.5 rounded px-1 cursor-default ${focus === s.name ? 'bg-soft' : ''}`}
                style={{ color: s.color }}
              >
                <Key color={s.color} i={i} primary={s.primary} />
                <span className={s.primary ? 'font-bold' : 'font-semibold'}>{s.name}</span>
              </li>
            ))}
          </ul>
          {note && <p className="mt-1 text-[10.5px] text-muted">{note}</p>}
        </div>
      )}
    </section>,
    document.body
  );
}
