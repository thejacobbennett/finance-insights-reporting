import type { ReactNode } from 'react';

import { slantPadLeft, slantReach } from '@/components/charts/axisLabels';
import { SlantLabel } from '@/components/charts/SlantLabel';
import { ACTUAL, PRIOR } from '@/components/cfo/charts';
import { Card, Commentary, MiniKpi } from '@/components/cfo/ui';
import { useVisualTable } from '@/components/visual/registry';
import { useElementWidth } from '@/hooks/useElementWidth';
import { money } from '@/lib/finance';
import { paretoHeadline, type Pareto } from '@/services/analysis/pareto';

/** Running total line and the 80% line. */
const CUM = '#C99A00';
const LINE80 = '#8A8E93';
const FONT = 11;
/** The cutoff callout's size. */
const BOX = { w: 68, h: 36 };

/**
 * Pareto chart: bars largest first as each item's share of the total (slate for the vital few that reach the
 * threshold, grey for the rest), the running total as a gold line with its % at each point, and a dashed line at
 * the threshold. Drawn at its on-screen width so the text stays at its real size.
 */
export function ParetoChart({ p, height = 300, format = money }: { p: Pareto; height?: number; format?: (v: number) => string }) {
  const { ref, width } = useElementWidth();
  useVisualTable({
    columns: ['Item', 'Amount', 'Share', 'Cumulative'],
    rows: p.bars.map((b) => [b.label, b.value, `${(b.share * 100).toFixed(1)}%`, `${(b.cum * 100).toFixed(1)}%`]),
  });
  if (!p.bars.length)
    return (
      <div ref={ref}>
        <p className="text-xs text-gray-400 p-2">Nothing to rank for this selection.</p>
      </div>
    );
  const W = Math.max(width, 320);
  const n = p.bars.length;
  const reach = Math.max(...p.bars.map((b) => slantReach(b.label, FONT - 0.5)));
  // The slanted names reach left of their bars (the first few, when the bars are narrow): leave them room.
  // Measured a touch large (FONT, not FONT - 0.5) as the vital few are set in semibold.
  const padL = slantPadLeft(p.bars.map((b) => b.label), FONT, { width: W, right: 14, min: 40, angle: 40, dx: 3, gap: 8 });
  const pad = { l: padL, r: 14, t: 22, b: reach + 16 };
  const bandW = (W - pad.l - pad.r) / n;
  const barW = Math.min(bandW * 0.62, 56);
  const plotH = height - pad.t - 16;
  const y = (v: number) => pad.t + (1 - v) * plotH;
  const cx = (i: number) => pad.l + i * bandW + bandW / 2;
  const fullH = height + pad.b - 16;
  const path = p.bars.map((b, i) => `${i ? 'L' : 'M'}${cx(i)},${y(b.cum)}`).join(' ');
  // The cutoff bar: the last of the vital few, when it is drawn on its own (not folded into "Other").
  const cut = p.vital > 0 && p.bars[p.vital - 1] && !p.bars[p.vital - 1].other ? p.vital - 1 : -1;
  const callout = cut >= 0 ? placeCallout(cut) : null;

  /**
   * Where the cutoff's callout goes: the first spot around its point (below-right, below-left, above-right,
   * above-left) clear of the other % labels, the bars and the running-total line; else the least crowded one.
   */
  function placeCallout(c: number) {
    const px = cx(c);
    const py = y(p.bars[c].cum);
    const clamp = (x: number, top: number) => ({
      x: Math.min(Math.max(x, pad.l + 2), W - pad.r - BOX.w - 2),
      y: Math.min(Math.max(top, 2), y(0) - BOX.h - 2),
    });
    const spots = [
      clamp(px + 10, py + 10),
      clamp(px - 10 - BOX.w, py + 10),
      clamp(px + 10, py - 10 - BOX.h),
      clamp(px - 10 - BOX.w, py - 10 - BOX.h),
    ];
    type Box = { x: number; y: number; w: number; h: number };
    const obstacles: Box[] = p.bars.flatMap((b, i) => [
      { x: cx(i) - barW / 2, y: y(b.share), w: barW, h: y(0) - y(b.share) },
      ...(i === c ? [] : [{ x: cx(i) - 15, y: y(b.cum) - 18, w: 30, h: 21 }]),
    ]);
    // The line, sampled along each segment.
    for (let i = 0; i + 1 < p.bars.length; i++)
      for (let t = 0; t <= 1; t += 0.1) obstacles.push({ x: cx(i) + t * bandW - 1, y: y(p.bars[i].cum + t * (p.bars[i + 1].cum - p.bars[i].cum)) - 1, w: 2, h: 2 });
    const hits = (s: { x: number; y: number }) =>
      obstacles.filter((o) => o.x < s.x + BOX.w && s.x < o.x + o.w && o.y < s.y + BOX.h && s.y < o.y + o.h).length;
    return spots.reduce((best, s) => (hits(s) < hits(best) ? s : best));
  }
  return (
    <div ref={ref} className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mb-1 text-[11px] text-gray-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-2.5 rounded-sm" style={{ background: ACTUAL }} /> Vital few (share of total)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-2.5 rounded-sm" style={{ background: PRIOR }} /> The rest
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-0.5 rounded" style={{ background: CUM }} /> Cumulative %
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 border-t border-dashed" style={{ borderColor: LINE80 }} /> {Math.round(p.threshold * 100)}% line
        </span>
      </div>
      {width > 0 && (
        <svg viewBox={`0 0 ${W} ${fullH}`} width={W} height={fullH} className="block" role="img">
          {[0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? '#C9C7BF' : '#EEE'} />
              <text x={pad.l - 5} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-gray-500" style={{ fontSize: FONT - 1 }}>
                {Math.round(t * 100)}%
              </text>
            </g>
          ))}
          <line x1={pad.l} x2={W - pad.r} y1={y(p.threshold)} y2={y(p.threshold)} stroke={LINE80} strokeDasharray="4 3" />
          {p.bars.map((b, i) => (
            <g key={`${i}:${b.label}`}>
              <rect x={cx(i) - barW / 2} y={y(b.share)} width={barW} height={Math.max(y(0) - y(b.share), 1)} rx={1.5} fill={b.vital ? ACTUAL : PRIOR}>
                <title>{`${b.label}: ${format(b.value)} · ${(b.share * 100).toFixed(1)}% of the total · ${(b.cum * 100).toFixed(1)}% cumulative`}</title>
              </rect>
              <SlantLabel
                label={b.label}
                x={cx(i) + 3}
                y={y(0) + 12}
                angle={-40}
                className={b.vital ? 'fill-ink font-semibold' : 'fill-gray-600'}
                style={{ fontSize: FONT - 0.5 }}
              />
            </g>
          ))}
          <path d={path} fill="none" stroke={CUM} strokeWidth={2} />
          {p.bars.map((b, i) =>
            i === cut ? null : (
              <g key={`c${i}`}>
                <circle cx={cx(i)} cy={y(b.cum)} r={3} fill={CUM} />
                <text x={cx(i)} y={y(b.cum) - 7} textAnchor="middle" className="fill-gray-700 tabular-nums" style={{ fontSize: FONT - 1 }}>
                  {Math.round(b.cum * 100)}%
                </text>
              </g>
            )
          )}
          {cut >= 0 && callout && (
            // The cutoff: the last item of the vital few, with what they add up to.
            <g>
              <line x1={cx(cut)} x2={cx(cut)} y1={y(p.bars[cut].cum)} y2={y(p.bars[cut].share)} stroke={ACTUAL} strokeWidth={1} />
              <circle cx={cx(cut)} cy={y(p.bars[cut].cum)} r={6} fill={ACTUAL} stroke="white" strokeWidth={1.5}>
                <title>{`Cutoff: the top ${p.vital} make up ${(p.bars[cut].cum * 100).toFixed(1)}% (${format(p.bars[cut].cum * p.total)})`}</title>
              </circle>
              {/* Beside the point, clear of the line, the bars and the other labels (see placeCallout). */}
              <g transform={`translate(${callout.x + BOX.w / 2}, ${callout.y})`}>
                <rect x={-BOX.w / 2} y={0} width={BOX.w} height={BOX.h} rx={4} fill="white" stroke="#C9C7BF" />
                <text y={11} textAnchor="middle" className="fill-gray-500" style={{ fontSize: FONT - 2 }}>
                  Cutoff
                </text>
                <text y={22} textAnchor="middle" className="fill-ink font-semibold tabular-nums" style={{ fontSize: FONT - 1 }}>
                  {Math.round(p.bars[cut].cum * 100)}%
                </text>
                <text y={32} textAnchor="middle" className="fill-gray-600 tabular-nums" style={{ fontSize: FONT - 2 }}>
                  {format(p.bars[cut].cum * p.total)}
                </text>
              </g>
            </g>
          )}
        </svg>
      )}
    </div>
  );
}

