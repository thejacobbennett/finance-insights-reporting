import { Kpi, KpiRow } from '@/components/analysis/ui';
import { TopList } from '@/components/unitEconomics/charts';
import { growth } from '@/services/analysis/calc';
import { mm, pf, spct } from '@/services/analysis/format';
import { KPI, peerStats, type KpiDef } from '@/services/unitEconomics/calc';
import { compact, perUnit, perUnitDelta } from '@/services/unitEconomics/format';
import { linesOf } from '@/services/unitEconomics/model';

import { ProfitByGroup } from './Breakdown';
import { basisNote, Caps, Footnote, Pill, type View } from './shared';

/** FY at a glance: the scope's headline numbers, then revenue − cost = profit per unit with the best and worst profit centers. */
export function SummaryView({ v }: { v: View }) {
  const { d, L, labels, u } = v;
  const e = d.scope[L];
  const p = d.scope[L - 1];
  const yoy = (a: number, b: number | undefined) => (b === undefined ? '' : `${spct(growth(b, a))} vs ${labels[L - 1]}`);
  return (
    <>
      <KpiRow count={5}>
        <Kpi label="Profit centers" value={String(e.pcs)} sub={`${v.basis === 'all' ? 'all in scope' : `selling ${u.plural}`}, ${labels[L]}`} />
        <Kpi label={`${u.plural} sold`} value={compact(e.volume)} sub={yoy(e.volume, p?.volume)} subTone={tone(e.volume, p?.volume)} />
        <Kpi label="Revenue" value={mm(e.rev)} sub={yoy(e.rev, p?.rev)} subTone={tone(e.rev, p?.rev)} />
        <Kpi label={d.profit.label} value={mm(e.profit)} sub={`${pf(e.rev > 0 ? e.profit / e.rev : null)} of revenue · ${yoy(e.profit, p?.profit)}`} subTone={tone(e.profit, p?.profit)} />
        <Kpi label="Customers" value={compact(e.customers)} sub={`average a month (sold-to) · ${compact(e.inv)} invoices`} />
      </KpiRow>

      <div className="grid gap-3 xl:grid-cols-[1fr_auto_1fr_auto_1fr] items-stretch">
        <Headline v={v} def={KPI.rev} color="bg-[#1F7A4D]" top="Highest" bottom="Lowest" />
        <Op>−</Op>
        <Headline v={v} def={KPI.cost} color="bg-neg" top="Lowest" bottom="Highest" />
        <Op>=</Op>
        <Headline v={v} def={KPI.profit} color="bg-ink" top="Best" bottom="Weakest" />
      </div>
      <Footnote>
        {labels[L]} = fiscal year July–June{v.window.throughPeriod < 12 ? `, through period ${v.window.throughPeriod}` : ''}. {basisNote(v)} Per-unit figures divide the profit centers’ P&L ({d.profit.text} = revenue −{' '}
        {linesOf(d.profit).map((c) => c.label.toLowerCase()).join(' − ')}) by the {u.plural} they sold (FACT_SALES_ORDER_SUMMARY). Profit-center
        lists rank {v.pcFiltered ? 'the selected companies’ profit centers' : 'the profit centers in scope'}; click a name to drill to that plant. Customers are average monthly sold-to counts,
        summed over profit centers.
      </Footnote>
      <ProfitByGroup v={v} />
    </>
  );
}

const tone = (a: number, b: number | undefined) => (b === undefined ? undefined : a >= b ? 'text-[#1F7A4D]' : 'text-neg');

function Op({ children }: { children: string }) {
  return <span className="hidden xl:grid place-items-center text-[28px] font-bold text-ink">{children}</span>;
}

function Headline({ v, def, color, top, bottom }: { v: View; def: KpiDef; color: string; top: string; bottom: string }) {
  const { d, L, labels, unit } = v;
  const first = Math.max(0, L - 2);
  const now = def.value(d.scope[L]);
  const then = def.value(d.scope[first]);
  const prev = def.value(d.scope[L - 1]);
  const change = now !== null && prev !== null ? now - prev : null;
  const better = change === null || Math.abs(change) < 0.0005 ? null : def.up ? change > 0 : change < 0;
  const stats = peerStats(def, d.peers);
  // Rank the profit centers in scope; a single one ranks among its company's others.
  const list = (d.pcs.length > 1 ? d.pcs : d.peers)
    .map((p) => ({ label: p.pc.replace(/^P\d+\s+/, ''), value: def.value(p.e), key: v.drillable.has(p.pc) ? p.pc : undefined }))
    .filter((x): x is { label: string; value: number; key: string | undefined } => x.value !== null)
    .sort((a, b) => (def.up ? b.value - a.value : a.value - b.value));
  const fmt = (x: number) => perUnit(x, unit);
  return (
    <div className="bg-white rounded-lg border border-line overflow-hidden min-w-0">
      <div className={`${color} text-white px-4 py-3`}>
        <p className="text-[13px] font-bold">{def.label(unit, v.d.profit)}</p>
        <div className="flex items-end justify-between gap-3 mt-1">
          <p className="text-[34px] leading-none font-bold tabular-nums">{fmt(now ?? NaN)}</p>
          {better === null ? <Pill text="Flat" tone="none" /> : <Pill text={better ? 'Improving' : 'Worse'} tone={better ? 'good' : 'bad'} />}
        </div>
        <p className="text-[11.5px] font-semibold mt-2 opacity-95">
          {labels[first]} → {labels[L]}: {fmt(then ?? NaN)} → {fmt(now ?? NaN)}
          {now !== null && then !== null ? ` (${Math.abs(now - then) < 0.005 ? 'flat' : perUnitDelta(now - then, unit)})` : ''}
        </p>
      </div>
      <div className="bg-soft px-4 py-2 border-b border-line">
        <Caps>Profit centers, {labels[L]}</Caps>
        <p className="flex flex-wrap gap-x-4 text-[11px] text-muted mt-0.5">
          <span>
            Median <b className="text-ink tabular-nums">{fmt(stats.median ?? NaN)}</b>
          </span>
          <span>
            Range <b className="text-ink tabular-nums">{stats.min !== null && stats.max !== null ? `${fmt(stats.min)} – ${fmt(stats.max)}` : '–'}</b>
          </span>
          <span>
            Best quartile <b className="text-ink tabular-nums">{fmt(stats.best ?? NaN)}</b>
          </span>
        </p>
      </div>
      <div className="@container px-4 py-3">
        <div className="grid gap-3 @min-[560px]:grid-cols-2">
        <TopList title={`${top} ${Math.min(5, list.length)}`} tone="good" items={list.slice(0, 5)} format={fmt} onPick={v.onPlant} />
        {list.length > 5 && <TopList title={`${bottom} ${Math.min(5, list.length - 5)}`} tone="bad" items={list.slice(Math.max(5, list.length - 5)).reverse()} format={fmt} onPick={v.onPlant} />}
        </div>
      </div>
    </div>
  );
}
