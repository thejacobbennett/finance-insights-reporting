import { Bridge, HBars } from '@/components/analysis/charts';
import { Loaded } from '@/components/analysis/ui';
import { Card } from '@/components/cfo/ui';
import { ProfitArea } from '@/components/unitEconomics/charts';
import { mm, pf } from '@/services/analysis/format';
import { costPerUnit, costToServe, monthProfit, monthRunning, quantile, seasonality, yearMonths, type Seasonality } from '@/services/unitEconomics/calc';
import { perUnit } from '@/services/unitEconomics/format';
import { COST_LINES, linesOf, MONTHS, runningKeys, UNITS, type ProfitDef } from '@/services/unitEconomics/model';

import { CostByGroup } from './Breakdown';
import { Caps, Footnote, Pill, type View } from './shared';

export function CostToServeView({ v }: { v: View }) {
  return (
    <>
      <Waterfall v={v} />
      <CostByGroup v={v} />
      <Season v={v} />
    </>
  );
}

function Waterfall({ v }: { v: View }) {
  const { d, L, labels, unit, u } = v;
  const P = d.profit;
  const lines = linesOf(P);
  const e = d.scope[L];
  const fmt = (x: number) => perUnit(x, unit);
  const share = e.rev > 0 ? e.costTotal / e.rev : null;
  const pcShares = d.peers.map((p) => (p.e.rev > 0 ? p.e.costTotal / p.e.rev : NaN));
  const median = quantile(pcShares, 0.5);
  const bars = labels.map((l, i) => ({ label: l, value: d.scope[i].rev > 0 ? d.scope[i].costTotal / d.scope[i].rev : 0, color: i === L ? '#C0504D' : '#B3B2AC' }));
  const steps = costToServe(e, P).map((s) => (s.total ? { ...s, label: s.label === 'Revenue' ? `Revenue ${fmt(s.value)}` : `${P.label} ${fmt(s.value)}` } : s));
  return (
    <Card title={`${P.costLabel} takes ${pf(share)} of revenue${median !== null ? `; the profit-center median is ${pf(median)}` : ''}`} note={`${fmt(costPerUnit(e) ?? NaN)} a ${u.singular}, ${labels[L]}`}>
      <div className="space-y-3">
        <div className="min-w-0">
          <Bridge steps={steps} format={fmt} axis={fmt} height={260} />
          <div className="grid gap-1.5 mt-1" style={{ gridTemplateColumns: `repeat(${lines.length + 2}, minmax(0, 1fr))` }}>
            <LineCell top={mm(e.rev)} bottom="Price, fees, other revenue" />
            {lines.map((c) => (
              <LineCell key={c.key} top={`${mm(e.cost[c.key])} · ${pf(e.rev > 0 ? e.cost[c.key] / e.rev : null, 0)}`} bottom={c.lever} />
            ))}
            <LineCell top={`${mm(e.profit)} · ${pf(e.rev > 0 ? e.profit / e.rev : null, 0)}`} bottom="All of the above" />
          </div>
          <p className="text-[10px] font-semibold text-gray-500 mt-1">Who moves it</p>
        </div>
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] items-stretch">
          <div className="rounded bg-soft px-3 py-2.5">
            <h4 className="text-[12.5px] font-bold text-ink mb-2">
              {P.costLabel} as % of revenue (revenue less {P.text})
            </h4>
            <HBars bars={bars} format={(x) => pf(x)} />
            {median !== null && (
              <p className="text-[11px] text-gray-700 mt-2 leading-snug">
                The scope is {pf(Math.abs((share ?? 0) - median))} {(share ?? 0) > median ? 'above' : 'below'} the median of its {d.peers.length} profit centers ({pf(median)}). A share of
                revenue moves with product prices; cost is managed per {u.singular}.
              </p>
            )}
          </div>
          <div className="rounded bg-brand px-4 py-3">
            <p className="text-[16px] font-bold text-ink">
              Every {u.stepText} = {mm(u.step * e.volume)} a year
            </p>
            <p className="text-[11.5px] text-ink/80 mt-0.5">
              On {labels[L]}’s {(e.volume / 1e6).toFixed(1)}M {u.plural}: the value of moving revenue, {P.costText} or {P.text} per {u.singular}.
            </p>
          </div>
        </div>
      </div>
      <Footnote>
        {P.label} = revenue − {lines.map((c) => c.label.toLowerCase()).join(' − ')}. Operating, Marketing and G&A are regrouped by their Level 4 groups; the lines below EBITDA are the P&L
        Analysis lines (see “?”). Profit centers counted: {d.scope[L].pcs} selling {u.plural}.
        {P.companyLevel && ' Below operating income much of the cost (interest, taxes) is booked at company level, so it sits on few profit centers.'}
      </Footnote>
    </Card>
  );
}

