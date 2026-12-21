import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * Row sparkline for trend views: the row's values across the period columns
 * as a quiet grey line, with the highest period marked in Summit Ridge yellow and
 * the lowest in red. Hovering shows each period's value (`labels` / `texts`,
 * in the matrix's chosen number basis).
 */
export function Sparkline({ values, labels, texts }: { values: (number | null)[]; labels?: string[]; texts?: string[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const pts = values.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v !== null);
  if (pts.length < 2) return null;
  const W = 96;
  const H = 18;
  const pad = 2.5;
  const lo = Math.min(...pts.map((p) => p.v));
  const hi = Math.max(...pts.map((p) => p.v));
  const x = (i: number) => pad + (i / Math.max(values.length - 1, 1)) * (W - 2 * pad);
  const y = (v: number) => (hi === lo ? H / 2 : pad + ((hi - v) / (hi - lo)) * (H - 2 * pad));
  const d = pts.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const max = pts.reduce((a, b) => (b.v > a.v ? b : a));
  const min = pts.reduce((a, b) => (b.v < a.v ? b : a));
  const tips = !!labels;
  const h = hover === null ? null : pts.find((p) => p.i === hover) ?? null;
  const box = h && svg.current?.getBoundingClientRect();

  return (
    <>
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        aria-hidden
        className={`inline-block align-middle overflow-visible ${tips ? 'cursor-crosshair' : ''}`}
        onMouseMove={
          tips
            ? (e) => {
                const r = e.currentTarget.getBoundingClientRect();
                const fx = ((e.clientX - r.left) / r.width) * W;
                // Nearest period that has a value.
                setHover(pts.reduce((a, b) => (Math.abs(x(b.i) - fx) < Math.abs(x(a.i) - fx) ? b : a)).i);
              }
            : undefined
        }
        onMouseLeave={tips ? () => setHover(null) : undefined}
      >
        {/* A taller transparent target than the line itself. */}
        {tips && <rect x={0} y={-4} width={W} height={H + 8} fill="transparent" />}
        {lo < 0 && hi > 0 && <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="#DDDBD3" strokeWidth={0.75} strokeDasharray="2 2" />}
        <path d={d} fill="none" stroke="#6B6A66" strokeWidth={1.2} strokeLinejoin="round" strokeLinecap="round" />
        {hi !== lo && (
          <>
            <circle cx={x(min.i)} cy={y(min.v)} r={2.4} fill="#B42318" stroke="#7A1810" strokeWidth={0.6} />
            <circle cx={x(max.i)} cy={y(max.v)} r={2.4} fill="#FFCD00" stroke="#B38600" strokeWidth={0.6} />
          </>
        )}
        {h && (
          <>
            <line x1={x(h.i)} x2={x(h.i)} y1={0} y2={H} stroke="#1c1c1c" strokeWidth={0.6} strokeDasharray="1.5 1.5" />
            <circle cx={x(h.i)} cy={y(h.v)} r={2.6} fill="#1c1c1c" stroke="#fff" strokeWidth={0.8} />
          </>
        )}
      </svg>
      {h &&
        box &&
        createPortal(
          <div
            role="tooltip"
            style={{ left: box.left + (x(h.i) / W) * box.width, top: box.top - 6 }}
            className="fixed z-[200] -translate-x-1/2 -translate-y-full pointer-events-none rounded bg-ink px-2 py-1 text-[11px] leading-tight text-white shadow-lg whitespace-nowrap tabular-nums"
          >
            <span className="text-white/70">{labels?.[h.i]}</span> <b>{texts?.[h.i] ?? h.v.toLocaleString('en-US')}</b>
          </div>,
          document.body
        )}
    </>
  );
}
