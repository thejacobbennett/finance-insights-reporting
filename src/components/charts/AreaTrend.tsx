import { useElementWidth } from '@/hooks/useElementWidth';
import { compactCurrency, niceTicks } from '@/lib/format';

import { dim, pointProps, type Selectable } from './selectable';
import { kindOf, useVisualTable } from '@/components/visual/registry';

export interface AreaPoint {
  /** Selection key, e.g. "2026-09". */
  key: string;
  /** Under the point (the period number). */
  label: string;
  /** Under the labels, once per run (the fiscal year). */
  group: string;
  value: number | null;
}

const HEIGHT = 260;
const PAD = { l: 44, r: 14, t: 18, b: 36 };

/**
 * The Financial Analyzer's 12 month trend: a shaded line with every month's value labelled, months under the
 * axis and fiscal years beneath them. Drawn at its on-screen width. Clicking a month selects it for cross-filtering.
 */
export function AreaTrend({ points, format = compactCurrency, axisFormat = compactCurrency, ...sel }: { points: AreaPoint[]; format?: (v: number) => string; axisFormat?: (v: number) => string } & Selectable) {
  useVisualTable({ columns: ['Year', 'Period', 'Value'], rows: points.map((p) => [p.group, p.label, p.value]), kind: kindOf(format) });
  const { ref, width } = useElementWidth();
  const WIDTH = Math.max(width, 280);
  const vals = points.map((p) => p.value).filter((v): v is number => v !== null);
  if (!vals.length) return <p className="text-xs text-gray-400 p-2">No data for this selection.</p>;
  const nice = niceTicks(Math.min(...vals), Math.max(...vals));
  const y = (v: number) => PAD.t + ((nice.hi - v) / (nice.hi - nice.lo || 1)) * (HEIGHT - PAD.t - PAD.b);
  const step = (WIDTH - PAD.l - PAD.r) / points.length;
  const x = (i: number) => PAD.l + step * (i + 0.5);
  const known = points.map((p, i) => ({ ...p, i })).filter((p): p is AreaPoint & { i: number; value: number } => p.value !== null);
  const line = known.map((p, j) => `${j ? 'L' : 'M'}${x(p.i)},${y(p.value)}`).join(' ');
  const base = y(Math.max(nice.lo, Math.min(0, nice.hi)));
  const area = known.length ? `${line} L${x(known[known.length - 1].i)},${base} L${x(known[0].i)},${base} Z` : '';
  // Fiscal-year runs under the months.
  const groups = points.reduce<{ group: string; from: number; to: number }[]>((acc, p, i) => {
    const last = acc[acc.length - 1];
    if (last && last.group === p.group) last.to = i;
    else acc.push({ group: p.group, from: i, to: i });
    return acc;
  }, []);

  return (
    <div ref={ref}>
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width={WIDTH} height={HEIGHT} className="block w-full" role="img" aria-label="12 month trend">
      {nice.ticks.map((t) => (
        <g key={t}>
          <line x1={PAD.l} x2={WIDTH - PAD.r} y1={y(t)} y2={y(t)} stroke="#EEE" />
          <text x={PAD.l - 4} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-gray-500 text-[10.5px]">
            {axisFormat(t)}
          </text>
        </g>
      ))}
      <path d={area} fill="#B3B2AC" fillOpacity={0.25} />
      <path d={line} fill="none" stroke="#9A9A9A" strokeWidth={2} />
      {points.map((p, i) => (
        <g key={p.key} opacity={dim(p.key, sel.selected)} {...pointProps(p.key, `${p.group} period ${p.label}: ${p.value === null ? '—' : format(p.value)}`, sel)}>
          <rect x={x(i) - step / 2} y={PAD.t} width={step} height={HEIGHT - PAD.t - PAD.b} fill="transparent" />
          {p.value !== null && (
            <>
              <circle cx={x(i)} cy={y(p.value)} r={3} fill="#9A9A9A" stroke="white" strokeWidth={1} />
              <text x={x(i)} y={y(p.value) + (i % 2 ? 13 : -7)} textAnchor="middle" className="fill-gray-800 text-[11px] tabular-nums">
                {format(p.value)}
              </text>
            </>
          )}
          <text x={x(i)} y={HEIGHT - PAD.b + 12} textAnchor="middle" className="fill-gray-700 text-[11px]">
            {p.label}
          </text>
        </g>
      ))}
      {groups.map((g, k) => (
        <g key={`${g.group}-${g.from}`}>
          {k > 0 && <line x1={x(g.from) - step / 2} x2={x(g.from) - step / 2} y1={HEIGHT - PAD.b} y2={HEIGHT - 2} stroke="#CCC" />}
          <text x={(x(g.from) + x(g.to)) / 2} y={HEIGHT - 6} textAnchor="middle" className="fill-gray-600 text-[11px]">
            {g.group}
          </text>
        </g>
      ))}
    </svg>
    </div>
  );
}
