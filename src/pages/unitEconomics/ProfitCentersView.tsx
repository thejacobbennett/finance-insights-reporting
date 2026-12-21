import { useState } from 'react';

import { Toggle } from '@/components/analysis/ui';
import { Card } from '@/components/cfo/ui';
import { RankBars } from '@/components/unitEconomics/charts';
import { mm } from '@/services/analysis/format';
import { combine, costPerUnit, profitPerUnit, KPI, KPIS, peerStats, peerValue, rankOf, revPerUnit, type KpiDef, type PcEcon } from '@/services/unitEconomics/calc';
import { compact, perUnit, perUnitDelta } from '@/services/unitEconomics/format';

import { fmtKpi, Footnote, Pill, type View } from './shared';

const short = (pc: string) => pc.replace(/^P\d+\s+/, '');

export function ProfitCentersView({ v }: { v: View }) {
  return (
    <>
      {v.d.pcs.length === 1 ? <Profile v={v} p={v.d.pcs[0]} /> : <ProfileHint v={v} />}
      <Ranking v={v} />
    </>
  );
}

/** Every profit center's three headline KPIs, ranked by profit per unit; the ones in scope are highlighted when a profit center filter is on. */
function Ranking({ v }: { v: View }) {
  const { d, L, labels, unit, u } = v;
  const [all, setAll] = useState(false);
  const sorted = [...d.peers].sort((a, b) => (profitPerUnit(b.e) ?? -Infinity) - (profitPerUnit(a.e) ?? -Infinity));
  const n = sorted.length;
  const long = n > 30;
  const shown = long && !all ? [...sorted.slice(0, 15), ...sorted.slice(-15)] : sorted;
  const inScope = new Set(d.pcs.map((p) => p.pc));
  const e = d.scope[L];
  const fmt = (x: number) => perUnit(x, unit);
  const ref = { rev: revPerUnit(e), cost: costPerUnit(e), profit: profitPerUnit(e) };
  const third = (i: number) => (i < n / 3 ? 'top' : i < (2 * n) / 3 ? 'mid' : 'low');
  const rank = new Map(sorted.map((p, i) => [p.pc, i]));
  return (
    <Card
      title={`Profit center by profit center: the three headline KPIs, ${labels[L]}`}
      note={long ? <Toggle label="Rows" value={all ? 'all' : 'ends'} onChange={(x) => setAll(x === 'all')} options={[{ value: 'ends', label: 'Top & bottom 15' }, { value: 'all', label: `All ${n}` }]} /> : undefined}
    >
      <RankBars
        labels={shown.map((p) => short(p.pc))}
        highlight={v.pcFiltered ? (i) => inScope.has(shown[i].pc) : undefined}
        onPick={(i) => v.drillable.has(shown[i].pc) && v.onPlant(shown[i].pc)}
        columns={[
          { title: `Revenue per ${u.singular}`, values: shown.map((p) => revPerUnit(p.e)), format: fmt, reference: ref.rev !== null ? { value: ref.rev, label: 'Scope' } : undefined, colors: shown.map(() => '#3A3A3A') },
          {
            title: `Cost to serve per ${u.singular}`,
            values: shown.map((p) => costPerUnit(p.e)),
            format: fmt,
            reference: ref.cost !== null ? { value: ref.cost, label: 'Scope' } : undefined,
            colors: shown.map((p) => {
              const c = costPerUnit(p.e) ?? 0;
              return ref.cost === null ? '#A5A5A5' : c <= ref.cost * 0.95 ? '#2E6F9E' : c >= ref.cost * 1.05 ? '#C0504D' : '#A5A5A5';
            }),
          },
          {
            title: `${d.profit.label} per ${u.singular}`,
            values: shown.map((p) => profitPerUnit(p.e)),
            format: fmt,
            reference: ref.profit !== null ? { value: ref.profit, label: 'Scope' } : undefined,
            colors: shown.map((p) => ({ top: '#2E6F9E', mid: '#A5A5A5', low: '#C0504D' })[third(rank.get(p.pc) ?? 0)]),
          },
        ]}
      />
      <Footnote>
        {n} profit centers selling {u.plural} in {labels[L]} ({v.pcFiltered ? 'every profit center of the companies selected; the selected ones highlighted' : 'the scope'}), ranked by {d.profit.text} per{' '}
        {u.singular}. Dashed line = the scope as a whole. Cost to serve: blue at least 5% below the scope, red at least 5% above. Click a name (or select one profit center in the Filters) for its profile.
      </Footnote>
    </Card>
  );
}

