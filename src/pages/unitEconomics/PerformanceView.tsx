import { useState } from 'react';

import { Bridge } from '@/components/analysis/charts';
import { Head, Loaded, Select, td } from '@/components/analysis/ui';
import { Card } from '@/components/cfo/ui';
import { MonthlyCombo } from '@/components/unitEconomics/charts';
import { mm } from '@/services/analysis/format';
import { costPerUnit, profitPerUnit, fit, monthProfit, perUnitBridge, perUnitOf, revPerUnit, yearMonths } from '@/services/unitEconomics/calc';
import { compact, perUnit, perUnitDelta } from '@/services/unitEconomics/format';
import { linesOf } from '@/services/unitEconomics/model';

import { MixTable } from './Breakdown';
import { Footnote, type View } from './shared';

/** The profit measure by month against volume (with the fitted line), then per unit from one year to another and what moved it, member by member. */
export function PerformanceView({ v }: { v: View }) {
  const fallback = `${Math.max(0, v.L - 2)}-${v.L}`;
  const [picked, setPeriod] = useState(fallback);
  // An earlier As Of can have fewer years than the pair picked before it: fall back to the default pair then.
  const period = picked.split('-').every((i) => Number(i) <= v.L) ? picked : fallback;
  const [a, b] = period.split('-').map(Number);
  return (
    <>
      <Monthly v={v} />
      <YearBridge v={v} period={period} setPeriod={setPeriod} />
      <MixTable v={v} a={a} b={b} />
    </>
  );
}

function Monthly({ v }: { v: View }) {
  const { months, monthYears, unit, u } = v;
  const P = v.d.profit;
  const byYear = monthYears.map((y) => yearMonths(months, y));
  const last = byYear[byYear.length - 1] ?? [];
  const profit = byYear.map((ms) => ms.map((m) => (m ? monthProfit(m, P) : null)));
  const vol = last.map((m) => (m ? m.vol[unit] : null));
  const f = fit(last.filter((m): m is NonNullable<typeof m> => m !== null && m.vol[unit] > 0).map((m) => ({ x: m.vol[unit], y: monthProfit(m, P) })));
  const yl = `FY${String(monthYears[monthYears.length - 1]).slice(2)}`;
  const be = f && f.r > 0.6 && f.breakEven !== null && f.breakEven > 0 ? f.breakEven : null;
  const title = be ? `${P.label} moves with ${u.plural}: months selling under ~${compact(be)} lose money` : `${P.label} and ${u.plural} by month`;
  const fitText = f
    ? `${yl}: ${P.label} ≈ $${(f.slope).toFixed(2)} × ${u.plural} ${f.intercept < 0 ? '−' : '+'} ${mm(Math.abs(f.intercept))} (r = ${f.r.toFixed(2)})`
    : undefined;
  return (
    <Card title={title} note={fitText} loading={v.monthly.loading}>
      <Loaded state={v.monthly} height="h-64">
        <MonthlyCombo
          years={monthYears.map((y) => `FY${String(y).slice(2)}`)}
          profit={profit}
          profitLabel={P.label}
          volume={vol}
          volumeLabel={`${u.plural[0].toUpperCase()}${u.plural.slice(1)} sold`}
          perUnit={last.map((m) => (m && m.vol[unit] > 0 ? perUnit(monthProfit(m, P) / m.vol[unit], unit) : null))}
          perUnitLabel={`${P.label} per ${u.singular}, ${yl}`}
          formatVolume={(x) => `${compact(x)} ${u.abbr}`}
        />
      </Loaded>
      <Footnote>
        {P.label} by fiscal month (July–June) for the same profit centers the per-unit figures count; period 013 (year-end entries) is left out of the months. The fit is {yl}’s monthly {P.label} on its
        monthly {u.plural}: the slope is what one more {u.singular} adds, the intercept the month’s cost that doesn’t move with volume.
      </Footnote>
    </Card>
  );
}

