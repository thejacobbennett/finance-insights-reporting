import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { CONSOLIDATED_HELP } from '@/components/help/planningDefinitions';
import { Busy, inputCls, Notice, PlanningShell, StatusBadge } from '@/components/planning/ui';
import { usePlanList } from '@/hooks/PlanningContext';
import { usePlanningSetup } from '@/hooks/usePlanningSetup';
import { statementOf } from '@/services/planning/engine';
import { amount, type Unit } from '@/services/planning/format';
import type { Series } from '@/services/planning/history';
import { isMaster } from '@/services/planning/master';
import { KIND_LABEL, type PlanRecord } from '@/services/planning/model';
import { ORG_LEVEL } from '@/services/planning/org';
import { setStatus } from '@/services/planning/actions';
import { fullySigned, SIGN_DATA, type SignState } from '@/services/planning/signoff';
import { PLAN_LINES } from '@/services/planning/structure';

/** Statement rows: lines from the plans, subtotals and margins recomputed on the sum. */
const ROWS: { key: string; label: string; total?: boolean; pct?: boolean }[] = [
  { key: 'rev', label: 'Revenues' },
  { key: 'cogs', label: 'Cost of sales' },
  { key: 'gm', label: 'Gross margin', total: true },
  { key: 'opex', label: 'Operating expenses' },
  { key: 'mkt', label: 'Marketing' },
  { key: 'ga', label: 'General & administrative' },
  { key: 'ebitda', label: 'EBITDA', total: true },
  { key: 'da', label: 'Depreciation & amortization' },
  { key: 'tc', label: 'Operating income (terminal contribution)', total: true },
  { key: 'other', label: 'Other income (expense)' },
  { key: 'int', label: 'Interest' },
  { key: 'nibt', label: 'Net income before taxes', total: true },
  { key: 'tax', label: 'Taxes' },
  { key: 'niat', label: 'Net income after taxes', total: true },
  { key: 'gm%', label: 'Gross margin %', pct: true },
  { key: 'ebitda%', label: 'EBITDA margin %', pct: true },
  { key: 'niat%', label: 'Net margin %', pct: true },
];

const zeros = (): Series => Array.from({ length: 12 }, () => 0);
const sum = (s: Series) => s.reduce((a, b) => a + b, 0);

/** The companies a plan covers (by name), or null when its scope is every company. */
function companiesOf(p: PlanRecord): string[] | null {
  const cs = p.scope.companyScope;
  if (cs && cs.columns.length) return cs.tuples.map((t) => t[t.length - 1]);
  return p.scope.companies.length ? p.scope.companies : null;
}

/** Statement lines of one plan's stored results. */
function linesOf(results: Map<string, Series>) {
  const base = new Map(PLAN_LINES.map((k) => [k as string, results.get(k) ?? zeros()]));
  const pl = statementOf(base);
  const out = new Map<string, Series>(Object.entries(pl));
  const ratio = (num: Series) => num.map((v, i) => (Math.abs(pl.rev[i]) > 0.5 ? v / pl.rev[i] : 0));
  out.set('gm%', ratio(pl.gm));
  out.set('ebitda%', ratio(pl.ebitda));
  out.set('niat%', ratio(pl.niat));
  return out;
}

/**
 * Consolidated view (read-only): the income statements of several budgets or plans — typically a cycle's segment
 * masters — side by side and summed, with subtotals and margins recalculated on the sum. Nothing here is saved.
 */