function ProfileHint({ v }: { v: View }) {
  return (
    <p className="bg-white rounded-lg border border-line px-4 py-3 text-[12px] text-gray-600">
      <b className="text-ink">Profit center profile:</b> click a profit center below (or select one in the Filters) to see its headline KPIs ranked against its company’s other profit centers, each driver against
      their median, what is working, what is not, and what the gap is worth. {v.d.pcs.length} profit centers are in the current selection.
    </p>
  );
}

const DRIVERS = KPIS.filter((k) => k.group !== 'headline' && !k.noPeers);

/** The profit center against the median of its peers: 1 = the median, above 1 better. */
function score(def: KpiDef, x: number | null, median: number | null): number | null {
  if (x === null || median === null) return null;
  if (def.format === 'pct') return 1 + (x - median) * 5;
  if (median > 0 && x > 0) return def.up ? x / median : median / x;
  return (def.up ? x >= median : x <= median) ? 1.1 : 0.4;
}

function Profile({ v, p }: { v: View; p: PcEcon }) {
  const { d, labels, L, unit, u } = v;
  const e = p.e;
  const company = combine(d.peers.map((x) => x.e));
  const fmt = (x: number | null) => perUnit(x, unit);
  const n = d.peers.length;
  const heads = [KPI.rev, KPI.cost, KPI.profit].map((def) => {
    const val = def.value(e, p.prev);
    return { def, val, rank: rankOf(def, val, d.peers), company: def.value(company) };
  });
  const rankE = heads[2].rank;
  const drivers = DRIVERS.map((def) => {
    const x = def.value(e, p.prev);
    const s = peerStats(def, d.peers);
    // A line the profit center doesn't carry isn't compared.
    return { def, x, median: s.median, score: score(def, peerValue(def, p), s.median) };
  });
  const working = drivers.filter((r) => (r.score ?? 0) >= 1).sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, 3);
  const notWorking = drivers.filter((r) => r.score !== null && r.score < 0.9).sort((a, b) => (a.score ?? 0) - (b.score ?? 0)).slice(0, 3);
  const cpu = profitPerUnit(company);
  const gapE = cpu !== null && heads[2].val !== null ? (cpu - heads[2].val) * e.volume : null;
  const ccpu = costPerUnit(company);
  const gapC = ccpu !== null && heads[1].val !== null ? heads[1].val - ccpu : null;
  const tone = (rank: number | null) => (rank === null ? 'text-ink' : rank <= n / 3 ? 'text-[#2E6F9E]' : rank > (2 * n) / 3 ? 'text-neg' : 'text-[#B07A00]');
  const line = (r: (typeof drivers)[number]) => `${r.def.label(unit, v.d.profit)}: ${fmtKpi(r.def, r.x, unit)} (median ${fmtKpi(r.def, r.median, unit)})`;
  const title = `${short(p.pc)}: ${working.length ? working[0].def.label(unit, v.d.profit).toLowerCase() : 'no driver above the median'}${notWorking.length ? `, but ${notWorking.slice(0, 2).map((r) => r.def.label(unit, v.d.profit).toLowerCase()).join(' and ')} behind` : ''}`;
  return (
    <Card title={title} note={p.company}>
      <div className="flex flex-wrap gap-x-8 gap-y-1 text-[13px] font-semibold text-ink mb-3">
        <span>{compact(e.volume)} {u.plural}</span>
        <span>{compact(e.customers)} customers a month</span>
        <span>{compact(e.inv)} invoices</span>
        <span>
          {mm(e.profit)} {d.profit.text}
        </span>
        <span>{rankE !== null ? `#${rankE} of ${n} on ${d.profit.text} per ${u.singular}` : ''}</span>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {heads.map((h) => (
          <div key={h.def.key} className={`rounded-lg bg-soft border-l-4 px-3 py-2 ${h.rank === null ? 'border-gray-300' : h.rank <= n / 3 ? 'border-[#2E6F9E]' : h.rank > (2 * n) / 3 ? 'border-neg' : 'border-[#E0B400]'}`}>
            <div className="flex justify-between items-baseline">
              <p className="text-[12.5px] font-bold">{h.def.label(unit, v.d.profit)}</p>
              <p className="text-[13px] font-bold text-muted">{h.rank !== null ? `#${h.rank} of ${n}` : ''}</p>
            </div>
            <p className={`text-[30px] font-bold tabular-nums leading-tight ${tone(h.rank)}`}>{fmt(h.val)}</p>
            <p className="text-[11px] text-muted">Company {fmt(h.company)}</p>
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] mt-3">
        <div>
          <h4 className="text-[13px] font-bold mb-1">Driver KPIs vs the profit-center median</h4>
          <ul className="space-y-1">
            {drivers.map((r) => {
              const s = r.score === null ? null : Math.max(0, Math.min(r.score, 1.6));
              const color = s === null ? '#D4D4D4' : s >= 1 ? '#3A7D44' : s >= 0.9 ? '#E0B400' : '#C0504D';
              return (
                <li key={r.def.key} className="grid grid-cols-[minmax(0,13rem)_5rem_minmax(0,1fr)_7rem] items-center gap-2 text-[11.5px] bg-soft rounded px-2 py-1">
                  <span className="truncate">{r.def.label(unit, v.d.profit)}</span>
                  <b className="text-right tabular-nums">{fmtKpi(r.def, r.x, unit)}</b>
                  <span className="relative h-4">
                    <span aria-hidden className="absolute top-[-3px] bottom-[-3px] border-l-2 border-ink" style={{ left: `${(1 / 1.6) * 100}%` }} />
                    {s !== null && <span className="absolute left-0 top-0.5 h-3" style={{ width: `${(s / 1.6) * 100}%`, background: color }} />}
                  </span>
                  <span className="text-muted tabular-nums">median {fmtKpi(r.def, r.median, unit)}</span>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="space-y-2 bg-soft rounded-lg px-3 py-2.5">
          <Pill text="Working" tone="good" />
          {working.length ? working.map((r) => <p key={r.def.key} className="text-[11.5px]">{line(r)}</p>) : <p className="text-[11.5px] text-muted">No driver at the median or better yet.</p>}
          <div className="pt-1">
            <Pill text="Not working" tone="bad" />
          </div>
          {notWorking.length ? notWorking.map((r) => <p key={r.def.key} className="text-[11.5px]">{line(r)}</p>) : <p className="text-[11.5px] text-muted">Every driver within 10% of the median.</p>}
          <div className="pt-1">
            <Pill text="What the gap is worth" tone="none" />
          </div>
          {gapE !== null && cpu !== null && (
            <p className="text-[11.5px]">
              {gapE > 0
                ? `At the company’s ${fmt(cpu)} a ${u.singular} this profit center would earn ${mm(gapE)} more a year.`
                : `Earns ${mm(-gapE)} a year more than at the company’s ${fmt(cpu)} a ${u.singular}.`}
            </p>
          )}
          {gapC !== null && (
            <p className="text-[11.5px]">
              Cost to serve {perUnitDelta(gapC, unit)} a {u.singular} vs the company ({mm(Math.abs(gapC * e.volume))} a year {gapC >= 0 ? 'above' : 'below'}).
            </p>
          )}
        </div>
      </div>
      <Footnote>
        {labels[L]}; “company” = all {n} profit centers selling {u.plural} in the companies selected. Rank among those {n} (1 = best). Driver bars: the profit center against the median (line = the
        median); green at or better, amber within 10%, red further behind. Customers are average monthly sold-to customers.
      </Footnote>
    </Card>
  );
}
