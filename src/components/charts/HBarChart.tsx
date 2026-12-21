import { compactCurrency, fitLabel, twoLines } from '@/lib/format';

import { dim, pointProps, type Selectable } from './selectable';
import { kindOf, useVisualTable } from '@/components/visual/registry';

export interface Bar {
  label: string;
  value: number;
}

/**
 * Horizontal bar chart in the report's style: Summit Ridge yellow, shaded by size,
 * category labels on the left and value labels at the bar end. Clicking a bar
 * selects it for cross-filtering.
 */
export function HBarChart({
  bars,
  format = compactCurrency,
  ...sel
}: { bars: Bar[]; format?: (v: number) => string } & Selectable) {
  useVisualTable({ columns: ['Category', 'Value'], rows: bars.map((b) => [b.label, b.value]), kind: kindOf(format) });
  if (!bars.length) return <p className="text-xs text-gray-400 p-2">No data for this selection.</p>;
  const width = 400;
  const rowH = 22;
  // Room for the longest name (≈5.9px a character at 10.5px), within 110–190px of the 400px chart.
  const labelW = Math.min(Math.max(Math.max(...bars.map((b) => b.label.length)) * 5.9 + 10, 110), 190);
  const plotW = width - labelW - 60;
  const max = Math.max(...bars.map((b) => b.value), 0);
  const min = Math.min(...bars.map((b) => b.value), 0);
  const span = max - min || 1;
  const x = (v: number) => labelW + ((v - min) / span) * plotW;
  const zero = x(0);

  return (
    <svg viewBox={`0 0 ${width} ${bars.length * rowH + 6}`} className="w-full" role="img">
      {bars.map((b, i) => {
        const y = i * rowH + 3;
        const x0 = Math.min(zero, x(b.value));
        const w = Math.max(Math.abs(x(b.value) - zero), 1);
        const shade = 0.35 + 0.65 * (b.value / (max || 1));
        return (
          <g
            key={`${i}:${b.label}`}
            opacity={dim(b.label, sel.selected)}
            {...pointProps(b.label, `${b.label}: ${format(b.value)}`, sel)}
          >
            {/* Full-row hit area so labels and short bars are easy to click. */}
            <rect x={0} y={y} width={width} height={rowH} fill="transparent" />
            {(() => {
              // One line, shrinking to 8.5px; then two lines; the full name is always in the tooltip.
              const fit = fitLabel([[b.label], twoLines(b.label)], labelW - 10, rowH, 10.5, 7.5) ?? { lines: twoLines(b.label), fs: 7.5 };
              const lh = fit.fs * 1.1;
              return (
                <text x={labelW - 6} y={y + rowH / 2 - ((fit.lines.length - 1) * lh) / 2} textAnchor="end" dominantBaseline="middle" className="fill-gray-800" style={{ fontSize: fit.fs }}>
                  {fit.lines.map((l, j) => (
                    <tspan key={j} x={labelW - 6} dy={j ? lh : 0}>
                      {l}
                    </tspan>
                  ))}
                  <title>{b.label}</title>
                </text>
              );
            })()}
            <rect
              x={x0}
              y={y + 3}
              width={w}
              height={rowH - 6}
              rx={2}
              fill={b.value >= 0 ? '#FFCD00' : '#B42318'}
              fillOpacity={b.value >= 0 ? shade : 0.55}
              stroke={b.value >= 0 ? '#E0B400' : '#B42318'}
              strokeWidth={0.5}
            >
              <title>{`${b.label}: ${format(b.value)}`}</title>
            </rect>
            {/* Negative bars sit left of zero, so their label goes right of the axis, clear of the category text. */}
            <text
              x={b.value >= 0 ? x0 + w + 4 : zero + 4}
              y={y + rowH / 2}
              textAnchor="start"
              dominantBaseline="middle"
              className={`text-[9.5px] tabular-nums ${b.value >= 0 ? 'fill-gray-700' : 'fill-neg'}`}
            >
              {format(b.value)}
            </text>
          </g>
        );
      })}
      <line x1={zero} x2={zero} y1={0} y2={bars.length * rowH + 6} stroke="#B3B2AC" strokeWidth={0.75} />
    </svg>
  );
}
