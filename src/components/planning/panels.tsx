import { useEffect, useMemo, useState, type ReactNode } from 'react';

import { periodsText, pp, QUARTERS } from '@/services/planning/calendar';
import { ALLOC_METHODS, MONTH_METHOD, MONTH_METHODS, type AllocMethod, type MonthMethod } from '@/services/planning/distribute';
import { describe, DRIVERS, type Assumption, type Basis, type DriverKey, type Issue, type PlanOutput } from '@/services/planning/engine';
import { money, parseEntry, pct, type Unit } from '@/services/planning/format';
import type { Series } from '@/services/planning/history';
import { displayOrder, type Statement, type Tree } from '@/services/planning/structure';
import type { NewAssumption } from '@/hooks/usePlanWorkspace';

import type { Selection } from './PlanGrid';
import { Btn, inputCls } from './ui';

const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const sum = (s: Series | undefined, ps = ALL) => ps.reduce((t, p) => t + (s?.[p - 1] ?? 0), 0);

// ---------------------------------------------------------------------------
// Adjust: apply an amount / % / $ change, copy forward or revert
// ---------------------------------------------------------------------------

type Action = 'set' | 'pct' | 'delta' | 'copy' | 'revert';
type Scope = 'selection' | 'quarter' | 'year' | 'remaining';

const ACTIONS: { value: Action; label: string }[] = [
  { value: 'pct', label: 'Change %' },
  { value: 'delta', label: 'Change $' },
  { value: 'set', label: 'Set amount' },
  { value: 'copy', label: 'Copy forward' },
  { value: 'revert', label: 'Revert to baseline' },
];

