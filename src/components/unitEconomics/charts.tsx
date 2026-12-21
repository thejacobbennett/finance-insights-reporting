/**
 * Charts of the Unit Economics page, in the analysis charts' hand-built SVG style: grey grid, Summit Ridge
 * yellow highlights, green / red for profit / loss.
 */
import { useState, type ReactNode } from 'react';

import { NEG, niceTicks, POS, TOTAL } from '@/components/analysis/charts';
import { kindOf, useVisualTable } from '@/components/visual/registry';
import { mm } from '@/services/analysis/format';
import { MONTHS } from '@/services/unitEconomics/model';

const axisM = (v: number) => {
  const a = Math.abs(v);
  if (a < 0.5) return '$0';
  const s = a >= 1e9 ? `${+(a / 1e9).toFixed(1)}B` : a >= 1e6 ? `${+(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M` : `${+(a / 1e3).toFixed(0)}k`;
  return `${v < 0 ? '-' : ''}$${s}`;
};
const axisN = (v: number) => {
  const a = Math.abs(v);
  return a >= 1e6 ? `${+(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${+(a / 1e3).toFixed(0)}k` : `${a}`;
};

const BAR = '#B9CDE5';
const LINE_SHADES = ['#D0CFCA', '#8A8E93', '#1F1F1F'];

function Legend({ items }: { items: { label: string; swatch: ReactNode }[] }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-[10.5px] text-gray-700 mb-1">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          {i.swatch}
          {i.label}
        </span>
      ))}
    </div>
  );
}

