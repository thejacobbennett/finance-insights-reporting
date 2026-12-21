/**
 * Roll-up sign-off of a master plan: its units (profit centers or companies) roll up to companies, company groups and
 * the business segment, and each level is signed off in turn. A company can be signed off once every unit under it is
 * accepted (or has no owner), a group once all its companies are, the segment once all its groups are. Signing a node
 * locks every unit beneath it: no submissions are taken or applied there, and the owners can't change it in the
 * Budget Builder, until someone returns the sign-off with a reason (which also reopens the signed nodes above it).
 *
 * History is the PlanSignOff table (append-only); the current signers and locked units are kept with the plan
 * (PlanData "signoff") so the contributor pages and the services check locks without the model.
 */
import { scopeArgs } from '@/services/financials/dax';
import type { DaxRow } from '@/services/financials/runDax';

import { isOwner, UNIT_STATE_LABEL, type UnitState, type UnitStatus } from './master';
import { newId, type PlanRecord } from './model';
import { ORG_LEVEL, UNASSIGNED, UNIT_SEP, splitUnit } from './org';
import type { PlanStore } from './store';
import { assertCycleOpen } from './workflow';

export type SignLevel = 'company' | 'group' | 'segment';
export const SIGN_LEVEL_LABEL: Record<SignLevel, string> = { company: 'Company', group: 'Company group', segment: 'Business segment' };

export interface SignOffRec {
  id: string;
  planId: string;
  node: string;
  level: SignLevel;
  action: 'signed' | 'returned';
  note?: string;
  actor: string;
  at: string;
}

/** Kept with the plan (PlanData "signoff"): who may sign each node, and the units each signed node locks. */
export interface SignState {
  signers: Record<string, string[]>;
  locked: Record<string, string[]>;
  /** The top nodes when last saved (for "fully signed off"). */
  roots: string[];
}
export const emptySignState = (): SignState => ({ signers: {}, locked: {}, roots: [] });
export const SIGN_DATA = 'signoff';

export interface SignNode {
  key: string;
  level: SignLevel;
  label: string;
  parent?: string;
  children: string[];
  /** Units held directly (a company's profit centers; a segment's units the model couldn't place). */
  direct: string[];
  /** Every unit beneath it. */
  units: string[];
}

export interface SignTree {
  nodes: Map<string, SignNode>;
  roots: string[];
  /** Units the model has no company for (new profit centers, the "(unassigned)" bucket). */
  orphans: string[];
}

export const nodeKey = (level: SignLevel, name: string) => `${level}:${name}`;

const C = 'DIM_COMPANY';
const F = 'FACT_SAP_PCA01';
const D = 'DATE_FISCALPERIOD';

/** The master's units with their company, group and segment: every pairing with postings in its scope over the plan year and the two before. */
export function signTreeQuery(plan: Pick<PlanRecord, 'scope' | 'fiscalYear' | 'settings'>): string | null {
  const level = plan.settings.groupBy;
  if (!level) return null;
  const unitCol = ORG_LEVEL[level].column;
  const cols = [`${C}[Business Segment]`, `${C}[CompanyGroup]`, `${C}[CompanyNameWithCode]`];
  if (!cols.includes(unitCol)) cols.push(unitCol);
  const y = plan.fiscalYear;
  return [
    'EVALUATE',
    'FILTER(SUMMARIZECOLUMNS(',
    '  ' + [...cols, `TREATAS({${y - 2}, ${y - 1}, ${y}}, ${D}[FiscalYear])`, ...scopeArgs(plan.scope), `"n", COUNTROWS(${F})`].join(',\n  '),
    '), [n] > 0)',
  ].join('\n');
}

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const unitText = (v: unknown) => (text(v) === '' ? UNASSIGNED : text(v).replaceAll(UNIT_SEP, ' '));
const bareCol = (col: string) => col.replace(/^.*\[|\]$/g, '');

/**
 * Builds the sign-off tree from the query's rows. A unit that posts under several companies belongs to each.
 * Broken out by company group, groups hold the units and there is no company level.
 */
