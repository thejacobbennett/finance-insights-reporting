/**
 * Master plans: a broken-out budget or plan owned centrally (its owners), whose units — profit centers or
 * companies — are planned by assigned contributors. A contributor's changes to one unit are a Contribution;
 * applying one (an owner's Accept, or at once when the master auto-applies) turns its changes into master
 * assumptions on that unit and recalculates only that unit. The company totals are then rebuilt from every
 * unit's stored values ("unitValues"), so applying never needs model data for units the person can't see.
 */
import { runDax } from '@/services/financials/runDax';
import { profile } from '@/profile';

import { publishDetail, type DetailStatus } from './actions';
import { parseCsv } from './drivers';
import { lastClosedQuery, pnlHistoryQuery } from './dax';
import { statementOf, type Assumption, type PlanOutput } from './engine';
import { addPnlRows, emptyHistory, type History, type Series } from './history';
import {
  calculate,
  newId,
  resultRows,
  unitAssumptions,
  unitBundle,
  type Assignment,
  type AssignmentRole,
  type Contribution,
  type ContributionChanges,
  type VolumeEdit,
  type PlanBundle,
  type PlanCycleRec,
  type PlanRecord,
  type PlanScope,
} from './model';
import { ORG_LEVEL, UNASSIGNED, unitPrefix } from './org';
import { assertUnlocked } from './signoff';
import type { PlanStore } from './store';
import { assertCycleOpen, budgetFrozen, cycleLocked } from './workflow';
import { buildTree, type PNode, type Tree } from './structure';

export const isMaster = (p: PlanRecord) => !!p.settings.master;

/** Revision mode: a submitted or approved budget can't change while a plan (revision) cycle of its year is open. */
export async function assertNotFrozen(store: PlanStore, plan: PlanRecord): Promise<void> {
  const cycles = await store.listCycles();
  if (budgetFrozen(plan, cycles))
    throw new Error(`“${plan.name}” is the original FY${plan.fiscalYear} budget and a revision of that year is open, so it stays read-only. Work in the revision instead.`);
  if (cycleLocked(plan, cycles)) throw new Error(`“${plan.name}” belongs to a closed planning cycle, so it is locked. A planning lead can reopen the cycle on Planning Cycles.`);
}
export const ownersOf = (p: PlanRecord) => p.settings.master?.owners ?? [];
export const isOwner = (p: PlanRecord, user: string) => ownersOf(p).includes(user.trim().toLowerCase());
/** Only a broken-out plan has units to hand out. */
export const canBeMaster = (p: PlanRecord) => !!p.settings.groupBy;
/** Units an owner can assign (the "(unassigned)" bucket has no value to filter on). */
export const assignableUnits = (b: Pick<PlanBundle, 'units'>) => (b.units?.units ?? []).map((u) => u.key).filter((u) => u !== UNASSIGNED);

const roleOf = (a: Assignment): AssignmentRole => a.role ?? 'owner';
const plans = (a: Assignment) => roleOf(a) !== 'reviewer';

/** The units a person plans on a master: as owner or backup (one assignment per person and role; several are merged). */
export const unitsOf = (assignments: Assignment[], planId: string, user: string) =>
  [...new Set(assignments.filter((a) => a.planId === planId && a.userEmail === user.trim().toLowerCase() && plans(a)).flatMap((a) => a.units))].sort();

/** Whether a person may accept or return a unit's submissions: a master owner, or the unit's reviewer. */
export const canReview = (plan: PlanRecord, assignments: Assignment[], user: string, unit: string) =>
  isOwner(plan, user) || assignments.some((a) => a.planId === plan.id && roleOf(a) === 'reviewer' && a.userEmail === user.trim().toLowerCase() && a.units.includes(unit));

export type UnitState = 'unassigned' | 'not-started' | 'submitted' | 'applied' | 'returned';
export const UNIT_STATE_LABEL: Record<UnitState, string> = {
  unassigned: 'No owner',
  'not-started': 'Not submitted',
  submitted: 'Waiting for review',
  applied: 'Accepted',
  returned: 'Returned',
};