export function AdjustPanel({
  tree,
  out,
  statement,
  selection,
  onSelectNode,
  readOnly,
  actualsThrough,
  start,
  end,
  unit,
  onApply,
  scenario,
}: {
  tree: Tree;
  out: PlanOutput;
  statement: Statement;
  selection: Selection | null;
  onSelectNode: (node: string, periods: number[]) => void;
  readOnly: boolean;
  actualsThrough: number;
  start: number;
  end: number;
  unit: Unit;
  onApply: (a: NewAssumption) => void;
  /** Scenario wording ("Add assumption"). */
  scenario?: boolean;
}) {
  const [action, setAction] = useState<Action>('pct');
  const [scope, setScope] = useState<Scope>('year');
  const [mode, setMode] = useState<'each' | 'total'>('total');
  const [text, setText] = useState('');
  const [basis, setBasis] = useState<Basis>('current');
  const [monthMethod, setMonthMethod] = useState<MonthMethod>('current');
  const [years, setYears] = useState(3);
  const [months, setMonths] = useState(12);
  const [monthWeights, setMonthWeights] = useState<number[]>(() => ALL.map(() => 0));
  const [alloc, setAlloc] = useState<AllocMethod>('baseline');
  const [allocWeights, setAllocWeights] = useState<Record<string, number>>({});
  const [label, setLabel] = useState('');
  const [error, setError] = useState<string>();

  const nodes = useMemo(() => displayOrder(tree, statement), [tree, statement]);
  const node = selection?.node && tree.nodes.has(selection.node) ? selection.node : nodes[0];
  const n = node ? tree.nodes.get(node) : undefined;
  const balance = n?.balance ?? false;
  const openIn = (ps: number[]) => ps.filter((m) => m >= start && m <= end && m > actualsThrough);
  const firstSel = selection?.periods[0] ?? Math.max(start, actualsThrough + 1);
  const periods = openIn(
    scope === 'selection'
      ? selection?.periods ?? []
      : scope === 'quarter'
        ? QUARTERS[Math.ceil(firstSel / 3) - 1]
        : scope === 'remaining'
          ? ALL.filter((m) => m >= firstSel)
          : ALL
  );
  // A total over the year can include actual periods (the open ones make up the difference).
  const totalPeriods = scope === 'year' && mode === 'total' && action !== 'copy' ? ALL.filter((m) => m >= start && m <= end) : periods;

  useEffect(() => {
    if (balance && !['linear', 'step'].includes(monthMethod)) setMonthMethod('linear');
    if (!balance && ['linear', 'step', 'ratio'].includes(monthMethod)) setMonthMethod('current');
  }, [balance, monthMethod]);

  if (!n) return <p className="text-xs text-gray-500">This plan has no accounts.</p>;
  const cur = out.values.get(node)!;
  const children = n.children;
  const weightTotal = children.reduce((t, c) => t + (allocWeights[c] ?? 0), 0);
  const monthTotal = periods.reduce((t, p) => t + (monthWeights[p - 1] ?? 0), 0);

  const apply = () => {
    setError(undefined);
    if (readOnly) return;
    if (!periods.length) return setError('No open periods in that range: they are actuals or outside the planning horizon.');
    const base = { node, periods: totalPeriods, mode, basis, label: label.trim() || undefined } as const;
    if (action === 'revert') return onApply({ ...base, kind: 'revert', mode: 'each', value: 0, periods });
    if (action === 'copy') {
      const from = Math.min(...periods);
      const to = ALL.filter((m) => m > from && m <= end && m > actualsThrough);
      if (!to.length) return setError('Nothing to copy forward to.');
      return onApply({ ...base, kind: 'set', mode: 'each', periods: to, value: cur[from - 1], label: label.trim() || `${n.label}: copy ${pp(from)} forward` });
    }
    const e = parseEntry(action === 'pct' && !/%$/.test(text.trim()) ? `${text}%` : text, unit);
    if ('error' in e) return setError(e.error);
    if (action === 'pct' && e.kind !== 'pct') return setError('Enter a percentage, e.g. 8 or -5.');
    if (alloc === 'custom' && children.length && Math.abs(weightTotal - 100) > 0.01) return setError(`Allocation weights total ${weightTotal.toFixed(2)}%; they must total 100%.`);
    if (mode === 'total' && monthMethod === 'custom' && Math.abs(monthTotal - 100) > 0.01) return setError(`Monthly percentages total ${monthTotal.toFixed(2)}%; they must total 100%.`);
    onApply({
      ...base,
      kind: action,
      value: e.value,
      monthMethod: mode === 'total' ? monthMethod : undefined,
      monthParams:
        mode === 'total' && ['multi-year', 'quarterly'].includes(monthMethod)
          ? { years }
          : mode === 'total' && monthMethod === 'trailing'
            ? { months }
            : mode === 'total' && monthMethod === 'custom'
              ? { weights: monthWeights }
              : undefined,
      alloc: children.length ? { method: alloc, weights: alloc === 'custom' ? allocWeights : undefined } : undefined,
    });
    setText('');
    setLabel('');
  };

  const methods = MONTH_METHODS.filter((m) => (balance ? m.for === 'balance' : m.for === 'flow'));
  const reference = mode === 'total' ? sum(cur, totalPeriods) : null;

  return (
    <div className="grid gap-3 text-[12px]">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold text-gray-600">Account or grouping</span>
          <select value={node} onChange={(e) => onSelectNode(e.target.value, selection?.periods ?? ALL)} className={`${inputCls} min-w-[260px]`} disabled={readOnly}>
            {nodes.map((k) => {
              const x = tree.nodes.get(k)!;
              return (
                <option key={k} value={k}>
                  {'  '.repeat(x.depth)}
                  {x.label}
                  {x.children.length ? ' (total)' : ''}
                </option>
              );
            })}
          </select>
        </label>
        <Segmented label="Action" value={action} onChange={setAction} options={ACTIONS} />
      </div>

      {action !== 'revert' && action !== 'copy' && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-gray-600">{action === 'pct' ? 'Percent' : action === 'delta' ? 'Amount (+/−)' : 'Amount'}</span>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && apply()}
              placeholder={action === 'pct' ? 'e.g. 8 or -5' : action === 'delta' ? 'e.g. 250k or -1.2m' : unit === '1' ? 'e.g. 1.5m' : `in ${unit === 'K' ? 'thousands' : 'millions'}, or 1.5m`}
              className={`${inputCls} w-40`}
              disabled={readOnly}
            />
          </label>
          <Segmented
            label="Applies to"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'total', label: balance ? 'Period-end balance' : 'Total of the periods' },
              { value: 'each', label: 'Each period' },
            ]}
          />
          {action !== 'set' && (
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-gray-600">Relative to</span>
              <select value={basis} onChange={(e) => setBasis(e.target.value as Basis)} className={inputCls} disabled={readOnly}>
                <option value="current">Current plan</option>
                <option value="baseline">Baseline</option>
                <option value="py">Prior-year actual</option>
              </select>
            </label>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <Segmented
          label="Periods"
          value={scope}
          onChange={setScope}
          options={[
            { value: 'year', label: 'Full year' },
            { value: 'quarter', label: `Quarter (Q${Math.ceil(firstSel / 3)})` },
            { value: 'remaining', label: `${pp(firstSel)} onward` },
            { value: 'selection', label: selection ? `Selected (${periodsText(selection.periods)})` : 'Selected cells' },
          ]}
        />
        <span className="text-[11px] text-gray-500 pb-1">
          {periods.length ? `Open periods: ${periodsText(periods)}` : 'No open periods in this range'}
          {reference !== null && mode === 'total' && !balance && ` · current total ${money(reference)}`}
        </span>
      </div>

      {mode === 'total' && action !== 'revert' && action !== 'copy' && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-gray-600">{balance ? 'Path to the balance' : 'Monthly distribution'}</span>
            <select value={monthMethod} onChange={(e) => setMonthMethod(e.target.value as MonthMethod)} className={`${inputCls} min-w-[230px]`} disabled={readOnly}>
              {methods.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          {['multi-year', 'quarterly'].includes(monthMethod) && (
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-gray-600">Years</span>
              <select value={years} onChange={(e) => setYears(Number(e.target.value))} className={inputCls}>
                {[2, 3, 4, 5].map((y) => (
                  <option key={y}>{y}</option>
                ))}
              </select>
            </label>
          )}
          {monthMethod === 'trailing' && (
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-gray-600">Months</span>
              <select value={months} onChange={(e) => setMonths(Number(e.target.value))} className={inputCls}>
                {[3, 6, 12, 24].map((y) => (
                  <option key={y}>{y}</option>
                ))}
              </select>
            </label>
          )}
          <p className="text-[11px] text-gray-500 max-w-[420px] pb-1 leading-snug">{MONTH_METHOD[monthMethod]?.help}</p>
        </div>
      )}
      {mode === 'total' && monthMethod === 'custom' && action !== 'revert' && action !== 'copy' && (
        <WeightEditor
          title={`Monthly percentages (total ${monthTotal.toFixed(2)}%)`}
          ok={Math.abs(monthTotal - 100) < 0.01}
          items={periods.map((p) => ({ key: String(p), label: pp(p), value: monthWeights[p - 1] }))}
          onChange={(k, v) => setMonthWeights((w) => w.map((x, i) => (i === Number(k) - 1 ? v : x)))}
          onEven={() => setMonthWeights(ALL.map((p) => (periods.includes(p) ? 100 / periods.length : 0)))}
        />
      )}

      {children.length > 0 && action !== 'revert' && action !== 'copy' && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-gray-600">Allocate to {children.length} underlying rows by</span>
            <select value={alloc} onChange={(e) => setAlloc(e.target.value as AllocMethod)} className={`${inputCls} min-w-[230px]`} disabled={readOnly}>
              {ALLOC_METHODS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <p className="text-[11px] text-gray-500 max-w-[420px] pb-1 leading-snug">
            {ALLOC_METHODS.find((m) => m.value === alloc)?.help} Rows with their own override keep it; the rest absorb the change.
          </p>
        </div>
      )}
      {children.length > 0 && alloc === 'custom' && action !== 'revert' && action !== 'copy' && (
        <WeightEditor
          title={`Allocation weights (total ${weightTotal.toFixed(2)}%)`}
          ok={Math.abs(weightTotal - 100) < 0.01}
          items={children.map((c) => ({ key: c, label: tree.nodes.get(c)!.label, value: allocWeights[c] ?? 0 }))}
          onChange={(k, v) => setAllocWeights((w) => ({ ...w, [k]: v }))}
          onEven={() => setAllocWeights(Object.fromEntries(children.map((c) => [c, 100 / children.length])))}
        />
      )}

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 grow max-w-[420px]">
          <span className="text-[11px] font-semibold text-gray-600">Label (optional)</span>
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={scenario ? 'e.g. Revenue decline' : 'e.g. Price increase'} className={inputCls} disabled={readOnly} />
        </label>
        <Btn tone="primary" onClick={apply} disabled={readOnly}>
          {scenario ? 'Add assumption' : 'Apply'}
        </Btn>
        {error && (
          <span role="alert" className="text-neg text-[11.5px] font-semibold pb-1.5">
            {error}
          </span>
        )}
      </div>
    </div>
  );
}

