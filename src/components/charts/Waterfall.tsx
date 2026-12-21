import { axisLabel, compactCurrency, niceTicks } from '@/lib/format';

import { labelsFit, slantPadLeft, slantReach } from './axisLabels';
import { SlantLabel } from './SlantLabel';
import { dim, pointProps, type Selectable } from './selectable';
import { kindOf, useVisualTable } from '@/components/visual/registry';

export interface Step {
  /** Value a click selects (an AccountTypeName). */
  key: string;
  /** Axis label. */
  label: string;
  value: number;
  /** Running total bar (Gross Profit, Operating Income, …): drawn from zero in grey. */
  total?: boolean;
  /** False for a bar that can't be clicked (e.g. D&A, which isn't an account). */
  selectable?: boolean;
  /** Extra hover text, e.g. how the bar is derived. */
  note?: string;
}

const UP = '#5E9459';
const DOWN = '#C8513F';
const TOTAL = '#8A8E93';
/** Room for a value label under the lowest bar, between the plot and the axis names. */
const LABEL_GAP = 12;

/** Bar label: $1.44bn, $52.3M, and decreases in parentheses like the matrix: ($998.0M). */
function short(v: number): string {
  const a = Math.abs(v);
  const s = a >= 1e9 ? `$${(a / 1e9).toFixed(2)}bn` : a >= 1e6 ? `$${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `$${(a / 1e3).toFixed(1)}K` : `$${a.toFixed(0)}`;
  return v < 0 ? `(${s})` : s;
}

/**
 * P&L waterfall: each account step floats from the running total (green up,
 * red down), and each subtotal — Gross Profit, Operating Income, Net Income
 * Before Taxes, Net Income — stands from zero as a grey total bar. Clicking a
 * bar selects that account for cross-filtering.
 */
export function Waterfall({
  steps,
  height = 168,
  width = 400,
  format = short,
  axisFormat = (v: number) => axisLabel('currency', v),
  rotateLabels = false,
  lowerIsBetter = false,
  textSize = 8.5,
  ...sel
}: {
  steps: Step[];
  height?: number;
  width?: number;
  format?: (v: number) => string;
  axisFormat?: (v: number) => string;
  /**
   * Axis labels slanted at 45° in a smaller font, so long names (companies, profit centers) show in full.
   * Without it, names are slanted only when they don't fit flat under their bars.
   */
  rotateLabels?: boolean;
  /** Costs: an increase is red and a decrease green. */
  lowerIsBetter?: boolean;
  /** Label size in chart units (8.5 by default). With `width` set to the drawn width, this is the size on screen. */
  textSize?: number;
} & Selectable) {
  useVisualTable({ columns: ['Step', 'Value'], rows: steps.map((s) => [s.total ? `${s.label} (total)` : s.label, s.value]), kind: kindOf(format) });
  if (!steps.length) return <p className="text-xs text-gray-400 p-2">No data for this selection.</p>;
  // Many bars in a narrow chart: smaller labels so neighbours don't collide.
  const dense = (width - 44) / steps.length < 40;
  const fsPx = dense ? textSize - 1 : textSize;
  const fs = { fontSize: fsPx };
  // Names that won't wrap into two lines under their bar (or have a word wider than it) are slanted instead.
  const slant = rotateLabels || !labelsFit(steps.map((s) => s.label), (width - 44) / steps.length, fsPx, 2);
  // Slanted names: the chart grows downward by the longest name's reach, so the bars keep their height,
  // and the left margin makes room for the names that reach past the left edge.
  const reach = slant ? Math.max(...steps.map((s) => slantReach(s.label, textSize - 0.5))) : 0;
  const pad = { l: slant ? slantPadLeft(steps.map((s) => s.label), textSize - 0.5, { width, right: 4, min: 40, dx: 3 }) : 40, r: 4, t: textSize + 5.5, b: slant ? reach + 14 : Math.round(textSize * 2.4 + 5.5) };
  const fullH = height + pad.b - Math.round(textSize * 2.4 + 5.5);
  // Red labels mark the unfavourable direction: decreases, or for costs (lowerIsBetter) increases; totals only when negative.
  const bad = (s: Step) => (s.total ? s.value < 0 : lowerIsBetter ? s.value > 0 : s.value < 0);
  let run = 0;
  const bars = steps.map((s) => {
    if (s.total) {
      run = s.value;
      return { ...s, start: 0, end: s.value };
    }
    const start = run;
    run += s.value;
    return { ...s, start, end: run };
  });
  // Y axis on round numbers ($0, $500M, $1bn…).
  const { ticks, lo, hi } = niceTicks(
    Math.min(0, ...bars.flatMap((b) => [b.start, b.end])),
    Math.max(0, ...bars.flatMap((b) => [b.start, b.end]))
  );
  // Labels of decreases sit under their bar; keep a band for them above the axis names so they never collide.
  const gap = bars.some((b) => b.value < 0) ? LABEL_GAP + textSize - 8.5 : 0;
  const y = (v: number) => pad.t + ((hi - v) / (hi - lo || 1)) * (fullH - pad.t - pad.b - gap);
  const bw = (width - pad.l - pad.r) / bars.length;
  const barW = bw * 0.7;

  return (
    <svg viewBox={`0 0 ${width} ${fullH}`} className="w-full" role="img">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? '#C9C7BF' : '#EEE'} />
          <text x={pad.l - 4} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-gray-500" style={{ fontSize: textSize }}>
            {axisFormat(t)}
          </text>
        </g>
      ))}
      {bars.map((b, i) => {
        const top = y(Math.max(b.start, b.end));
        const bottom = y(Math.min(b.start, b.end));
        const h = Math.max(bottom - top, 1);
        const cx = pad.l + i * bw + bw / 2;
        const fill = b.total ? TOTAL : b.value >= 0 !== lowerIsBetter ? UP : DOWN;
        // Decreases (and negative totals) are labelled under the bar, everything else above it.
        const below = b.value < 0;
        const next = bars[i + 1];
        return (
          <g
            key={`${b.key}-${i}`}
            opacity={dim(b.key, sel.selected)}
            {...(b.selectable === false ? {} : pointProps(b.key, `${b.label}: ${compactCurrency(b.value)}`, sel))}
          >
            <rect x={cx - bw / 2} y={pad.t} width={bw} height={fullH - pad.t} fill="transparent" />
            {/* Connector from this bar's end to where the next one starts. */}
            {next && (
              <line
                x1={cx + barW / 2}
                x2={cx + bw - barW / 2}
                y1={y(b.end)}
                y2={y(b.end)}
                stroke="#B3B2AC"
                strokeWidth={0.75}
                strokeDasharray="2 2"
              />
            )}
            <rect x={cx - barW / 2} y={top} width={barW} height={h} rx={1.5} fill={fill}>
              <title>{`${b.label}: ${compactCurrency(b.value)}${b.note ? `
${b.note}` : ''}`}</title>
            </rect>
            <text
              x={cx}
              y={below ? bottom + textSize + 0.5 : top - 3.5}
              textAnchor="middle"
              style={fs}
              className={`tabular-nums ${b.total ? 'font-bold' : ''} ${bad(b) ? 'fill-neg' : 'fill-gray-800'}`}
            >
              {format(b.value)}
            </text>
            {slant ? (
              <SlantLabel
                label={b.label}
                x={cx + 3}
                y={fullH - pad.b + 9}
                style={{ fontSize: textSize - 0.5 }}
                className={`${b.total ? 'font-bold fill-ink' : 'fill-gray-700'}`}
              />
            ) : (
              <foreignObject x={cx - bw / 2} y={fullH - pad.b + 3} width={bw} height={pad.b - 3}>
                <p style={fs} className={`leading-[1.15] text-center ${b.total ? 'font-bold text-ink' : 'text-gray-700'}`}>{b.label}</p>
              </foreignObject>
            )}
          </g>
        );
      })}
    </svg>
  );
}