export function buildSignTree(rows: DaxRow[], units: string[], groupBy: NonNullable<PlanRecord['settings']['groupBy']>): SignTree {
  const have = new Set(units);
  const nodes = new Map<string, SignNode>();
  const unitCol = bareCol(ORG_LEVEL[groupBy].column);
  const ensure = (level: SignLevel, name: string, parent?: string) => {
    const key = nodeKey(level, name);
    let n = nodes.get(key);
    if (!n) {
      nodes.set(key, (n = { key, level, label: name, parent, children: [], direct: [], units: [] }));
      if (parent) nodes.get(parent)!.children.push(key);
    }
    return n;
  };
  const placed = new Set<string>();
  for (const r of rows) {
    const seg = text(r['Business Segment']);
    const grp = text(r.CompanyGroup);
    const co = text(r.CompanyNameWithCode);
    if (!seg || !grp) continue;
    const unit = unitText(r[unitCol]);
    if (!have.has(unit)) continue;
    const s = ensure('segment', seg);
    const g = ensure('group', grp, s.key);
    const holder = groupBy === 'group' ? g : co ? ensure('company', co, g.key) : null;
    if (!holder) continue;
    if (!holder.direct.includes(unit)) holder.direct.push(unit);
    placed.add(unit);
  }
  const roots = [...nodes.values()].filter((n) => !n.parent).map((n) => n.key);
  const orphans = units.filter((u) => !placed.has(u));
  // Orphans are checked at the top: each segment holds them directly.
  for (const r of roots) nodes.get(r)!.direct.push(...orphans);
  const collect = (key: string): string[] => {
    const n = nodes.get(key)!;
    n.units = [...new Set([...n.direct, ...n.children.flatMap(collect)])].sort();
    n.children.sort((a, b) => nodes.get(a)!.label.localeCompare(nodes.get(b)!.label));
    n.direct.sort();
    return n.units;
  };
  roots.forEach(collect);
  roots.sort();
  return { nodes, roots, orphans };
}

/** Units in these states hold up a sign-off: someone still has to submit, or a submission waits or was sent back. */
export const BLOCKING: UnitState[] = ['not-started', 'submitted', 'returned'];

export interface NodeStatus {
  node: SignNode;
  signed: boolean;
  /** Everything beneath is done: units accepted (or ownerless) and child nodes signed. */
  ready: boolean;
  last?: SignOffRec;
  /** What holds it up, in words. */
  waiting: string[];
  /** Units beneath it by state. */
  accepted: number;
  open: number;
}

/** The latest action per node. */
export function latestByNode(recs: SignOffRec[]): Map<string, SignOffRec> {
  const out = new Map<string, SignOffRec>();
  for (const r of [...recs].sort((a, b) => a.at.localeCompare(b.at))) out.set(r.node, r);
  return out;
}

export function signStatuses(tree: SignTree, recs: SignOffRec[], units: UnitStatus[]): Map<string, NodeStatus> {
  const last = latestByNode(recs);
  const state = new Map(units.map((u) => [u.unit, u.state]));
  const out = new Map<string, NodeStatus>();
  const visit = (key: string): NodeStatus => {
    const node = tree.nodes.get(key)!;
    const kids = node.children.map(visit);
    const blocked = node.direct.filter((u) => BLOCKING.includes(state.get(u) ?? 'unassigned'));
    const waiting = [
      ...blocked.map((u) => `${u}: ${UNIT_STATE_LABEL[state.get(u)!].toLowerCase()}`),
      ...kids.filter((k) => !k.signed).map((k) => `${k.node.label}: not signed off`),
    ];
    const l = last.get(key);
    const s: NodeStatus = {
      node,
      signed: l?.action === 'signed',
      ready: waiting.length === 0,
      last: l,
      waiting,
      accepted: node.units.filter((u) => state.get(u) === 'applied').length,
      open: node.units.filter((u) => BLOCKING.includes(state.get(u) ?? 'unassigned')).length,
    };
    out.set(key, s);
    return s;
  };
  tree.roots.forEach(visit);
  return out;
}

/** Units locked by signed nodes (from the stored state). */
export const lockedUnits = (s: SignState | undefined) => new Set(Object.values(s?.locked ?? {}).flat());

/** Whether every top node is signed off. */
export const fullySigned = (s: SignState | undefined) => !!s && s.roots.length > 0 && s.roots.every((r) => !!s.locked[r]);

/** Who may sign a node off (or return it): planning leads, the master's owners, and the node's or any node above it's signers. */
export function canSign(plan: PlanRecord, user: string, isLead: boolean, state: SignState, tree: SignTree, key: string): boolean {
  if (isLead || isOwner(plan, user)) return true;
  const me = user.trim().toLowerCase();
  for (let k: string | undefined = key; k; k = tree.nodes.get(k)?.parent) if ((state.signers[k] ?? []).includes(me)) return true;
  return false;
}