export interface UnitStatus {
  unit: string;
  owners: string[];
  backups: string[];
  reviewers: string[];
  /** ISO date: the earliest due date of its owners / backups, else the cycle's submission date. */
  due?: string;
  state: UnitState;
  /** The latest submission (withdrawn ones count as not submitted). */
  last?: Contribution;
  overdue: boolean;
}

/** Every unit of a master: who has it, when it's due, and where its submission stands. */
export function unitStatuses(units: string[], assignments: Assignment[], contributions: Contribution[], cycle?: Pick<PlanCycleRec, 'submitDue'>, today = new Date()): UnitStatus[] {
  const day = today.toISOString().slice(0, 10);
  return units.map((unit) => {
    const mine = assignments.filter((a) => a.units.includes(unit));
    const who = (r: AssignmentRole) => [...new Set(mine.filter((a) => roleOf(a) === r).map((a) => a.userEmail))].sort();
    const dues = mine
      .filter(plans)
      .map((a) => a.dueDate)
      .filter((d): d is string => !!d)
      .sort();
    const due = dues[0] ?? cycle?.submitDue;
    const last = contributions.filter((c) => c.unit === unit && c.status !== 'withdrawn').sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))[0];
    const owners = who('owner');
    const backups = who('backup');
    const state: UnitState = last ? (last.status as UnitState) : owners.length || backups.length ? 'not-started' : 'unassigned';
    const overdue = !!due && due.slice(0, 10) < day && (state === 'not-started' || state === 'returned' || state === 'unassigned');
    return { unit, owners, backups, reviewers: who('reviewer'), due, state, last, overdue };
  });
}

/** Counts by state, for status boards. */
export function statusCounts(list: UnitStatus[]) {
  const c: Record<UnitState | 'overdue' | 'total', number> = { unassigned: 0, 'not-started': 0, submitted: 0, applied: 0, returned: 0, overdue: 0, total: list.length };
  for (const s of list) {
    c[s.state]++;
    if (s.overdue) c.overdue++;
  }
  return c;
}

/**
 * Gives a person units in a role: their existing assignment in that role takes the units (and the due date, when
 * one is given); otherwise a new assignment. Returns the assignment to save.
 */
export function assignUnits(list: Assignment[], planId: string, email: string, role: AssignmentRole, units: string[], due: string | undefined, by: string): Assignment {
  const who = email.trim().toLowerCase();
  const have = list.find((a) => a.planId === planId && a.userEmail === who && roleOf(a) === role);
  return {
    id: have?.id ?? newId(),
    planId,
    userEmail: who,
    units: [...new Set([...(have?.units ?? []), ...units])].sort(),
    role,
    dueDate: due ?? have?.dueDate,
    assignedBy: by,
    assignedAt: new Date().toISOString(),
  };
}

/** A unit as written in a roster file: the unit's own text, a profit-center ID ("P06060") or a company code ("165"). */
export function matchUnit(units: string[], value: string): string | undefined {
  const v = value.trim();
  if (!v) return undefined;
  const lower = v.toLowerCase();
  return units.find((u) => u.toLowerCase() === lower) ?? units.find((u) => u.toLowerCase().startsWith(`${lower} `)) ?? units.find((u) => u.toLowerCase().endsWith(`(${lower})`));
}

export interface RosterLine {
  email: string;
  role: AssignmentRole;
  unit: string;
  due?: string;
}

/**
 * Reads a roster CSV (unit or profit_center or company_code, role, email, due_date). Rows naming a company without
 * a profit center give the person every unit of that company when the master is broken out by profit center.
 */
