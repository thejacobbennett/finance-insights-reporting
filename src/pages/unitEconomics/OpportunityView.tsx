import { useState } from 'react';

import { Bridge } from '@/components/analysis/charts';
import { Head, Toggle } from '@/components/analysis/ui';
import { Card } from '@/components/cfo/ui';
import { mm, pf } from '@/services/analysis/format';
import { costPerUnit, profitPerUnit, opportunity, peerStats, type Lever, type Target } from '@/services/unitEconomics/calc';
import { perUnit } from '@/services/unitEconomics/format';

import { OpportunityByGroup } from './Breakdown';
import { fmtKpi, Footnote, type View } from './shared';

const TARGET_TEXT: Record<Target, string> = { best: 'best quartile', median: 'median' };

/** What closing each measured cost gap to the peer profit centers is worth, as a bridge and a table. */
export function OpportunityView({ v }: { v: View }) {
  const { d, L, labels, unit, u } = v;
  const [target, setTarget] = useState<Target>('best');
  const e = d.scope[L];
  const { levers, margin } = opportunity(d, target);
  const total = levers.reduce((s, l) => s + l.value, 0);
  const today = profitPerUnit(e);
  const cost = costPerUnit(e);
  const fmt = (x: number) => perUnit(x, unit);
  const step = e.volume > 0 ? total / e.volume : 0;
  const full = today !== null ? today + step : null;
  const steps =
    today !== null && full !== null
      ? [
          { label: 'Today', value: today, total: true },
          ...levers.filter((l) => l.value > 0).map((l) => ({ label: `${l.label} · ${mm(l.value)}`, value: l.value / e.volume })),
          { label: 'Full run-rate', value: full, total: true },
        ]
      : [];
  const max = Math.max(...levers.map((l) => l.value), margin.value, 1);
  const tt = TARGET_TEXT[target];
  const toggle = (
    <Toggle
      label="Size gaps to"
      value={target}
      onChange={setTarget}
      options={[
        { value: 'best', label: 'Best quartile' },
        { value: 'median', label: 'Median' },
      ]}
    />
  );
  return (
    <>
      <Card title={`Closing the cost gaps to the ${tt} is worth about ${mm(total)} a year: ${d.profit.text} per ${u.singular} ${fmt(today ?? NaN)} → ~${fmt(full ?? NaN)}`} note={toggle}>
        <div className="grid gap-4 2xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Bridge steps={steps} format={fmt} axis={fmt} height={260} />
          <div className="bg-soft rounded-lg px-4 py-3 grid gap-3 sm:grid-cols-2 2xl:grid-cols-1 content-start">
            <h4 className="text-[13px] font-bold text-ink sm:col-span-2 2xl:col-span-1">Headline KPIs if the gaps close</h4>
            <Move label={`Cost to serve per ${u.singular}`} from={cost} to={cost !== null ? cost - step : null} note="people, plants, contract services, office" fmt={fmt} />
            <Move label={`${d.profit.label} per ${u.singular}`} from={today} to={full} note="all four areas at full run-rate" fmt={fmt} good />
            <div className="rounded bg-brand px-4 py-3 text-center sm:col-span-2 2xl:col-span-1">
              <p className="text-[22px] font-bold text-ink">{mm(total)} a year</p>
              <p className="text-[11.5px] text-ink/80">{e.profit > 0 ? `${pf(total / e.profit, 0)} on top of ${labels[L]} ${d.profit.text} (${mm(e.profit)})` : `against ${labels[L]} ${d.profit.text} of ${mm(e.profit)}`}</p>
            </div>
            {margin.value > 0 && (
              <p className="text-[11px] text-gray-700 leading-snug border-t border-line pt-2 sm:col-span-2 2xl:col-span-1">
                <b>Not in the total:</b> bringing every profit center’s price &amp; product margin per {u.singular} up to the {tt} would add {mm(margin.value)}, but most of that gap is product
                mix (what each profit center sells), not performance.
              </p>
            )}
          </div>
        </div>
        <Footnote>
          Each area is sized once: for every profit center in scope above the {tt} of the {d.peers.length} peer profit centers on that line, the gap per {u.singular} × its {u.plural}. The four lines are
          separate parts of the P&L, so they add up. Profit centers that carry none of a line (a site’s costs booked on a sibling profit center) are not compared on it. Management fees &amp; allocations
          are left out (corporate sets them). Thresholds are what peer profit centers already achieve, not targets; product mix, site size and how shared costs are booked explain part of every gap.
        </Footnote>
      </Card>
      <Card title={`Where the ${mm(total)} sits: the KPI gaps behind each area, ranked by value`} note={`sized to the ${tt}`}>
        <table className="min-w-full border-collapse text-[12.5px] tabular-nums text-ink">
          <Head first="Opportunity area" cells={[`KPI: today → ${tt}`, 'What the data shows', 'Value / yr']} />
          <tbody>
            {levers.map((l, i) => (
              <LeverRow key={l.key} l={l} v={v} max={max} shaded={i < 2 && l.value > 0} />
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-ink font-bold">
              <td className="px-3 py-2" colSpan={4}>
                Total: {mm(total)} a year at full run-rate; {d.profit.text} per {u.singular} {fmt(today ?? NaN)} → ~{fmt(full ?? NaN)}
              </td>
            </tr>
            <LeverRow l={margin} v={v} max={max} muted />
          </tfoot>
        </table>
        <Footnote>Shaded: the two largest areas. The last row (price &amp; product margin) is shown for reference and not added to the total.</Footnote>
      </Card>
      <OpportunityByGroup v={v} levers={levers} />
    </>
  );
}

function LeverRow({ l, v, max, shaded, muted }: { l: Lever; v: View; max: number; shaded?: boolean; muted?: boolean }) {
  const { d, unit } = v;
  const s = peerStats(l.kpi, d.peers);
  return (
    <tr className={`border-t border-line/60 ${shaded ? 'bg-brand-soft/70' : ''} ${muted ? 'text-gray-500' : ''}`}>
      <td className="px-3 py-2 text-left font-bold whitespace-nowrap">{l.label}{muted ? ' (not added)' : ''}</td>
      <td className="px-2.5 py-2 text-left">
        <span className="text-gray-700">{l.kpi.label(unit, v.d.profit)}</span> <b className={muted ? '' : 'text-neg'}>{fmtKpi(l.kpi, l.today, unit)}</b> → <b>{fmtKpi(l.kpi, l.target, unit)}</b>
      </td>
      <td className="px-2.5 py-2 text-left text-gray-700">
        {l.behind} of {l.of} profit centers in scope short of it; {fmtKpi(l.kpi, s.min, unit)} to {fmtKpi(l.kpi, s.max, unit)} across {s.n} peers
      </td>
      <td className="px-2.5 py-2">
        <span className="flex items-center justify-end gap-2">
          <span className="inline-block h-3.5 rounded-sm" style={{ width: `${(l.value / max) * 90}px`, background: muted ? '#D4D4D4' : shaded ? '#2E6F9E' : '#A5A5A5' }} />
          <b className="w-16 text-right">{mm(l.value)}</b>
        </span>
      </td>
    </tr>
  );
}

function Move({ label, from, to, note, fmt, good }: { label: string; from: number | null; to: number | null; note: string; fmt: (x: number) => string; good?: boolean }) {
  return (
    <div>
      <p className="text-[11.5px] font-semibold text-muted">{label}</p>
      <p className="flex items-baseline gap-3 text-[22px] font-bold tabular-nums">
        <span className="text-ink">{fmt(from ?? NaN)}</span>
        <span className="text-[16px] text-muted">→</span>
        <span className={good ? 'text-[#1F7A4D]' : 'text-neg'}>~{fmt(to ?? NaN)}</span>
      </p>
      <p className="text-[10.5px] text-muted">{note}</p>
    </div>
  );
}