/** The units an assumption node touches on a master: its unit, or every unit for a total-level node. */
export function touchesLocked(nodes: string[], locked: Set<string>): string[] {
  if (!locked.size) return [];
  const hit = new Set<string>();
  for (const n of nodes) {
    const { unit } = splitUnit(n);
    if (unit === null) return [...locked].sort();
    if (locked.has(unit)) hit.add(unit);
  }
  return [...hit].sort();
}

const now = () => new Date().toISOString();

async function saveState(store: PlanStore, planId: string, state: SignState) {
  await store.saveData(planId, SIGN_DATA, state);
}

export async function loadSignState(store: PlanStore, planId: string): Promise<SignState> {
  return (await store.getData<SignState>(planId, SIGN_DATA)) ?? emptySignState();
}

/** Signs a node off: records it, locks its units. With units still open, a note is required. */
export async function signOff(store: PlanStore, user: string, plan: PlanRecord, tree: SignTree, status: NodeStatus, note?: string): Promise<void> {
  await assertCycleOpen(store, plan);
  const n = status.node;
  if (!status.ready && !note?.trim()) throw new Error(`${n.label} isn’t ready (${status.waiting.length} open): signing it anyway needs a note.`);
  const state = await loadSignState(store, plan.id);
  const at = now();
  await store.addSignOff({ id: newId(), planId: plan.id, node: n.key, level: n.level, action: 'signed', note: note?.trim() || undefined, actor: user, at });
  state.locked[n.key] = n.units;
  state.roots = tree.roots;
  await saveState(store, plan.id, state);
  await store.addAudit(plan.id, {
    action: 'signed off',
    detail: `${SIGN_LEVEL_LABEL[n.level]} ${n.label} (${n.units.length} unit${n.units.length === 1 ? '' : 's'} locked)${status.ready ? '' : ` with ${status.waiting.length} open`}${note?.trim() ? `: ${note.trim()}` : ''}`.slice(0, 1000),
    actor: user,
    at,
  });
}

/** Returns a signed node with a reason: unlocks it, and returns the signed nodes above it too. */
export async function returnSignOff(store: PlanStore, user: string, plan: PlanRecord, tree: SignTree, key: string, reason: string, signed: Set<string>): Promise<void> {
  await assertCycleOpen(store, plan);
  if (!reason.trim()) throw new Error('Returning a sign-off needs a reason.');
  const state = await loadSignState(store, plan.id);
  const at = now();
  const node = tree.nodes.get(key)!;
  const chain: SignNode[] = [node];
  for (let p = node.parent; p; p = tree.nodes.get(p)?.parent) if (signed.has(p) || state.locked[p]) chain.push(tree.nodes.get(p)!);
  for (const n of chain) {
    const note = n === node ? reason.trim() : `Reopened: ${node.label} was returned (${reason.trim()})`;
    await store.addSignOff({ id: newId(), planId: plan.id, node: n.key, level: n.level, action: 'returned', note: note.slice(0, 1000), actor: user, at });
    delete state.locked[n.key];
  }
  state.roots = tree.roots;
  await saveState(store, plan.id, state);
  await store.addAudit(plan.id, {
    action: 'sign-off returned',
    detail: `${chain.map((n) => `${SIGN_LEVEL_LABEL[n.level]} ${n.label}`).join(', ')}: ${reason.trim()}`.slice(0, 1000),
    actor: user,
    at,
  });
}

export async function setSigners(store: PlanStore, user: string, plan: PlanRecord, node: SignNode, emails: string[]): Promise<void> {
  const state = await loadSignState(store, plan.id);
  const list = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))].sort();
  if (list.length) state.signers[node.key] = list;
  else delete state.signers[node.key];
  await saveState(store, plan.id, state);
  await store.addAudit(plan.id, { action: 'signers', detail: `${SIGN_LEVEL_LABEL[node.level]} ${node.label}: ${list.join(', ') || 'none'}`.slice(0, 1000), actor: user, at: now() });
}

/** Throws when a unit of a master is locked by a sign-off (checked before taking or applying a submission). */
export async function assertUnlocked(store: PlanStore, planId: string, unit: string): Promise<void> {
  const state = await store.getData<SignState>(planId, SIGN_DATA);
  const by = Object.entries(state?.locked ?? {}).find(([, units]) => units.includes(unit));
  if (by) throw new Error(`${unit} is signed off (${by[0].replace(/^\w+:/, '')}): it takes no changes until the sign-off is returned.`);
}