const lineSwatch = (color: string, dot = false) => (
  <span className="relative inline-block w-5 h-0.5" style={{ background: color }}>
    {dot && <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full" style={{ background: color }} />}
  </span>
);
const boxSwatch = (color: string) => <span className="inline-block w-3 h-2.5" style={{ background: color }} />;

// ---------------------------------------------------------------------------
// Profit (lines, one per year) and volume (bars, latest year) by month
// ---------------------------------------------------------------------------

export function MonthlyCombo({
  years,
  profit: ebitda,
  profitLabel,
  volume,
  volumeLabel,
  perUnit,
  perUnitLabel,
  formatVolume,
}: {
  /** Labels oldest first; the last is the year the bars and the per-unit row show. */
  years: string[];
  profit: (number | null)[][];
  /** "EBITDA", "Operating income" … */
  profitLabel: string;
  volume: (number | null)[];
  volumeLabel: string;
  /** Latest year's profit per unit by month, already formatted. */
  perUnit: (string | null)[];
  perUnitLabel: string;
  formatVolume: (v: number) => string;
}) {
  useVisualTable({
    columns: ['Month', ...years.map((y) => `${profitLabel} ${y}`), `${volumeLabel} ${years.at(-1)}`],
    rows: MONTHS.map((m, i) => [m, ...ebitda.map((s) => s[i] ?? null), volume[i] ?? null]),
  });
  const [hover, setHover] = useState<number | null>(null);
  const W = 760;
  const H = 300;
  const P = { l: 58, r: 58, t: 16, b: 24 };
  const ev = ebitda.flat().filter((v): v is number => v !== null);
  const vv = volume.filter((v): v is number => v !== null);
  if (!ev.length) return <p className="text-xs text-gray-400 p-2">No monthly data for this selection.</p>;
  const ticks = niceTicks(Math.min(0, ...ev), Math.max(0, ...ev));
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const y = (v: number) => P.t + ((hi - v) / (hi - lo || 1)) * (H - P.t - P.b);
  // Volume on the right, its zero level with profit's zero.
  const vHi = niceTicks(0, Math.max(1, ...vv)).at(-1)!;
  const zero = y(0);
  const vy = (v: number) => zero - (v / vHi) * (zero - P.t);
  const cw = (W - P.l - P.r) / 12;
  const cx = (i: number) => P.l + i * cw + cw / 2;
  const last = ebitda.length - 1;
  const peakIdx = ev.length ? ebitda[last].reduce<number>((b, v, i, a) => (v !== null && (a[b] === null || v > (a[b] as number)) ? i : b), 0) : 0;
  return (
    <div className="relative" onMouseLeave={() => setHover(null)}>
      <Legend
        items={[
          ...years.map((yl, i) => ({ label: `${profitLabel} ${yl}${i === last ? ' (left axis)' : ''}`, swatch: lineSwatch(LINE_SHADES[LINE_SHADES.length - years.length + i] ?? '#8A8E93', i === last) })),
          { label: `${volumeLabel}, ${years.at(-1)} (right axis)`, swatch: boxSwatch(BAR) },
        ]}
      />
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Profit and volume by month">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? '#53565A' : '#EEE'} />
            <text x={P.l - 5} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-gray-500 text-[10px]">
              {axisM(t)}
            </text>
          </g>
        ))}
        {niceTicks(0, vHi, 4).filter((t) => t <= vHi).map((t) => (
          <text key={`v${t}`} x={W - P.r + 5} y={vy(t)} dominantBaseline="middle" className="text-[10px]" fill="#4F81BD">
            {axisN(t)}
          </text>
        ))}
        {volume.map((v, i) =>
          v === null ? null : <rect key={`b${i}`} x={cx(i) - cw * 0.32} y={vy(v)} width={cw * 0.64} height={Math.max(zero - vy(v), 0)} fill={BAR} />
        )}
        {MONTHS.map((m, i) => (
          <text key={m} x={cx(i)} y={H - 6} textAnchor="middle" className="fill-gray-700 text-[10.5px]">
            {m}
          </text>
        ))}
        {ebitda.map((s, k) => {
          const color = LINE_SHADES[LINE_SHADES.length - ebitda.length + k] ?? '#8A8E93';
          const pts = s.map((v, i) => (v === null ? null : `${cx(i)},${y(v)}`)).filter(Boolean);
          return (
            <g key={years[k]}>
              <path d={pts.map((p, i) => `${i ? 'L' : 'M'}${p}`).join(' ')} fill="none" stroke={color} strokeWidth={k === last ? 2.6 : 1.6} />
              {k === last && s.map((v, i) => (v === null ? null : <circle key={i} cx={cx(i)} cy={y(v)} r={hover === i ? 4.5 : 3.5} fill={color} />))}
            </g>
          );
        })}
        {ebitda[last][peakIdx] !== null && (
          <text x={cx(peakIdx) + 8} y={y(ebitda[last][peakIdx] as number) - 2} className="fill-gray-900 text-[10.5px] font-bold">
            {mm(ebitda[last][peakIdx] as number)}
          </text>
        )}
        {hover !== null && <line x1={cx(hover)} x2={cx(hover)} y1={P.t} y2={H - P.b} stroke="#53565A" strokeWidth={0.75} strokeDasharray="2 2" />}
        {MONTHS.map((m, i) => (
          <rect key={`h${m}`} x={cx(i) - cw / 2} y={P.t} width={cw} height={H - P.t - P.b} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      {hover !== null && (
        <div
          role="tooltip"
          className="absolute top-6 z-10 pointer-events-none bg-white border border-gray-300 rounded shadow-md px-2 py-1.5 text-[11px] whitespace-nowrap"
          style={hover > 6 ? { right: `${((W - cx(hover)) / W) * 100 + 1}%` } : { left: `${(cx(hover) / W) * 100 + 1}%` }}
        >
          <p className="font-semibold mb-0.5">{MONTHS[hover]}</p>
          {years.map((yl, k) => (
            <p key={yl} className="flex justify-between gap-4">
              <span>
                {profitLabel} {yl}
              </span>
              <span className="tabular-nums font-semibold">{ebitda[k][hover] === null ? '—' : mm(ebitda[k][hover] as number)}</span>
            </p>
          ))}
          <p className="flex justify-between gap-4">
            <span>{volumeLabel}</span>
            <span className="tabular-nums font-semibold">{volume[hover] === null ? '—' : formatVolume(volume[hover] as number)}</span>
          </p>
        </div>
      )}
      <div className="grid gap-1 mt-1" style={{ gridTemplateColumns: `${(P.l / W) * 100}% repeat(12, 1fr) ${(P.r / W) * 100}%` }}>
        <span className="text-[10px] font-semibold text-gray-500 leading-tight self-center">{perUnitLabel}</span>
        {perUnit.map((t, i) => {
          const neg = t?.startsWith('-') || t?.startsWith('−');
          return (
            <span
              key={i}
              className={`text-center text-[11px] font-bold tabular-nums rounded py-1.5 ${t === null ? 'text-gray-300' : neg ? 'bg-[#F4CCCC] text-neg' : 'bg-[#D9EAD3] text-[#2E7D32]'}`}
            >
              {t === null ? '–' : `${neg ? '' : '+'}${t}`}
            </span>
          );
        })}
        <span />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Revenue against total cost by month: profit where revenue is above, loss where below
// ---------------------------------------------------------------------------

export function ProfitArea({ revenue, running, variable, profitLabel }: { revenue: (number | null)[]; running: (number | null)[]; variable: (number | null)[]; profitLabel: string }) {
  useVisualTable({
    columns: ['Month', 'Revenue', 'Running costs', 'Cost of sales', profitLabel],
    rows: MONTHS.map((m, i) => [m, revenue[i], running[i], variable[i], revenue[i] !== null ? (revenue[i] as number) - (running[i] ?? 0) - (variable[i] ?? 0) : null]),
  });
  const idx = revenue.map((v, i) => (v === null ? -1 : i)).filter((i) => i >= 0);
  if (idx.length < 2) return <p className="text-xs text-gray-400 p-2">Not enough months for this selection.</p>;
  const W = 760;
  const H = 300;
  const P = { l: 58, r: 12, t: 18, b: 24 };
  const total = idx.map((i) => (running[i] ?? 0) + (variable[i] ?? 0));
  const vals = [...idx.map((i) => revenue[i] as number), ...total];
  const ticks = niceTicks(Math.min(0, ...vals), Math.max(...vals));
  const hi = ticks[ticks.length - 1];
  const lo = ticks[0];
  const y = (v: number) => P.t + ((hi - v) / (hi - lo || 1)) * (H - P.t - P.b);
  const x = (i: number) => P.l + (i / 11) * (W - P.l - P.r);
  const rev = (i: number) => revenue[i] as number;
  const cost = (i: number) => (running[i] ?? 0) + (variable[i] ?? 0);
  // Profit / loss bands between the two lines, split where they cross.
  const bands: ReactNode[] = [];
  for (let k = 0; k < idx.length - 1; k++) {
    const a = idx[k];
    const b = idx[k + 1];
    const da = rev(a) - cost(a);
    const db = rev(b) - cost(b);
    const poly = (pts: [number, number][], fill: string, key: string) =>
      bands.push(<polygon key={key} points={pts.map(([px, py]) => `${px},${py}`).join(' ')} fill={fill} opacity={0.85} />);
    if (da * db >= 0) {
      poly([[x(a), y(rev(a))], [x(b), y(rev(b))], [x(b), y(cost(b))], [x(a), y(cost(a))]], da + db >= 0 ? '#3A7D44' : '#C0504D', `p${k}`);
    } else {
      const t = da / (da - db);
      const xm = x(a) + (x(b) - x(a)) * t;
      const ym = y(rev(a) + (rev(b) - rev(a)) * t);
      poly([[x(a), y(rev(a))], [xm, ym], [x(a), y(cost(a))]], da > 0 ? '#3A7D44' : '#C0504D', `p${k}a`);
      poly([[xm, ym], [x(b), y(rev(b))], [x(b), y(cost(b))]], db > 0 ? '#3A7D44' : '#C0504D', `p${k}b`);
    }
  }
  const area = (top: (i: number) => number, bottom: (i: number) => number) =>
    `${idx.map((i, k) => `${k ? 'L' : 'M'}${x(i)},${y(top(i))}`).join(' ')} ${[...idx].reverse().map((i) => `L${x(i)},${y(bottom(i))}`).join(' ')} Z`;
  const peak = idx.reduce((b, i) => (rev(i) > rev(b) ? i : b), idx[0]);
  return (
    <div>
      <Legend
        items={[
          { label: 'Revenue', swatch: lineSwatch('#1F1F1F') },
          { label: 'Total cost', swatch: <span className="inline-block w-5 border-t-2 border-dashed border-[#C0504D]" /> },
          { label: 'Running costs (largely fixed)', swatch: boxSwatch('#6B6B6B') },
          { label: 'Cost of sales (variable)', swatch: boxSwatch('#C9C9C9') },
          { label: 'Profit', swatch: boxSwatch('#3A7D44') },
          { label: 'Loss', swatch: boxSwatch('#C0504D') },
        ]}
      />
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Revenue and costs by month">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? '#B3B2AC' : '#EEE'} />
            <text x={P.l - 5} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-gray-500 text-[10px]">
              {axisM(t)}
            </text>
          </g>
        ))}
        <path d={area((i) => running[i] ?? 0, () => 0)} fill="#6B6B6B" />
        <path d={area(cost, (i) => running[i] ?? 0)} fill="#C9C9C9" />
        {bands}
        <path d={idx.map((i, k) => `${k ? 'L' : 'M'}${x(i)},${y(cost(i))}`).join(' ')} fill="none" stroke="#C0504D" strokeWidth={1.5} strokeDasharray="5 3" />
        <path d={idx.map((i, k) => `${k ? 'L' : 'M'}${x(i)},${y(rev(i))}`).join(' ')} fill="none" stroke="#1F1F1F" strokeWidth={2.4} />
        {idx.map((i) => (
          <circle key={i} cx={x(i)} cy={y(rev(i))} r={3.2} fill="#1F1F1F">
            <title>{`${MONTHS[i]}: revenue ${mm(rev(i))}, total cost ${mm(cost(i))}, ${profitLabel} ${mm(rev(i) - cost(i))}`}</title>
          </circle>
        ))}
        <text x={x(peak)} y={y(rev(peak)) - 7} textAnchor="middle" className="fill-gray-900 text-[10.5px] font-bold">
          {mm(rev(peak))}
        </text>
        {MONTHS.map((m, i) => (
          <text key={m} x={x(i)} y={H - 6} textAnchor="middle" className="fill-gray-700 text-[10.5px]">
            {m}
          </text>
        ))}
      </svg>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Ranked bars: one row per profit center, several measures side by side
// ---------------------------------------------------------------------------

export interface RankColumn {
  title: string;
  values: (number | null)[];
  format: (v: number) => string;
  /** Dashed reference line, e.g. the scope's figure. */
  reference?: { value: number; label: string };
  /** Bar colour per row (defaults to grey). */
  colors?: string[];
}

/** `onPick` makes the row labels buttons (drill into the row); `first` names the rows (default "Profit center"). */
export function RankBars({
  labels,
  columns,
  highlight,
  onPick,
  first = 'Profit center',
}: {
  labels: string[];
  columns: RankColumn[];
  highlight?: (i: number) => boolean;
  onPick?: (i: number) => void;
  first?: string;
}) {
  useVisualTable({
    columns: [first, ...columns.map((c) => c.title)],
    rows: labels.map((l, i) => [l, ...columns.map((c) => c.values[i] ?? null)]),
    kind: kindOf(columns[0]?.format),
  });
  if (!labels.length) return <p className="text-xs text-gray-400 p-2">No profit centers with volume in this selection.</p>;
  return (
    <div className="grid gap-x-4" style={{ gridTemplateColumns: `minmax(9rem, 14rem) repeat(${columns.length}, minmax(0, 1fr))` }}>
      <span />
      {columns.map((c) => (
        <h4 key={c.title} className="text-[12px] font-bold text-ink text-center pb-1">
          {c.title}
        </h4>
      ))}
      {labels.map((l, i) => (
        <Row key={`${l}-${i}`} label={l} hot={highlight?.(i)} columns={columns} i={i} onPick={onPick} />
      ))}
      <span />
      {columns.map((c) => (
        <p key={c.title} className="text-center text-[10.5px] font-semibold text-gray-600 pt-1">
          {c.reference ? `${c.reference.label} ${c.format(c.reference.value)}` : ''}
        </p>
      ))}
    </div>
  );
}

function Row({ label, hot, columns, i, onPick }: { label: string; hot?: boolean; columns: RankColumn[]; i: number; onPick?: (i: number) => void }) {
  const cls = `text-[11px] leading-tight py-[3px] truncate text-left ${hot ? 'font-bold text-ink bg-brand-soft px-1 rounded-sm' : 'text-gray-700'}`;
  return (
    <>
      {onPick ? (
        <button type="button" onClick={() => onPick(i)} className={`${cls} underline decoration-dotted underline-offset-2 hover:text-ink`} title={`${label}: drill down`}>
          {label}
        </button>
      ) : (
        <span className={cls} title={label}>
          {label}
        </span>
      )}
      {columns.map((c) => {
        const vals = c.values.filter((v): v is number => v !== null);
        const lo = Math.min(0, ...vals, c.reference?.value ?? 0);
        const hi = Math.max(0, ...vals, c.reference?.value ?? 0);
        const span = hi - lo || 1;
        const pos = (v: number) => ((v - lo) / span) * 100;
        const v = c.values[i];
        return (
          <span key={c.title} className="relative h-[18px] flex items-center">
            {c.reference && <span aria-hidden className="absolute top-0 bottom-0 border-l border-dashed border-gray-800" style={{ left: `${pos(c.reference.value) * 0.78}%` }} />}
            {v !== null && (
              <>
                <span
                  className="absolute h-3"
                  style={{
                    left: `${Math.min(pos(v), pos(0)) * 0.78}%`,
                    width: `${Math.max(Math.abs(pos(v) - pos(0)) * 0.78, 0.6)}%`,
                    background: c.colors?.[i] ?? (v < 0 ? NEG : TOTAL),
                  }}
                />
                <span className="absolute text-[10.5px] tabular-nums text-gray-800" style={{ left: `calc(${Math.max(pos(v), pos(0)) * 0.78}% + 3px)` }}>
                  {c.format(v)}
                </span>
              </>
            )}
          </span>
        );
      })}
    </>
  );
}

/** Five best / five worst: a label, a bar and the value. */
export function TopList({
  title,
  tone,
  items,
  format,
  onPick,
}: {
  title: string;
  tone: 'good' | 'bad';
  items: { label: string; value: number; key?: string }[];
  format: (v: number) => string;
  /** Makes the labels buttons (drill into the item); gets the item's key. */
  onPick?: (key: string) => void;
}) {
  const max = Math.max(...items.map((i) => Math.abs(i.value)), 1e-9);
  return (
    <div className="min-w-0">
      <h4 className={`text-[10.5px] font-bold uppercase tracking-[0.06em] mb-1 ${tone === 'good' ? 'text-[#2E7D32]' : 'text-neg'}`}>{title}</h4>
      <ul className="space-y-1">
        {items.map((i) => (
          <li key={i.label} className="grid grid-cols-[minmax(6rem,1fr)_minmax(2rem,4.5rem)_auto] items-center gap-1.5 bg-soft rounded px-1.5 py-1 text-[11px]">
            {onPick && i.key !== undefined ? (
              <button type="button" onClick={() => onPick(i.key!)} className="truncate text-left underline decoration-dotted underline-offset-2 hover:text-ink" title={`${i.label}: drill down`}>
                {i.label}
              </button>
            ) : (
              <span className="truncate" title={i.label}>
                {i.label}
              </span>
            )}
            <span className="h-3 bg-white rounded-sm overflow-hidden">
              <span className="block h-full" style={{ width: `${(Math.abs(i.value) / max) * 100}%`, background: tone === 'good' ? POS : NEG }} />
            </span>
            <span className="tabular-nums font-bold text-right min-w-[3rem]">{format(i.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
