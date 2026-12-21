import { useLayoutEffect, useRef, useState } from 'react';

import { labelsFit, slantReach } from '@/components/charts/axisLabels';
import { SlantLabel } from '@/components/charts/SlantLabel';
import { useVisualTable } from '@/components/visual/registry';
import { niceTicks } from '@/lib/format';
import type { ValueUnit } from '@/services/explore/catalog';
import { fmtValue, SERIES_MAX } from '@/services/explore/format';

export type ChartKind = 'column' | 'bar' | 'stacked' | 'line';

export interface ChartSeries {
  name: string;
  values: (number | null)[];
}

const color = (i: number) => `var(--ss-${(i % SERIES_MAX) + 1})`;

/**
 * Column / bar / stacked column / line chart for the Explore page: one value axis, categories along the
 * other, at most eight series (the page folds the rest into "Other"). Hover a category for every series'
 * value; the data behind the chart is registered for the visual's table view and Excel export.
 */
export function ExploreChart({ kind, categories, series, unit, title }: { kind: ChartKind; categories: string[]; series: ChartSeries[]; unit: ValueUnit; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [hover, setHover] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(320, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useVisualTable({
    title,
    columns: ['', ...series.map((s) => s.name)],
    rows: categories.map((c, i) => [c, ...series.map((s) => s.values[i] ?? null)]),
    kind: unit === 'ratio' || unit === 'points' ? 'number' : unit,
  });

  const horizontal = kind === 'bar';
  const stacked = kind === 'stacked';
  const n = categories.length;
  // Value range: stacked bars stack positives up and negatives down.
  let lo = 0;
  let hi = 0;
  categories.forEach((_, i) => {
    if (stacked) {
      let pos = 0;
      let neg = 0;
      series.forEach((s) => ((s.values[i] ?? 0) >= 0 ? (pos += s.values[i] ?? 0) : (neg += s.values[i] ?? 0)));
      hi = Math.max(hi, pos);
      lo = Math.min(lo, neg);
    } else series.forEach((s) => ((hi = Math.max(hi, s.values[i] ?? 0)), (lo = Math.min(lo, s.values[i] ?? 0))));
  });
  if (kind === 'line' && lo > 0) lo = Math.min(...series.flatMap((s) => s.values.filter((v): v is number => v !== null)), hi);
  const ticks = niceTicks(lo, hi === lo ? lo + 1 : hi, 5);
  const fs = 10.5;

  if (horizontal) {
    const labelW = Math.min(240, Math.max(90, Math.max(...categories.map((c) => c.length)) * fs * 0.56 + 8));
    const rowH = Math.max(18, series.length * 12 + 8);
    const m = { l: labelW, r: 56, t: 6, b: 22 };
    const h = m.t + m.b + n * rowH;
    const plotW = width - m.l - m.r;
    const x = (v: number) => m.l + ((v - ticks.lo) / (ticks.hi - ticks.lo)) * plotW;
    const barH = (rowH - 6) / series.length;
    return (
      <div ref={box} className="explore-viz relative w-full" onMouseLeave={() => setHover(null)}>
        <svg width={width} height={h} role="img" aria-label={title} className="block">
          {ticks.ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={m.t} y2={h - m.b} stroke="var(--ss-grid)" strokeWidth={t === 0 ? 1 : 0.6} />
              <text x={x(t)} y={h - 6} textAnchor="middle" fontSize={fs - 1} fill="var(--ss-axis)">
                {fmtValue(unit, t, true)}
              </text>
            </g>
          ))}
          {categories.map((c, i) => {
            const y0 = m.t + i * rowH;
            return (
              <g key={i} onMouseEnter={() => setHover(i)}>
                <rect x={0} y={y0} width={width} height={rowH} fill={hover === i ? 'var(--ss-hover)' : 'transparent'} />
                <text x={m.l - 6} y={y0 + rowH / 2 + 3.5} textAnchor="end" fontSize={fs} fill="var(--ss-text)">
                  <title>{c}</title>
                  {c.length > 40 ? `${c.slice(0, 39)}…` : c}
                </text>
                {series.map((s, k) => {
                  const v = s.values[i];
                  if (v === null || v === undefined) return null;
                  const a = x(Math.min(0, v));
                  const b = x(Math.max(0, v));
                  return <rect key={k} x={a} y={y0 + 3 + k * barH} width={Math.max(1, b - a)} height={Math.max(2, barH - 2)} rx={2} fill={color(k)} />;
                })}
                {series.length === 1 && series[0].values[i] !== null && (
                  <text x={x(Math.max(0, series[0].values[i]!)) + 4} y={y0 + rowH / 2 + 3.5} fontSize={fs - 1} fill="var(--ss-axis)">
                    {fmtValue(unit, series[0].values[i], true)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        <Tip hover={hover} categories={categories} series={series} unit={unit} pos={hover === null ? 0 : m.t + hover * rowH + rowH} horizontal />
      </div>
    );
  }

  const band = (width - 64) / Math.max(1, n);
  const flat = labelsFit(categories, band, fs, 1); // drawn on one line
  const reach = flat ? 0 : Math.max(...categories.map((c) => slantReach(c, fs)));
  const m = { l: 60, r: 12, t: 10, b: flat ? 34 : reach + 14 };
  const plotH = 260;
  const h = m.t + plotH + m.b;
  const plotW = width - m.l - m.r;
  const bw = plotW / Math.max(1, n);
  const y = (v: number) => m.t + plotH - ((v - ticks.lo) / (ticks.hi - ticks.lo)) * plotH;
  const cx = (i: number) => m.l + bw * i + bw / 2;
  const groupW = Math.min(bw * 0.72, 18 * (stacked || kind === 'line' ? 1 : series.length) + 12);

  return (
    <div ref={box} className="explore-viz relative w-full" onMouseLeave={() => setHover(null)}>
      <svg width={width} height={h} role="img" aria-label={title} className="block">
        {ticks.ticks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={width - m.r} y1={y(t)} y2={y(t)} stroke="var(--ss-grid)" strokeWidth={t === 0 ? 1 : 0.6} />
            <text x={m.l - 6} y={y(t) + 3.5} textAnchor="end" fontSize={fs - 1} fill="var(--ss-axis)">
              {fmtValue(unit, t, true)}
            </text>
          </g>
        ))}
        {categories.map((c, i) => (
          <g key={i} onMouseEnter={() => setHover(i)}>
            <rect x={m.l + bw * i} y={m.t} width={bw} height={plotH} fill={hover === i ? 'var(--ss-hover)' : 'transparent'} />
            {flat ? (
              <text x={cx(i)} y={m.t + plotH + 14} textAnchor="middle" fontSize={fs} fill="var(--ss-text)">
                {c}
              </text>
            ) : (
              <SlantLabel label={c} x={cx(i)} y={m.t + plotH + 10} fontSize={fs} fill="var(--ss-text)" />
            )}
            {kind !== 'line' &&
              (stacked
                ? (() => {
                    let pos = 0;
                    let neg = 0;
                    return series.map((s, k) => {
                      const v = s.values[i] ?? 0;
                      if (!v) return null;
                      const base = v >= 0 ? pos : neg;
                      if (v >= 0) pos += v;
                      else neg += v;
                      const a = y(base);
                      const b = y(base + v);
                      // 2px surface gap between stacked segments.
                      return <rect key={k} x={cx(i) - groupW / 2} y={Math.min(a, b) + 1} width={groupW} height={Math.max(1, Math.abs(b - a) - 2)} rx={2} fill={color(k)} />;
                    });
                  })()
                : series.map((s, k) => {
                    const v = s.values[i];
                    if (v === null || v === undefined) return null;
                    const w = groupW / series.length;
                    return (
                      <rect key={k} x={cx(i) - groupW / 2 + k * w + 1} y={Math.min(y(0), y(v))} width={Math.max(1, w - 2)} height={Math.max(1, Math.abs(y(v) - y(0)))} rx={2} fill={color(k)} />
                    );
                  }))}
          </g>
        ))}
        {kind === 'line' &&
          series.map((s, k) => {
            const pts = s.values.map((v, i) => (v === null ? null : ([cx(i), y(v)] as const)));
            const d = pts.reduce((acc, p, i) => (p ? `${acc}${acc && pts[i - 1] ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}` : acc), '');
            return (
              <g key={k} pointerEvents="none">
                <path d={d} fill="none" stroke={color(k)} strokeWidth={2} strokeLinejoin="round" />
                {hover !== null && pts[hover] && <circle cx={pts[hover]![0]} cy={pts[hover]![1]} r={4} fill={color(k)} stroke="var(--ss-surface)" strokeWidth={2} />}
              </g>
            );
          })}
        {kind === 'line' && hover !== null && <line x1={cx(hover)} x2={cx(hover)} y1={m.t} y2={m.t + plotH} stroke="var(--ss-axis)" strokeWidth={0.8} strokeDasharray="3 3" pointerEvents="none" />}
      </svg>
      <Tip hover={hover} categories={categories} series={series} unit={unit} pos={hover === null ? 0 : cx(hover)} />
    </div>
  );
}

function Tip({ hover, categories, series, unit, pos, horizontal }: { hover: number | null; categories: string[]; series: ChartSeries[]; unit: ValueUnit; pos: number; horizontal?: boolean }) {
  if (hover === null) return null;
  const style = horizontal ? { top: pos + 4, left: '40%' } : { top: 8, left: pos + 12 };
  return (
    <div
      className="pointer-events-none absolute z-10 min-w-[160px] max-w-[280px] rounded-md border border-line bg-white px-2.5 py-1.5 text-[11px] shadow-lg"
      style={{ ...style, transform: !horizontal && pos > 500 ? 'translateX(calc(-100% - 24px))' : undefined }}
    >
      <div className="font-semibold text-ink mb-1">{categories[hover]}</div>
      {series.map((s, k) => (
        <div key={k} className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: color(k) }} />
          <span className="text-muted truncate">{s.name}</span>
          <span className="ml-auto tabular-nums text-ink">{fmtValue(unit, s.values[hover])}</span>
        </div>
      ))}
    </div>
  );
}

export function ChartLegend({ names }: { names: string[] }) {
  if (names.length < 2) return null;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-700 mb-2">
      {names.map((n, k) => (
        <span key={n} className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm" style={{ background: color(k) }} />
          {n}
        </span>
      ))}
    </div>
  );
}