function LineCell({ top, bottom }: { top: string; bottom: string }) {
  return (
    <div className="rounded bg-soft px-1.5 py-1 text-center">
      <p className="text-[10.5px] font-semibold text-ink tabular-nums">{top}</p>
      <p className="text-[10px] text-gray-500 leading-tight">{bottom}</p>
    </div>
  );
}

function Season({ v }: { v: View }) {
  const { months, monthYears, unit, u } = v;
  const P = v.d.profit;
  const others = runningKeys(P).length;
  const year = monthYears[monthYears.length - 1];
  const ms = yearMonths(months, year);
  const s = seasonality(ms, unit, P);
  const yl = `FY${String(year).slice(2)}`;
  const profit = ms.map((m) => (m ? monthProfit(m, P) : null));
  const flat = s?.rows.filter((r) => runningKeys(P).includes(r.key as never) && r.kind === 'Flat all year').length ?? 0;
  const cogsMoves = s?.rows.find((r) => r.key === 'cogs')?.kind === 'Moves with sales';
  return (
    <>
      <Card title={`Revenue swings with the season but most costs do not: the peak months carry the year`} note={`by month, ${yl} ($M)`} loading={v.monthly.loading}>
        <Loaded state={v.monthly} height="h-64">
          <ProfitArea revenue={ms.map((m) => (m ? m.rev : null))} running={ms.map((m) => (m ? monthRunning(m, P) : null))} variable={ms.map((m) => (m ? m.cost.cogs : null))} profitLabel={P.label} />
          <MonthChips label={P.label} values={profit} />
        </Loaded>
        <Footnote>
          Running costs are {others ? runningKeys(P).map((k) => COST_LINES.find((c) => c.key === k)!.label.toLowerCase()).join(', ') : 'none for gross margin'}; cost of sales moves with what is sold. Period 013 left out.
        </Footnote>
      </Card>
      <Card
        title={cogsMoves && others ? `Only cost of sales follows the season; ${flat} of the other ${others} cost lines stay flat all year` : 'Each line month by month'}
        note={`${yl} ($000; every row on its own scale, from zero)`}
        loading={v.monthly.loading}
      >
        <Loaded state={v.monthly} height="h-64">
          {s ? <SeasonGrid s={s} unitPlural={UNITS[unit].plural} /> : <p className="text-xs text-gray-500">Needs at least eight months of {yl} data.</p>}
        </Loaded>
        {s && <Typical s={s} measure={P} />}
        <Footnote>
          Peak months (shaded) are {yl}’s five months with the most {u.plural}; “peak vs off-season” compares their average month with the other months’ average. One-off spikes (annual charges,
          true-ups) show as single tall bars.
        </Footnote>
      </Card>
    </>
  );
}

function MonthChips({ label, values }: { label: string; values: (number | null)[] }) {
  return (
    <div className="grid gap-1 mt-1" style={{ gridTemplateColumns: `7.6% repeat(12, 1fr) 1.6%` }}>
      <span className="text-[10px] font-semibold text-gray-500 self-center">{label}</span>
      {values.map((x, i) => (
        <span key={MONTHS[i]} className={`text-center text-[11px] font-bold tabular-nums rounded py-1.5 ${x === null ? 'text-gray-300' : x < 0 ? 'bg-[#F4CCCC] text-neg' : 'bg-[#D9EAD3] text-[#2E7D32]'}`}>
          {x === null ? '–' : `${x < 0 ? '-' : '+'}${mm(Math.abs(x))}`}
        </span>
      ))}
      <span />
    </div>
  );
}

const KIND_TONE = { Seasonal: 'mid', 'Moves with sales': 'bad', 'Partly variable': 'none', 'Flat all year': 'none', Steady: 'none' } as const;

