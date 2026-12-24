import { useState } from 'react';
import { calculateSensitivity, SCOPES, type Scope } from '@/lib/analyticalEvidence';

const amount = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (n: number | null) => n === null ? 'Unavailable' : n.toFixed(2) + '%';

export function AnalyticalEvidence() {
  const [scope, setScope] = useState<Scope>('All');
  const [revenue, setRevenue] = useState(0);
  const [cost, setCost] = useState(0);
  const baseline = calculateSensitivity(scope, 0, 0);
  const scenario = calculateSensitivity(scope, revenue, cost);
  return (
    <div className="mt-3 grid gap-4">
      <div className="rounded-lg border border-line bg-soft p-3">
        <p className="font-semibold text-ink">Independent finance lab · June 2025 actual · month-end June 30</p>
        <p className="mt-1 text-muted">Invented ledger, June only, one synthetic currency, calendar year. North and South are not Summit Ridge entities. This case is separate from the recorded reporting data and does not use the report filters or a live model.</p>
        <a className="underline text-ink" href="https://github.com/thejacobbennett/enterprise-analytics-playbook/blob/main/reference-implementations/finance-model/defensibility-case.md" target="_blank" rel="noreferrer">Source ledger, assumptions and reproduction steps</a>
      </div>
      <div className="min-w-0 rounded-lg border border-line bg-white p-4 max-md:p-2.5 grid gap-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <label className="font-semibold text-ink">Scope <select className="ml-2 rounded border border-line bg-white p-1" value={scope} onChange={e => setScope(e.target.value as Scope)}>{SCOPES.map(s => <option key={s}>{s}</option>)}</select></label>
          <button type="button" className="underline text-ink" onClick={() => { setScope('All'); setRevenue(0); setCost(0); }}>Reset example</button>
        </div>
        <div className="min-w-0 grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 font-semibold text-ink">Revenue change: {revenue}%<input className="w-full min-w-0" type="range" min="-15" max="15" step="1" value={revenue} onChange={e => setRevenue(Number(e.target.value))} /></label>
          <label className="grid gap-1 font-semibold text-ink">Cost change: {cost}%<input type="range" min="-15" max="15" step="1" value={cost} onChange={e => setCost(Number(e.target.value))} /></label>
        </div>
        <div className="min-w-0 overflow-x-auto"><table className="w-full text-left tabular-nums max-md:text-[11.5px]">
          <thead><tr className="border-b border-line text-muted"><th className="py-1">Metric</th><th className="text-right">Baseline</th><th className="text-right">Scenario</th></tr></thead>
          <tbody>
            {([['Revenue', amount(baseline.revenue), amount(scenario.revenue)], ['Cost of goods sold', amount(baseline.cost), amount(scenario.cost)], ['Gross profit', amount(baseline.grossProfit), amount(scenario.grossProfit)], ['Gross margin', pct(baseline.grossMargin), pct(scenario.grossMargin)]]).map(([label, base, changed]) => <tr key={label} className="border-b border-line"><th className="py-2 font-medium">{label}</th><td className="text-right">{base}</td><td className="text-right font-semibold">{changed}</td></tr>)}
          </tbody>
        </table></div>
        <p className="text-ink font-semibold" aria-live="polite">Margin change: {scenario.marginDelta === null ? 'Unavailable' : (scenario.marginDelta >= 0 ? '+' : '') + scenario.marginDelta.toFixed(2) + ' percentage points'}</p>
        <p className="text-muted">Gross margin = (revenue − positive COGS) ÷ revenue. The scenario changes aggregate revenue and cost independently, holding mix, volume, currency and scope fixed. It excludes operating expense, tax and financing; it is not a prediction or a budget.</p>
      </div>
      <p>Try revenue +5% and cost +2%, then revenue −5% and cost +2%. The same baseline produces different margins; the assumptions, not just the output, belong in the analysis. The app's unit tests reproduce the published lab results, not live DAX or security.</p>
    </div>
  );
}
