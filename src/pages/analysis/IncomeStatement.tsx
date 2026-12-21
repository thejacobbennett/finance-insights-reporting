import { Fragment, useMemo, useState } from 'react';

import { td, th, Toggle } from '@/components/analysis/ui';
import { MetricLabel } from '@/components/help/MetricInfo';
import { LoadingIndicator } from '@/components/LoadingIndicator';
import { useDax } from '@/hooks/useDax';
import { growth, seriesBy, type Pl } from '@/services/analysis/calc';
import { accountChildrenQuery, childNode, isGlKey, nodeLevel, type Scope } from '@/services/analysis/dax';
import { dol, mmn, pf, pts, spct, tone } from '@/services/analysis/format';
import { LINES, type AccountNode, type YearWindow } from '@/services/analysis/model';
import { HScroll } from '@/components/visual/HScroll';

export type Basis = 'm' | 'd' | 'pct' | 'yoy';

const BASIS_OPTIONS = [
  { value: 'm', label: '$ millions' },
  { value: 'd', label: '$ actual' },
  { value: 'pct', label: '% of revenue' },
  { value: 'yoy', label: 'YoY growth' },
] as const;

const HEAD: Record<Basis, string> = { m: '$ in millions', d: '$ actual', pct: '% of revenue', yoy: 'Year-over-year growth' };

interface Ctx {
  scope: Scope;
  window: YearWindow;
  basis: Basis;
  rev: number[];
  open: Set<string>;
  toggle: (path: string) => void;
}

/** Year cells plus the two tail columns for one row, in the chosen basis. */
function Cells({ values, ctx }: { values: number[]; ctx: Ctx }) {
  const { basis, rev } = ctx;
  const L = values.length - 1;
  const cell = (v: number, i: number) => {
    if (basis === 'm') return mmn(v);
    if (basis === 'd') return dol(v);
    if (basis === 'pct') return pf(rev[i] > 0 ? v / rev[i] : null);
    return i === 0 ? '—' : spct(growth(values[i - 1], v));
  };
  const cellTone = (v: number, i: number) =>
    basis === 'yoy' ? (i === 0 ? '' : tone(v - values[i - 1])) : v < 0 ? 'text-neg' : '';
  const ratios = values.map((v, i) => (rev[i] > 0 ? v / rev[i] : null));
  const r0 = ratios[0];
  const rL = ratios[L];
  const avg = ratios.filter((r): r is number => r !== null);
  const delta = values[L] - values[0];
  return (
    <>
      {values.map((v, i) => (
        <td key={i} className={`${td} ${cellTone(v, i)}`}>
          {cell(v, i)}
        </td>
      ))}
      {basis === 'pct' ? (
        <>
          <td className={`${td} border-l border-line`}>{pf(avg.length ? avg.reduce((s, x) => s + x, 0) / avg.length : null)}</td>
          <td className={`${td} ${tone(r0 !== null && rL !== null ? rL - r0 : null)}`}>{r0 !== null && rL !== null ? pts(rL - r0) : '–'}</td>
        </>
      ) : (
        <>
          <td className={`${td} border-l border-line ${tone(delta)}`}>{basis === 'd' ? dol(delta) : mmn(delta)}</td>
          <td className={`${td} ${tone(delta)}`}>{spct(growth(values[0], values[L]))}</td>
        </>
      )}
    </>
  );
}

