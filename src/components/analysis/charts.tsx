/**
 * SVG charts for the analysis pages, in the same hand-built style (and palette)
 * as the dashboard charts: grey grid, Summit Ridge yellow highlights, green/red for
 * favourable/unfavourable.
 */
import { useState } from 'react';

import type { BridgeStep } from '@/services/analysis/calc';
import { mm } from '@/services/analysis/format';
import { kindOf, useVisualTable } from '@/components/visual/registry';
import { labelsFit, slantPadLeft, slantReach } from '@/components/charts/axisLabels';
import { SlantLabel } from '@/components/charts/SlantLabel';
import { fitLabel, twoLines } from '@/lib/format';
import { StackText } from '@/components/cfo/charts';

export const POS = '#6DA064';
export const NEG = '#D96B6B';
export const TOTAL = '#53565A';

/** Evenly spaced "nice" ticks (1 / 2 / 2.5 / 5 × 10ⁿ) covering [lo, hi]. */
export function niceTicks(lo: number, hi: number, count = 5): number[] {
  if (hi === lo) hi = lo + 1;
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw) ?? raw;
  const start = Math.floor(lo / step) * step;
  const out: number[] = [];
  for (let v = start; v <= hi + step * 0.001; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : v);
  if (out[out.length - 1] < hi) out.push(out[out.length - 1] + step);
  return out;
}