export function ConsolidatedPage() {
  const { plans, store, user, refresh } = usePlanList();
  const setup = usePlanningSetup();
  const [approving, setApproving] = useState<string>();
  // Approval follows the roll-up: a signed-off master can be approved and locked here (still possible on Review & Approve).
  const approve = async (p: PlanRecord) => {
    if (!confirm(`Approve and lock “${p.name}”? It becomes read-only; a change then needs a new version.`)) return;
    setApproving(p.id);
    try {
      await setStatus(store, user, p, 'approved');
      await refresh();
    } catch (e) {
      alert(`Couldn't approve it: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setApproving(undefined);
    }
  };
  const [cycleId, setCycleId] = useState('');
  const [picked, setPicked] = useState<Set<string>>();
  const [results, setResults] = useState<Map<string, Map<string, Series>>>(new Map());
  const [signed, setSigned] = useState<Map<string, boolean>>(new Map());
  const [error, setError] = useState<string>();
  const [money$, setMoney$] = useState<Unit>('M');
  const [view, setView] = useState<'plans' | 'quarters'>('plans');
  // Roll-ups step: Drill-down (each master, then its profit centers) or Presentation (the leadership view of the total).
  const [mode, setMode] = useState<'drill' | 'present'>('drill');
  const [drillId, setDrillId] = useState<string>();
  const [unitRows, setUnitRows] = useState<Record<string, Record<string, Series>>>();

  const cycle = setup.cycles.find((c) => c.id === cycleId) ?? setup.cycles.find((c) => c.status === 'open') ?? setup.cycles[0];
  const candidates = useMemo(() => {
    const list = (plans ?? []).filter((p) => p.kind !== 'scenario' && p.status !== 'archived');
    return cycle ? list.filter((p) => p.fiscalYear === cycle.fiscalYear && p.kind === cycle.kind) : list;
  }, [plans, cycle]);
  // Default: the cycle's masters.
  const chosen = useMemo(
    () => picked ?? new Set(candidates.filter((p) => cycle && isMaster(p) && p.settings.master?.cycleId === cycle.id).map((p) => p.id)),
    [picked, candidates, cycle]
  );
  useEffect(() => setPicked(undefined), [cycle?.id]);

  const selected = candidates.filter((p) => chosen.has(p.id));
  const key = selected.map((p) => `${p.id}@${p.updatedAt}`).join('|');
  useEffect(() => {
    let live = true;
    setError(undefined);
    Promise.all(selected.map(async (p) => [p.id, await store.getResults(p.id), fullySigned(await store.getData<SignState>(p.id, SIGN_DATA))] as const)).then(
      (rs) => live && (setResults(new Map(rs.map(([id, r]) => [id, r]))), setSigned(new Map(rs.map(([id, , s]) => [id, s])))),
      (e) => live && setError(e instanceof Error ? e.message : String(e))
    );
    return () => {
      live = false;
    };
  }, [key, store]); // eslint-disable-line react-hooks/exhaustive-deps

  const drill = selected.find((p) => p.id === drillId) ?? selected.find((p) => isMaster(p));
  useEffect(() => {
    let live = true;
    setUnitRows(undefined);
    if (drill && isMaster(drill))
      store.getData<Record<string, Record<string, Series>>>(drill.id, 'unitResults').then(
        (r) => live && setUnitRows(r ?? {}),
        () => live && setUnitRows({})
      );
    return () => {
      live = false;
    };
  }, [drill?.id, drill?.updatedAt, store]); // eslint-disable-line react-hooks/exhaustive-deps

  const loaded = selected.every((p) => results.has(p.id));
  const per = useMemo(() => new Map(selected.filter((p) => results.has(p.id)).map((p) => [p.id, linesOf(results.get(p.id)!)])), [selected, results]);
  const total = useMemo(() => {
    const t = new Map<string, Series>();
    for (const r of results) if (chosen.has(r[0])) for (const k of PLAN_LINES) t.set(k, (t.get(k) ?? zeros()).map((v, i) => v + (r[1].get(k)?.[i] ?? 0)));
    return linesOf(t);
  }, [results, chosen]);

  // Plans whose companies overlap would be counted twice.
  const overlaps = useMemo(() => {
    const out: string[] = [];
    for (let i = 0; i < selected.length; i++)
      for (let j = i + 1; j < selected.length; j++) {
        const a = companiesOf(selected[i]);
        const b = companiesOf(selected[j]);
        const shared = !a || !b ? ['every company'] : a.filter((c) => b.includes(c));
        if (shared.length) out.push(`${selected[i].name} and ${selected[j].name} both cover ${shared.slice(0, 3).join(', ')}${shared.length > 3 ? '…' : ''}`);
      }
    return out;
  }, [selected]);

  const cols = mode === 'present' ? 'quarters' : view;
  const cell = (v: number, pct?: boolean) => (pct ? `${(v * 100).toFixed(1)}%` : amount(v, money$));
  const fy = (s: Series, pct?: boolean, rev?: Series) => (pct ? (rev && Math.abs(sum(rev)) > 0.5 ? sum(s.map((x, i) => x * rev[i])) / sum(rev) : 0) : sum(s));
  const q = (s: Series, n: number, pct?: boolean, rev?: Series) => {
    const idx = [n * 3, n * 3 + 1, n * 3 + 2];
    if (!pct) return idx.reduce((t, i) => t + s[i], 0);
    const r = idx.reduce((t, i) => t + (rev?.[i] ?? 0), 0);
    return Math.abs(r) > 0.5 ? idx.reduce((t, i) => t + s[i] * (rev?.[i] ?? 0), 0) / r : 0;
  };

  return (
    <PlanningShell
      title="Roll-ups"
      help={CONSOLIDATED_HELP}
      context={
        <>
          <span role="group" aria-label="View" className="inline-flex rounded border border-gray-300 overflow-hidden">
            {(
              [
                ['drill', 'Drill-down', 'Each master and its profit centers'],
                ['present', 'Presentation', 'The leadership view: headline totals and the year by quarter'],
              ] as const
            ).map(([v, label, title]) => (
              <button
                key={v}
                type="button"
                aria-pressed={mode === v}
                title={title}
                onClick={() => setMode(v)}
                className={`px-2.5 py-1 text-[11.5px] ${mode === v ? 'bg-ink text-white font-semibold' : 'bg-white text-gray-700 hover:bg-soft'}`}
              >
                {label}
              </button>
            ))}
          </span>
          <label className="inline-flex items-center gap-1.5 text-[11.5px] text-gray-600">
            Cycle
            <select value={cycle?.id ?? ''} onChange={(e) => setCycleId(e.target.value)} className={inputCls}>
              {!setup.cycles.length && <option value="">All budgets &amp; plans</option>}
              {setup.cycles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {KIND_LABEL[c.kind]} FY{c.fiscalYear}
                </option>
              ))}
            </select>
          </label>
          <label className={`${mode === 'present' ? 'hidden' : 'inline-flex'} items-center gap-1.5 text-[11.5px] text-gray-600`}>
            Columns
            <select value={view} onChange={(e) => setView(e.target.value as 'plans' | 'quarters')} className={inputCls}>
              <option value="plans">Each plan + total (full year)</option>
              <option value="quarters">Total by quarter</option>
            </select>
          </label>
          <select aria-label="Amounts in" value={money$} onChange={(e) => setMoney$(e.target.value as Unit)} className={inputCls}>
            <option value="1">$</option>
            <option value="K">$ thousands</option>
            <option value="M">$ millions</option>
          </select>
        </>
      }
    >
      <section className="bg-white rounded-lg border border-line px-4 py-3 text-[12px] grid gap-1.5">
        <p className="font-semibold text-ink">
          Budgets &amp; plans to add up{' '}
          <span className="font-normal text-muted">
            · {cycle ? `${KIND_LABEL[cycle.kind]} FY${cycle.fiscalYear}; the cycle's masters are ticked to start with` : 'every budget and plan'}. Read-only: nothing here is saved.
          </span>
        </p>
        {!candidates.length && <p className="text-muted">No budgets or plans for this cycle's year yet.</p>}
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          {candidates.map((p) => (
            <label key={p.id} className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={chosen.has(p.id)}
                onChange={(e) => {
                  const next = new Set(chosen);
                  if (e.target.checked) next.add(p.id);
                  else next.delete(p.id);
                  setPicked(next);
                }}
              />
              {p.name}
              <span className="text-muted">· {p.scopeLabel}</span>
              <StatusBadge status={p.status} />
              {isMaster(p) && signed.get(p.id) && <span className="text-[10.5px] text-[#2F5E3E]">signed off</span>}
              {isMaster(p) && signed.get(p.id) && p.status === 'submitted' && (setup.canLead(p) || p.settings.master?.owners.includes(user.trim().toLowerCase())) && (
                <button
                  type="button"
                  disabled={approving === p.id}
                  onClick={() => void approve(p)}
                  className="ml-1 h-6 px-2 rounded border border-ink bg-ink text-white text-[10.5px] font-semibold disabled:opacity-50"
                >
                  {approving === p.id ? 'Approving…' : 'Approve and lock'}
                </button>
              )}
            </label>
          ))}
        </div>
      </section>
      {overlaps.length > 0 && (
        <Notice title="Some of these overlap, so their companies are counted twice" tone="error">
          {overlaps.join('; ')}. Untick one of each pair.
        </Notice>
      )}
      {error && (
        <Notice title="The results couldn't be loaded" tone="error">
          {error}
        </Notice>
      )}
      {selected.length > 0 && !loaded && !error && <Busy label="Loading results…" />}
      {mode === 'present' && selected.length > 0 && loaded && (
        <section aria-label="Headline totals" className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          {(
            [
              ['Revenues', 'rev'],
              ['Gross margin', 'gm'],
              ['Gross margin %', 'gm%', true],
              ['EBITDA', 'ebitda'],
              ['EBITDA margin %', 'ebitda%', true],
              ['Net income', 'niat'],
            ] as [string, string, boolean?][]
          ).map(([label, k, pct]) => (
            <div key={k} className="bg-white rounded-lg border border-line px-4 py-3">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted">{label}</p>
              <p className="text-[22px] font-bold text-ink tabular-nums">{cell(fy(total.get(k)!, pct, total.get('rev')), pct)}</p>
            </div>
          ))}
        </section>
      )}
      {selected.length > 0 && loaded && (
        <section className="bg-white rounded-lg border border-line px-3 py-2.5 overflow-x-auto">
          <table className="w-full text-[12px] tabular-nums">
            <thead>
              <tr className="text-[10.5px] uppercase tracking-[0.06em] text-muted border-b border-line">
                <th className="py-1 pr-3 text-left">FY{selected[0].fiscalYear}</th>
                {cols === 'plans'
                  ? selected.map((p) => (
                      <th key={p.id} className="py-1 px-2 text-right normal-case tracking-normal">
                        <Link to={`/planning/submitted?open=${encodeURIComponent(p.id)}`} className="underline decoration-dotted">
                          {p.name}
                        </Link>
                      </th>
                    ))
                  : ['Q1', 'Q2', 'Q3', 'Q4'].map((h) => (
                      <th key={h} className="py-1 px-2 text-right">
                        {h}
                      </th>
                    ))}
                <th className="py-1 pl-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.key} className={`border-b border-line/60 ${r.total ? 'font-semibold text-ink bg-soft/60' : ''} ${r.pct ? 'text-gray-600 italic' : ''}`}>
                  <td className="py-1 pr-3">{r.label}</td>
                  {cols === 'plans'
                    ? selected.map((p) => {
                        const m = per.get(p.id)!;
                        return (
                          <td key={p.id} className="py-1 px-2 text-right">
                            {cell(fy(m.get(r.key)!, r.pct, m.get('rev')), r.pct)}
                          </td>
                        );
                      })
                    : [0, 1, 2, 3].map((n) => (
                        <td key={n} className="py-1 px-2 text-right">
                          {cell(q(total.get(r.key)!, n, r.pct, total.get('rev')), r.pct)}
                        </td>
                      ))}
                  <td className="py-1 pl-2 text-right font-semibold">{cell(fy(total.get(r.key)!, r.pct, total.get('rev')), r.pct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1.5 text-[11px] text-muted">From each plan's saved results (as of its last save or accepted submission). Subtotals and margins are recalculated on the sum.</p>
        </section>
      )}
      {mode === 'drill' && drill && isMaster(drill) && (
        <section className="bg-white rounded-lg border border-line px-3 py-2.5 overflow-x-auto">
          <div className="flex flex-wrap items-center gap-2 mb-1.5 text-[12px]">
            <span className="font-semibold text-ink">By {drill.settings.groupBy ? ORG_LEVEL[drill.settings.groupBy].label.toLowerCase() : 'unit'}</span>
            <select aria-label="Master to drill into" value={drill.id} onChange={(e) => setDrillId(e.target.value)} className={inputCls}>
              {selected.filter(isMaster).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <span className="text-muted">Profit center → master. Plant / region / division levels need the Regions mapping (Settings).</span>
          </div>
          {!unitRows ? (
            <Busy label="Loading the profit centers…" />
          ) : (
            <table className="w-full text-[12px] tabular-nums">
              <thead>
                <tr className="text-[10.5px] uppercase tracking-[0.06em] text-muted border-b border-line">
                  <th className="py-1 pr-3 text-left">Unit</th>
                  {['Revenues', 'Gross margin', 'GM %', 'EBITDA', 'Net income'].map((h) => (
                    <th key={h} className="py-1 px-2 text-right">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.entries(unitRows)
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([u, r]) => {
                    const rev = sum(r.rev ?? zeros());
                    const gm = sum(r.gm ?? zeros());
                    return (
                      <tr key={u} className="border-b border-line/60">
                        <td className="py-1 pr-3">{u}</td>
                        <td className="py-1 px-2 text-right">{cell(rev)}</td>
                        <td className="py-1 px-2 text-right">{cell(gm)}</td>
                        <td className="py-1 px-2 text-right">{cell(Math.abs(rev) > 0.5 ? gm / rev : 0, true)}</td>
                        <td className="py-1 px-2 text-right">{cell(sum(r.ebitda ?? zeros()))}</td>
                        <td className="py-1 px-2 text-right">{cell(sum(r.niat ?? zeros()))}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          )}
        </section>
      )}
    </PlanningShell>
  );
}