/** The three figures, the chart and the "so what" (used inside a card or a page section). */
export function ParetoBody({
  p,
  totalLabel,
  noun,
  action,
  controls,
  format = money,
}: {
  p: Pareto;
  totalLabel: string;
  /** What the items are, plural ("expense lines", "profit centers"). */
  noun: string;
  /** What to do about it (one sentence). */
  action?: string;
  controls?: ReactNode;
  format?: (v: number) => string;
}) {
  const reach = p.count ? Math.round((p.vital / p.count) * 100) : 0;
  return (
    <>
      {controls && <div className="flex flex-wrap items-center gap-2 mb-2">{controls}</div>}
      <div className="grid gap-2 sm:grid-cols-3 mb-2">
        <MiniKpi compact title={totalLabel} value={format(p.total)} comparisons={[]} />
        <MiniKpi compact title={`Items reaching ${Math.round(p.threshold * 100)}%`} value={`${p.vital} of ${p.count}`} comparisons={[]} />
        <MiniKpi compact title="Share of item count" value={`${reach}%`} comparisons={[]} />
      </div>
      <ParetoChart p={p} format={format} />
      <div className="mt-2 rounded border-l-[3px] border-brand bg-soft px-3 py-2">
        <Commentary lines={[`**So what:** ${paretoHeadline(p, noun)}${action ? ` ${action}` : ''}`]} />
      </div>
    </>
  );
}

/** A Pareto visual as a card: the total, how many items reach the threshold and their share of the count, the chart, and a "so what". */
export function ParetoCard({ title, note, link, ...body }: Parameters<typeof ParetoBody>[0] & { title: string; note?: string; link?: { to: string; label: string } }) {
  return (
    <Card title={title} note={note} link={link}>
      <ParetoBody {...body} />
    </Card>
  );
}