export function parseRoster(text: string, units: string[], companyOf?: (unit: string) => string | undefined): { lines: RosterLine[]; errors: string[] } {
  const cells = parseCsv(text);
  const errors: string[] = [];
  if (!cells.length) return { lines: [], errors: ['The file is empty.'] };
  const head = cells[0].map((h) =>
    h
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_')
  );
  const col = (n: string) => head.indexOf(n);
  if (col('email') < 0) errors.push('Missing column: email.');
  if (col('unit') < 0 && col('profit_center') < 0 && col('company_code') < 0) errors.push('Needs a unit, profit_center or company_code column.');
  if (errors.length) return { lines: [], errors };
  const get = (r: string[], n: string) => (col(n) < 0 ? '' : (r[col(n)] ?? '').trim());
  const lines: RosterLine[] = [];
  cells.slice(1).forEach((r, i) => {
    const line = i + 2;
    const email = get(r, 'email').toLowerCase();
    const role = (get(r, 'role').toLowerCase() || 'owner') as AssignmentRole;
    if (!/^\S+@\S+$/.test(email)) return errors.push(`Line ${line}: “${email}” isn’t an email.`);
    if (!['owner', 'backup', 'reviewer'].includes(role)) return errors.push(`Line ${line}: role “${role}” must be owner, backup or reviewer.`);
    const dueText = get(r, 'due_date');
    const due = dueText && !Number.isNaN(Date.parse(dueText)) ? new Date(dueText).toISOString().slice(0, 10) : undefined;
    if (dueText && !due) errors.push(`Line ${line}: due_date “${dueText}” isn’t a date (use 2026-12-05).`);
    const named = get(r, 'unit') || get(r, 'profit_center');
    let matched: string[] = [];
    if (named) {
      const u = matchUnit(units, named);
      if (u) matched = [u];
    } else {
      const co = get(r, 'company_code');
      const whole = matchUnit(units, co);
      matched = whole ? [whole] : companyOf ? units.filter((u) => companyOf(u) === co) : [];
    }
    if (!matched.length) return errors.push(`Line ${line}: “${named || get(r, 'company_code')}” matches no unit of this master.`);
    for (const unit of matched) lines.push({ email, role, unit, due });
  });
  return { lines, errors };
}

/** Assignments to save for roster lines (grouped by person and role, merged with what they already have). */
export function rosterAssignments(lines: RosterLine[], list: Assignment[], planId: string, by: string): Assignment[] {
  const groups = new Map<string, RosterLine[]>();
  for (const l of lines) groups.set(`${l.email}|${l.role}`, [...(groups.get(`${l.email}|${l.role}`) ?? []), l]);
  return [...groups.values()].map((g) =>
    assignUnits(
      list,
      planId,
      g[0].email,
      g[0].role,
      g.map((l) => l.unit),
      g.map((l) => l.due).find(Boolean),
      by
    )
  );
}

/** Another master's assignments carried to this one, for the units both have. */
export function copyRoster(from: Assignment[], units: string[], list: Assignment[], planId: string, by: string): Assignment[] {
  const have = new Set(units);
  return rosterAssignments(
    from.flatMap((a) => a.units.filter((u) => have.has(u)).map((unit) => ({ email: a.userEmail, role: roleOf(a), unit, due: a.dueDate }))),
    list,
    planId,
    by
  );
}

/** The master's scope narrowed to one unit (its break-out column = the unit's value). */
export function unitScope(plan: PlanRecord, unit: string): PlanScope {
  const column = ORG_LEVEL[plan.settings.groupBy!].column;
  const one = { columns: [column], tuples: [[unit]] };
  return column.startsWith('DIM_COMPANY') ? { ...plan.scope, companyScope: one } : { ...plan.scope, profitCenterScope: one };
}

/** One unit's income-statement history (plan year and the three before), as the Builder loads it, without React. */
export async function loadUnitHistory(scope: PlanScope, fy: number, granularity: 'line' | 'account'): Promise<History> {
  const [last, ...years] = await Promise.all([runDax(lastClosedQuery()), ...[3, 2, 1, 0].map((back) => runDax(pnlHistoryQuery(scope, fy - back, granularity)))]);
  const h = emptyHistory(Number(last[0]?.key) || 0);
  years.forEach((rows, i) => addPnlRows(h, rows, fy - 3 + i, granularity));
  return h;
}