function SeasonGrid({ s, unitPlural }: { s: Seasonality; unitPlural: string }) {
  const k = (x: number) => Math.round(x / 1e3).toLocaleString('en-US');
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full border-collapse text-[11px] tabular-nums text-ink">
        <thead>
          <tr className="text-[11px] font-bold text-gray-700 bg-white">
            <th className="text-left px-2 py-1 w-[15rem] min-w-[12rem]" />
            {MONTHS.map((m, i) => (
              <th key={m} className={`px-1 py-1 text-center ${s.peak.includes(i) ? 'bg-[#E6EEF8]' : ''}`}>
                {m}
              </th>
            ))}
            <th className="px-2 py-1 text-right whitespace-nowrap">Peak vs off-season</th>
          </tr>
        </thead>
        <tbody>
          {s.rows.map((r) => {
            const max = Math.max(...r.values.map((x) => Math.abs(x ?? 0)), 1);
            const isE = r.key === 'profit';
            const line = COST_LINES.find((c) => c.key === r.key);
            const rev = s.rows[0].total;
            return (
              <tr key={r.key} className={`border-t ${isE ? 'border-ink border-t-2' : 'border-line'}`}>
                <td className={`px-2 py-1.5 ${line ? 'border-l-[3px] border-[#C0504D]' : ''}`}>
                  <p className="font-bold text-[12px]">{r.label}</p>
                  <p className="text-[10px] text-gray-500">
                    {mm(r.total)} in the year{line && rev > 0 ? ` · ${pf(r.total / rev, 0)} of revenue` : ''}
                  </p>
                </td>
                {r.values.map((x, i) => (
                  <td key={i} className={`px-1 py-1 align-bottom ${s.peak.includes(i) ? 'bg-[#F3F7FC]' : ''}`}>
                    {x === null ? (
                      <span className="block text-center text-gray-300">–</span>
                    ) : (
                      <div className="flex flex-col items-center justify-end h-[44px]">
                        <span className={`text-[9.5px] ${isE ? (x < 0 ? 'text-neg font-bold' : 'text-[#2E7D32] font-bold') : 'text-gray-700'}`}>{`${isE && x > 0 ? '+' : ''}${k(x)}`}</span>
                        <span
                          className="w-[70%] rounded-sm"
                          style={{ height: `${Math.max((Math.abs(x) / max) * 28, 1.5)}px`, background: isE ? (x < 0 ? '#C0504D' : '#3A7D44') : r.key === 'rev' ? '#1F1F1F' : r.key === 'cogs' ? '#A5A5A5' : '#5F5F5F' }}
                        />
                      </div>
                    )}
                  </td>
                ))}
                <td className="px-2 py-1 text-right whitespace-nowrap">
                  {isE ? (
                    <span className="text-[10.5px]">
                      <b className="text-[#2E7D32]">{`${r.peakAvg >= 0 ? '+' : '-'}${mm(Math.abs(r.peakAvg))}`}</b> peak month ·{' '}
                      <b className={r.offAvg < 0 ? 'text-neg' : 'text-[#2E7D32]'}>{`${r.offAvg >= 0 ? '+' : '-'}${mm(Math.abs(r.offAvg))}`}</b> off-season
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-2">
                      <b className={`text-[14px] ${r.kind === 'Moves with sales' ? 'text-neg' : ''}`}>{r.change === null ? '–' : `${r.change >= 0 ? '+' : '−'}${Math.round(Math.abs(r.change) * 100)}%`}</b>
                      {r.kind && <Pill text={r.kind} tone={KIND_TONE[r.kind]} />}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="sr-only">Peak months: the five with the most {unitPlural}.</p>
    </div>
  );
}

/** A typical peak month and a typical off-season month, line by line. */
function Typical({ s, measure }: { s: Seasonality; measure: ProfitDef }) {
  const row = (key: string) => s.rows.find((r) => r.key === key)!;
  const rev = row('rev');
  const cogs = row('cogs');
  const e = row('profit');
  const n = runningKeys(measure).length;
  const other = (side: 'peakAvg' | 'offAvg') => s.rows.filter((r) => runningKeys(measure).includes(r.key as never)).reduce((t, r) => t + r[side], 0);
  const box = (side: 'peakAvg' | 'offAvg', title: string, good: boolean) => (
    <div className={`rounded px-3 py-2 ${good ? 'bg-[#E6F2EA]' : 'bg-[#FBE9E7]'}`}>
      <Caps>{title}</Caps>
      <p className="text-[12.5px] mt-0.5">
        <b>{mm(rev[side])}</b> revenue − <b>{mm(cogs[side])}</b> cost of sales{n > 0 && <> − <b>{mm(other(side))}</b> other {n} line{n === 1 ? '' : 's'}</>} ={' '}
        <b className={e[side] < 0 ? 'text-neg' : 'text-[#1F7A4D]'}>{`${e[side] >= 0 ? '+' : '-'}${mm(Math.abs(e[side]))}`}</b>
      </p>
    </div>
  );
  const peakNames = s.peak.map((i) => MONTHS[i]).join(', ');
  return (
    <div className="grid gap-2 md:grid-cols-2 mt-3">
      {box('peakAvg', `A typical peak month (${peakNames})`, e.peakAvg >= 0)}
      {box('offAvg', 'A typical off-season month', e.offAvg >= 0)}
    </div>
  );
}