function Caret({ open, onClick, label }: { open: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      aria-label={`${open ? 'Collapse' : 'Expand'} ${label}`}
      className="grid place-items-center w-4 h-4 rounded-[3px] border border-gray-300 bg-white text-gray-600 hover:border-gray-500 hover:text-ink shrink-0"
    >
      <svg viewBox="0 0 12 12" aria-hidden className={`w-2.5 h-2.5 transition-transform duration-150 ${open ? 'rotate-90' : ''}`}>
        <path d="M4.5 2.5 8 6 4.5 9.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

/** Child accounts of a node, loaded when it is expanded; nodes keep drilling down to GL accounts. */
function Children({ node, path, depth, ctx }: { node: AccountNode; path: string; depth: number; ctx: Ctx }) {
  const q = useDax(accountChildrenQuery(ctx.scope, ctx.window, node));
  const level = Math.min(nodeLevel(node) + 1, 5);
  const rows = useMemo(
    () =>
      seriesBy(q.rows ?? [], `AccountL${level}Key`, `AccountL${level}`, ctx.window.years)
        .filter((s) => s.values.some((v) => Math.abs(v) >= 100))
        .sort((a, b) => a.sort - b.sort),
    [q.rows, level, ctx.window.years]
  );
  if (q.loading && !q.rows)
    return (
      <tr>
        <td colSpan={ctx.window.years.length + 3} style={{ paddingLeft: 12 + depth * 15 }} className="py-1">
          <LoadingIndicator />
        </td>
      </tr>
    );
  if (q.error)
    return (
      <tr>
        <td colSpan={ctx.window.years.length + 3} className="py-1 text-red-700" style={{ paddingLeft: 12 + depth * 15 }}>
          {q.error.message}{' '}
          <button type="button" onClick={q.retry} className="underline">
            Retry
          </button>
        </td>
      </tr>
    );
  return (
    <>
      {rows.map((r) => {
        const gl = isGlKey(r.id);
        const p = `${path}/${r.id}`;
        const open = ctx.open.has(p);
        return (
          <Fragment key={p}>
            <tr className="bg-white">
              <td data-depth={depth} className="sticky left-0 bg-inherit text-left whitespace-nowrap py-[5px] pr-6" style={{ paddingLeft: 10 + depth * 20 }}>
                <span className="inline-flex items-center gap-2">
                  {gl ? <span className="w-4 h-4" /> : <Caret open={open} onClick={() => ctx.toggle(p)} label={r.name} />}
                  {gl && <span className="text-gray-500 tabular-nums">{r.id.replace(/^0+/, '')}</span>}
                  {r.name}
                </span>
              </td>
              <Cells values={r.values} ctx={ctx} />
            </tr>
            {open && !gl && <Children node={childNode(node, r.id)} path={p} depth={depth + 1} ctx={ctx} />}
          </Fragment>
        );
      })}
    </>
  );
}


/** Section 01: the fourteen-line P&L by year, every mapped line drillable to GL account. */
export function IncomeStatement({ pl, scope, window }: { pl: Pl; scope: Scope; window: YearWindow }) {
  const [basis, setBasis] = useState<Basis>('m');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const ctx: Ctx = {
    scope,
    window,
    basis,
    rev: pl.rev,
    open,
    toggle: (p) =>
      setOpen((s) => {
        const n = new Set(s);
        if (n.has(p)) {
          for (const k of [...n]) if (k === p || k.startsWith(`${p}/`)) n.delete(k);
        } else n.add(p);
        return n;
      }),
  };
  const L = window.labels.length - 1;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <Toggle label="Basis" value={basis} onChange={setBasis} options={BASIS_OPTIONS} />
        {open.size > 0 && (
          <button type="button" onClick={() => setOpen(new Set())} className="text-[11px] underline text-gray-600">
            collapse all
          </button>
        )}
      </div>
      <HScroll>
        <table className="min-w-full border-collapse text-[12.5px] tabular-nums text-ink">
          <thead className="bg-ink text-white">
            <tr>
              <th className="sticky left-0 bg-ink px-3 py-2 text-left font-bold">{HEAD[basis]}</th>
              {window.labels.map((l) => (
                <th key={l} className={th}>
                  {l}
                </th>
              ))}
              <th className={`${th} border-l border-white/20`}>{basis === 'pct' ? `${L}-yr avg` : `Δ ${window.short[0]}→${window.short[L]}`}</th>
              <th className={th}>{basis === 'pct' ? 'Δ pts' : 'Growth'}</th>
            </tr>
          </thead>
          <tbody>
            {LINES.map((line) => {
              const p = line.key;
              const isOpen = open.has(p);
              return (
                <Fragment key={p}>
                  <tr
                    className={
                      line.key === 'niat'
                        ? 'bg-brand-soft font-bold border-t-2 border-ink'
                        : line.subtotal
                          ? 'bg-soft font-bold border-t border-line'
                          : line.section
                            ? 'bg-white font-bold border-t border-line'
                            : 'bg-white font-normal'
                    }
                  >
                    <td data-depth={0} className="sticky left-0 bg-inherit text-left whitespace-nowrap py-[5px] pr-6 pl-2.5">
                      <span className="inline-flex items-center gap-2">
                        {line.node ? <Caret open={isOpen} onClick={() => ctx.toggle(p)} label={line.label} /> : <span className="w-4 h-4" />}
                        <MetricLabel>{line.label}</MetricLabel>
                      </span>
                    </td>
                    <Cells values={pl[line.key]} ctx={ctx} />
                  </tr>
                  {isOpen && line.node && <Children node={line.node} path={p} depth={1} ctx={ctx} />}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </HScroll>
      <p className="text-[10.5px] text-gray-500 mt-2">
        Accounting signs: revenue positive, costs in red parentheses. Subtotals: gross margin = revenue + cost of sales; EBITDA = gross margin + operating +
        marketing + G&amp;A; terminal contribution = EBITDA + D&amp;A; net income = terminal contribution + other income + interest + taxes. Click + to drill to GL account.
      </p>
    </div>
  );
}
