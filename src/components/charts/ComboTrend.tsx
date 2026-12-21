import { useState } from 'react';

import { useElementWidth } from '@/hooks/useElementWidth';
import { axisLabel, compactCurrency, niceTicks } from '@/lib/format';
import { kindOf, useVisualTable } from '@/components/visual/registry';

export interface ComboLine {
  name: string;
  color: string;
  values: (number | null)[];
}

const HEIGHT = 340;
const PAD = { l: 52, r: 56, t: 12, b: 26 };

/**
 * The Financial Summary trend: monthly columns (actual, dark, through the As Of period; plan, light, after it)
 * on the left axis, and running totals as lines on the right axis. Hover a month for every value. Drawn at its
 * on-screen width, so its text is the size of the page's tables (11.5px) at any window width.
 */
export function ComboTrend({
  labels,
  bars,
  actual,
  barName,
  lines,
  format = compactCurrency,
}: {
  labels: string[];
  bars: (number | null)[];
  /** Which bars are actuals (the rest are plan). */
  actual: boolean[];
  barName: string;
  lines: ComboLine[];
  format?: (v: number) => string;
}) {
  useVisualTable({
    columns: ['Period', barName, ...lines.map((l) => l.name)],
    rows: labels.map((l, i) => [l, bars[i], ...lines.map((s) => s.values[i] ?? null)]),
    kind: kindOf(format),
  });
  const [hover, setHover] = useState<number | null>(null);
  const { ref, width } = useElementWidth();
  const WIDTH = Math.max(width, 320);
  if (!labels.length) return <p className="text-xs text-gray-400 p-2">No data for this selection.</p>;

  const scale = (vals: number[]) => {
    const n = niceTicks(Math.min(...vals, 0), Math.max(...vals, 0));
    return { ...n, y: (v: number) => PAD.t + ((n.hi - v) / (n.hi - n.lo || 1)) * (HEIGHT - PAD.t - PAD.b) };
  };
  const left = scale(bars.filter((v): v is number => v !== null));
  const right = scale(lines.flatMap((l) => l.values).filter((v): v is number => v !== null));
  const step = (WIDTH - PAD.l - PAD.r) / labels.length;
  const cx = (i: number) => PAD.l + step * (i + 0.5);
  const path = (vals: (number | null)[]) =>
    vals
      .map((v, i) => (v === null ? null : `${cx(i)},${right.y(v)}`))
      .filter(Boolean)
      .map((p, i) => `${i ? 'L' : 'M'}${p}`)
      .join(' ');

  return (
    <div ref={ref} className="relative" onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width={WIDTH} height={HEIGHT} className="block w-full" role="img" aria-label={`${barName} by period`}>
        {left.ticks.map((t) => (
          <g key={`l${t}`}>
            <line x1={PAD.l} x2={WIDTH - PAD.r} y1={left.y(t)} y2={left.y(t)} stroke="#EEE" />
            <text x={PAD.l - 5} y={left.y(t)} textAnchor="end" dominantBaseline="middle" className="fill-gray-500 text-[11px]">
              {axisLabel('currency', t)}
            </text>
          </g>
        ))}
        {right.ticks.map((t) => (
          <text key={`r${t}`} x={WIDTH - PAD.r + 5} y={right.y(t)} dominantBaseline="middle" className="fill-gray-500 text-[11px]">
            {axisLabel('currency', t)}
          </text>
        ))}
        {bars.map((v, i) => {
          if (v === null) return null;
          const y0 = left.y(0);
          const y1 = left.y(v);
          return (
            <rect
              key={i}
              x={cx(i) - step * 0.36}
              width={step * 0.72}
              y={Math.min(y0, y1)}
              height={Math.max(Math.abs(y1 - y0), 1)}
              fill={actual[i] ? '#666666' : '#CCCCCC'}
              opacity={hover === null || hover === i ? 1 : 0.75}
            />
          );
        })}
        <line x1={PAD.l} x2={WIDTH - PAD.r} y1={left.y(0)} y2={left.y(0)} stroke="#B3B2AC" strokeWidth={0.75} />
        {labels.map((l, i) => (
          <text key={l} x={cx(i)} y={HEIGHT - PAD.b + 15} textAnchor="middle" className="fill-gray-700 text-[11.5px]">
            {l}
          </text>
        ))}
        {lines.map((s) => (
          <g key={s.name}>
            <path d={path(s.values)} fill="none" stroke={s.color} strokeWidth={2} />
            {s.values.map((v, i) => (v === null ? null : <circle key={i} cx={cx(i)} cy={right.y(v)} r={3} fill={s.color} />))}
          </g>
        ))}
        {labels.map((l, i) => (
          <rect key={`hit-${l}`} x={cx(i) - step / 2} y={PAD.t} width={step} height={HEIGHT - PAD.t - PAD.b} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      {hover !== null && (
        <div
          role="tooltip"
          className="absolute top-1 z-10 pointer-events-none bg-white border border-gray-300 rounded shadow-md px-2 py-1.5 text-[11px] whitespace-nowrap"
          style={cx(hover) > WIDTH / 2 ? { right: `${((WIDTH - cx(hover)) / WIDTH) * 100 + 2}%` } : { left: `${(cx(hover) / WIDTH) * 100 + 2}%` }}
        >
          <p className="font-semibold mb-0.5">Period {labels[hover]}</p>
          <Row color={actual[hover] ? '#666666' : '#CCCCCC'} name={`${barName} (${actual[hover] ? 'actual' : 'plan'})`} v={bars[hover]} format={format} />
          {lines.map((s) => (
            <Row key={s.name} color={s.color} name={s.name} v={s.values[hover]} format={format} line />
          ))}
        </div>
      )}
    </div>
  );
}

function Row({ color, name, v, format, line }: { color: string; name: string; v: number | null | undefined; format: (v: number) => string; line?: boolean }) {
  return (
    <p className="flex items-center justify-between gap-3">
      <span className="inline-flex items-center gap-1.5">
        <span className={line ? 'w-2.5 h-0.5' : 'w-2.5 h-2.5'} style={{ background: color }} />
        {name}
      </span>
      <span className="tabular-nums font-semibold">{v === null || v === undefined ? '—' : format(v)}</span>
    </p>
  );
}
