import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { CONTRIBUTE_HELP } from '@/components/help/planningDefinitions';
import { PlanGrid, type Selection } from '@/components/planning/PlanGrid';
import { VolumePanel, type VolumeOutcome } from '@/components/planning/VolumePanel';
import { UnitCheck } from '@/components/planning/UnitCheck';
import { ORG_LEVEL } from '@/services/planning/org';
import { Btn, Busy, inputCls, Notice, PlanningShell } from '@/components/planning/ui';
import { usePlanList } from '@/hooks/PlanningContext';
import { useDax } from '@/hooks/useDax';
import { usePlanningSetup } from '@/hooks/usePlanningSetup';
import { usePlanWorkspace } from '@/hooks/usePlanWorkspace';
import { useWorkflow } from '@/hooks/useWorkflow';
import { profitCenterMapQuery } from '@/services/planning/detail';
import { describe } from '@/services/planning/engine';
import { money } from '@/services/planning/format';
import { applyContribution, assignableUnits, isMaster, submitContribution, unitsOf, unitScope, withdrawContribution } from '@/services/planning/master';
import { lineOf } from '@/services/planning/structure';
import { calculate, KIND_LABEL, unitAssumptions, unitBundle, type Assignment, type Contribution, type PlanBundle } from '@/services/planning/model';
import { SIGN_DATA, type SignState } from '@/services/planning/signoff';
import type { Unit } from '@/services/planning/format';
import { pp } from '@/services/planning/calendar';
import { editableWindow } from '@/services/planning/workflow';
import { latestByUnit } from '@/services/planning/validation';

const STATUS_TEXT: Record<Contribution['status'], string> = { submitted: 'Waiting for review', applied: 'Applied', returned: 'Returned', withdrawn: 'Withdrawn' };
const STATUS_TONE: Record<Contribution['status'], string> = {
  submitted: 'bg-[#E8F0FA] text-[#1F4E8A] border-[#B9CDE8]',
  applied: 'bg-[#E6F2EA] text-[#1F7A4D] border-[#B5D8C2]',
  returned: 'bg-[#FFF4D6] text-[#8A5A00] border-[#F0D58C]',
  withdrawn: 'bg-gray-50 text-gray-500 border-gray-200',
};
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

/**
 * My Profit Centers: the units of master plans assigned to the signed-in person. They change their unit's numbers in
 * the same grid as the Budget Builder and submit them; the master's owners review them (or the master applies them
 * at once). Only the person's own units are shown.
 */
