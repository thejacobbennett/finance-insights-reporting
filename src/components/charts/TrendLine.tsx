import { useState } from 'react';

import { axisLabel, compactCurrency, niceTicks } from '@/lib/format';
import { kindOf, useVisualTable } from '@/components/visual/registry';

export interface Series {
  name: string;
  color: string;
  dashed?: boolean;
  values: (number | null)[];
}

/** End-of-line series labels, nudged apart so they never overlap. */
function legendPositions(series: Series[], y: (v: number) => number) {
  const placed = series
    .map((s) => ({ s, last: [...s.values].reverse().find((v) => v !== null) }))
    .filter((p): p is { s: Series; last: number } => typeof p.last === 'number')
    .map((p) => ({ s: p.s, ly: y(p.last) }))
    .sort((a, b) => a.ly - b.ly);
  for (let i = 1; i < placed.length; i++) placed[i].ly = Math.max(placed[i].ly, placed[i - 1].ly + 10);
  return placed;
}

const WIDTH = 400;
const HEIGHT = 165;
const PAD = { l: 42, r: 64, t: 14, b: 34 };

/**
 * 12-month trend line. The first series is the primary one: its minimum and
 * maximum are marked with the report's yellow dots and labels. Hovering a
 * month shows a tooltip with every series' value for that month.
 */
export function TrendLine({
  labels,
  series,
  format = compactCurrency,
  axisFormat = (v) => axisLabel('currency', v),
  fit = false,
}: {
  labels: string[];
  series: Series[];
  format?: (v: number) => string;
  /** Y-axis tick labels, which fall on round numbers ($100M, $200M…). */
  axisFormat?: (v: number) => string;
  /** Fit the y axis to the values instead of always running it to zero, so balances that move little still show their shape. */
  fit?: boolean;
}) {
  useVisualTable({ columns: ['Period', ...series.map((s) => s.name)], rows: labels.map((l, i) => [l, ...series.map((s) => s.values[i] ?? null)]), kind: kindOf(format) });
  const [hover, setHover] = useState<number | null>(null);
  if (!labels.length) return <p className="text-xs text-gray-400 p-2">No data for this selection.</p>;
  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  const dataLo = fit ? Math.min(...all) : Math.min(...all, 0);
  const nice = niceTicks(dataLo, fit ? Math.max(...all) : Math.max(...all, 0));
  // Keep the line (and the label under its low point) clear of the x axis: when the lowest
  // value sits within half a step of the bottom tick, extend the axis one step further down.
  const extend = dataLo - nice.lo < nice.step * 0.5;
  const lo = extend ? nice.lo - nice.step : nice.lo;
  const hi = nice.hi;
  const ticks = extend ? [lo, ...nice.ticks] : nice.ticks;
  const x = (i: number) => PAD.l + (i / Math.max(labels.length - 1, 1)) * (WIDTH - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + ((hi - v) / (hi - lo || 1)) * (HEIGHT - PAD.t - PAD.b);
  const colW = (WIDTH - PAD.l - PAD.r) / Math.max(labels.length - 1, 1);

  const primary = series[0]?.values ?? [];
  const points = primary.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v !== null);
  const maxP = points.reduce((a, b) => (b.v > a.v ? b : a), points[0]);
  const minP = points.reduce((a, b) => (b.v < a.v ? b : a), points[0]);

  const path = (vals: (number | null)[]) =>
    vals
      .map((v, i) => (v === null ? null : `${x(i)},${y(v)}`))
      .filter(Boolean)
      .map((p, i) => `${i ? 'L' : 'M'}${p}`)
      .join(' ');

  return (
    <div className="relative" onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="w-full" role="img" aria-label="12 month trend">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={WIDTH - PAD.r} y1={y(t)} y2={y(t)} stroke="#EEE" />
            <text x={PAD.l - 4} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-gray-500 text-[8.5px]">
              {axisFormat(t)}
            </text>
          </g>
        ))}
        {labels.map((l, i) => (
          <text
            key={l}
            transform={`translate(${x(i)},${HEIGHT - PAD.b + 8}) rotate(-50)`}
            textAnchor="end"
            className="fill-gray-600 text-[8.5px]"
          >
            {l}
          </text>
        ))}
        {hover !== null && (
          <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={HEIGHT - PAD.b} stroke="#53565A" strokeWidth={0.75} strokeDasharray="2 2" />
        )}
        {[...series].reverse().map((s) => (
          <path
            key={s.name}
            d={path(s.values)}
            fill="none"
            stroke={s.color}
            strokeWidth={s === series[0] ? 2.2 : 1.4}
            strokeDasharray={s.dashed ? '4 3' : undefined}
          />
        ))}
        {[maxP, minP]
          .filter((p, i, arr) => p && arr.indexOf(p) === i)
          .map((p) => (
            <g key={p.i}>
              <circle cx={x(p.i)} cy={y(p.v)} r={4} fill="#FFCD00" stroke="#B59525" />
              <text
                x={x(p.i)}
                y={p === maxP ? y(p.v) - 8 : y(p.v) + 14}
                textAnchor="middle"
                className="fill-gray-800 text-[9px] font-semibold tabular-nums"
              >
                {format(p.v)}
              </text>
            </g>
          ))}
        {hover !== null &&
          series.map((s) => {
            const v = s.values[hover];
            return v === null || v === undefined ? null : (
              <circle key={s.name} cx={x(hover)} cy={y(v)} r={3} fill={s.color} stroke="white" strokeWidth={1} />
            );
          })}
        {legendPositions(series, y).map(({ s, ly }) => (
          <text key={s.name} x={WIDTH - PAD.r + 4} y={ly} dominantBaseline="middle" className="text-[8.5px] font-semibold" fill={s.color}>
            {s.name}
          </text>
        ))}
        {/* Hover targets, one per month. */}
        {labels.map((l, i) => (
          <rect
            key={`hit-${l}`}
            x={x(i) - colW / 2}
            y={PAD.t}
            width={colW}
            height={HEIGHT - PAD.t - PAD.b}
            fill="transparent"
            onMouseEnter={() => setHover(i)}
          />
        ))}
      </svg>
      {hover !== null && (
        <div
          role="tooltip"
          className="absolute top-1 z-10 pointer-events-none bg-white border border-gray-300 rounded shadow-md px-2 py-1.5 text-[11px] whitespace-nowrap"
          style={
            x(hover) > WIDTH / 2
              ? { right: `${((WIDTH - x(hover)) / WIDTH) * 100 + 2}%` }
              : { left: `${(x(hover) / WIDTH) * 100 + 2}%` }
          }
        >
          <p className="font-semibold mb-0.5">{labels[hover]}</p>
          {series.map((s) => {
            const v = s.values[hover];
            return (
              <p key={s.name} className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-0.5" style={{ background: s.color }} />
                  {s.name}
                </span>
                <span className="tabular-nums font-semibold">{v === null || v === undefined ? '—' : format(v)}</span>
              </p>
            );
          })}
        </div>
      )}
    </div>
  );
}