function YearBridge({ v, period, setPeriod }: { v: View; period: string; setPeriod: (p: string) => void }) {
  const { d, labels, unit, u } = v;
  const options = labels.flatMap((a, i) => labels.slice(i + 1).map((b, k) => ({ value: `${i}-${i + 1 + k}`, label: `${a} → ${b}` })));
  const [a, b] = period.split('-').map(Number);
  const steps = perUnitBridge(d.scope[a], d.scope[b], [labels[a], labels[b]], d.profit).map((s) => (s.label === 'Revenue per unit' ? { ...s, label: `Revenue per ${u.singular}` } : s));
  const fmt = (x: number) => perUnit(x, unit);
  const A = d.scope[a];
  const B = d.scope[b];
  // Change in each cost line per unit (up = worse).
  const moves = linesOf(d.profit).map((c) => ({ c, d: (perUnitOf(B, B.cost[c.key]) ?? 0) - (perUnitOf(A, A.cost[c.key]) ?? 0) }));
  const worst = [...moves].sort((x, y) => y.d - x.d)[0];
  const best = [...moves].sort((x, y) => x.d - y.d)[0];
  // Operating lines only: what the profit centers run day to day.
  const controllable = moves.filter((m) => ['people', 'plant', 'contract', 'office'].includes(m.c.key)).reduce((t, m) => t + m.d, 0);
  const ea = profitPerUnit(A);
  const eb = profitPerUnit(B);
  return (
    <Card
      title={`${d.profit.label} per ${u.singular}: ${labels[a]} → ${labels[b]}, ${fmt(ea ?? NaN)} → ${fmt(eb ?? NaN)}`}
      note={<Select label="Years" value={period} onChange={setPeriod} options={options} />}
    >
      <Bridge steps={steps} format={fmt} axis={fmt} height={260} />
      <div className="grid gap-4 mt-3 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] items-start">
        <div className="overflow-x-auto">
          <table className="min-w-full border-collapse text-[12.5px] tabular-nums text-ink">
            <Head first="" cells={labels} />
            <tbody>
              {[
                { name: 'Profit centers', get: (i: number) => String(d.scope[i].pcs) },
                { name: `Revenue / ${u.abbr}`, get: (i: number) => fmt(revPerUnit(d.scope[i]) ?? NaN) },
                { name: `${d.profit.costLabel} / ${u.abbr}`, get: (i: number) => fmt(costPerUnit(d.scope[i]) ?? NaN) },
                { name: `${d.profit.label} ($M)`, get: (i: number) => (d.scope[i].profit / 1e6).toFixed(1) },
                { name: `${d.profit.label} / ${u.abbr}`, get: (i: number) => fmt(profitPerUnit(d.scope[i]) ?? NaN), bold: true },
              ].map((r) => (
                <tr key={r.name} className="border-t border-line/60">
                  <td className={`px-2.5 py-[5px] text-left whitespace-nowrap ${r.bold ? 'font-bold' : ''}`}>{r.name}</td>
                  {labels.map((_, i) => (
                    <td key={i} className={`${td} ${r.bold || i === b ? 'font-bold' : ''}`}>
                      {r.get(i)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="space-y-3">
          {worst && worst.d > 0 && (
            <div className="rounded border border-line bg-soft px-3 py-2">
              <p className="text-[13px] font-bold text-neg">
                {worst.c.label} {perUnitDelta(worst.d, unit)} a {u.singular}
              </p>
              <p className="text-[11.5px] text-gray-700 leading-snug mt-0.5">
                {fmt(perUnitOf(A, A.cost[worst.c.key]) ?? NaN)} → {fmt(perUnitOf(B, B.cost[worst.c.key]) ?? NaN)} a {u.singular} ({mm(A.cost[worst.c.key])} → {mm(B.cost[worst.c.key])}).
              </p>
            </div>
          )}
          {best && best.d < 0 && (
            <div className="rounded border border-line bg-soft px-3 py-2">
              <p className="text-[13px] font-bold text-[#1F7A4D]">
                {best.c.label} {perUnitDelta(best.d, unit)} a {u.singular}
              </p>
              <p className="text-[11.5px] text-gray-700 leading-snug mt-0.5">
                {best.c.key === 'corp'
                  ? 'Corporate sets these charges, so a fall lowers profit-center cost on paper, not through anything the profit centers did.'
                  : `${fmt(perUnitOf(A, A.cost[best.c.key]) ?? NaN)} → ${fmt(perUnitOf(B, B.cost[best.c.key]) ?? NaN)} a ${u.singular}: the largest saving per unit over the period.`}
              </p>
            </div>
          )}
          {ea !== null && eb !== null && d.profit.key !== 'gm' && (
            <div className="rounded bg-brand-soft px-3 py-2">
              <p className="text-[20px] font-bold text-ink tabular-nums">
                {perUnitDelta(controllable, unit)}
                <span className="text-[12px] font-semibold"> a {u.singular}</span>
              </p>
              <p className="text-[11.5px] text-gray-700">people, plants, contract services and office (the lines profit centers run), {labels[a]} → {labels[b]}</p>
            </div>
          )}
        </div>
      </div>
      <Footnote>
        Each step is the change in that line per {u.singular} from {labels[a]} to {labels[b]}; cost increases show as negative steps. Profit centers counted can differ between years (acquisitions,
        closures), and their effect sits within each line. Cents rounded, so the steps may not add exactly.
      </Footnote>
    </Card>
  );
}
