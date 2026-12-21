import type { KeyboardEvent } from 'react';

import { useElementWidth } from '@/hooks/useElementWidth';
import { compactCurrency } from '@/lib/format';

import type { Bar } from './HBarChart';
import { kindOf, useVisualTable } from '@/components/visual/registry';

const ROW = 40;
const LABEL_W = 130;

/**
 * The Financial Analyzer's Revenue & Expense Summary: one horizontal bar per line from a shared zero, revenue
 * (positive) dark and costs (negative) light, with the signed value inside or beside the bar. Drawn at its
 * on-screen width. Clicking a line with lines beneath it drills into them.
 */
export function SignedBars({ bars, format = compactCurrency, onDrill }: { bars: Bar[]; format?: (v: number) => string; onDrill?: (label: string) => void }) {
  useVisualTable({ columns: ['Line', 'Value'], rows: bars.map((b) => [b.label, b.value]), kind: kindOf(format) });
  const { ref, width } = useElementWidth();
  const WIDTH = Math.max(width, 280);
  if (!bars.length) return <p className="text-xs text-gray-400 p-2">No data for this selection.</p>;
  const max = Math.max(...bars.map((b) => b.value), 0);
  const min = Math.min(...bars.map((b) => b.value), 0);
  const plot = WIDTH - LABEL_W - 8;
  const x = (v: number) => LABEL_W + ((v - min) / (max - min || 1)) * plot;
  const zero = x(0);
  const signed = (v: number) => `${v >= 0 ? '+' : '-'}${format(Math.abs(v)).replace(/^-/, '')}`;

  return (
    <div ref={ref}>
    <svg viewBox={`0 0 ${WIDTH} ${bars.length * ROW + 4}`} width={WIDTH} height={bars.length * ROW + 4} className="block w-full" role="img">
      {bars.map((b, i) => {
        const y = i * ROW + 2;
        const x0 = Math.min(zero, x(b.value));
        const w = Math.max(Math.abs(x(b.value) - zero), 1);
        const inside = w > 64;
        const pos = b.value >= 0;
        return (
          <g
            key={b.label}
            {...(onDrill && {
              role: 'button',
              tabIndex: 0,
              className: 'cursor-pointer outline-none focus-visible:outline-2 focus-visible:outline-[#53565A]',
              onClick: () => onDrill(b.label),
              onKeyDown: (e: KeyboardEvent) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onDrill(b.label)),
              'aria-label': `Drill into ${b.label}`,
            })}
          >
            <rect x={0} y={y} width={WIDTH} height={ROW} fill="transparent" />
            <text x={LABEL_W - 8} y={y + ROW / 2} textAnchor="end" dominantBaseline="middle" className="fill-gray-800 text-[11.5px] font-semibold">
              {b.label}
            </text>
            <rect x={x0} y={y + 6} width={w} height={ROW - 12} fill={pos ? '#555555' : '#CCCCCC'}>
              <title>{`${b.label}: ${signed(b.value)}`}</title>
            </rect>
            <text
              x={inside ? (pos ? x0 + w - 6 : x0 + 6) : pos ? x0 + w + 4 : x0 - 4}
              y={y + ROW / 2}
              textAnchor={inside === pos ? 'end' : 'start'}
              dominantBaseline="middle"
              className={`text-[11px] tabular-nums ${inside && pos ? 'fill-white' : 'fill-gray-800'}`}
            >
              {signed(b.value)}
            </text>
          </g>
        );
      })}
    </svg>
    </div>
  );
}