const zeros = (): Series => Array.from({ length: 12 }, () => 0);

/** The master's totals (company level) from every unit's stored values, as the PlanResult rows and net income. */
export function totalsFrom(bundle: PlanBundle, values: Record<string, Record<string, Series>>) {
  const total = new Map<string, Series>();
  for (const unit of Object.values(values))
    for (const [k, s] of Object.entries(unit)) {
      const t = total.get(k) ?? zeros();
      for (let i = 0; i < 12; i++) t[i] += s[i] ?? 0;
      total.set(k, t);
    }
  const leaves = new Map<string, { node: string; label: string; sort: number }>();
  for (const ls of Object.values(bundle.units?.leaves ?? {})) for (const l of ls) if (!leaves.has(l.node)) leaves.set(l.node, l);
  const tree = buildTree([...leaves.values()]);
  const out = { values: new Map([...tree.nodes.keys()].map((k) => [k, total.get(k) ?? zeros()] as [string, Series])), pl: statementOf(total) } as PlanOutput;
  return { tree, out, ni: out.pl ? out.pl.niat.reduce((a, b) => a + b, 0) : undefined };
}

/** A unit's statement with the contribution's changes applied, and before them. */
export function contributionEffect(bundle: PlanBundle, unit: string, h: History, changes: ContributionChanges) {
  const active = bundle.assumptions.filter((a) => !a.removedAt);
  const removed = new Set(changes.remove);
  const before = calculate(unitBundle(bundle, unit), h, unitAssumptions(active, unit));
  const after = calculate(unitBundle(bundle, unit), h, [...unitAssumptions(active.filter((a) => !removed.has(a.id)), unit), ...changes.add]);
  const ni = (o: PlanOutput) => (o.pl ? o.pl.niat.reduce((a, b) => a + b, 0) : 0);
  return { before, after, niBefore: ni(before.out), niAfter: ni(after.out) };
}

const now = () => new Date().toISOString();
const money = (v: number) => `${v < 0 ? '−' : ''}$${Math.round(Math.abs(v)).toLocaleString('en-US')}`;