export function ContributePage({ mode = 'mine' }: { mode?: 'mine' | 'lines' } = {}) {
  // Budget Lines: the planning lead's view — every profit center of the masters they lead, each one's full P&L
  // (the master's level of detail), changes applied to the master at once.
  const linesView = mode === 'lines';
  const { plans, store, user } = usePlanList();
  const [assignments, setAssignments] = useState<Assignment[]>();
  const [mine, setMine] = useState<Contribution[]>([]);
  const [masterId, setMasterId] = useState<string>();
  const [unit, setUnit] = useState<string>();
  const [reload, setReload] = useState(0);
  const [error, setError] = useState<string>();
  // The last submission's outcome; kept here because the editor starts over (reloads the master) after submitting.
  const [result, setResult] = useState<Outcome>();

  useEffect(() => {
    let live = true;
    Promise.all([store.listAssignments({ user }), store.listContributions({ user })]).then(
      ([a, c]) => live && (setAssignments(a), setMine(c)),
      (e) => live && setError(e instanceof Error ? e.message : String(e))
    );
    return () => {
      live = false;
    };
  }, [store, user, reload]);

  // A planning lead sees every profit center of the cycle's masters they lead (not only ones assigned to them),
  // grouped by segment and company, each with its latest submission from anyone.
  const setup = usePlanningSetup();
  const wf = useWorkflow();
  const lead = setup.isLead && wf.role === 'admin';
  const masters = useMemo(() => {
    const assigned = (plans ?? []).filter((p) => isMaster(p) && (assignments ?? []).some((a) => a.planId === p.id));
    if (!lead) return assigned;
    const led = wf.masters.filter((m) => setup.canLead(m));
    return [...led, ...assigned.filter((p) => !led.some((m) => m.id === p.id))];
  }, [plans, assignments, lead, wf.masters, setup]);
  const master = masters.find((m) => m.id === masterId) ?? masters[0];
  const leadsThis = lead && !!master && setup.canLead(master);
  // The lead's view of the chosen master: all its profit centers and everyone's submissions.
  const [all, setAll] = useState<{ masterId: string; units: string[]; contributions: Contribution[] }>();
  useEffect(() => {
    if (!leadsThis || !master) return;
    let live = true;
    Promise.all([store.getPlan(master.id), store.listContributions({ planId: master.id })]).then(
      ([b, c]) => live && setAll({ masterId: master.id, units: assignableUnits(b), contributions: c }),
      (e) => live && setError(e instanceof Error ? e.message : String(e))
    );
    return () => {
      live = false;
    };
  }, [leadsThis, master?.id, store, reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const leadAll = leadsThis && all?.masterId === master?.id ? all : undefined;
  const units = leadAll ? leadAll.units : master && assignments ? unitsOf(assignments, master.id, user) : [];
  // Each unit's latest submission: a unit is still to do with none, or when it was returned or withdrawn.
  const latest = master ? latestByUnit((leadAll ? leadAll.contributions : mine).filter((c) => c.planId === master.id)) : new Map<string, Contribution>();
  const groups = useUnitGroups(units);
  const statusOf = (u: string) => (master ? latest.get(`${master.id}|${u}`)?.status : undefined);
  const owed = (u: string) => !['submitted', 'applied'].includes(statusOf(u) ?? '');
  // Open on the one picked, else the first still to do (like a checklist), else the first.
  const current = unit && units.includes(unit) ? unit : (units.find(owed) ?? units[0]);
  const left = units.filter(owed).length;
  /** After a submit: on to the next profit center still to do (after this one, wrapping round). */
  const advance = () => {
    const i = units.indexOf(current ?? '');
    const order = [...units.slice(i + 1), ...units.slice(0, i)];
    // Nothing left: stay on the one just submitted (the page would otherwise fall back to the first unit).
    setUnit(order.find(owed) ?? current);
  };

  const context = (
    <>
      {masters.length > 0 && (
        <>
          <label className="inline-flex items-center gap-1.5 text-[11.5px] text-gray-600">
            Master plan
            <select value={master?.id} onChange={(e) => setMasterId(e.target.value)} className={inputCls}>
              {masters.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} · {KIND_LABEL[m.kind]} FY{m.fiscalYear}
                </option>
              ))}
            </select>
          </label>
          <label className="inline-flex items-center gap-1.5 text-[11.5px] text-gray-600">
            Profit center
            <select value={current} onChange={(e) => setUnit(e.target.value)} className={`${inputCls} max-w-[320px]`}>
              {units.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
    </>
  );

  return (
    <PlanningShell title={linesView ? 'Budget Lines' : 'My Profit Centers'} help={CONTRIBUTE_HELP} context={context}>
      {linesView && (
        <p className="text-[12px] text-gray-600">
          Each profit center’s full P&amp;L as its master has it (FY history and TTM beside Jul–Jun). Your changes are saved to the master at once and kept
          as a version; revenue and cost of sales changes are noted as overrides of Volume &amp; Price and the master’s cost method.
        </p>
      )}
      {error && (
        <Notice title="Your assignments couldn't be loaded" tone="error">
          {error}
        </Notice>
      )}
      {!assignments && !error && <Busy label="Loading your assignments…" />}
      {assignments && !masters.length && (
        <Notice title="You aren't assigned to a master plan yet">
          The budget team assigns people to each master plan’s profit centers on <Link to="/planning/builder#cycle-masters" className="underline">Master Plans</Link>. Once
          you're assigned, your profit centers appear here to plan and submit.
        </Notice>
      )}
      {master && units.length > 1 && (
        <section aria-label="Your profit centers" className="bg-white rounded-lg border border-line px-3 py-2 text-[12px] grid gap-1.5">
          <span className="font-semibold text-ink mr-1">
            {leadAll ? 'All profit centers' : 'Your profit centers'} · {left ? `${left} of ${units.length} to do` : 'all submitted ✓'}
          </span>
          {/* Grouped by segment, then company (one group when they can't be placed). */}
          {groups.map((g) => (
            <div key={g.key} className="flex flex-wrap items-center gap-1.5">
              {groups.length > 1 && <span className="w-full text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted">{g.label}</span>}
          {g.units.map((u) => {
            const s = statusOf(u);
            const tone =
              s === 'applied'
                ? 'border-[#B5D8C2] bg-[#E6F2EA] text-[#1F7A4D]'
                : s === 'submitted'
                  ? 'border-[#B9CDE8] bg-[#E8F0FA] text-[#1F4E8A]'
                  : s === 'returned'
                    ? 'border-[#F0D58C] bg-[#FFF4D6] text-[#8A5A00]'
                    : 'border-gray-300 bg-white text-gray-700';
            const mark = s === 'applied' ? '✓' : s === 'submitted' ? '…' : s === 'returned' ? '↩' : '○';
            const text = s === 'applied' ? 'applied' : s === 'submitted' ? 'waiting for review' : s === 'returned' ? 'returned — needs another look' : 'to do';
            return (
              <button
                key={u}
                type="button"
                aria-current={u === current ? 'step' : undefined}
                onClick={() => setUnit(u)}
                title={`${u}: ${text}`}
                className={`rounded-full border px-2 py-0.5 whitespace-nowrap ${tone} ${u === current ? 'ring-2 ring-ink/70 font-semibold' : ''}`}
              >
                {mark} {u}
              </button>
            );
          })}
            </div>
          ))}
        </section>
      )}
      {result && (
        <Notice title={result.title} tone={result.tone}>
          {result.body}
        </Notice>
      )}
      {master && current && (
        <UnitEditor
          onResult={setResult}
          key={`${master.id}|${current}|${reload}`}
          masterId={master.id}
          unit={current}
          applyNow={leadsThis && linesView}
          onDone={() => {
            advance();
            setReload((n) => n + 1);
          }}
          mine={mine.filter((c) => c.planId === master.id)}
        />
      )}
    </PlanningShell>
  );
}

type Outcome = { title: string; body: string; tone?: 'error' };

const COMPANIES_Q = 'EVALUATE SUMMARIZECOLUMNS(DIM_COMPANY[COMPANY_CODE], DIM_COMPANY[Business Segment], DIM_COMPANY[CompanyNameWithCode])';

/**
 * Profit centers grouped by segment, then company, for the lead's list: each unit's profit center code (P01002) →
 * its company in the model's profit center hierarchy → that company's segment. Units that can't be placed go last.
 */
function useUnitGroups(units: string[]): { key: string; label: string; units: string[] }[] {
  const pcQ = useDax(units.length > 1 ? profitCenterMapQuery() : null);
  const coQ = useDax(units.length > 1 ? COMPANIES_Q : null);
  return useMemo(() => {
    const companies = (coQ.rows ?? []).map((r) => ({ code: String(r.COMPANY_CODE ?? ''), segment: String(r['Business Segment'] ?? ''), name: String(r.CompanyNameWithCode ?? '') }));
    const pcCompany = new Map((pcQ.rows ?? []).map((r) => [String(r.RPRCTR ?? ''), String(r.ProfitCenterL2 ?? '')]));
    const placeOf = (u: string) => {
      const code = /P\d{4,}/i.exec(u)?.[0]?.toUpperCase();
      const l2 = code ? pcCompany.get(code) : undefined;
      // The profit center's company (its hierarchy names it, with the code) or the unit itself when it's a company.
      const co = companies.find((c) => (l2 && (l2.includes(c.code) || l2 === c.name)) || u === c.name || u.includes(`(${c.code})`));
      return co ? { key: `${co.segment}|${co.name}`, label: `${co.segment || 'Other'} › ${co.name}` } : { key: '~', label: 'Other' };
    };
    const by = new Map<string, { key: string; label: string; units: string[] }>();
    for (const u of units) {
      const p = placeOf(u);
      const g = by.get(p.key) ?? { ...p, units: [] };
      g.units.push(u);
      by.set(p.key, g);
    }
    return [...by.values()].sort((a, b) => a.key.localeCompare(b.key));
  }, [units, pcQ.rows, coQ.rows]);
}

/** Changes to these lines override what Volume & Price (revenue) and the master's cost-of-sales method drive: noted. */
const DRIVEN_LINES = new Set(['rev', 'cogs']);
/** The driven lines a set of changes touches, named for people ("revenue", "cost of sales"). */
const overriddenLines = (changes: { node: string }[]) =>
  [...new Set(changes.map((a) => lineOf(a.node)).filter((l): l is NonNullable<ReturnType<typeof lineOf>> => !!l && DRIVEN_LINES.has(l)))].map((l) =>
    l === 'rev' ? 'revenue' : 'cost of sales'
  );

/**
 * One profit center's full P&L, at the master's level of detail, editable. `applyNow`: the person leads the master
 * (Budget Lines), so their change is applied to the master straight away — still recorded as a submission and a
 * version — instead of waiting for review.
 */
export function UnitEditor({
  masterId,
  unit,
  onDone,
  mine,
  onResult,
  applyNow = false,
}: {
  masterId: string;
  unit: string;
  onDone: () => void;
  mine: Contribution[];
  onResult: (o: Outcome) => void;
  applyNow?: boolean;
}) {
  const { store, user } = usePlanList();
  const [master, setMaster] = useState<PlanBundle>();
  const [loadError, setLoadError] = useState<string>();
  const [sel, setSel] = useState<Selection | null>(null);
  const [money$, setUnit$] = useState<Unit>('1');
  const [note, setNote] = useState('');
  const [volume, setVolume] = useState<VolumeOutcome>();
  const [signLock, setSignLock] = useState<string>();

  useEffect(() => {
    let live = true;
    Promise.all([store.getPlan(masterId), store.getData<SignState>(masterId, SIGN_DATA)]).then(
      ([b, s]) => {
        if (!live) return;
        setMaster(b);
        const by = Object.entries(s?.locked ?? {}).find(([, units]) => units.includes(unit));
        setSignLock(by ? by[0].replace(/^[a-z]+:/, '') : undefined);
      },
      (e) => live && setLoadError(e instanceof Error ? e.message : String(e))
    );
    return () => {
      live = false;
    };
  }, [store, masterId, unit]);

  // The unit as a plan of its own: its leaves, baseline and the master's assumptions on it (prefix off; ids kept so
  // a removal names the master assumption).
  const draft = useMemo<PlanBundle | undefined>(() => {
    if (!master?.units) return undefined;
    const u = unitBundle(master, unit);
    return {
      ...u,
      plan: { ...u.plan, name: `${master.plan.name} · ${unit}`, scope: unitScope(master.plan, unit), settings: { ...u.plan.settings, master: undefined } },
      assumptions: unitAssumptions(master.assumptions.filter((a) => !a.removedAt), unit),
    };
  }, [master, unit]);

  const volumeOn = !!master?.plan.settings.drivers && !!master.plan.settings.master?.volumeEdits;
  const ws = usePlanWorkspace(undefined, {
    draft,
    extra: volumeOn ? volume?.extra : undefined,
    submit: async ({ pending, removed, extra, history, progress }) => {
      if (!master || !draft) return;
      const before = calculate(draft, history, draft.assumptions).out.pl?.niat.reduce((a, b) => a + b, 0) ?? 0;
      const after = ws.out?.pl?.niat.reduce((a, b) => a + b, 0) ?? 0;
      const changes = { add: [...pending, ...extra], remove: removed.map((a) => a.id), ...(volumeOn && volume?.edits.length ? { volume: volume.edits } : {}) };
      // Revenue / cost-of-sales changes are overrides of what drives them: said in the note, so they show wherever it does.
      const ov = overriddenLines([...pending, ...removed]);
      const overrideNote = ov.length ? `Override of ${ov.join(' and ')} (normally driven). ` : '';
      const r = await submitContribution(store, user, master.plan, unit, changes, { niBefore: before, niAfter: after }, `${overrideNote}${note}`.trim(), history, progress);
      // A lead's change applies at once (when the master doesn't already auto-apply).
      if (applyNow && !r.applied && !r.applyError) {
        try {
          r.applied = await applyContribution(store, user, master.plan.id, r.contribution, { unitHistory: history, progress });
        } catch (e) {
          r.applyError = e instanceof Error ? e.message : String(e);
        }
      }
      onResult(
        r.applyError
          ? { title: 'Submitted — but it couldn’t be applied automatically', body: `${r.applyError} The master's owners will see it waiting for review.`, tone: 'error' }
          : r.applied
            ? { title: 'Applied to the master', body: `${unit}: net income ${money(after - before)} vs before. The master's full-year net income is now ${money(r.applied.ni)}.` }
            : { title: 'Submitted for review', body: `The master's owners review it; you'll see it below as applied or returned.` }
      );
      setNote('');
      setVolume(undefined);
      onDone();
    },
  });

  if (loadError) return <Notice title="The master plan couldn't be loaded" tone="error">{loadError}</Notice>;
  if (!master || !draft) return <Busy label="Loading the master plan…" />;
  const tree = ws.tree;
  const out = ws.out;
  const volumeRows = volumeOn ? (volume?.edits.length ?? 0) : 0;
  const changes = ws.pending.length + ws.removed.length + volumeRows;
  const overrides = overriddenLines([...ws.pending, ...ws.removed]);
  const needsNote = (volumeOn && (volume?.overTolerance.length ?? 0) > 0 && !note.trim()) || (overrides.length > 0 && !note.trim());
  const ni = out?.pl?.niat.reduce((a, b) => a + b, 0);
  const label = (n: string) => tree?.nodes.get(n)?.label ?? n;
  const locked = master.plan.locked || master.plan.status === 'approved' || master.plan.status === 'archived' || !!signLock;
  const waiting = mine.filter((c) => c.unit === unit && c.status === 'submitted');
  // Revision mode (a plan cycle, not the original budget): only the next few months after the last closed one can change.
  const revision = master.plan.kind === 'forecast';
  const editable = revision ? editableWindow(draft.plan.actualsThrough) : { start: 1, end: 12 };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <section className="bg-white rounded-lg border border-line px-4 py-3 text-[12px] text-gray-700 flex flex-wrap items-center gap-x-6 gap-y-2">
        <span>
          <b className="text-ink">{unit}</b> in <b className="text-ink">{master.plan.name}</b> ({KIND_LABEL[master.plan.kind]} FY{master.plan.fiscalYear}) · owners{' '}
          {master.plan.settings.master?.owners.join(', ')}
        </span>
        <span>{master.plan.settings.master?.autoApply ? 'Your submission is applied to the master as soon as you submit.' : 'The owners review each submission before it changes the master.'}</span>
        {revision && (
          <span className="text-[#3A506B] font-semibold">
            {editable.start > editable.end
              ? 'Revision: every month of this year is closed, so nothing can be changed.'
              : `Revision: only ${pp(editable.start)}–${pp(editable.end)} can be changed; later months keep the plan as it stands.`}
          </span>
        )}
        {waiting.length > 0 && <span className="text-[#1F4E8A]">{waiting.length} of your submissions for this profit center are waiting for review.</span>}
        {signLock ? (
          <span className="text-neg">{signLock} is signed off, so {unit} is locked until the sign-off is returned.</span>
        ) : (
          locked && <span className="text-neg">The master is {master.plan.status}: it takes no more submissions.</span>
        )}
      </section>
      {ws.loadError && <Notice title="Couldn't load" tone="error">{ws.loadError}</Notice>}
      {ws.saveError && <Notice title="Submitting failed — your changes are still here" tone="error">{ws.saveError}</Notice>}
      {!tree || !out ? (
        <Busy label={`Reading ${unit} from the model…`} />
      ) : (
        <>
          {volumeOn && <VolumePanel master={master} unit={unit} tree={tree} store={store} readOnly={locked || ws.saving} onChange={setVolume} editableThrough={editable.end} />}
          <section className="bg-white rounded-lg border border-line px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2 mb-2 text-[11.5px]">
              <span className="font-semibold text-ink">{unit}</span>
              <span className="text-muted">Click a cell and type (250k, +5%, *1.05) to change it; Enter to apply. Changes stay on this page until you submit.</span>
              <span className="ml-auto inline-flex items-center gap-2">
                <select aria-label="Amounts in" value={money$} onChange={(e) => setUnit$(e.target.value as Unit)} className={inputCls}>
                  <option value="1">$</option>
                  <option value="K">$ thousands</option>
                  <option value="M">$ millions</option>
                </select>
                <Btn small onClick={ws.undo} disabled={!ws.canUndo}>
                  Undo
                </Btn>
                <Btn small onClick={ws.redo} disabled={!ws.canRedo}>
                  Redo
                </Btn>
              </span>
            </div>
            <PlanGrid
              tree={tree}
              out={out}
              statement="pnl"
              actualsThrough={draft.plan.actualsThrough}
              start={1}
              end={editable.end}
              readOnly={locked || ws.saving}
              unit={money$}
              showQuarters={false}
              extra={new Set()}
              py={() => null}
              budget={() => null}
              selection={sel}
              onSelect={setSel}
              onEdit={(e) => ws.add({ kind: e.entry.kind, node: e.node, periods: e.periods, mode: e.mode, value: e.entry.value, basis: 'current', monthMethod: e.mode === 'total' ? 'current' : undefined, alloc: tree.nodes.get(e.node)?.children.length ? { method: 'baseline' } : undefined })}
              onRevert={(s) => ws.add({ kind: 'revert', node: s.node, periods: s.periods, mode: 'each', value: 0, basis: 'current' })}
              onUndo={ws.undo}
              onRedo={ws.redo}
              explain={(id) => {
                const a = ws.active.find((x) => x.id === id);
                return a ? `${a.label ? `${a.label}: ` : ''}${describe(a, label)}` : 'Explicit value';
              }}
              issues={out.issues}
              fyFirst
              planNoun={KIND_LABEL[master.plan.kind]}
            />
          </section>
          <section className="bg-white rounded-lg border border-line px-4 py-3 text-[12px] grid gap-2">
            <p className="font-semibold text-ink">Your changes ({changes})</p>
            {changes ? (
              <ol className="list-decimal pl-5 text-gray-700 grid gap-0.5">
                {ws.pending.map((a) => (
                  <li key={a.id}>
                    {describe(a, label)}
                    {overriddenLines([a]).length > 0 && (
                      <span className="ml-1.5 rounded bg-[#FFF0B3] px-1.5 py-px text-[10.5px] font-semibold text-[#7A5600]" title="Revenue comes from Volume & Price and cost of sales from the master's method: this replaces it">
                        override
                      </span>
                    )}
                  </li>
                ))}
                {ws.removed.map((a) => (
                  <li key={a.id}>Removes: {describe(a, label)}</li>
                ))}
                {volumeOn &&
                  volume?.edits.map((e) => (
                    <li key={e.key}>
                      Volume {e.label}: {Math.round(e.before.reduce((a, b) => a + b, 0)).toLocaleString('en-US')} → {Math.round(e.after.reduce((a, b) => a + b, 0)).toLocaleString('en-US')} {e.uom}
                    </li>
                  ))}
              </ol>
            ) : (
              <p className="text-muted">None yet. Change cells in the grid above{volumeOn ? ' or the driver volume' : ''} — or, if nothing needs to change, submit it as is.</p>
            )}
            <p className="text-gray-700">
              {unit} full-year net income with your changes: <b className="text-ink">{money(ni)}</b>
            </p>
            {master.plan.settings.groupBy && (
              <UnitCheck
                unit={unit}
                scope={draft.plan.scope}
                unitColumn={ORG_LEVEL[master.plan.settings.groupBy].column}
                lastClosed={ws.history.lastClosed}
                planRevenue={out.pl?.rev.reduce((a, b) => a + b, 0)}
              />
            )}
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
              rows={2}
              placeholder={
                overrides.length && !note.trim()
                  ? `Required: why ${overrides.join(' and ')} ${overrides.length > 1 ? 'are' : 'is'} overridden (normally driven by Volume & Price and the master)`
                  : needsNote
                    ? `Required: why volume moves more than ±25% (${volume?.overTolerance.join(', ')})`
                    : 'Note for the owners (what changed and why)'
              }
              aria-label="Note for the owners"
              className={`${inputCls} w-full max-w-[640px] h-auto py-1.5`}
            />
            <span className="flex items-center gap-2">
              <Btn
                tone="primary"
                disabled={ws.saving || locked || needsNote}
                onClick={() => void ws.save()}
                title={changes ? undefined : 'Nothing to change: tell the owners this profit center is fine as it is'}
              >
                {!changes ? 'Submit as is' : applyNow || master.plan.settings.master?.autoApply ? 'Save to the master' : 'Submit for review'}
              </Btn>
              {ws.saving && <Busy label={ws.saveStep ?? 'Submitting…'} />}
            </span>
          </section>
        </>
      )}
      <Submissions list={mine} onWithdraw={async (c) => (await withdrawContribution(store, user, c), onDone())} />
    </div>
  );
}

function Submissions({ list, onWithdraw }: { list: Contribution[]; onWithdraw: (c: Contribution) => Promise<void> }) {
  if (!list.length) return null;
  return (
    <section className="bg-white rounded-lg border border-line px-4 py-3 text-[12px]">
      <p className="font-semibold text-ink mb-1.5">Your submissions to this master</p>
      <table className="w-full">
        <thead>
          <tr className="text-left text-[10.5px] uppercase tracking-[0.06em] text-muted border-b border-line">
            <th className="py-1 pr-3">Profit center</th>
            <th className="py-1 pr-3">Submitted</th>
            <th className="py-1 pr-3">Status</th>
            <th className="py-1 pr-3 text-right">Net income change</th>
            <th className="py-1 pr-3">Note / response</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {list.map((c) => (
            <tr key={c.id} className="border-b border-line/70 align-top">
              <td className="py-1 pr-3">{c.unit}</td>
              <td className="py-1 pr-3 whitespace-nowrap">{when(c.submittedAt)}</td>
              <td className="py-1 pr-3">
                <span className={`inline-block rounded-full border px-2 py-px text-[10.5px] font-semibold ${STATUS_TONE[c.status]}`}>{STATUS_TEXT[c.status]}</span>
              </td>
              <td className="py-1 pr-3 text-right tabular-nums">{c.niAfter !== undefined && c.niBefore !== undefined ? money(c.niAfter - c.niBefore) : '—'}</td>
              <td className="py-1 pr-3 text-gray-700">
                {c.note}
                {c.reviewNote && <span className="block text-[#8A5A00]">Response: {c.reviewNote}</span>}
              </td>
              <td className="py-1 text-right">
                {c.status === 'submitted' && (
                  <Btn small onClick={() => void onWithdraw(c)} title="Take it back before it's reviewed">
                    Withdraw
                  </Btn>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
