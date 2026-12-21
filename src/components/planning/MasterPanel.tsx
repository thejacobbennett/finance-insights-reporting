import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { PersonInput } from '@/components/planning/PersonInput';
import { Roster } from '@/components/planning/Roster';
import { SignOffPanel } from '@/components/planning/SignOff';
import { Btn, Busy, inputCls } from '@/components/planning/ui';
import { usePlanList } from '@/hooks/PlanningContext';
import { usePlanningSetup } from '@/hooks/usePlanningSetup';
import { describe } from '@/services/planning/engine';
import { money } from '@/services/planning/format';
import { applyContribution, assignableUnits, canBeMaster, canReview, isMaster, isOwner, makeMaster, returnContribution, setMasterSettings } from '@/services/planning/master';
import type { Assignment, Contribution, ContributionChanges, PlanBundle, PlanCycleRec, PlanRecord } from '@/services/planning/model';
import { ORG_LEVEL } from '@/services/planning/org';
import { planInScope, scopeLabel } from '@/services/planning/leadScope';
import { resolveNote, resolvePerson } from '@/services/planning/resolvePerson';
import { buildTree } from '@/services/planning/structure';
import { restoreUnitVersion, unitVersions, type UnitVersion } from '@/services/planning/versions';

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const STATUS_TEXT: Record<Contribution['status'], string> = { submitted: 'Waiting for review', applied: 'Applied', returned: 'Returned', withdrawn: 'Withdrawn' };

/**
 * A cycle picker (open cycles of the plan's year first). With `plan`, a cycle that doesn't cover the plan's companies
 * or profit centers can't be picked (its current cycle stays selectable so it can be seen and left).
 */
export function CycleSelect({
  value,
  onChange,
  cycles,
  fy,
  disabled,
  plan,
}: {
  value: string;
  onChange: (id: string) => void;
  cycles: PlanCycleRec[];
  fy: number;
  disabled?: boolean;
  plan?: Pick<PlanRecord, 'scope'>;
}) {
  const list = [...cycles].sort((a, b) => Number(b.fiscalYear === fy) - Number(a.fiscalYear === fy) || Number(b.status === 'open') - Number(a.status === 'open'));
  const covers = (c: PlanCycleRec) => !plan || planInScope(c.scope, plan);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-label="Planning cycle" className={`${inputCls} max-w-[320px]`}>
      <option value="">No cycle</option>
      {list.map((c) => (
        <option key={c.id} value={c.id} disabled={!covers(c) && c.id !== value}>
          {c.name} · FY{c.fiscalYear}
          {c.scope ? ` · ${scopeLabel(c.scope)}` : ''}
          {c.status === 'closed' ? ' (closed)' : ''}
          {!covers(c) ? ' — doesn’t cover this plan' : ''}
        </option>
      ))}
    </select>
  );
}

/**
 * A plan's master settings on Submitted Budgets & Plans: a planning lead makes a broken-out plan a master; owners and
 * leads manage owners, auto-apply, the cycle and the roster (who plans, backs up and reviews which units, by when);
 * owners and each unit's reviewers accept or return the submissions.
 */