function WeightEditor({
  title,
  ok,
  items,
  onChange,
  onEven,
}: {
  title: string;
  ok: boolean;
  items: { key: string; label: string; value: number }[];
  onChange: (key: string, v: number) => void;
  onEven: () => void;
}) {
  return (
    <fieldset className={`rounded border px-3 py-2 ${ok ? 'border-line' : 'border-red-300 bg-red-50/40'}`}>
      <legend className={`px-1 text-[11px] font-semibold ${ok ? 'text-gray-600' : 'text-neg'}`}>{title}</legend>
      <div className="flex flex-wrap gap-2">
        {items.map((i) => (
          <label key={i.key} className="flex items-center gap-1 text-[11px]">
            <span className="max-w-[160px] truncate" title={i.label}>
              {i.label}
            </span>
            <input type="number" step="0.01" min={0} value={Number.isFinite(i.value) ? Math.round(i.value * 100) / 100 : 0} onChange={(e) => onChange(i.key, Number(e.target.value) || 0)} className={`${inputCls} w-20`} />%
          </label>
        ))}
        <button type="button" onClick={onEven} className="text-[11px] underline decoration-dotted text-gray-600 hover:text-ink">
          Spread evenly
        </button>
      </div>
    </fieldset>
  );
}

export function Segmented<T extends string>({ label, value, onChange, options }: { label: string; value: NoInfer<T>; onChange: (v: NoInfer<T>) => void; options: readonly { value: T; label: string }[] }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] font-semibold text-gray-600">{label}</span>
      <div role="group" aria-label={label} className="inline-flex rounded border border-gray-300 overflow-hidden text-[11px]">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={o.value === value}
            onClick={() => onChange(o.value)}
            className={`px-2.5 py-1 border-l first:border-l-0 border-gray-300 whitespace-nowrap ${o.value === value ? 'bg-[#53565A] text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Margin drivers
// ---------------------------------------------------------------------------

const DRIVER_ORDER: DriverKey[] = ['rev_growth', 'gm_pct', 'cogs_pct', 'opex_pct', 'ebitda_pct', 'op_pct'];

/** Planned and prior-year value of each driver metric over the year. */
function metric(d: DriverKey, v: { rev: number; cogs: number; opex: number; da: number; pyRev: number }): number | null {
  if (d === 'rev_growth') return Math.abs(v.pyRev) > 0.5 ? v.rev / v.pyRev - 1 : null;
  if (Math.abs(v.rev) < 0.5) return null;
  const gm = v.rev + v.cogs;
  switch (d) {
    case 'gm_pct':
      return gm / v.rev;
    case 'cogs_pct':
      return -v.cogs / v.rev;
    case 'opex_pct':
      return -v.opex / v.rev;
    case 'ebitda_pct':
      return (gm + v.opex) / v.rev;
    case 'op_pct':
      return (gm + v.opex + v.da) / v.rev;
  }
}

export function DriverPanel({
  out,
  py,
  active,
  readOnly,
  actualsThrough,
  start,
  end,
  onApply,
  onRemove,
  hasPnl,
}: {
  out: PlanOutput;
  py: (node: string) => Series | null;
  active: Assumption[];
  readOnly: boolean;
  actualsThrough: number;
  start: number;
  end: number;
  onApply: (a: NewAssumption) => void;
  onRemove: (id: string) => void;
  hasPnl: boolean;
}) {
  const [values, setValues] = useState<Partial<Record<DriverKey, string>>>({});
  const [scope, setScope] = useState<'year' | 'q1' | 'q2' | 'q3' | 'q4'>('year');
  const [method, setMethod] = useState<MonthMethod>('py-month');
  const [error, setError] = useState<string>();
  if (!hasPnl || !out.pl) return <p className="text-xs text-gray-500">Margin drivers apply to the income statement; this plan covers the balance sheet only.</p>;
  const pl = out.pl;
  const periods = scope === 'year' ? ALL.filter((m) => m >= start && m <= end) : QUARTERS[Number(scope[1]) - 1];
  const plan = { rev: sum(pl.rev, periods), cogs: sum(pl.cogs, periods), opex: sum(out.values.get('g:opex'), periods), da: sum(pl.da, periods), pyRev: sum(py('rev') ?? undefined, periods) };
  const pyv = { rev: sum(py('rev') ?? undefined, periods), cogs: sum(py('cogs') ?? undefined, periods), opex: sum(py('g:opex') ?? undefined, periods), da: sum(py('da') ?? undefined, periods), pyRev: 0 };
  const driverOf = (d: DriverKey) => [...active].reverse().find((a) => a.kind === 'driver' && a.driver === d);
  const drivenBy = (d: DriverKey) => [...active].reverse().find((a) => a.kind === 'driver' && a.driver && DRIVERS[a.driver].node === DRIVERS[d].node && a.driver !== d);

  const apply = (d: DriverKey) => {
    setError(undefined);
    const raw = (values[d] ?? '').trim().replace(/%$/, '');
    const v = Number(raw);
    if (!raw || !Number.isFinite(v)) return setError(`Enter ${DRIVERS[d].label} as a percentage, e.g. 32.`);
    if (d !== 'rev_growth' && (v <= -100 || v >= 100)) return setError('A margin or ratio must be between −100% and 100%.');
    if (!periods.some((m) => m > actualsThrough)) return setError('Those periods are all actuals.');
    onApply({ kind: 'driver', node: DRIVERS[d].node, driver: d, periods, mode: 'total', value: v / 100, basis: 'current', monthMethod: method, label: `${DRIVERS[d].label} ${v}%` });
    setValues((x) => ({ ...x, [d]: '' }));
  };

  return (
    <div className="grid gap-2 text-[12px]">
      <div className="flex flex-wrap items-end gap-3">
        <Segmented
          label="Periods"
          value={scope}
          onChange={setScope}
          options={[
            { value: 'year', label: 'Full year' },
            { value: 'q1', label: 'Q1' },
            { value: 'q2', label: 'Q2' },
            { value: 'q3', label: 'Q3' },
            { value: 'q4', label: 'Q4' },
          ]}
        />
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold text-gray-600">Monthly distribution</span>
          <select value={method} onChange={(e) => setMethod(e.target.value as MonthMethod)} className={`${inputCls} min-w-[220px]`}>
            {MONTH_METHODS.filter((m) => m.for !== 'balance' && m.value !== 'custom').map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <table className="w-full text-[12px]">
        <thead>
          <tr className="text-[10.5px] uppercase tracking-wide text-gray-500 border-b border-line">
            <th className="text-left py-1 font-semibold">Driver</th>
            <th className="text-right py-1 font-semibold">Plan</th>
            <th className="text-right py-1 font-semibold">Prior year</th>
            <th className="text-left py-1 pl-3 font-semibold">Calculates</th>
            <th className="text-left py-1 pl-3 font-semibold">Set target</th>
          </tr>
        </thead>
        <tbody>
          {DRIVER_ORDER.map((d) => {
            const def = DRIVERS[d];
            const a = driverOf(d);
            const other = drivenBy(d);
            const pv = metric(d, plan);
            const yv = d === 'rev_growth' ? null : metric(d, pyv);
            return (
              <tr key={d} className="border-b border-line/70 align-top">
                <td className="py-1.5 pr-2">
                  <div className="font-semibold">{def.label}</div>
                  <div className="text-[10.5px] text-gray-500">{def.formula}</div>
                  {a && (
                    <div className="mt-0.5 inline-flex items-center gap-1.5 rounded bg-[#ECE6F6] px-1.5 py-px text-[10.5px] font-semibold text-[#4B2E83]">
                      Driver: {pct(a.value, 2)} · {periodsText(a.periods)}
                      {!readOnly && (
                        <button type="button" onClick={() => onRemove(a.id)} className="underline">
                          remove
                        </button>
                      )}
                    </div>
                  )}
                </td>
                <td className="py-1.5 text-right tabular-nums font-semibold">{pct(pv)}</td>
                <td className="py-1.5 text-right tabular-nums text-gray-500">{pct(yv)}</td>
                <td className="py-1.5 pl-3 text-[11px] text-gray-600">
                  {def.node === 'rev' ? 'Revenues' : def.node === 'cogs' ? 'Cost of sales' : 'Operating expenses (total)'}
                  {other && <div className="text-[10.5px] text-[#9A6A00]">Also driven by {DRIVERS[other.driver!].label} — the later one wins</div>}
                </td>
                <td className="py-1.5 pl-3">
                  <span className="inline-flex items-center gap-1">
                    <input
                      aria-label={`${def.label} target`}
                      value={values[d] ?? ''}
                      onChange={(e) => setValues((x) => ({ ...x, [d]: e.target.value }))}
                      onKeyDown={(e) => e.key === 'Enter' && apply(d)}
                      placeholder={pv === null ? '%' : (pv * 100).toFixed(1)}
                      className={`${inputCls} w-20`}
                      disabled={readOnly}
                    />
                    %
                    <Btn small onClick={() => apply(d)} disabled={readOnly}>
                      Set
                    </Btn>
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {error && (
        <p role="alert" className="text-neg text-[11.5px] font-semibold">
          {error}
        </p>
      )}
      <p className="text-[10.5px] text-gray-500 leading-snug">
        A driver recalculates the line it drives whenever revenue (or the other inputs) change; the lines it reads are never changed by it. Revenue
        growth sets revenue itself. Two drivers on the same line conflict — the most recent wins and the conflict is listed under Validation.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Assumption register
// ---------------------------------------------------------------------------

export function AssumptionList({
  active,
  pending,
  removedSaved,
  history,
  label,
  issues,
  readOnly,
  onRemove,
  onReplace,
  onRestore,
  empty,
}: {
  active: Assumption[];
  pending: Assumption[];
  /** Assumptions removed earlier (saved), for the audit view. */
  removedSaved: Assumption[];
  history?: boolean;
  label: (node: string) => string;
  issues: Issue[];
  readOnly: boolean;
  onRemove: (id: string) => void;
  onReplace: (id: string, value: number) => void;
  onRestore: (a: Assumption) => void;
  empty?: ReactNode;
}) {
  const [showRemoved, setShowRemoved] = useState(!!history);
  const [edit, setEdit] = useState<{ id: string; text: string } | null>(null);
  const flagged = new Map<string, Issue>();
  for (const i of issues) for (const id of i.assumptions ?? []) if (i.level !== 'info' || !flagged.has(id)) flagged.set(id, i);
  const isPending = (id: string) => pending.some((a) => a.id === id);

  const asText = (a: Assumption) => (a.kind === 'pct' || a.kind === 'driver' ? String(Math.round(a.value * 1e6) / 1e4) : String(a.value));
  const commit = (a: Assumption) => {
    if (!edit) return;
    const v = Number(edit.text.replace(/[,%$\s]/g, ''));
    if (!Number.isFinite(v)) return;
    onReplace(a.id, a.kind === 'pct' || a.kind === 'driver' ? v / 100 : v);
    setEdit(null);
  };

  return (
    <div className="grid gap-2">
      {!active.length && (empty ?? <p className="text-xs text-gray-500">No assumptions yet: the plan equals its baseline.</p>)}
      {active.length > 0 && (
        <ol className="grid gap-1">
          {active.map((a, i) => {
            const issue = flagged.get(a.id);
            return (
              <li key={a.id} className={`flex flex-wrap items-start gap-2 rounded border px-2.5 py-1.5 text-[12px] ${issue && issue.level !== 'info' ? 'border-[#E0B400] bg-[#FFF8DB]' : 'border-line bg-white'}`}>
                <span className="w-6 shrink-0 text-right tabular-nums text-gray-400">{i + 1}.</span>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-ink">
                    {a.label && <span className="mr-1">{a.label} —</span>}
                    <span className={a.label ? 'font-normal text-gray-700' : ''}>{describe(a, label)}</span>
                  </div>
                  <div className="text-[10.5px] text-gray-500">
                    {a.kind === 'driver' ? 'Driver' : a.kind === 'revert' ? 'Revert' : a.mode === 'total' ? 'Period total' : 'Per period'}
                    {a.monthMethod && a.mode === 'total' ? ` · ${MONTH_METHOD[a.monthMethod]?.label ?? a.monthMethod}` : ''}
                    {a.alloc ? ` · allocated by ${ALLOC_METHODS.find((m) => m.value === a.alloc!.method)?.label.toLowerCase()}` : ''} · {a.createdBy} · {new Date(a.createdAt).toLocaleString()}
                    {isPending(a.id) && <span className="ml-1.5 rounded bg-brand px-1 font-semibold text-ink">unsaved</span>}
                  </div>
                  {issue && issue.level !== 'info' && <div className="mt-0.5 text-[11px] text-[#7A5600]">⚠ {issue.message}</div>}
                </div>
                {!readOnly && a.kind !== 'revert' && (
                  <span className="inline-flex items-center gap-1">
                    {edit?.id === a.id ? (
                      <>
                        <input
                          autoFocus
                          aria-label="New value"
                          value={edit.text}
                          onChange={(e) => setEdit({ id: a.id, text: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commit(a);
                            if (e.key === 'Escape') setEdit(null);
                          }}
                          className={`${inputCls} w-28`}
                        />
                        <span className="text-[11px] text-gray-500">{a.kind === 'pct' || a.kind === 'driver' ? '%' : '$'}</span>
                        <Btn small onClick={() => commit(a)}>
                          OK
                        </Btn>
                      </>
                    ) : (
                      <Btn small tone="ghost" onClick={() => setEdit({ id: a.id, text: asText(a) })}>
                        Edit
                      </Btn>
                    )}
                  </span>
                )}
                {!readOnly && (
                  <Btn small tone="ghost" onClick={() => onRemove(a.id)} aria-label={`Remove ${describe(a, label)}`}>
                    Remove
                  </Btn>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {removedSaved.length > 0 && (
        <div>
          <button type="button" onClick={() => setShowRemoved((s) => !s)} className="text-[11px] underline decoration-dotted text-gray-600">
            {showRemoved ? 'Hide' : 'Show'} {removedSaved.length} removed assumption{removedSaved.length === 1 ? '' : 's'} (audit trail)
          </button>
          {showRemoved && (
            <ul className="mt-1 grid gap-1">
              {removedSaved.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-2 rounded border border-dashed border-gray-300 px-2.5 py-1 text-[11.5px] text-gray-500">
                  <span className="line-through">{describe(a, label)}</span>
                  <span className="text-[10.5px]">
                    added by {a.createdBy} {new Date(a.createdAt).toLocaleDateString()} · removed by {a.removedBy ?? '—'} {a.removedAt ? new Date(a.removedAt).toLocaleDateString() : ''}
                  </span>
                  {!readOnly && (
                    <Btn small tone="ghost" onClick={() => onRestore(a)}>
                      Restore
                    </Btn>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

const LEVEL: Record<Issue['level'], { label: string; cls: string; icon: string }> = {
  error: { label: 'Unresolved', cls: 'border-red-300 bg-red-50 text-red-800', icon: '✖' },
  warning: { label: 'Warning', cls: 'border-[#E0B400] bg-[#FFF8DB] text-[#5C4300]', icon: '⚠' },
  info: { label: 'Note', cls: 'border-gray-200 bg-gray-50 text-gray-700', icon: 'ℹ' },
};

export function IssuePanel({ issues, onGo, checks }: { issues: Issue[]; onGo: (node: string, periods: number[]) => void; checks: { label: string; ok: boolean }[] }) {
  const sorted = [...issues].sort((a, b) => ['error', 'warning', 'info'].indexOf(a.level) - ['error', 'warning', 'info'].indexOf(b.level));
  return (
    <div className="grid gap-2 text-[12px]">
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {checks.map((c) => (
          <li key={c.label} className={`inline-flex items-center gap-1 ${c.ok ? 'text-[#1F7A4D]' : 'text-neg font-semibold'}`}>
            <span aria-hidden>{c.ok ? '✓' : '✖'}</span> {c.label}
          </li>
        ))}
      </ul>
      {!sorted.length && <p className="text-[#1F7A4D] text-xs">No unresolved differences, conflicts or warnings.</p>}
      {sorted.map((i, k) => (
        <div key={k} className={`rounded border px-2.5 py-1.5 ${LEVEL[i.level].cls}`}>
          <span className="font-semibold mr-1">
            {LEVEL[i.level].icon} {LEVEL[i.level].label}:
          </span>
          {i.message}
          {i.node && (
            <button type="button" onClick={() => onGo(i.node!, i.periods ?? [])} className="ml-2 underline text-[11px]">
              Show in grid
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