/** A contributor sends their changes to one unit. With an auto-apply master they are applied at once. */
export async function submitContribution(
  store: PlanStore,
  user: string,
  master: PlanRecord,
  unit: string,
  changes: ContributionChanges,
  effect: { niBefore: number; niAfter: number },
  note: string | undefined,
  unitHistory: History | undefined,
  progress?: (msg: string) => void
): Promise<{ contribution: Contribution; applied?: { ni?: number; detail: DetailStatus }; applyError?: string }> {
  await assertUnlocked(store, master.id, unit);
  await assertNotFrozen(store, master);
  const c: Contribution = {
    id: newId(),
    planId: master.id,
    unit,
    status: 'submitted',
    changeCount: changes.add.length + changes.remove.length,
    niBefore: Math.round(effect.niBefore * 100) / 100,
    niAfter: Math.round(effect.niAfter * 100) / 100,
    note: note?.trim() || undefined,
    submittedBy: user,
    submittedAt: now(),
  };
  progress?.('Submitting…');
  await store.saveData(master.id, `contrib:${c.id}`, changes);
  await store.saveContribution(c);
  const vol = changes.volume?.length ? `; volume changed on ${changes.volume.length} product row(s)` : '';
  await store.addAudit(master.id, {
    action: 'contribution submitted',
    detail: c.changeCount ? `${unit} by ${user}: ${c.changeCount} change(s)${vol}, net income ${money(effect.niAfter - effect.niBefore)}` : `${unit} by ${user}: confirmed as is (no changes)`,
    actor: user,
    at: now(),
  });
  if (!master.settings.master?.autoApply) return { contribution: c };
  try {
    const applied = await applyContribution(store, user, master.id, c, { unitHistory, progress, automatic: true });
    return { contribution: { ...c, status: 'applied' }, applied };
  } catch (e) {
    return { contribution: c, applyError: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Applies a submitted contribution to its master: its changes become master assumptions on the unit, the unit is
 * recalculated, the totals rebuilt from every unit's stored values, and the unit's profit center / GL detail rewritten.
 */
export async function applyContribution(
  store: PlanStore,
  user: string,
  masterId: string,
  c: Contribution,
  opts: { unitHistory?: History; progress?: (msg: string) => void; automatic?: boolean } = {}
): Promise<{ ni?: number; detail: DetailStatus }> {
  const { progress } = opts;
  progress?.('Loading the master…');
  const bundle = await store.getPlan(masterId);
  const plan = bundle.plan;
  if (!isMaster(plan) || !bundle.units) throw new Error('This plan is no longer a master plan.');
  if (plan.locked || plan.status === 'approved' || plan.status === 'archived') throw new Error('The master is approved or archived: it can’t change.');
  await assertNotFrozen(store, plan);
  if (!bundle.units.units.some((u) => u.key === c.unit)) throw new Error(`${c.unit} is not a unit of this master.`);
  await assertUnlocked(store, masterId, c.unit);
  const stored = await store.getData<Record<string, Record<string, Series>>>(masterId, 'unitValues');
  if (!stored) throw new Error('The master hasn’t been saved since master plans were introduced: an owner opens it in the Budget Builder and saves it once.');
  const changes = await store.getData<ContributionChanges>(masterId, `contrib:${c.id}`);
  if (!changes) throw new Error('This submission’s changes are missing.');

  // Confirmed as is: nothing to recalculate.
  if (!changes.add.length && !changes.remove.length) {
    const at = now();
    await store.saveContribution({ ...c, status: 'applied', niAfter: c.niBefore, reviewedBy: opts.automatic ? undefined : user, reviewedAt: at });
    await store.addAudit(masterId, { action: 'contribution applied', detail: `${c.unit} from ${c.submittedBy}: confirmed as is${opts.automatic ? '' : ` · accepted by ${user}`}`, actor: user, at });
    return { ni: plan.netIncome, detail: { rows: 0, unallocated: [] } };
  }

  progress?.(`Reading ${c.unit} from the model…`);
  const h = opts.unitHistory ?? (await loadUnitHistory(unitScope(plan, c.unit), plan.fiscalYear, plan.granularity));
  const unitBase = Object.values(bundle.units.baseline[c.unit] ?? {}).some((s) => s.some((x) => Math.abs(x) > 0.005));
  if (unitBase && h.leaves.size === 0) throw new Error(`No model data for ${c.unit} is visible to ${user}, so it can’t be recalculated here. Someone who can see it applies it.`);

  const { after, niBefore, niAfter } = contributionEffect(bundle, c.unit, h, changes);
  const at = now();
  const prefix = unitPrefix(c.unit);
  // Persist the inputs: the changes as master assumptions on the unit, after everything already there.
  const seq = Math.max(0, ...bundle.assumptions.map((a) => a.seq)) + 1;
  const adds: Assumption[] = changes.add.map((a, i) => ({
    ...a,
    id: newId(),
    seq: seq + i,
    node: prefix + a.node,
    createdBy: c.submittedBy,
    createdAt: at,
    label: `From ${c.submittedBy}${a.label ? `: ${a.label}` : ''}`.slice(0, 300),
  }));
  const removals = changes.remove.filter((id) => bundle.assumptions.some((a) => a.id === id && !a.removedAt && a.node.startsWith(prefix)));
  progress?.('Updating the master…');
  if (removals.length) await store.removeAssumptions(removals, c.submittedBy, at);
  if (adds.length) await store.addAssumptions(masterId, adds);

  // The unit's new values, then the master's totals from every unit.
  stored[c.unit] = Object.fromEntries([...after.tree.nodes.keys()].map((k) => [k, after.out.values.get(k) ?? zeros()]));
  await store.saveData(masterId, 'unitValues', stored);
  const unitPl = (await store.getData<Record<string, Record<string, Series>>>(masterId, 'unitResults')) ?? {};
  if (after.out.pl) unitPl[c.unit] = Object.fromEntries(Object.entries(after.out.pl)) as Record<string, Series>;
  await store.saveData(masterId, 'unitResults', unitPl);
  const totals = totalsFrom(bundle, stored);
  await store.saveResults(masterId, resultRows(totals.tree, totals.out));
  await store.updatePlan(masterId, { netIncome: totals.ni, updatedAt: at, updatedBy: user });

  // The unit's company × profit center × GL rows (only that unit's are replaced).
  const nodes = new Map<string, PNode>([...after.tree.nodes].map(([k, n]) => [prefix + k, { ...n, key: prefix + k }]));
  const unitTree = { nodes, roots: { pnl: [], bs: [] }, leaves: after.tree.leaves.map((l) => prefix + l) } as Tree;
  const unitOut = { values: new Map([...after.out.values].map(([k, v]) => [prefix + k, v])) } as PlanOutput;
  const detail = await publishDetail(store, { plan: { ...plan, scope: unitScope(plan, c.unit) } }, h.lastClosed, unitTree, unitOut, user, progress, prefix);

  if (changes.volume?.length) await saveVolumes(store, masterId, c.unit, changes.volume);
  await store.saveContribution({ ...c, status: 'applied', niBefore, niAfter, reviewedBy: opts.automatic ? undefined : user, reviewedAt: at });
  await store.addAudit(masterId, {
    action: 'contribution applied',
    detail: `${c.unit} from ${c.submittedBy}${opts.automatic ? ' (auto-applied)' : ` · accepted by ${user}`}: net income ${money(niAfter - niBefore)}; master net income now ${money(totals.ni ?? 0)}`,
    actor: user,
    at,
  });
  return { ni: totals.ni, detail };
}

/** An owner sends a submission back (nothing changes in the master). */
export async function returnContribution(store: PlanStore, user: string, c: Contribution, note: string): Promise<void> {
  await store.saveContribution({ ...c, status: 'returned', reviewedBy: user, reviewedAt: now(), reviewNote: note.trim() || undefined });
  await store.addAudit(c.planId, { action: 'contribution returned', detail: `${c.unit} from ${c.submittedBy}${note.trim() ? `: ${note.trim()}` : ''}`, actor: user, at: now() });
}

/** The contributor takes back a submission not yet applied. */
export async function withdrawContribution(store: PlanStore, user: string, c: Contribution): Promise<void> {
  await store.saveContribution({ ...c, status: 'withdrawn', reviewedAt: now() });
  await store.addAudit(c.planId, { action: 'contribution withdrawn', detail: `${c.unit} by ${user}`, actor: user, at: now() });
}

/** Makes a broken-out plan a master, with the person doing it as its first owner (a planning lead's call), optionally in a cycle. */
export async function makeMaster(store: PlanStore, user: string, plan: PlanRecord, cycleId?: string): Promise<void> {
  if (!canBeMaster(plan)) throw new Error('Only a plan broken out by profit center or company can be a master.');
  const settings = { ...plan.settings, master: { owners: [user.trim().toLowerCase()], autoApply: false, ...(cycleId ? { cycleId } : {}) } };
  await store.updatePlan(plan.id, { settings, updatedAt: now(), updatedBy: user });
  await store.addAudit(plan.id, { action: 'master', detail: `Made a master plan; owner ${user}${cycleId ? '; joined a planning cycle' : ''}`, actor: user, at: now() });
}

export async function setMasterSettings(
  store: PlanStore,
  user: string,
  plan: PlanRecord,
  master: { owners: string[]; autoApply: boolean; cycleId?: string; volumeEdits?: boolean },
  what: string
): Promise<void> {
  // A closed cycle's master can't be moved out of it (that would unlock it) or changed.
  await assertCycleOpen(store, plan);
  const owners = [...new Set(master.owners.map((o) => o.trim().toLowerCase()).filter(Boolean))];
  if (!owners.length) throw new Error('A master needs at least one owner.');
  const next = { owners, autoApply: master.autoApply, ...(master.cycleId ? { cycleId: master.cycleId } : {}), ...(master.volumeEdits ? { volumeEdits: true } : {}) };
  await store.updatePlan(plan.id, { settings: { ...plan.settings, master: next }, updatedAt: now(), updatedBy: user });
  await store.addAudit(plan.id, { action: 'master', detail: what, actor: user, at: now() });
}

/** Driver volume as accepted on a master, by unit and married row (PlanData "volumes"); the driver set's own volume elsewhere. */
export type AcceptedVolumes = Record<string, Record<string, Series>>;
export const VOLUME_DATA = 'volumes';

async function saveVolumes(store: PlanStore, masterId: string, unit: string, edits: VolumeEdit[]) {
  const all = (await store.getData<AcceptedVolumes>(masterId, VOLUME_DATA)) ?? {};
  all[unit] = { ...all[unit], ...Object.fromEntries(edits.map((e) => [e.key, e.after])) };
  await store.saveData(masterId, VOLUME_DATA, all);
}

export interface Reminder {
  email: string;
  units: string[];
  /** The earliest due date among them (ISO). */
  due?: string;
  overdue: boolean;
  subject: string;
  body: string;
}

/**
 * Reminder messages for people with units still to do (not submitted or returned): one per owner or backup, listing
 * their units and due date. The app drafts them; people send them from Outlook or Teams.
 */
export function reminders(list: UnitStatus[], plan: Pick<PlanRecord, 'name'>, link: string, onlyOverdue = false): Reminder[] {
  const todo = list.filter((s) => (s.state === 'not-started' || s.state === 'returned') && (!onlyOverdue || s.overdue));
  const byPerson = new Map<string, UnitStatus[]>();
  for (const s of todo) for (const e of [...s.owners, ...s.backups]) byPerson.set(e, [...(byPerson.get(e) ?? []), s]);
  const day = (iso?: string) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '');
  return [...byPerson.entries()]
    .map(([email, ss]) => {
      const due = ss
        .map((s) => s.due)
        .filter((d): d is string => !!d)
        .sort()[0];
      const overdue = ss.some((s) => s.overdue);
      const lines = ss.map((s) => `- ${s.unit}${s.state === 'returned' ? ' (returned to you for changes)' : ''}${s.due ? ` — due ${day(s.due)}` : ''}`);
      return {
        email,
        units: ss.map((s) => s.unit),
        due,
        overdue,
        subject: `${overdue ? 'Overdue: ' : 'Reminder: '}${plan.name} — ${ss.length} profit center${ss.length === 1 ? '' : 's'} to submit`,
        body: [
          `Hi,`,
          ``,
          `${overdue ? 'These are past due' : 'A reminder'} for ${plan.name}:`,
          ...lines,
          ``,
          `Open them in ${profile.appName} › Planning › My Profit Centers: ${link}`,
          `If nothing needs to change, use "Submit as is".`,
          ``,
          `Thanks`,
        ].join('\n'),
      };
    })
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.email.localeCompare(b.email));
}

/** Outlook (mailto) and Teams chat links for a reminder. */
export const mailtoOf = (r: Reminder) => `mailto:${encodeURIComponent(r.email)}?subject=${encodeURIComponent(r.subject)}&body=${encodeURIComponent(r.body)}`;
export const teamsOf = (r: Reminder) => `https://teams.microsoft.com/l/chat/0/0?users=${encodeURIComponent(r.email)}&message=${encodeURIComponent(`${r.subject}\n\n${r.body}`)}`;
