/**
 * Charts for the Overview / CFO pages, in the dashboards' palette: green up,
 * red down, grey totals, blue-slate actuals, grey prior year.
 */
import { useId } from 'react';

import { axisLabel, fitFont, fitLabel, niceTicks, twoLines } from '@/lib/format';
import { money, short } from '@/lib/finance';
import { kindOf, useVisualTable } from '@/components/visual/registry';

export const UP = '#5E9459';
export const DOWN = '#C8513F';
export const TOTAL = '#8A8E93';
export const ACTUAL = '#3A506B';
export const PRIOR = '#B3B2AC';

export interface HStep {
  label: string;
  value: number;
  /** Running-total bar from zero (Gross Profit, Closing Balance…). */
  total?: boolean;
  /** A total shown apart from the running sum (e.g. EBITDA under Net Income). */
  standalone?: boolean;
}

/** Horizontal waterfall, top to bottom: steps float from the running total, totals stand from zero. */
export function HWaterfall({ steps, format = short, labelWidth = 118 }: { steps: HStep[]; format?: (v: number) => string; labelWidth?: number }) {
  useVisualTable({ columns: ['Line', 'Value'], rows: steps.map((s) => [s.label, s.value]), kind: kindOf(format) });
  if (!steps.length) return <p className="text-xs text-gray-400 p-2">No data for this selection.</p>;
  const W = 400;
  const rowH = 19;
  const gapBefore = (s: HStep) => (s.standalone ? 8 : 0);
  const H = steps.reduce((h, s) => h + rowH + gapBefore(s), 6);
  let run = 0;
  const bars = steps.map((s) => {
    if (s.standalone) return { ...s, start: 0, end: s.value };
    if (s.total) {
      run = s.value;
      return { ...s, start: 0, end: s.value };
    }
    const start = run;
    run += s.value;
    return { ...s, start, end: run };
  });
  const lo = Math.min(0, ...bars.flatMap((b) => [b.start, b.end]));
  const hi = Math.max(0, ...bars.flatMap((b) => [b.start, b.end]));
  const plot = { l: labelWidth + 6, r: W - 52 };
  const x = (v: number) => plot.l + ((v - lo) / (hi - lo || 1)) * (plot.r - plot.l);
  let y = 3;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img">
      <line x1={x(0)} x2={x(0)} y1={0} y2={H} stroke="#C9C7BF" strokeWidth={0.75} />
      {bars.map((b, i) => {
        y += gapBefore(b);
        const top = y;
        y += rowH;
        const x0 = x(Math.min(b.start, b.end));
        const w = Math.max(Math.abs(x(b.end) - x(b.start)), 1);
        const fill = b.total || b.standalone ? TOTAL : b.value >= 0 ? UP : DOWN;
        const labelX = Math.max(x(b.start), x(b.end)) + 4;
        return (
          <g key={`${b.label}-${i}`}>
            <text x={labelWidth} y={top + rowH / 2} textAnchor="end" dominantBaseline="middle" className={`text-[9.5px] ${b.total || b.standalone ? 'font-bold fill-ink' : 'fill-gray-700'}`}>
              {b.label}
            </text>
            <rect x={x0} y={top + 3} width={w} height={rowH - 6} rx={1.5} fill={fill} fillOpacity={b.total || b.standalone ? 0.85 : 1}>
              <title>{`${b.label}: ${money(b.value)}`}</title>
            </rect>
            <text x={labelX} y={top + rowH / 2} dominantBaseline="middle" className={`text-[9px] tabular-nums ${b.total || b.standalone ? 'font-bold' : ''} ${b.value < 0 ? 'fill-neg' : 'fill-gray-800'}`}>
              {format(b.value)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export interface Column {
  label: string;
  value: number | null;
  /** 'actual' is solid slate, 'prior' grey, 'target' (budget) an outlined bar, 'plan' an outlined Summit Ridge-yellow bar. */
  tone: 'actual' | 'prior' | 'target' | 'plan';
}

/** Side-by-side columns (e.g. Actual PY · Actual · Budget) with value labels. */
export function CompareColumns({
  columns,
  height = 150,
  width = 340,
  format = short,
  compareTo,
  onCompare,
}: {
  columns: Column[];
  height?: number;
  /** Drawing width in chart units (text stays 9–10 units): match the rendered width to keep text at reading size. */
  width?: number;
  format?: (v: number) => string;
  /** Label of the column Actual is measured against (dotted guides, arrow and change beside the bars; green when Actual is ahead, red when behind). */
  compareTo?: string;
  /** Clicking a comparison column selects it. */
  onCompare?: (label: string) => void;
}) {
  useVisualTable({ columns: ['', 'Value'], rows: columns.map((c) => [c.label, c.value]), kind: kindOf(format) });
  const marker = useId();
  const W = width;
  const gutter = compareTo ? 62 : 0;
  const P = { t: 16, b: 18 };
  const vals = columns.map((c) => c.value ?? 0);
  const lo = Math.min(0, ...vals);
  const hi = Math.max(0, ...vals) * 1.04 || 1;
  // A negative column's label sits under it: leave a band for it above the axis names.
  const gap = lo < 0 ? 13 : 0;
  const y = (v: number) => P.t + ((hi - v) / (hi - lo || 1)) * (height - P.t - P.b - gap);
  const cw = (W - gutter) / columns.length;
  const bw = Math.min(cw * 0.5, 58);
  const cxOf = (i: number) => i * cw + cw / 2;

  const ai = columns.findIndex((c) => c.tone === 'actual');
  const ti = compareTo ? columns.findIndex((c) => c.label === compareTo) : -1;
  const actual = ai >= 0 ? columns[ai].value : null;
  const base = ti >= 0 ? columns[ti].value : null;
  const d = actual !== null && base !== null ? actual - base : null;
  const color = d === null || Math.abs(d) < 0.5 ? '#6B6A66' : d >= 0 ? '#1F7A4D' : '#B42318';
  const ax = W - gutter + 12;

  return (
    <svg viewBox={`0 0 ${W} ${height}`} className="w-full" role="img">
      <line x1={0} x2={W - gutter} y1={y(0)} y2={y(0)} stroke="#C9C7BF" strokeWidth={0.75} />
      {columns.map((c, i) => {
        const cx = cxOf(i);
        const v = c.value ?? 0;
        const top = y(Math.max(v, 0));
        const h = Math.max(Math.abs(y(v) - y(0)), 1);
        const selectable = !!onCompare && c.tone !== 'actual';
        const selected = c.label === compareTo;
        return (
          <g
            key={c.label}
            {...(selectable
              ? {
                  role: 'button',
                  tabIndex: 0,
                  'aria-pressed': selected,
                  'aria-label': `Compare actual with ${c.label}`,
                  className: 'cursor-pointer outline-none',
                  onClick: () => onCompare!(c.label),
                  onKeyDown: (e: React.KeyboardEvent) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onCompare!(c.label)),
                }
              : {})}
            opacity={compareTo && !selected && c.tone !== 'actual' ? 0.55 : 1}
          >
            {selectable && <rect x={cx - cw / 2} y={0} width={cw} height={height} fill="transparent" />}
            <rect
              x={cx - bw / 2}
              y={top}
              width={bw}
              height={h}
              rx={2}
              fill={c.tone === 'actual' ? ACTUAL : c.tone === 'prior' ? PRIOR : c.tone === 'plan' ? '#FDF3CF' : '#FFFFFF'}
              stroke={selected ? '#1c1c1c' : c.tone === 'target' ? '#1c1c1c' : c.tone === 'plan' ? '#B38600' : 'none'}
              strokeDasharray={!selected && (c.tone === 'target' || c.tone === 'plan') ? '3 2' : undefined}
              strokeWidth={selected ? 1.6 : 1}
            >
              <title>{`${c.label}: ${c.value === null ? '—' : money(c.value)}${selectable ? ' — click to compare' : ''}`}</title>
            </rect>
            <text x={cx} y={v >= 0 ? top - 4 : y(v) + 10} textAnchor="middle" className={`text-[10px] font-bold tabular-nums ${v < 0 ? 'fill-neg' : 'fill-ink'}`}>
              {c.value === null ? '—' : format(v)}
            </text>
            <text x={cx} y={height - 4} textAnchor="middle" className={`text-[9.5px] ${selected ? 'fill-ink font-bold' : 'fill-gray-600'}`}>
              {c.label}
            </text>
          </g>
        );
      })}
      {d !== null && ai >= 0 && ti >= 0 && (
        <g>
          <line x1={cxOf(ti) + bw / 2} x2={ax} y1={y(base!)} y2={y(base!)} stroke={color} strokeDasharray="2 2" />
          <line x1={cxOf(ai) + bw / 2} x2={ax} y1={y(actual!)} y2={y(actual!)} stroke={color} strokeDasharray="2 2" />
          <line x1={ax} x2={ax} y1={y(base!)} y2={y(actual!)} stroke={color} strokeWidth={1.5} markerEnd={Math.abs(y(base!) - y(actual!)) > 6 ? `url(#${CSS.escape(marker)})` : undefined} />
          <defs>
            <marker id={marker} viewBox="0 0 6 6" refX="3" refY="3" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
              <path d="M0,0 L6,3 L0,6 z" fill={color} />
            </marker>
          </defs>
          <text x={ax + 4} y={(y(base!) + y(actual!)) / 2} dominantBaseline="middle" className="text-[9px] font-bold tabular-nums" fill={color}>
            <tspan x={ax + 4}>{short(d)}</tspan>
            {base ? (
              <tspan x={ax + 4} dy={11}>
                {`${d >= 0 ? '▲' : '▼'} ${Math.abs((d / Math.abs(base)) * 100).toFixed(1)}%`}
              </tspan>
            ) : null}
          </text>
        </g>
      )}
    </svg>
  );
}

/** Opening vs current bars with a dotted guide and the change, green when favourable. */
export function PairBars({
  open,
  close,
  openLabel,
  closeLabel,
  lowerIsBetter,
  height = 150,
}: {
  open: number | null;
  close: number | null;
  openLabel: string;
  closeLabel: string;
  lowerIsBetter?: boolean;
  height?: number;
}) {
  useVisualTable({ columns: ['', 'Value'], rows: [[openLabel, open], [closeLabel, close], ['Change', open !== null && close !== null ? close - open : null]] });
  const marker = useId();
  const W = 300;
  const P = { t: 18, b: 18 };
  const a = open ?? 0;
  const b = close ?? 0;
  const lo = Math.min(0, a, b);
  const hi = Math.max(0, a, b) || 1;
  const y = (v: number) => P.t + ((hi - v) / (hi - lo || 1)) * (height - P.t - P.b);
  const bw = 58;
  const xs = [75, 175];
  const d = b - a;
  const good = lowerIsBetter ? d <= 0 : d >= 0;
  const color = Math.abs(d) < 0.5 ? '#6B6A66' : good ? '#1F7A4D' : '#B42318';
  const pct = a ? ` ${d >= 0 ? '▲' : '▼'} ${Math.abs((d / Math.abs(a)) * 100).toFixed(1)}%` : '';
  return (
    <svg viewBox={`0 0 ${W} ${height}`} className="w-full" role="img">
      <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="#C9C7BF" strokeWidth={0.75} />
      {[a, b].map((v, i) => (
        <g key={i}>
          <rect x={xs[i] - bw / 2} y={y(Math.max(v, 0))} width={bw} height={Math.max(Math.abs(y(v) - y(0)), 1)} rx={2} fill={i ? ACTUAL : PRIOR} />
          <text x={xs[i]} y={y(Math.max(v, 0)) - 4} textAnchor="middle" className={`text-[10px] font-bold tabular-nums ${v < 0 ? 'fill-neg' : 'fill-ink'}`}>
            {short(v)}
          </text>
          <text x={xs[i]} y={height - 4} textAnchor="middle" className="text-[9.5px] fill-gray-600">
            {i ? closeLabel : openLabel}
          </text>
        </g>
      ))}
      <line x1={xs[0] + bw / 2} x2={250} y1={y(a)} y2={y(a)} stroke="#9A9891" strokeDasharray="2 2" />
      <line x1={xs[1] + bw / 2} x2={250} y1={y(b)} y2={y(b)} stroke="#9A9891" strokeDasharray="2 2" />
      <line x1={250} x2={250} y1={y(a)} y2={y(b)} stroke={color} strokeWidth={1.5} markerEnd={`url(#${CSS.escape(marker)})`} />
      <defs>
        <marker id={marker} viewBox="0 0 6 6" refX="3" refY="3" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M0,0 L6,3 L0,6 z" fill={color} />
        </marker>
      </defs>
      <text x={254} y={(y(a) + y(b)) / 2} dominantBaseline="middle" className="text-[9px] font-bold tabular-nums" fill={color}>
        <tspan x={254}>{short(d)}</tspan>
        <tspan x={254} dy={11}>
          {pct.trim()}
        </tspan>
      </text>
    </svg>
  );
}

/** A segment's share of its column: "25%". */
const share = (v: number, total: number) => (total ? `${Math.round((v / total) * 100)}%` : '');

/**
 * A stacked segment's label, kept inside the segment and always leading with
 * the category name: name over value, name and share on one line, the name
 * alone, then the value or share — shrinking the font before giving up (the
 * tooltip always has the full detail).
 */
function SegmentLabel({ cx, top, h, w, name, value, pct }: { cx: number; top: number; h: number; w: number; name: string; value: string; pct: string }) {
  const fit = fitLabel(
    [[name, value], [...twoLines(name), value], [`${name} · ${pct}`], [name, pct], [name], twoLines(name), [value], [pct]],
    w - 4,
    h - 2,
    9,
    6.5
  );
  return fit ? <StackText cx={cx} cy={top + h / 2} lines={fit.lines} fs={fit.fs} className="fill-ink" /> : null;
}

/** Centred multi-line SVG text; the last line (the figure) is bold when there are several. */
export function StackText({ cx, cy, lines, fs, className }: { cx: number; cy: number; lines: string[]; fs: number; className: string }) {
  const lh = fs * 1.15;
  return (
    <text x={cx} y={cy - ((lines.length - 1) * lh) / 2} textAnchor="middle" dominantBaseline="middle" className={`${className} tabular-nums`} style={{ fontSize: fs }}>
      {lines.map((l, i) => (
        <tspan key={i} x={cx} dy={i ? lh : 0} className={lines.length > 1 && i === lines.length - 1 ? 'font-bold' : undefined}>
          {l}
        </tspan>
      ))}
    </text>
  );
}

export interface Segment {
  label: string;
  value: number;
  color: string;
}

/** Stacked columns in groups (e.g. Assets · Liabilities + Equity per date), labelled inside tall segments. */
export function Composition({
  groups,
  height = 300,
  width = 760,
}: {
  groups: { name: string; columns: { label: string; segments: Segment[] }[] }[];
  height?: number;
  width?: number;
}) {
  useVisualTable({ columns: ['Date', 'Column', 'Segment', 'Value', 'Share'], rows: groups.flatMap((g) => g.columns.flatMap((c) => { const t = c.segments.reduce((x, s) => x + Math.max(s.value, 0), 0); return c.segments.map((s) => [g.name, c.label, s.label, s.value, t ? `${((s.value / t) * 100).toFixed(1)}%` : null]); })) });
  const cols = groups.flatMap((g) => g.columns);
  const W = width;
  const P = { l: 48, r: 8, t: 20, b: 34 };
  const totals = cols.map((c) => c.segments.reduce((s, x) => s + Math.max(x.value, 0), 0));
  // Headroom so the total above the tallest column stays inside the chart.
  const { ticks, hi } = niceTicks(0, Math.max(...totals, 1) * 1.06);
  const y = (v: number) => P.t + ((hi - v) / (hi || 1)) * (height - P.t - P.b);
  const slot = (W - P.l - P.r) / (cols.length + groups.length - 1);
  const bw = Math.min(slot * 0.72, 90);
  let k = 0;
  return (
    <svg viewBox={`0 0 ${W} ${height}`} className="w-full" role="img">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke="#EEE" />
          <text x={P.l - 4} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-gray-500 text-[9px]">
            {axisLabel('currency', t)}
          </text>
        </g>
      ))}
      {groups.map((g, gi) => {
        const first = k;
        const out = g.columns.map((c) => {
          const cx = P.l + (k + gi) * slot + slot / 2;
          k++;
          let base = 0;
          const total = c.segments.reduce((s, x) => s + Math.max(x.value, 0), 0);
          return (
            <g key={`${g.name}-${c.label}`}>
              {c.segments.map((s) => {
                const v = Math.max(s.value, 0);
                const top = y(base + v);
                const h = y(base) - top;
                base += v;
                return (
                  <g key={s.label}>
                    <rect x={cx - bw / 2} y={top} width={bw} height={Math.max(h, 0)} fill={s.color} stroke="white" strokeWidth={1}>
                      <title>{`${c.label} · ${s.label}: ${money(s.value)} (${share(v, total)} of ${c.label.toLowerCase()})`}</title>
                    </rect>
                    <SegmentLabel cx={cx} top={top} h={h} w={bw} name={s.label} value={`${short(s.value)} · ${share(v, total)}`} pct={share(v, total)} />
                  </g>
                );
              })}
              <text x={cx} y={y(total) - 5} textAnchor="middle" className="text-[10px] font-bold fill-ink tabular-nums">
                {short(total)}
              </text>
              <text x={cx} y={height - P.b + 12} textAnchor="middle" className="fill-gray-700" style={{ fontSize: fitFont([c.label], slot - 4, 14, 9.5, 6.5) ?? 6.5 }}>
                {c.label}
              </text>
            </g>
          );
        });
        const mid = P.l + ((first + (k - 1)) / 2 + gi) * slot + slot / 2;
        return (
          <g key={g.name}>
            {out}
            <text x={mid} y={height - 6} textAnchor="middle" className="text-[10.5px] font-bold fill-ink">
              {g.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** Grouped columns: one group per category (e.g. quarter), one bar per series, value labels on top. */
export function GroupedBars({
  categories,
  series,
  height = 190,
}: {
  categories: string[];
  series: { name: string; color: string; values: (number | null)[] }[];
  height?: number;
}) {
  useVisualTable({ columns: ['', ...series.map((s) => s.name)], rows: categories.map((c, i) => [c, ...series.map((s) => s.values[i] ?? null)]) });
  const W = 520;
  const P = { l: 44, r: 6, t: 16, b: 34 };
  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  const { ticks, lo, hi } = niceTicks(Math.min(0, ...all), Math.max(0, ...all, 1));
  // Negative bars are labelled underneath: keep a band for those labels above the category names.
  const gap = all.some((v) => v < 0) ? 11 : 0;
  const y = (v: number) => P.t + ((hi - v) / (hi - lo || 1)) * (height - P.t - P.b - gap);
  const gw = (W - P.l - P.r) / Math.max(categories.length, 1);
  const bw = Math.min((gw * 0.8) / series.length, 46);
  return (
    <svg viewBox={`0 0 ${W} ${height}`} className="w-full" role="img">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? '#C9C7BF' : '#EEE'} />
          <text x={P.l - 4} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-gray-500 text-[8.5px]">
            {axisLabel('currency', t)}
          </text>
        </g>
      ))}
      {categories.map((c, ci) => {
        const x0 = P.l + ci * gw + (gw - bw * series.length) / 2;
        return (
          <g key={c}>
            {series.map((s, si) => {
              const v = s.values[ci];
              if (v === null) return null;
              const top = y(Math.max(v, 0));
              const h = Math.max(Math.abs(y(v) - y(0)), 1);
              return (
                <g key={s.name}>
                  <rect x={x0 + si * bw + 1} y={top} width={bw - 2} height={h} rx={1.5} fill={s.color}>
                    <title>{`${c} · ${s.name}: ${money(v)}`}</title>
                  </rect>
                  <text x={x0 + si * bw + bw / 2} y={v >= 0 ? top - 3 : y(v) + 9} textAnchor="middle" className={`text-[8px] font-bold tabular-nums ${v < 0 ? 'fill-neg' : 'fill-ink'}`}>
                    {short(v)}
                  </text>
                </g>
              );
            })}
            <text x={P.l + ci * gw + gw / 2} y={height - P.b + 14} textAnchor="middle" className="text-[9.5px] fill-gray-700">
              {c}
            </text>
          </g>
        );
      })}
      {series.map((s, i) => (
        <g key={s.name} transform={`translate(${P.l + i * 120}, ${height - 8})`}>
          <rect width={9} height={9} y={-8} rx={1.5} fill={s.color} />
          <text x={13} className="text-[9px] fill-gray-700">
            {s.name}
          </text>
        </g>
      ))}
    </svg>
  );
}
