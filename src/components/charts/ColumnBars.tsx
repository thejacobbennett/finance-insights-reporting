import { useElementWidth } from '@/hooks/useElementWidth';
import { compactCurrency, fitLabel, twoLines } from '@/lib/format';

import { dim, pointProps, type Selectable } from './selectable';
import type { Bar } from './HBarChart';
import { kindOf, useVisualTable } from '@/components/visual/registry';

const HEIGHT = 280;
/** Room above the tallest column and below the lowest for value labels, and a band for the category names. */
const PAD = { t: 22, value: 18, names: 40 };

/**
 * Vertical columns in the Financial Analyzer's style: green above zero and red below, shaded by size, with the
 * value beyond each column's end and the category name in a band under the chart. Drawn at its on-screen width,
 * so text keeps the page's size. Clicking a column selects it for cross-filtering.
 */
export function ColumnBars({ bars, format = compactCurrency, ...sel }: { bars: Bar[]; format?: (v: number) => string } & Selectable) {
  useVisualTable({ columns: ['Category', 'Value'], rows: bars.map((b) => [b.label, b.value]), kind: kindOf(format) });
  const { ref, width } = useElementWidth();
  const W = Math.max(width, 320);
  if (!bars.length) return <p className="text-xs text-gray-400 p-2">No data for this selection.</p>;
  const max = Math.max(...bars.map((b) => b.value), 0);
  const min = Math.min(...bars.map((b) => b.value), 0);
  const plotTop = PAD.t;
  const plotBottom = HEIGHT - PAD.names - (min < 0 ? PAD.value : 4);
  const y = (v: number) => plotTop + ((max - v) / (max - min || 1)) * (plotBottom - plotTop);
  const step = W / bars.length;
  const zero = y(0);
  const valueFs = Math.min(11.5, Math.max(9, step / 8));

  return (
    <div ref={ref}>
      <svg viewBox={`0 0 ${W} ${HEIGHT}`} width={W} height={HEIGHT} className="block w-full" role="img">
        {bars.map((b, i) => {
          const x = step * i;
          const top = Math.min(zero, y(b.value));
          const h = Math.max(Math.abs(y(b.value) - zero), 1);
          const pos = b.value >= 0;
          const shade = 0.45 + 0.55 * (pos ? b.value / (max || 1) : b.value / (min || -1));
          const fit = fitLabel([[b.label], twoLines(b.label)], step - 10, PAD.names - 8, 11.5, 8) ?? { lines: twoLines(b.label), fs: 8 };
          const lh = fit.fs * 1.15;
          return (
            <g key={`${i}:${b.label}`} opacity={dim(b.label, sel.selected)} {...pointProps(b.label, `${b.label}: ${format(b.value)}`, sel)}>
              <rect x={x} y={0} width={step} height={HEIGHT} fill="transparent" />
              <rect x={x + step * 0.14} y={top} width={step * 0.72} height={h} fill={pos ? '#5E9459' : '#C8513F'} fillOpacity={shade}>
                <title>{`${b.label}: ${format(b.value)}`}</title>
              </rect>
              <text x={x + step / 2} y={pos ? top - 5 : top + h + valueFs + 2} textAnchor="middle" className="fill-gray-800 tabular-nums" style={{ fontSize: valueFs }}>
                {format(b.value)}
              </text>
              <text x={x + step / 2} y={HEIGHT - PAD.names + 6 + fit.fs} textAnchor="middle" className="fill-gray-700" style={{ fontSize: fit.fs }}>
                {fit.lines.map((l, j) => (
                  <tspan key={j} x={x + step / 2} dy={j ? lh : 0}>
                    {l}
                  </tspan>
                ))}
                <title>{b.label}</title>
              </text>
            </g>
          );
        })}
        <line x1={0} x2={W} y1={zero} y2={zero} stroke="#53565A" strokeWidth={1} />
        <line x1={0} x2={W} y1={HEIGHT - PAD.names} y2={HEIGHT - PAD.names} stroke="#E5E5E5" strokeWidth={1} />
      </svg>
    </div>
  );
}
