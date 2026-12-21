import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** The two Budget Builder series: the basis (orange) and the budget / plan (blue). */
export const BASIS_COLOR = '#E8740C';
export const PLAN_COLOR = '#1F5FA8';

/**
 * A row's basis and budget / plan, period by period, as two small lines on one scale, so a change in the
 * monthly pattern shows at a glance. Hovering shows the period's two values and the difference.
 */
export function TwinSpark({
  basis,
  plan,
  labels,
  format,
  planName,
}: {
  basis: number[];
  plan: number[];
  labels: string[];
  format: (v: number) => string;
  planName: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const all = [...basis, ...plan];
  if (all.every((v) => Math.abs(v) < 0.5)) return null;
  const W = 64;
  const H = 16;
  const pad = 2;
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const n = Math.max(plan.length, basis.length);
  const x = (i: number) => pad + (i / Math.max(n - 1, 1)) * (W - 2 * pad);
  const y = (v: number) => (hi === lo ? H / 2 : pad + ((hi - v) / (hi - lo)) * (H - 2 * pad));
  const path = (vs: number[]) => vs.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const box = hover !== null ? svg.current?.getBoundingClientRect() : undefined;
  const d = hover !== null ? plan[hover] - basis[hover] : 0;

  return (
    <>
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        role="img"
        aria-label={`Basis vs ${planName} by period`}
        data-spark=""
        className="inline-block align-middle overflow-visible cursor-crosshair shrink-0"
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const fx = ((e.clientX - r.left) / r.width) * W;
          setHover(Math.max(0, Math.min(n - 1, Math.round(((fx - pad) / (W - 2 * pad)) * (n - 1)))));
        }}
        onMouseLeave={() => setHover(null)}
      >
        <rect x={0} y={-3} width={W} height={H + 6} fill="transparent" />
        {lo < 0 && hi > 0 && <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="#DDDBD3" strokeWidth={0.75} strokeDasharray="2 2" />}
        {/* Basis dashed on top, so it still shows where the plan equals it. */}
        <path d={path(plan)} fill="none" stroke={PLAN_COLOR} strokeWidth={1.4} strokeLinejoin="round" strokeLinecap="round" />
        <path d={path(basis)} fill="none" stroke={BASIS_COLOR} strokeWidth={1.1} strokeDasharray="2.5 1.5" strokeLinejoin="round" />
        {hover !== null && (
          <>
            <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} stroke="#1c1c1c" strokeWidth={0.5} strokeDasharray="1.5 1.5" />
            <circle cx={x(hover)} cy={y(basis[hover])} r={2.2} fill={BASIS_COLOR} stroke="#fff" strokeWidth={0.6} />
            <circle cx={x(hover)} cy={y(plan[hover])} r={2.2} fill={PLAN_COLOR} stroke="#fff" strokeWidth={0.6} />
          </>
        )}
      </svg>
      {hover !== null &&
        box &&
        createPortal(
          <div
            role="tooltip"
            style={{ left: box.left + (x(hover) / W) * box.width, top: box.top - 6 }}
            className="fixed z-[200] -translate-x-1/2 -translate-y-full pointer-events-none rounded bg-ink px-2 py-1 text-[11px] leading-snug text-white shadow-lg whitespace-nowrap tabular-nums"
          >
            <div className="text-white/70">{labels[hover]}</div>
            <div>
              <span style={{ color: '#F59E42' }}>■</span> Basis <b>{format(basis[hover])}</b>
            </div>
            <div>
              <span style={{ color: '#8DB6E8' }}>■</span> {planName} <b>{format(plan[hover])}</b>
            </div>
            {Math.abs(d) >= 0.5 && (
              <div className="text-white/80">
                {d > 0 ? '+' : '−'}
                {format(Math.abs(d))}
                {Math.abs(basis[hover]) > 0.5 ? ` (${d > 0 ? '+' : '−'}${Math.abs((d / Math.abs(basis[hover])) * 100).toFixed(1)}%)` : ''} vs basis
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
}
