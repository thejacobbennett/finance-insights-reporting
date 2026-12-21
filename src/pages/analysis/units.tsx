import { useEffect, useMemo, useState } from 'react';

import { HBars, NEG, TOTAL } from '@/components/analysis/charts';
import { Crumbs, Head, Loaded, Select, td, Toggle } from '@/components/analysis/ui';
import { SubVisual } from '@/components/visual/Visual';
import { growth, heatColor, isSupport, margin, type Pl, type Unit } from '@/services/analysis/calc';
import { mm, pf, sdol, spct, tone } from '@/services/analysis/format';
import { PARENT_LEVEL, unitParentsQuery } from '@/services/analysis/dax';
import { useDax } from '@/hooks/useDax';
import { UNIT_LEVEL, type DrillStep, type UnitLevel } from '@/services/analysis/model';

import { nextLevel, useUnits, type ShellInfo } from './AnalysisShell';
import { HScroll } from '@/components/visual/HScroll';

export type UnitMode = 'units' | 'pc';

/**
 * A breakdown's level and local drill path. "Units" walks the hierarchy from
 * the level beneath the scope (click a row to drill); "Profit centers" lists
 * every leaf. A ragged level (a rollup whose only child is itself) is skipped.
 */
export function useUnitDrill(info: ShellInfo, withAllocations = true) {
  const [mode, setMode] = useState<UnitMode>('units');
  const [drill, setDrill] = useState<DrillStep[]>([]);
  useEffect(() => setDrill([]), [info.scope, info.topLevel]);
  const last = drill[drill.length - 1];
  const level: UnitLevel = mode === 'pc' ? 'pc' : last ? nextLevel(last.level) : info.topLevel;
  const { state, units } = useUnits(info, level, mode === 'pc' ? [] : drill, withAllocations);
  useEffect(() => {
    if (mode === 'units' && level !== 'pc' && last && units.length === 1 && units[0].name === last.value)
      setDrill((d) => [...d, { level, value: units[0].name }]);
  }, [mode, level, last, units]);
  const crumbs = drill.filter((d, i) => i === 0 || d.value !== drill[i - 1].value);
  return {
    mode,
    setMode: (m: UnitMode) => {
      setMode(m);
      setDrill([]);
    },
    drill,
    crumbs,
    jump: (depth: number) => setDrill((d) => d.slice(0, d.findIndex((x) => x.value === crumbs[depth - 1]?.value) + 1 || 0)),
    drillInto: (u: Unit) => level !== 'pc' && setDrill((d) => [...d, { level, value: u.name }]),
    canDrill: mode === 'units' && level !== 'pc',
    level,
    state,
    units,
  };
}

type Drill = ReturnType<typeof useUnitDrill>;

function ModeToggle({ d, topLevel }: { d: Drill; topLevel: UnitLevel }) {
  return (
    <Toggle
      label="Breakdown level"
      value={d.mode}
      onChange={d.setMode}
      options={[
        { value: 'units', label: `By ${UNIT_LEVEL[topLevel].label.toLowerCase()}` },
        { value: 'pc', label: 'By profit center' },
      ]}
    />
  );
}

const RANKS = [
  { value: 'rev', label: 'revenue' },
  { value: 'gm', label: 'gross margin' },
  { value: 'ebitda', label: 'EBITDA' },
  { value: 'tc', label: 'terminal contribution' },
  { value: 'niat', label: 'net income' },
  { value: 'dni', label: 'change in net income' },
] as const;
type Rank = (typeof RANKS)[number]['value'];

const csvCell = (v: string | number) => (typeof v === 'number' ? String(Math.round(v)) : `"${v.replace(/"/g, '""')}"`);