const axisM = (v: number) => {
  const a = Math.abs(v);
  const s = a >= 1e9 ? `${+(a / 1e9).toFixed(1)}B` : `${+(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  return `${v < 0 ? '-' : ''}$${s}`;
};

function Tooltip({ x, width, children }: { x: number; width: number; children: React.ReactNode }) {
  return (
    <div
      role="tooltip"
      className="absolute top-1 z-10 pointer-events-none bg-white border border-gray-300 rounded shadow-md px-2 py-1.5 text-[11px] whitespace-nowrap"
      style={x > width / 2 ? { right: `${((width - x) / width) * 100 + 1}%` } : { left: `${(x / width) * 100 + 1}%` }}
    >
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Multi-series line chart
// ---------------------------------------------------------------------------

export interface LineSeries {
  key: string;
  name: string;
  color: string;
  values: (number | null)[];
}

export function LineChart({
  labels,
  series,
  format = mm,
  axis = axisM,
  baseline,
  height = 300,
}: {
  labels: string[];
  series: LineSeries[];
  format?: (v: number) => string;
  axis?: (v: number) => string;
  /** Dashed reference line, e.g. 100 on an indexed chart. */
  baseline?: number;
  height?: number;
}) {
  useVisualTable({ columns: ['Year', ...series.map((s) => s.name)], rows: labels.map((l, i) => [l, ...series.map((s) => s.values[i] ?? null)]), kind: kindOf(format) });
  const [hover, setHover] = useState<number | null>(null);
  const W = 760;
  const H = height;
  const P = { l: 58, r: 150, t: 12, b: 26 };
  const vals = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  if (!vals.length) return <p className="text-xs text-gray-400 p-2">Select at least one series.</p>;
  const ticks = niceTicks(Math.min(...vals, baseline ?? Infinity, 0), Math.max(...vals, baseline ?? -Infinity, 0));
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const x = (i: number) => P.l + (i / Math.max(labels.length - 1, 1)) * (W - P.l - P.r);
  const y = (v: number) => P.t + ((hi - v) / (hi - lo || 1)) * (H - P.t - P.b);
  const colW = (W - P.l - P.r) / Math.max(labels.length - 1, 1);
  // End labels, nudged apart.
  const ends = series
    .map((s) => ({ s, v: s.values[s.values.length - 1] }))
    .filter((e): e is { s: LineSeries; v: number } => e.v !== null)
    .map((e) => ({ ...e, ly: y(e.v) }))
    .sort((a, b) => a.ly - b.ly);
  for (let i = 1; i < ends.length; i++) ends[i].ly = Math.max(ends[i].ly, ends[i - 1].ly + 11);

  return (
    <div className="relative" onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Trend chart">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? '#B3B2AC' : '#EEE'} />
            <text x={P.l - 5} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-gray-500 text-[10px]">
              {axis(t)}
            </text>
          </g>
        ))}
        {baseline !== undefined && <line x1={P.l} x2={W - P.r} y1={y(baseline)} y2={y(baseline)} stroke="#53565A" strokeDasharray="4 3" />}
        {labels.map((l, i) => (
          <text key={l} x={x(i)} y={H - 8} textAnchor="middle" className="fill-gray-600 text-[10px]">
            {l}
          </text>
        ))}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={P.t} y2={H - P.b} stroke="#53565A" strokeWidth={0.75} strokeDasharray="2 2" />}
        {series.map((s) => (
          <g key={s.key}>
            <path
              d={s.values
                .map((v, i) => (v === null ? null : `${x(i)},${y(v)}`))
                .filter(Boolean)
                .map((p, i) => `${i ? 'L' : 'M'}${p}`)
                .join(' ')}
              fill="none"
              stroke={s.color}
              strokeWidth={2}
            />
            {s.values.map((v, i) => (v === null ? null : <circle key={i} cx={x(i)} cy={y(v)} r={hover === i ? 3.5 : 2.2} fill={s.color} stroke="white" strokeWidth={0.8} />))}
          </g>
        ))}
        {ends.map(({ s, ly }) => (
          <text key={s.key} x={W - P.r + 6} y={ly} dominantBaseline="middle" className="text-[10px] font-semibold" fill={s.color}>
            {s.name}
          </text>
        ))}
        {labels.map((l, i) => (
          <rect key={`hit-${l}`} x={x(i) - colW / 2} y={P.t} width={colW} height={H - P.t - P.b} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      {hover !== null && (
        <Tooltip x={x(hover)} width={W}>
          <p className="font-semibold mb-0.5">{labels[hover]}</p>
          {series.map((s) => (
            <p key={s.key} className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-0.5" style={{ background: s.color }} />
                {s.name}
              </span>
              <span className="tabular-nums font-semibold">{s.values[hover] === null ? '—' : format(s.values[hover] as number)}</span>
            </p>
          ))}
        </Tooltip>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bridge (waterfall with start/end totals)
// ---------------------------------------------------------------------------

export function Bridge({
  steps,
  badPositive = false,
  height = 260,
  format = mm,
  axis = axisM,
}: {
  steps: BridgeStep[];
  badPositive?: boolean;
  height?: number;
  /** Bar labels and tooltips (default $M). */
  format?: (v: number) => string;
  axis?: (v: number) => string;
}) {
  useVisualTable({ columns: ['Step', 'Value'], rows: steps.map((s) => [s.label, s.value]), kind: kindOf(format) });
  if (steps.length < 2) return <p className="text-xs text-gray-400 p-2">No data for this selection.</p>;
  const W = 760;
  // Names that won't wrap into three lines under their bar are slanted at 45°; the chart then grows downward.
  const band = (W - 66) / steps.length;
  const slant = !labelsFit(steps.map((s) => s.label), band, 9.5, 3);
  const reach = slant ? Math.max(...steps.map((s) => slantReach(s.label, 9))) : 0;
  const P = { l: slant ? slantPadLeft(steps.map((s) => s.label), 9, { width: W, right: 8, min: 58, dx: 3 }) : 58, r: 8, t: 20, b: slant ? reach + 14 : 44 };
  const H = height + P.b - 44;
  let run = 0;
  const bars = steps.map((s) => {
    if (s.total) {
      run = s.value;
      return { ...s, a: 0, b: s.value };
    }
    const a = run;
    run += s.value;
    return { ...s, a, b: run };
  });
  const ticks = niceTicks(Math.min(0, ...bars.flatMap((b) => [b.a, b.b])), Math.max(0, ...bars.flatMap((b) => [b.a, b.b])));
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const y = (v: number) => P.t + ((hi - v) / (hi - lo || 1)) * (H - P.t - P.b);
  const bw = (W - P.l - P.r) / bars.length;
  const color = (b: (typeof bars)[number]) => (b.total ? TOTAL : (b.value >= 0) !== badPositive ? POS : NEG);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Bridge chart">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? '#B3B2AC' : '#EEE'} />
          <text x={P.l - 5} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-gray-500 text-[10px]">
            {axis(t)}
          </text>
        </g>
      ))}
      {bars.map((b, i) => {
        const cx = P.l + i * bw + bw / 2;
        const top = y(Math.max(b.a, b.b));
        const h = Math.max(Math.abs(y(b.a) - y(b.b)), 1);
        const next = bars[i + 1];
        return (
          <g key={`${b.label}-${i}`}>
            <rect x={cx - bw * 0.34} y={top} width={bw * 0.68} height={h} fill={color(b)}>
              <title>{`${b.label}: ${b.total ? format(b.value) : `${b.value >= 0 ? '+' : ''}${format(b.value)}`}`}</title>
            </rect>
            {next && <line x1={cx + bw * 0.34} x2={cx + bw - bw * 0.34} y1={y(b.b)} y2={y(b.b)} stroke="#9A9EA3" strokeDasharray="2 2" />}
            <text x={cx} y={top - 4} textAnchor="middle" className="fill-gray-800 text-[10px] tabular-nums">
              {b.total ? format(b.value) : `${b.value >= 0 ? '+' : ''}${format(b.value)}`}
            </text>
            {slant ? (
              <SlantLabel label={b.label} x={cx + 3} y={H - P.b + 10} className="fill-gray-700 text-[9px]" />
            ) : (
              <foreignObject x={cx - bw / 2} y={H - P.b + 4} width={bw} height={P.b - 4}>
                <p className="text-[9.5px] leading-tight text-center text-gray-700">{b.label}</p>
              </foreignObject>
            )}
          </g>
        );
      })}
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Horizontal bars
// ---------------------------------------------------------------------------

export interface HBar {
  label: string;
  value: number;
  sub?: string;
  color?: string;
}

export function HBars({ bars, format = mm, onSelect, selected }: { bars: HBar[]; format?: (v: number) => string; onSelect?: (label: string) => void; selected?: string }) {
  useVisualTable({ columns: ['', 'Value'], rows: bars.map((b) => [b.label, b.value]), kind: kindOf(format) });
  if (!bars.length) return <p className="text-xs text-gray-400 p-2">No data for this selection.</p>;
  const max = Math.max(...bars.map((b) => Math.abs(b.value)), 1);
  return (
    <ul className="space-y-1.5">
      {bars.map((b) => (
        <li key={b.label}>
          <button
            type="button"
            disabled={!onSelect}
            onClick={() => onSelect?.(b.label)}
            aria-pressed={onSelect ? selected === b.label : undefined}
            className={`w-full text-left grid grid-cols-[minmax(0,16rem)_1fr_auto] items-center gap-2 text-[11px] rounded px-1 py-px ${
              onSelect ? 'hover:bg-gray-50 cursor-pointer' : 'cursor-default'
            } ${selected === b.label ? 'bg-[#FFF3C4]' : ''}`}
          >
            {/* Long names wrap rather than trail off. */}
            <span className="min-w-0 break-words leading-tight pr-1" title={b.label}>
              {b.label}
              {b.sub && <span className="block text-[10px] text-gray-500 break-words">{b.sub}</span>}
            </span>
            <span className="h-3.5 bg-gray-100 rounded-sm overflow-hidden">
              <span className="block h-full" style={{ width: `${(Math.abs(b.value) / max) * 100}%`, background: b.color ?? (b.value >= 0 ? TOTAL : NEG) }} />
            </span>
            <span className="tabular-nums font-semibold w-16 text-right">{format(b.value)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Stacked columns (+ optional line on its own scale)
// ---------------------------------------------------------------------------

export interface Stack {
  key: string;
  name: string;
  color: string;
  values: number[];
}

export function StackedColumns({
  labels,
  stacks,
  percent = false,
  line,
  height = 260,
}: {
  labels: string[];
  stacks: Stack[];
  /** Each column as its mix (100%). */
  percent?: boolean;
  /** Overlay on a right-hand scale, e.g. gross margin. */
  line?: { name: string; color: string; values: number[] };
  height?: number;
}) {
  useVisualTable({ columns: ['', ...stacks.map((k) => k.name), ...(line ? [line.name] : [])], rows: labels.map((l, i) => [l, ...stacks.map((k) => k.values[i]), ...(line ? [line.values[i]] : [])]) });
  const W = 760;
  const H = height;
  const P = { l: 58, r: line ? 58 : 10, t: 22, b: 26 };
  const totals = labels.map((_, i) => stacks.reduce((s, k) => s + Math.max(k.values[i], 0), 0));
  // Headroom so the total above the tallest column stays inside the chart.
  const hi = percent ? 1 : niceTicks(0, Math.max(...totals, 1) * 1.06).at(-1)!;
  const ticks = percent ? [0, 0.25, 0.5, 0.75, 1] : niceTicks(0, hi);
  const y = (v: number) => P.t + ((hi - v) / (hi || 1)) * (H - P.t - P.b);
  const cw = (W - P.l - P.r) / labels.length;
  const lineHi = line ? niceTicks(Math.min(0, ...line.values), Math.max(...line.values, 1)).at(-1)! : 1;
  const lineLo = line ? Math.min(0, ...line.values) : 0;
  const ly = (v: number) => P.t + ((lineHi - v) / (lineHi - lineLo || 1)) * (H - P.t - P.b);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Stacked columns">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke="#EEE" />
          <text x={P.l - 5} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-gray-500 text-[10px]">
            {percent ? `${Math.round(t * 100)}%` : axisM(t)}
          </text>
        </g>
      ))}
      {labels.map((l, i) => {
        let acc = 0;
        const cx = P.l + i * cw + cw / 2;
        return (
          <g key={l}>
            {stacks.map((s) => {
              const raw = Math.max(s.values[i], 0);
              const v = percent ? raw / (totals[i] || 1) : raw;
              const top = y(acc + v);
              const h = y(acc) - top;
              acc += v;
              return (
                <g key={s.key}>
                  <rect x={cx - cw * 0.3} y={top} width={cw * 0.6} height={Math.max(h, 0)} fill={s.color}>
                    <title>{`${s.name} ${l}: ${mm(raw)} (${Math.round((raw / (totals[i] || 1)) * 100)}%)`}</title>
                  </rect>
                  {(() => {
                    // Kept inside the segment and led by the category name; shrinks to fit, else leaves it to the tooltip.
                    const share = `${Math.round((raw / (totals[i] || 1)) * 100)}%`;
                    const full = percent ? share : `${mm(raw).replace('.0M', 'M')} · ${share}`;
                    const fit = fitLabel(
                      [[s.name, full], [...twoLines(s.name), full], [`${s.name} · ${share}`], [s.name, share], [s.name], twoLines(s.name), [full], [share]],
                      cw * 0.6 - 4,
                      h - 2,
                      9.5,
                      6.5
                    );
                    return fit && <StackText cx={cx} cy={top + h / 2} lines={fit.lines} fs={fit.fs} className="fill-white" />;
                  })()}
                </g>
              );
            })}
            {!percent && (
              <text x={cx} y={y(totals[i]) - 5} textAnchor="middle" className="fill-gray-800 text-[10px] font-semibold tabular-nums">
                {mm(totals[i])}
              </text>
            )}
            <text x={cx} y={H - 8} textAnchor="middle" className="fill-gray-600 text-[10px]">
              {l}
            </text>
          </g>
        );
      })}
      {line && (
        <>
          <path
            d={line.values.map((v, i) => `${i ? 'L' : 'M'}${P.l + i * cw + cw / 2},${ly(v)}`).join(' ')}
            fill="none"
            stroke={line.color}
            strokeWidth={2}
            strokeDasharray="5 3"
          />
          {line.values.map((v, i) => (
            <circle key={i} cx={P.l + i * cw + cw / 2} cy={ly(v)} r={2.5} fill={line.color}>
              <title>{`${line.name} ${labels[i]}: ${mm(v)}`}</title>
            </circle>
          ))}
          <text x={W - P.r + 5} y={P.t - 8} className="text-[10px] font-semibold" fill={line.color}>
            {line.name} →
          </text>
          {niceTicks(lineLo, lineHi).map((t) => (
            <text key={t} x={W - P.r + 5} y={ly(t)} dominantBaseline="middle" className="text-[10px]" fill={line.color}>
              {axisM(t)}
            </text>
          ))}
        </>
      )}
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Diverging columns (gap above/below zero)
// ---------------------------------------------------------------------------

export function Diverging({ items, badPositive = true, format }: { items: { label: string; value: number | null; sub?: string }[]; badPositive?: boolean; format: (v: number) => string }) {
  useVisualTable({ columns: ['', 'Value'], rows: items.map((it) => [it.label, it.value]), kind: kindOf(format) });
  const W = 760;
  // Vertical bands, top to bottom: value label above the tallest positive bar,
  // the bars, value label below the deepest negative bar, then the axis labels.
  const LABEL = 16;
  const PLOT = 120;
  const AXIS = 34;
  const H = LABEL + PLOT + LABEL + AXIS;
  const P = { l: 40, r: 10 };
  const vals = items.map((i) => i.value ?? 0);
  // Scale to the data's own range (not mirrored), so one large bar doesn't squash the rest.
  const hi = Math.max(0, ...vals);
  const lo = Math.min(0, ...vals);
  const span = hi - lo || 1;
  const y = (v: number) => LABEL + ((hi - v) / span) * PLOT;
  const axisTop = LABEL + PLOT + LABEL;
  const cw = (W - P.l - P.r) / Math.max(items.length, 1);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Growth gap by year">
      <line x1={P.l} x2={W - P.r} y1={y(0)} y2={y(0)} stroke="#B3B2AC" />
      {items.map((it, i) => {
        const cx = P.l + i * cw + cw / 2;
        const v = it.value ?? 0;
        const top = Math.min(y(v), y(0));
        const bottom = Math.max(y(v), y(0));
        return (
          <g key={it.label}>
            <rect x={cx - cw * 0.25} y={top} width={cw * 0.5} height={Math.max(bottom - top, 1)} fill={(v > 0) === badPositive ? NEG : POS} />
            <text
              x={cx}
              y={v >= 0 ? top - 4 : bottom + 4}
              dominantBaseline={v >= 0 ? 'auto' : 'hanging'}
              textAnchor="middle"
              className="fill-gray-800 text-[10px] font-semibold tabular-nums"
            >
              {it.value === null ? '–' : format(v)}
            </text>
            <text x={cx} y={axisTop + 13} textAnchor="middle" className="fill-gray-700 text-[10px]">
              {it.label}
            </text>
            {it.sub && (
              <text x={cx} y={axisTop + 27} textAnchor="middle" className="fill-gray-500 text-[9.5px]">
                {it.sub}
              </text>
            )}
          </g>
        );
      })}
      <line x1={P.l} x2={W - P.r} y1={axisTop + 1} y2={axisTop + 1} stroke="#EEE" />
    </svg>
  );
}
