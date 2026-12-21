import { Fragment, useEffect, useMemo, useState } from 'react';

import { ParetoBody } from '@/components/cfo/Pareto';
import { Busy, Card, Guard, PageHeader } from '@/components/cfo/ui';
import { PARETO_HELP } from '@/components/help/pageDefinitions';
import { ReportLayout } from '@/components/ReportLayout';
import { SlicerPanel } from '@/components/slicers/SlicerPanel';
import { useReport } from '@/hooks/ReportContext';
import { useDax } from '@/hooks/useDax';
import { useFinancialWindow } from '@/hooks/useFinancialWindow';
import { money } from '@/lib/finance';
import { pareto, type Pareto } from '@/services/analysis/pareto';
import { cfLabel } from '@/services/cfo/calc';
import { dimsFor, itemName, PARETO_SECTIONS, paretoQuery, rankedAs, type ParetoMeasure, type ParetoSection } from '@/services/pareto/config';

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Compact volume: 1.23M gal. */
const volume = (abbr: string) => (v: number) => {
  const a = Math.abs(v);
  const s = a >= 1e9 ? `${(a / 1e9).toFixed(2)}bn` : a >= 1e6 ? `${(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(1)}K` : a.toFixed(0);
  return `${v < 0 ? '−' : ''}${s}${abbr ? ` ${abbr}` : ''}`;
};
const formatOf = (m: ParetoMeasure) =>
  m.format === 'money' ? money : volume(m.format === 'gal' ? 'gal' : m.format === 'bbl' ? 'bbl' : m.format === 'count' ? '' : 'tons');

/** One page, remounted on Reset like the others. */
export function ParetoPage({ section }: { section: ParetoSection['key'] }) {
  const { resetKey } = useReport();
  return <Content key={`${section}-${resetKey}`} section={PARETO_SECTIONS[section]} />;
}

/**
 * A section's Pareto (80/20) page: pick what to analyse and what to rank it by, set the cutoff, and see the
 * ranking as a chart (bars by share, the running total, the cutoff) and as a matrix of the vital few and the rest.
 */