function exportCsv(units: Unit[], total: Pl, totalName: string, labels: string[]) {
  const L = labels.length - 1;
  const lines = ['rev', 'gm', 'ebitda', 'tc', 'niat'] as const;
  const names = { rev: 'Revenue', gm: 'Gross margin', ebitda: 'EBITDA', tc: 'Terminal contribution', niat: 'Net income' };
  const head = ['Unit', ...lines.flatMap((k) => labels.map((l) => `${names[k]} ${l}`)), `GM % ${labels[L]}`, `EBITDA % ${labels[L]}`, `NI Δ ${labels[0]}→${labels[L]}`];
  const row = (name: string, pl: Pl) => [
    name,
    ...lines.flatMap((k) => pl[k]),
    pf(margin(pl.gm[L], pl.rev[L])),
    pf(margin(pl.ebitda[L], pl.rev[L])),
    pl.niat[L] - pl.niat[0],
  ];
  const csv = [head, ...units.map((u) => row(u.name, u.pl)), row(`Total — ${totalName}`, total)].map((r) => r.map(csvCell).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `Financial_Analysis_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

const sumPl = (units: Unit[], n: number): Pl => {
  const keys = Object.keys(units[0]?.pl ?? {}) as (keyof Pl)[];
  return Object.fromEntries(keys.map((k) => [k, Array.from({ length: n }, (_, i) => units.reduce((s, u) => s + u.pl[k][i], 0))])) as Pl;
};

/** A unit's P&L cells (revenue, growth, margins, net income and its change), as in the rows below. */
function UnitCells({ p, L }: { p: Pl; L: number }) {
  const dni = p.niat[L] - p.niat[0];
  return (
    <>
      <td className={td}>{mm(p.rev[L])}</td>
      <td className={`${td} ${tone(p.rev[L] - p.rev[0])}`}>{spct(growth(p.rev[0], p.rev[L]))}</td>
      <td className={`${td} ${tone(p.gm[L])}`}>{mm(p.gm[L])}</td>
      <td className={td}>{pf(margin(p.gm[L], p.rev[L]))}</td>
      <td className={`${td} ${tone(p.ebitda[L])}`}>{mm(p.ebitda[L])}</td>
      <td className={td}>{pf(margin(p.ebitda[L], p.rev[L]))}</td>
      <td className={`${td} ${tone(p.tc[L])}`}>{mm(p.tc[L])}</td>
      <td className={`${td} ${tone(p.niat[L])}`}>{mm(p.niat[L])}</td>
      <td className={`${td} ${tone(dni)}`}>{sdol(dni)}</td>
    </>
  );
}

/** Section 04: who earns, who drags — a ranked P&L by unit, plus the biggest movers. */
export function ProfitabilityByUnit({ info, scopeName }: { info: ShellInfo; scopeName: string }) {
  const d = useUnitDrill(info);
  const [rank, setRank] = useState<Rank>('niat');
  const { labels, short } = info.window;
  const L = labels.length - 1;
  const sorted = useMemo(() => {
    const key = (u: Unit) => (rank === 'dni' ? u.pl.niat[L] - u.pl.niat[0] : u.pl[rank][L]);
    return [...d.units].sort((a, b) => key(b) - key(a));
  }, [d.units, rank, L]);
  const total = useMemo(() => sumPl(d.units, labels.length), [d.units, labels.length]);
  const totalName = d.crumbs.length ? d.crumbs[d.crumbs.length - 1].value : scopeName;
  // The unit drilled into stays on screen as the Parent row; in "By profit center" each row names its division.
  const parentStep = d.mode === 'units' ? d.crumbs[d.crumbs.length - 1] : undefined;
  const parentLevel = PARENT_LEVEL[d.level];
  const parentsQ = useDax(d.mode === 'pc' && parentLevel ? unitParentsQuery(info.scope, info.window, d.level, []) : null);
  const parentOf = useMemo(() => {
    const unitCol = UNIT_LEVEL[d.level].column.replace(/^.*\[|\]$/g, '');
    const parentCol = parentLevel ? UNIT_LEVEL[parentLevel].column.replace(/^.*\[|\]$/g, '') : '';
    return new Map((parentsQ.rows ?? []).map((r) => [String(r[unitCol] ?? ''), String(r[parentCol] ?? '')]));
  }, [parentsQ.rows, d.level, parentLevel]);
  const showParentCol = d.mode === 'pc' && !!parentLevel;
  const movers = d.units
    .filter((u) => !isSupport(u.pl))
    .map((u) => ({ u, d: u.pl.niat[L] - u.pl.niat[0] }))
    .filter((x) => Math.abs(x.d) > 1);
  const bar = (x: { u: Unit; d: number }) => ({
    label: x.u.name,
    value: x.d,
    sub: `NI ${mm(x.u.pl.niat[0])} → ${mm(x.u.pl.niat[L])}`,
    color: x.d >= 0 ? TOTAL : NEG,
  });

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <ModeToggle d={d} topLevel={info.topLevel} />
        <Select label="Rank by" value={rank} onChange={setRank} options={RANKS} />
        <button
          type="button"
          disabled={!d.units.length}
          onClick={() => exportCsv(sorted, total, totalName, labels)}
          className="ml-auto px-2.5 py-1 text-[11px] font-semibold rounded border border-gray-300 hover:bg-gray-50 disabled:opacity-40"
        >
          Export CSV
        </button>
      </div>
      <Crumbs root={scopeName} path={d.crumbs.map((c) => c.value)} onJump={d.jump} />
      <Loaded state={d.state}>
        <HScroll>
          <table className="min-w-full border-collapse text-[12.5px] tabular-nums text-ink">
            <Head
              first={UNIT_LEVEL[d.level].label}
              cells={[
                ...(showParentCol ? [`Parent (${UNIT_LEVEL[parentLevel!].label.toLowerCase()})`] : []),`Revenue ${short[L]}`, `Rev Δ ${short[0]}→${short[L]}`, 'Gross margin', 'GM %', 'EBITDA', 'EBITDA %', 'Terminal contrib.', 'Net income', `NI Δ ${L}-yr`]}
            />
            <tbody>
              {parentStep && d.units.length > 0 && (
                <tr className="bg-soft font-bold border-t border-line">
                  <td data-depth={0} className="px-2.5 py-[5px] text-left whitespace-nowrap">
                    <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-muted mr-1.5">Parent · {UNIT_LEVEL[parentStep.level].label}</span>
                    {parentStep.value}
                  </td>
                  <UnitCells p={total} L={L} />
                </tr>
              )}
              {sorted.map((u) => {
                const support = isSupport(u.pl);
                const p = u.pl;
                const dni = p.niat[L] - p.niat[0];
                return (
                  <tr
                    key={u.name}
                    onClick={() => d.canDrill && d.drillInto(u)}
                    className={`border-t border-line/60 ${d.canDrill ? 'cursor-pointer' : ''} ${support ? 'text-gray-500' : ''}`}
                  >
                    <td data-depth={parentStep ? 1 : 0} className="px-2.5 py-[5px] text-left whitespace-nowrap" style={parentStep ? { paddingLeft: 30 } : undefined}>
                      {d.canDrill && <span className="text-gray-400 mr-1">›</span>}
                      {u.name}
                      {support && <span className="ml-1.5 text-[10px] rounded bg-gray-100 px-1">support</span>}
                    </td>
                    {showParentCol && <td className="px-2.5 py-[5px] text-left whitespace-nowrap text-muted">{parentOf.get(u.name) ?? '—'}</td>}
                    <td className={td}>{support ? '–' : mm(p.rev[L])}</td>
                    <td className={`${td} ${tone(support ? null : p.rev[L] - p.rev[0])}`}>{support ? '–' : spct(growth(p.rev[0], p.rev[L]))}</td>
                    <td className={`${td} ${tone(p.gm[L])}`}>{mm(p.gm[L])}</td>
                    <td className={td}>{pf(margin(p.gm[L], p.rev[L]))}</td>
                    <td className={`${td} ${tone(p.ebitda[L])}`}>{mm(p.ebitda[L])}</td>
                    <td className={td}>{pf(margin(p.ebitda[L], p.rev[L]))}</td>
                    <td className={`${td} ${tone(p.tc[L])}`}>{mm(p.tc[L])}</td>
                    <td className={`${td} ${tone(p.niat[L])}`}>{mm(p.niat[L])}</td>
                    <td className={`${td} ${tone(dni)}`}>{sdol(dni)}</td>
                  </tr>
                );
              })}
              {d.units.length > 1 && !parentStep && (
                <tr className="bg-soft font-bold border-t border-line">
                  <td className="px-2.5 py-[5px] text-left whitespace-nowrap">Total — {totalName}</td>
                  {showParentCol && <td />}
                  <td className={td}>{mm(total.rev[L])}</td>
                  <td className={td}>{spct(growth(total.rev[0], total.rev[L]))}</td>
                  <td className={td}>{mm(total.gm[L])}</td>
                  <td className={td}>{pf(margin(total.gm[L], total.rev[L]))}</td>
                  <td className={td}>{mm(total.ebitda[L])}</td>
                  <td className={td}>{pf(margin(total.ebitda[L], total.rev[L]))}</td>
                  <td className={td}>{mm(total.tc[L])}</td>
                  <td className={td}>{mm(total.niat[L])}</td>
                  <td className={`${td} ${tone(total.niat[L] - total.niat[0])}`}>{sdol(total.niat[L] - total.niat[0])}</td>
                </tr>
              )}
            </tbody>
          </table>
        </HScroll>
        <div className="grid gap-3 md:grid-cols-2 mt-3">
          <SubVisual title={`Largest net-income improvement · ${labels[0]}→${labels[L]}`} className="rounded border border-line p-2.5">
            <HBars format={sdol} bars={movers.filter((x) => x.d > 0).sort((a, b) => b.d - a.d).slice(0, 6).map(bar)} />
          </SubVisual>
          <SubVisual title={`Largest net-income decline · ${labels[0]}→${labels[L]}`} className="rounded border border-line p-2.5">
            <HBars format={sdol} bars={movers.filter((x) => x.d < 0).sort((a, b) => a.d - b.d).slice(0, 6).map(bar)} />
          </SubVisual>
        </div>
      </Loaded>
    </>
  );
}

const HEAT_COLS: { key: string; label: string; get: (p: Pl, L: number) => number | null; fmt: (v: number | null) => string }[] = [
  { key: 'rg', label: 'Revenue growth', get: (p, L) => growth(p.rev[0], p.rev[L]), fmt: spct },
  { key: 'gm', label: 'Gross margin %', get: (p, L) => margin(p.gm[L], p.rev[L]), fmt: pf },
  { key: 'eb', label: 'EBITDA margin', get: (p, L) => margin(p.ebitda[L], p.rev[L]), fmt: pf },
  { key: 'tc', label: 'Terminal contrib. margin', get: (p, L) => margin(p.tc[L], p.rev[L]), fmt: pf },
  { key: 'ni', label: 'Net income margin', get: (p, L) => margin(p.niat[L], p.rev[L]), fmt: pf },
  { key: 'rev', label: 'Revenue', get: (p, L) => p.rev[L], fmt: mm },
];

/** Section 06: where attention is needed — each column shaded weaker (red) to stronger (green). */
export function HeatMap({ info, scopeName }: { info: ShellInfo; scopeName: string }) {
  const d = useUnitDrill(info);
  const L = info.window.labels.length - 1;
  const rows = d.units.filter((u) => u.pl.rev[L] > 0).sort((a, b) => b.pl.rev[L] - a.pl.rev[L]);
  const values = rows.map((u) => HEAT_COLS.map((c) => c.get(u.pl, L)));
  const ranges = HEAT_COLS.map((_, j) => {
    const vs = values.map((r) => r[j]).filter((v): v is number => v !== null);
    return [Math.min(...vs), Math.max(...vs)];
  });
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 mb-2">
        <ModeToggle d={d} topLevel={info.topLevel} />
        <span className="ml-auto inline-flex items-center gap-1.5 text-[10.5px] text-gray-600">
          Weaker
          <span className="w-24 h-2.5 rounded-sm" style={{ background: 'linear-gradient(90deg, #D96B6B, #F3F2F1, #6DA064)' }} />
          Stronger
        </span>
      </div>
      <Crumbs root={scopeName} path={d.crumbs.map((c) => c.value)} onJump={d.jump} />
      <Loaded state={d.state}>
        <HScroll>
          <table className="min-w-full border-collapse text-[12.5px] tabular-nums text-ink">
            <Head first={UNIT_LEVEL[d.level].label} cells={HEAT_COLS.map((c) => (c.key === 'rev' ? `${c.label} (${info.window.short[L]})` : c.label))} />
            <tbody>
              {rows.map((u, i) => (
                <tr
                  key={u.name}
                  onClick={() => d.canDrill && d.drillInto(u)}
                  className={`border-b border-white ${d.canDrill ? 'cursor-pointer hover:outline hover:outline-1 hover:outline-[#E0B400]' : ''}`}
                >
                  <td className="px-2 py-1 text-left whitespace-nowrap">
                    {d.canDrill && <span className="text-gray-400 mr-1">›</span>}
                    {u.name}
                  </td>
                  {HEAT_COLS.map((c, j) => (
                    <td key={c.key} className={`${td} py-1`} style={{ background: heatColor(values[i][j], ranges[j][0], ranges[j][1]) }}>
                      {c.fmt(values[i][j])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p className="text-xs text-gray-400 p-2">No revenue-bearing units in this scope.</p>}
        </HScroll>
      </Loaded>
    </>
  );
}