export function MasterPanel({ plan }: { plan: PlanRecord }) {
  const { store, user, refresh, plans } = usePlanList();
  const setup = usePlanningSetup();
  const [bundle, setBundle] = useState<PlanBundle>();
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [contributions, setContributions] = useState<Contribution[]>([]);
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  const [reload, setReload] = useState(0);
  const [cycleId, setCycleId] = useState('');
  const master = isMaster(plan);
  const owner = isOwner(plan, user);
  // A lead of this plan (a lead of everything, or one whose scope covers the plan's companies / profit centers).
  const leads = setup.canLead(plan);
  const manage = owner || leads;

  useEffect(() => {
    if (!master) return;
    let live = true;
    Promise.all([store.getPlan(plan.id), store.listAssignments({ planId: plan.id }), store.listContributions({ planId: plan.id })]).then(
      ([b, a, c]) => live && (setBundle(b), setAssignments(a), setContributions(c)),
      (e) => live && setError(e instanceof Error ? e.message : String(e))
    );
    return () => {
      live = false;
    };
  }, [store, plan.id, master, reload]);

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setError(undefined);
    setStep(label);
    try {
      await fn();
      await refresh();
      setReload((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStep(undefined);
    }
  };

  const otherMasters = useMemo(
    () => (plans ?? []).filter((p) => p.id !== plan.id && isMaster(p) && p.settings.groupBy === plan.settings.groupBy),
    [plans, plan.id, plan.settings.groupBy]
  );

  if (!master)
    return (
      <div>
        <p className="mb-1 font-semibold text-ink">Master plan</p>
        {!canBeMaster(plan) ? (
          <p className="text-muted">To take profit-center submissions, build it broken out by profit center (or company) in the Budget Builder.</p>
        ) : leads ? (
          <p className="flex flex-wrap items-center gap-2 text-gray-700">
            Let people plan its {ORG_LEVEL[plan.settings.groupBy!].label.toLowerCase()}s and submit them into it.
            <CycleSelect value={cycleId} onChange={setCycleId} cycles={setup.cycles} fy={plan.fiscalYear} disabled={!!step} plan={plan} />
            <Btn small tone="primary" disabled={!!step} onClick={() => void run('Making it a master…', () => makeMaster(store, user, plan, cycleId || undefined))}>
              Make this a master plan
            </Btn>
          </p>
        ) : (
          <p className="text-muted">
            Planning leads make masters.{' '}
            <Link to="/planning/cycles" className="underline">
              See who they are
            </Link>
            .
          </p>
        )}
        {error && <p className="mt-1 text-neg">{error}</p>}
      </div>
    );

  const m = plan.settings.master!;
  const units = bundle ? assignableUnits(bundle) : [];
  const level = ORG_LEVEL[plan.settings.groupBy!].label.toLowerCase();
  const cycle = setup.cycles.find((c) => c.id === m.cycleId);
  return (
    <div className="grid gap-2">
      <p className="font-semibold text-ink">
        Master plan{' '}
        <span className="font-normal text-muted">· {owner ? 'you are an owner' : leads ? 'you manage it as a planning lead' : 'you can view it; its owners manage it'}</span>
      </p>
      {step && <Busy label={step} />}
      {error && <p className="text-neg">{error}</p>}
      <Owners
        owners={m.owners}
        editable={manage && !step}
        onChange={(owners, what) => void run('Saving owners…', () => setMasterSettings(store, user, plan, { ...m, owners }, what))}
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-gray-700">
        <label className="inline-flex items-center gap-2" title="On: a submission changes the master as soon as it is sent. Off: owners or the unit's reviewer review each one.">
          <input
            type="checkbox"
            checked={m.autoApply}
            disabled={!manage || !!step}
            onChange={(e) =>
              void run('Saving…', () => setMasterSettings(store, user, plan, { ...m, autoApply: e.target.checked }, `Auto-apply ${e.target.checked ? 'on' : 'off'}`))
            }
          />
          Apply submissions automatically (no review)
        </label>
        <span className="inline-flex items-center gap-1.5">
          Cycle:
          <CycleSelect
            value={m.cycleId ?? ''}
            onChange={(id) =>
              void run('Saving…', () =>
                setMasterSettings(store, user, plan, { ...m, cycleId: id || undefined }, id ? `Joined cycle ${setup.cycles.find((c) => c.id === id)?.name}` : 'Left its cycle')
              )
            }
            cycles={setup.cycles}
            fy={plan.fiscalYear}
            disabled={!manage || !!step}
            plan={plan}
          />
        </span>
        {plan.settings.drivers && (
          <label
            className="inline-flex items-center gap-2"
            title="On: on My Profit Centers, assigned people can change their units' driver volume; revenue moves at the price deck's prices (price stays locked) and cost of sales follows the plan's rule."
          >
            <input
              type="checkbox"
              checked={!!m.volumeEdits}
              disabled={!manage || !!step}
              onChange={(e) =>
                void run('Saving…', () =>
                  setMasterSettings(store, user, plan, { ...m, volumeEdits: e.target.checked }, `Owners ${e.target.checked ? 'may' : 'may not'} change driver volume`)
                )
              }
            />
            Owners may change driver volume (price locked)
          </label>
        )}
      </div>
      {!bundle ? (
        !error && <Busy label="Loading…" />
      ) : (
        <>
          <Roster
            plan={plan}
            units={units}
            level={level}
            assignments={assignments}
            contributions={contributions}
            cycle={cycle}
            editable={manage && !step}
            user={user}
            otherMasters={otherMasters}
            loadAssignments={(id) => store.listAssignments({ planId: id })}
            onSave={(list, what) =>
              void run('Saving the roster…', async () => {
                for (const a of list) await store.saveAssignment(a);
                await store.addAudit(plan.id, { action: 'roster', detail: what.slice(0, 1000), actor: user, at: new Date().toISOString() });
              })
            }
            onDelete={(ids, updates, what) =>
              void run('Saving the roster…', async () => {
                for (const id of ids) await store.deleteAssignment(id);
                for (const a of updates) await store.saveAssignment(a);
                await store.addAudit(plan.id, { action: 'roster', detail: what.slice(0, 1000), actor: user, at: new Date().toISOString() });
              })
            }
          />
          <SignOffPanel
            plan={plan}
            units={units}
            assignments={assignments}
            contributions={contributions}
            cycle={cycle}
            store={store}
            user={user}
            isLead={leads}
            manage={manage}
            onChanged={() => void refresh()}
          />
          <Submissions
            bundle={bundle}
            list={contributions}
            canAct={(c) => !step && (leads || canReview(plan, assignments, user, c.unit))}
            onAccept={(c) => void run('Applying…', () => applyContribution(store, user, plan.id, c, { progress: setStep }))}
            onReturn={(c) => {
              const note = prompt(`Return ${c.unit} from ${c.submittedBy}? Add a note for them:`);
              if (note !== null) void run('Returning…', () => returnContribution(store, user, c, note));
            }}
          />
          <VersionHistory
            bundle={bundle}
            contributions={contributions}
            canRestore={manage && !step}
            onRestore={(unit, v, current) => {
              if (!confirm(`Restore ${unit} to version ${v.n} (${v.label})?\n\nIt's saved as a new version, so it can be undone the same way.`)) return;
              void run('Restoring…', () => restoreUnitVersion(store, user, plan, unit, bundle.assumptions, v, current, setStep));
            }}
          />
        </>
      )}
    </div>
  );
}

function Owners({ owners, editable, onChange }: { owners: string[]; editable: boolean; onChange: (owners: string[], what: string) => void }) {
  const [add, setAdd] = useState('');
  const [note, setNote] = useState<string>();
  const email = add.trim().toLowerCase();
  // Stored as the sign-in name (UPN), looked up from whatever address was typed.
  const addOwner = async () => {
    const r = await resolvePerson(email);
    setNote(resolveNote(email, r));
    if (!owners.includes(r.upn)) onChange([...owners, r.upn], `Owner added: ${r.upn}`);
    setAdd('');
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-gray-700">
      <span>Owners:</span>
      {owners.map((o) => (
        <span key={o} className="inline-flex items-center gap-1 rounded-full border border-line bg-white px-2 py-px">
          {o}
          {editable && owners.length > 1 && (
            <button type="button" aria-label={`Remove owner ${o}`} className="text-muted hover:text-neg" onClick={() => onChange(owners.filter((x) => x !== o), `Owner removed: ${o}`)}>
              ✕
            </button>
          )}
        </span>
      ))}
      {editable && (
        <span className="inline-flex items-center gap-1">
          <PersonInput value={add} onChange={setAdd} placeholder="Add owner (name or email)" ariaLabel="Add owner email" className="w-60" />
          <Btn small disabled={!/^\S+@\S+$/.test(email) || owners.includes(email)} onClick={() => void addOwner()}>
            Add
          </Btn>
        </span>
      )}
      {note && <span className="basis-full text-[11.5px]">{note}</span>}
    </div>
  );
}

/**
 * One profit center's versions, newest first: the starting point, each accepted submission, each direct edit to the
 * master, and each restore. Owners and leads can put the profit center back to any earlier version (saved as a new
 * version, so it can be undone).
 */
function VersionHistory({
  bundle,
  contributions,
  canRestore,
  onRestore,
}: {
  bundle: PlanBundle;
  contributions: Contribution[];
  canRestore: boolean;
  onRestore: (unit: string, v: UnitVersion, current: UnitVersion) => void;
}) {
  const units = (bundle.units?.units ?? []).map((u) => u.key);
  // Profit centers with changes first (those are the ones with a history).
  const changed = new Set(bundle.assumptions.map((a) => a.node.split('§')[0]));
  const sorted = [...units].sort((a, b) => Number(changed.has(b)) - Number(changed.has(a)) || a.localeCompare(b));
  const [unit, setUnit] = useState(sorted[0] ?? '');
  const versions = useMemo(() => (unit ? unitVersions(bundle.assumptions, contributions, unit, bundle.plan.createdAt) : []), [bundle, contributions, unit]);
  if (!units.length) return null;
  const current = versions[versions.length - 1];
  return (
    <div>
      <p className="mb-1 flex flex-wrap items-center gap-2 font-semibold text-ink">
        Version history
        <select value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Profit center" className={`${inputCls} font-normal`}>
          {sorted.map((u) => (
            <option key={u} value={u}>
              {u}
              {changed.has(u) ? '' : ' (no changes)'}
            </option>
          ))}
        </select>
      </p>
      <table className="w-full">
        <tbody>
          {[...versions].reverse().map((v) => (
            <tr key={v.n} className="border-b border-line/70 align-top">
              <td className="py-1 pr-2 whitespace-nowrap font-semibold tabular-nums">v{v.n}</td>
              <td className="py-1 pr-2 text-gray-700">
                {v.label}
                <span className="block text-[10.5px] text-muted">
                  {v.n ? when(v.at) : ''}
                  {v.n ? ' · ' : ''}
                  {v.active.length} change{v.active.length === 1 ? '' : 's'} on the profit center
                </span>
              </td>
              <td className="py-1 text-right whitespace-nowrap">
                {v === current ? (
                  <span className="text-[11px] font-semibold text-[#1F9D55]">Current</span>
                ) : canRestore ? (
                  <Btn small onClick={() => onRestore(unit, v, current)} title="Put this profit center back as it was in this version (saved as a new version)">
                    Restore this version
                  </Btn>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Submissions({
  bundle,
  list,
  canAct,
  onAccept,
  onReturn,
}: {
  bundle: PlanBundle;
  list: Contribution[];
  canAct: (c: Contribution) => boolean;
  onAccept: (c: Contribution) => void;
  onReturn: (c: Contribution) => void;
}) {
  const { store } = usePlanList();
  const [open, setOpen] = useState<string>();
  const [changes, setChanges] = useState<ContributionChanges>();
  const tree = useMemo(() => buildTree(bundle.leaves), [bundle.leaves]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setChanges(undefined);
    store.getData<ContributionChanges>(bundle.plan.id, `contrib:${open}`).then((c) => live && setChanges(c));
    return () => {
      live = false;
    };
  }, [open, store, bundle.plan.id]);
  const label = (n: string) => tree.nodes.get(n)?.label ?? n;
  const byId = new Map(bundle.assumptions.map((a) => [a.id, a]));
  const waiting = list.filter((c) => c.status === 'submitted').length;
  return (
    <div>
      <p className="mb-1 font-semibold text-ink">
        Submissions ({list.length}
        {waiting ? `, ${waiting} waiting for review` : ''})
      </p>
      {!list.length ? (
        <p className="text-muted">None yet. Assigned people submit from Planning › My Profit Centers.</p>
      ) : (
        <table className="w-full">
          <tbody>
            {list.map((c) => (
              <tr key={c.id} className="border-b border-line/70 align-top">
                <td className="py-1 pr-2">
                  <button type="button" className="underline decoration-dotted" onClick={() => setOpen(open === c.id ? undefined : c.id)} aria-expanded={open === c.id}>
                    {c.unit}
                  </button>
                  {open === c.id && (
                    <ol className="mt-1 list-decimal pl-5 text-gray-700">
                      {!changes && <li className="list-none text-muted">Loading…</li>}
                      {changes?.add.map((a) => <li key={a.id}>{describe(a, label)}</li>)}
                      {changes?.remove.map((id) => <li key={id}>Removes: {byId.get(id) ? describe(byId.get(id)!, (n) => label(n.slice(n.indexOf('§') + 1))) : 'an earlier change'}</li>)}
                      {changes && !changes.add.length && !changes.remove.length && <li className="list-none text-muted">Confirmed as is (no changes).</li>}
                    </ol>
                  )}
                  {open === c.id && !!changes?.volume?.length && (
                    <div className="mt-1 text-gray-700">
                      <span className="text-[10.5px] uppercase tracking-[0.06em] text-muted">Volume changed (price locked)</span>
                      <ul className="pl-1">
                        {changes.volume.map((v) => {
                          const b = v.before.reduce((x, y) => x + y, 0);
                          const a = v.after.reduce((x, y) => x + y, 0);
                          return (
                            <li key={v.key}>
                              {v.label}: {Math.round(b).toLocaleString('en-US')} → <b>{Math.round(a).toLocaleString('en-US')}</b> {v.uom}
                              {b ? ` (${a >= b ? '+' : '−'}${Math.abs((a / b - 1) * 100).toFixed(1)}%)` : ''}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </td>
                <td className="py-1 pr-2 whitespace-nowrap text-gray-700">
                  {c.submittedBy}
                  <span className="block text-muted">{when(c.submittedAt)}</span>
                </td>
                <td className="py-1 pr-2 text-right tabular-nums whitespace-nowrap">
                  {c.niAfter !== undefined && c.niBefore !== undefined ? money(c.niAfter - c.niBefore) : '—'}
                  <span className="block text-[10.5px] text-muted">net income</span>
                </td>
                <td className="py-1 pr-2 text-gray-700">
                  {c.note}
                  {c.reviewNote && <span className="block text-[#8A5A00]">Response: {c.reviewNote}</span>}
                </td>
                <td className="py-1 text-right whitespace-nowrap">
                  {c.status === 'submitted' && canAct(c) ? (
                    <span className="inline-flex gap-1.5">
                      <Btn small onClick={() => onReturn(c)} title="Send it back with a note; the master doesn't change">
                        Return
                      </Btn>
                      <Btn small tone="primary" onClick={() => onAccept(c)} title="Apply it to the master: its changes become master assumptions on this unit">
                        Accept
                      </Btn>
                    </span>
                  ) : (
                    <span className="text-[11px] text-gray-600">
                      {STATUS_TEXT[c.status]}
                      {c.reviewedBy ? ` · ${c.reviewedBy}` : ''}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