function Content({ section }: { section: ParetoSection }) {
  const { filters, time } = useReport();
  const w = useFinancialWindow();
  const [mKey, setMKey] = useState(section.measures[0].key);
  const picked = section.measures.find((x) => x.key === mKey) ?? section.measures[0];
  const dims = dimsFor(section, picked);
  // Ranked by company to start (or the first field the measure offers).
  const preferred = (list: typeof dims) => (list.find((x) => x.key === 'company') ?? list[0]).key;
  const [dKey, setDKey] = useState(() => preferred(dims));
  const d = dims.find((x) => x.key === dKey) ?? dims[0];
  // Ranked by an account field, a model measure reads its account grouping instead.
  const m = rankedAs(section, picked, d);
  const [cutoff, setCutoff] = useState(80);
  const format = formatOf(m);

  const close = w.win?.cur.close;
  const open = w.win?.cur.open;
  const keyOf = (label?: string) => w.rows.find((r) => r.label === label)?.key;
  const openKey = keyOf(open);
  const closeKey = keyOf(close);
  const ctx = { time, window: openKey && closeKey ? { openKey, closeKey } : undefined };
  const extra = section.extra ?? [];
  const qClose = useDax(close && m.kind !== 'cash-line' ? paretoQuery(m, d, filters, extra, { ...ctx, label: close }) : null, section.model);
  const qOpen = useDax(open && m.kind === 'change' ? paretoQuery(m, d, filters, extra, { ...ctx, label: open }) : null, section.model);

  // Every item's amount, signed so the ranked direction is positive (losses, favourable variances, releases ≤ 0).
  const amounts = useMemo(() => {
    if (m.kind === 'cash-line') return w.cf ? w.cf.lines.map((l) => ({ label: cfLabel(l.label), value: (m.sign ?? 1) * l.value })) : undefined;
    if (!qClose.rows) return undefined;
    if (m.kind === 'change') {
      if (!qOpen.rows) return undefined;
      const before = new Map(qOpen.rows.map((r) => [itemName(d, r), num(r.v)]));
      const names = new Set([...before.keys(), ...qClose.rows.map((r) => itemName(d, r))]);
      const after = new Map(qClose.rows.map((r) => [itemName(d, r), num(r.v)]));
      return [...names].map((label) => ({ label, value: (m.sign ?? 1) * ((after.get(label) ?? 0) - (before.get(label) ?? 0)) }));
    }
    return qClose.rows.map((r) => ({ label: itemName(d, r), value: num(r.v) }));
  }, [m, d, qClose.rows, qOpen.rows, w.cf]);
  // Costs and contra groupings total negative in the ledger's sign: rank them by size the way their total points.
  const signed = useMemo(() => {
    if (!amounts || !m.autoSign) return amounts;
    const total = amounts.reduce((t, a) => t + a.value, 0);
    return total < 0 ? amounts.map((a) => ({ ...a, value: -a.value })) : amounts;
  }, [amounts, m.autoSign]);

  const p = useMemo(() => (signed ? pareto(signed, { threshold: cutoff / 100, maxBars: 20 }) : undefined), [signed, cutoff]);
  const leftOut = (signed ?? []).filter((a) => a.value < -0.5);
  const leftOutTotal = leftOut.reduce((t, a) => t - a.value, 0);
  const states = [...w.states, qClose, qOpen];
  const loading = w.loading || qClose.loading || qOpen.loading;
  const timed = m.kind !== 'balance';
  const windowText = m.kind === 'balance' ? `at ${w.periodText(close)}` : `${time} to ${w.periodText(close)}`;

  // The picker's groups, in order.
  const groups = [...new Set(section.measures.map((x) => x.group))];

  return (
    <ReportLayout title={section.title} help={PARETO_HELP}>
      <SlicerPanel />
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden flex flex-col gap-3 pr-1">
        <Busy value={loading}>
          <PageHeader title={`${m.label} by ${d.label}`} subtitle={`${windowText}${section.scopeNote ? ` · ${section.scopeNote}` : ''}`} header={w.header} loading={loading} time={timed} />
          <section className="bg-white rounded-lg border border-line px-4 py-3 flex flex-wrap items-end gap-x-6 gap-y-3 text-[12px]">
            <label className="grid gap-1">
              <span className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted">Analyze</span>
              <select
                value={m.key}
                onChange={(e) => {
                  const next = section.measures.find((x) => x.key === e.target.value)!;
                  setMKey(next.key);
                  // Keep the ranking dimension when the new measure offers it.
                  if (!dimsFor(section, next).some((x) => x.key === d.key)) setDKey(preferred(dimsFor(section, next)));
                }}
                title={m.help}
                className="border border-gray-300 rounded px-2 py-1.5 text-[12.5px] font-semibold bg-[#FFF8DB] min-w-[240px]"
              >
                {groups.map((g) => (
                  <optgroup key={g} label={g}>
                    {section.measures
                      .filter((x) => x.group === g)
                      .map((x) => (
                        <option key={x.key} value={x.key}>
                          {x.label}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <div className="grid gap-1">
              <span className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted">Ranked by</span>
              <span role="group" aria-label="Ranked by" className="inline-flex flex-wrap rounded-md border border-line bg-soft p-0.5 gap-0.5">
                {dims.map((x) => (
                  <button
                    key={x.key}
                    type="button"
                    aria-pressed={x.key === d.key}
                    onClick={() => setDKey(x.key)}
                    className={`px-2.5 py-1 rounded text-[11.5px] font-semibold border-b-2 ${x.key === d.key ? 'bg-white text-ink shadow-sm border-brand' : 'text-gray-600 border-transparent hover:text-ink'}`}
                  >
                    {x.label}
                  </button>
                ))}
              </span>
            </div>
            <label className="grid gap-1">
              <span className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted">Cutoff</span>
              <span className="inline-flex items-center gap-2">
                <input type="range" min={0} max={100} step={1} value={cutoff} onChange={(e) => setCutoff(Number(e.target.value))} aria-label="Cutoff %" className="w-40 accent-[#3A506B]" />
                <CutoffInput value={cutoff} onChange={setCutoff} />
              </span>
            </label>
            {p && p.count > 0 && (
              <p className="text-[13px] text-gray-700 ml-auto">
                <b className="text-ink">{cutoff}%</b> of {m.noun} comes from <b className="text-ink">{p.vital}</b> of {p.count} {d.noun}
              </p>
            )}
          </section>
          <Guard states={states}>
            {!p ? (
              <p className="text-[12px] text-muted p-2">Loading…</p>
            ) : (
              <div className="grid gap-3 min-[1500px]:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] items-start">
                <Card title={`${m.label} by ${d.label}`} note={`${windowText} · share of the total, largest first, with the running total`}>
                  <ParetoBody p={p} totalLabel={m.label} noun={d.noun} action={m.action} format={format} />
                  {leftOut.length > 0 && (
                    <p className="mt-1.5 text-[11px] text-muted">
                      {leftOut.length} {leftOut.length === 1 ? d.noun.replace(/s$/, '') : d.noun} with the opposite sign ({format(leftOutTotal)}) {leftOut.length === 1 ? 'is' : 'are'} left out of the ranking.
                    </p>
                  )}
                </Card>
                <Card title={`${m.label} Breakdown by ${d.label}`} note={`${windowText} · in % · cumulative`}>
                  <ParetoMatrix p={p} format={format} dimLabel={d.label} />
                </Card>
              </div>
            )}
          </Guard>
        </Busy>
      </main>
    </ReportLayout>
  );
}

/** Every item ranked: the vital few and the rest as collapsible groups with subtotals, and the grand total. */
function ParetoMatrix({ p, format, dimLabel }: { p: Pareto; format: (v: number) => string; dimLabel: string }) {
  // The others start collapsed: the benchmarked few are the point.
  const [closed, setClosed] = useState<Set<string>>(new Set(['rest']));
  const max = Math.max(...p.items.map((i) => i.value), 1);
  let run = 0;
  const rows = p.items.map((i, n) => {
    run += i.value;
    return { ...i, rank: n + 1, cum: run, cumPct: p.total ? run / p.total : 0 };
  });
  const groups = [
    { key: 'vital', label: `Benchmarked ${Math.round(p.threshold * 100)}%`, rows: rows.slice(0, p.vital) },
    { key: 'rest', label: 'Others', rows: rows.slice(p.vital) },
  ].filter((g) => g.rows.length);
  const toggle = (k: string) =>
    setClosed((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const td = 'px-2.5 py-[4px] text-right whitespace-nowrap tabular-nums';
  return (
    <div className="overflow-x-auto rounded-md border border-line">
      <table className="min-w-full border-collapse text-[12px] text-ink">
        <thead className="bg-ink text-white">
          <tr>
            <th className="sticky left-0 bg-ink px-2.5 py-2 text-left font-bold">{dimLabel}</th>
            <th className="px-2.5 py-2 text-right font-bold">Rank</th>
            <th className="px-2.5 py-2 text-right font-bold">Amount</th>
            <th className="px-2.5 py-2 text-left font-bold w-[18%]" aria-label="Bar" />
            <th className="px-2.5 py-2 text-right font-bold">%</th>
            <th className="px-2.5 py-2 text-right font-bold">Cumulative</th>
            <th className="px-2.5 py-2 text-right font-bold">Cum. %</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            const sum = g.rows.reduce((t, r) => t + r.value, 0);
            const last = g.rows[g.rows.length - 1];
            const isOpen = !closed.has(g.key);
            return (
              <Fragment key={g.key}>
                {/* The group's total heads it, with the button to collapse or expand its rows. */}
                <tr className="bg-soft font-bold border-y border-line">
                  <th scope="row" className="sticky left-0 bg-soft text-left px-2.5 py-[5px] [font-weight:inherit]">
                    <button type="button" onClick={() => toggle(g.key)} aria-expanded={isOpen} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                      <span className="inline-grid place-items-center w-4 h-4 rounded border border-gray-400 text-[10px] leading-none text-gray-600">{isOpen ? '−' : '+'}</span>
                      Total of {g.label.toLowerCase()} [{g.rows.length}]
                    </button>
                  </th>
                  <td className={td} />
                  <td className={td}>{format(sum)}</td>
                  <td />
                  <td className={td}>{((sum / (p.total || 1)) * 100).toFixed(1)}%</td>
                  <td className={td}>{format(last.cum)}</td>
                  <td className={td}>{Math.round(last.cumPct * 100)}%</td>
                </tr>
                {isOpen &&
                  g.rows.map((r) => (
                    <tr key={`${r.rank}:${r.label}`} className="bg-white border-t border-line/60">
                      <th scope="row" className={`sticky left-0 bg-white text-left font-normal px-2.5 py-[4px] max-w-[280px] whitespace-normal break-words leading-snug border-l-[3px] ${g.key === 'vital' ? 'border-[#3A506B]' : 'border-transparent'}`} title={r.label}>
                        {r.label}
                      </th>
                      <td className={`${td} text-muted`}>{r.rank}</td>
                      <td className={td}>{format(r.value)}</td>
                      <td className="px-2.5">
                        <span className={`block h-3 rounded-sm ${g.key === 'vital' ? 'bg-[#3A506B]/70' : 'bg-[#B3B2AC]/70'}`} style={{ width: `${(r.value / max) * 100}%` }} />
                      </td>
                      <td className={td}>{((r.value / (p.total || 1)) * 100).toFixed(1)}%</td>
                      <td className={td}>{format(r.cum)}</td>
                      <td className={td}>{Math.round(r.cumPct * 100)}%</td>
                    </tr>
                  ))}
              </Fragment>
            );
          })}
          <tr className="bg-brand-soft font-bold border-t-2 border-ink">
            <th scope="row" className="sticky left-0 bg-brand-soft text-left px-2.5 py-[6px] [font-weight:inherit]">
              Total [{p.count}]
            </th>
            <td className={td} />
            <td className={td}>{format(p.total)}</td>
            <td />
            <td className={td}>100%</td>
            <td className={td}>{format(p.total)}</td>
            <td className={td}>100%</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/**
 * The cutoff typed in, beside the slider: whole numbers 0–100 apply as they are typed; anything else (blank,
 * out of range) waits, and on leaving the box or Esc it goes back to the cutoff in force.
 */
function CutoffInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  // Follow the slider.
  useEffect(() => setDraft(String(value)), [value]);
  const apply = (text: string) => {
    setDraft(text);
    const v = Number(text);
    if (text.trim() !== '' && Number.isInteger(v) && v >= 0 && v <= 100) onChange(v);
  };
  return (
    <span className="inline-flex items-center rounded border border-line bg-white px-1.5 py-0.5 focus-within:border-[#3A506B] focus-within:ring-1 focus-within:ring-[#3A506B]">
      <input
        type="text"
        inputMode="numeric"
        value={draft}
        onChange={(e) => apply(e.target.value.replace(/[^\d]/g, '').slice(0, 3))}
        onBlur={() => setDraft(String(value))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          else if (e.key === 'Escape') {
            setDraft(String(value));
            e.currentTarget.blur();
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            onChange(Math.min(100, Math.max(0, value + (e.key === 'ArrowUp' ? 1 : -1))));
          }
        }}
        aria-label="Cutoff % (type a value)"
        className="w-8 text-right font-bold tabular-nums bg-transparent outline-none"
      />
      <span className="font-bold text-gray-500">%</span>
    </span>
  );
}
