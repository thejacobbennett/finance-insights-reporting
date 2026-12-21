/**
 * Version history for one profit center (unit) of a master plan, and restoring an earlier version.
 *
 * Nothing new is stored: a unit's changes are the master's assumptions on it, and those are never deleted — removing
 * one stamps removedAt / removedBy. So the unit as it stood at any moment is "every assumption on it created by then
 * and not yet removed", and each moment the set changed is a version: an accepted submission (its contribution's
 * review time matches), or someone's direct edit to the master.
 *
 * Restoring goes through the same path as a submission: a contribution that removes what's there now and re-adds
 * what was there then, applied at once (unit recalculated, totals and the profit center / GL detail rewritten). So a
 * restore is itself a version, recorded and undoable like any other.
 */
import type { Assumption } from './engine';
import { applyContribution } from './master';
import { newId, type Contribution, type ContributionChanges, type PlanRecord } from './model';
import { splitUnit, unitPrefix } from './org';
import type { PlanStore } from './store';

export interface UnitVersion {
  /** 0 = the starting point (the master's basis, no changes on the unit). */
  n: number;
  at: string;
  kind: 'start' | 'submission' | 'edit' | 'restore';
  label: string;
  by?: string;
  /** Assumption ids on the unit right after this version. */
  active: string[];
}

export const RESTORE_NOTE = 'Restore to version';

/** Same moment: assumptions written by one save share a timestamp to the second. */
const sec = (iso: string) => iso.slice(0, 19);

/** The unit's versions, oldest first (the last is the current one). */
export function unitVersions(assumptions: Assumption[], contributions: Contribution[], unit: string, masterCreatedAt = ''): UnitVersion[] {
  const prefix = unitPrefix(unit);
  const mine = assumptions.filter((a) => a.node.startsWith(prefix));
  const times = [...new Set(mine.flatMap((a) => [a.createdAt, ...(a.removedAt ? [a.removedAt] : [])]).map(sec))].sort();
  const applied = contributions.filter((c) => c.unit === unit && c.status === 'applied' && c.reviewedAt);
  const out: UnitVersion[] = [{ n: 0, at: masterCreatedAt, kind: 'start', label: 'Starting point (the master’s basis)', active: [] }];
  for (const t of times) {
    const active = mine.filter((a) => sec(a.createdAt) <= t && (!a.removedAt || sec(a.removedAt) > t)).map((a) => a.id);
    const last = out[out.length - 1];
    if (active.length === last.active.length && active.every((id) => last.active.includes(id))) continue;
    const c = applied.find((x) => sec(x.reviewedAt!) === t);
    const actor =
      c?.submittedBy ?? mine.find((a) => sec(a.createdAt) === t)?.createdBy ?? mine.find((a) => a.removedAt && sec(a.removedAt) === t)?.removedBy ?? undefined;
    const restore = !!c?.note?.startsWith(RESTORE_NOTE);
    out.push({
      n: out.length,
      at: t,
      kind: c ? (restore ? 'restore' : 'submission') : 'edit',
      label: c
        ? restore
          ? c.note!
          : `Submission by ${c.submittedBy}${c.reviewedBy && c.reviewedBy !== c.submittedBy ? ` · accepted by ${c.reviewedBy}` : ''}${c.note ? ` — ${c.note}` : ''}`
        : `Edit by ${actor ?? 'someone'}`,
      by: actor,
      active,
    });
  }
  return out;
}

/** The changes that take the unit from now back to `v`: remove what's there now and not then; re-add what was. */
export function restoreChanges(assumptions: Assumption[], v: UnitVersion, current: UnitVersion): ContributionChanges {
  const byId = new Map(assumptions.map((a) => [a.id, a]));
  const remove = current.active.filter((id) => !v.active.includes(id));
  const add = v.active
    .filter((id) => !current.active.includes(id))
    .map((id) => byId.get(id))
    .filter((a): a is Assumption => !!a)
    // The unit's own node (applyContribution puts the unit prefix and a fresh "From <who>:" label back).
    .map((a) => ({ ...a, id: newId(), node: splitUnit(a.node).node, removedAt: undefined, removedBy: undefined, label: (a.label ?? '').replace(/^From [^:]+: ?/, '') }));
  return { add, remove };
}

/** Restores the unit to version `v` (as a new, recorded version) and recalculates the master. */
export async function restoreUnitVersion(
  store: PlanStore,
  user: string,
  master: PlanRecord,
  unit: string,
  assumptions: Assumption[],
  v: UnitVersion,
  current: UnitVersion,
  progress?: (msg: string) => void
) {
  const changes = restoreChanges(assumptions, v, current);
  if (!changes.add.length && !changes.remove.length) throw new Error('That version is the same as the current one.');
  const at = new Date().toISOString();
  const c: Contribution = {
    id: newId(),
    planId: master.id,
    unit,
    status: 'submitted',
    changeCount: changes.add.length + changes.remove.length,
    note: `${RESTORE_NOTE} ${v.n} (${v.label})`.slice(0, 1000),
    submittedBy: user,
    submittedAt: at,
  };
  await store.saveData(master.id, `contrib:${c.id}`, changes);
  await store.saveContribution(c);
  await store.addAudit(master.id, { action: 'version restored', detail: `${unit}: back to version ${v.n} (${v.label}) by ${user}`.slice(0, 1000), actor: user, at });
  return applyContribution(store, user, master.id, c, { progress });
}
