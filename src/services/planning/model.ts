/**
 * Plan records as the app uses them, and the bridge from a stored plan plus
 * the model's history to the engine.
 */
import type { Scope } from '@/services/analysis/dax';
import type { HierarchyScope } from '@/services/financials/dax';

import type { BaselineMethod, BaselineParams } from './baseline';
import { trailingMonths } from './baseline';
import type { HistoryView } from './distribute';
import { runPlan, statementOf, type Assumption, type EngineInput, type PlanOutput, type PlanSettings } from './engine';
import type { Pl } from '@/services/analysis/calc';
import { closedIn, emptyHistory, leafActual, nodeActual, nodeHasData, type History, type Series } from './history';
import { buildTree, type LeafDef, type PNode, type Tree } from './structure';
import { splitUnit, unitPrefix, type OrgLevel, type Unit } from './org';
import type { LeadScope } from './leadScope';

export type PlanKind = 'budget' | 'forecast' | 'scenario';
export type PlanStatus = 'draft' | 'submitted' | 'approved' | 'archived';
export type StatementChoice = 'pnl' | 'bs' | 'both';

/** The organisational scope a plan covers: the report's company / profit-center filters. */
export interface PlanScope extends Scope {
  companies: string[];
  profitCenters: string[];
  companyScope?: HierarchyScope;
  profitCenterScope?: HierarchyScope;
}

export interface PlanRecord {
  id: string;
  name: string;
  description?: string;
  kind: PlanKind;
  status: PlanStatus;
  fiscalYear: number;
  startPeriod: number;
  endPeriod: number;
  statement: StatementChoice;
  granularity: 'line' | 'account';
  scope: PlanScope;
  scopeLabel: string;
  baselineMethod: BaselineMethod;
  baselineParams: BaselineParams;
  actualsThrough: number;
  sourcePlanId?: string;
  familyId: string;
  version: number;
  settings: PlanSettings;
  netIncome?: number;
  locked: boolean;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

export interface AuditEntry {
  id: string;
  action: string;
  detail?: string;
  actor: string;
  at: string;
}

/** Everything persisted for one plan. */
export interface PlanBundle {
  plan: PlanRecord;
  leaves: LeafDef[];
  baseline: Map<string, Series>;
  /** Every assumption ever recorded, including removed ones (audit). */
  assumptions: Assumption[];
  audit: AuditEntry[];
  /** Broken-out plans: each unit's own leaves and frozen baseline (`leaves` / `baseline` above hold the total). */
  units?: PlanUnits;
}

/** The units of a broken-out plan and each one's leaves and baseline. */
export interface PlanUnits {
  level: OrgLevel;
  units: Unit[];
  leaves: Record<string, LeafDef[]>;
  baseline: Record<string, Record<string, Series>>;
}

/** A person's units (profit centers / companies of the break-out) on a master plan. */
export interface Assignment {
  id: string;
  planId: string;
  /** Lower-case email. */
  userEmail: string;
  units: string[];
  /** owner (default) and backup plan and submit the units; reviewer accepts or returns their submissions. */
  role?: AssignmentRole;
  /** ISO date the units are due (else the cycle's submission date). */
  dueDate?: string;
  assignedBy: string;
  assignedAt: string;
}

export type AssignmentRole = 'owner' | 'backup' | 'reviewer';
export const ROLE_LABEL: Record<AssignmentRole, string> = { owner: 'Owner', backup: 'Backup', reviewer: 'Reviewer' };

/**
 * A planning role (PlanRole). lead: may make masters, approve and lock, run cycles and publish drivers.
 * sales / operations / approver: the person's path through the guided workflow (one row per person).
 */
export type PlanRoleKind = 'lead' | 'sales' | 'operations' | 'approver';
export const PLAN_ROLE_LABEL: Record<PlanRoleKind, string> = { lead: 'Planning lead', sales: 'Sales', operations: 'Operations', approver: 'Approver' };
export interface PlanRoleRec {
  id: string;
  userEmail: string;
  role: PlanRoleKind;
  addedBy: string;
  addedAt: string;
  /** Leads only: what they lead. Missing = everything (cycles, Volume & Price, roles and every plan). */
  scope?: import('./leadScope').LeadScope;
}

/** A budget or plan round: its year, type and deadlines (ISO dates). Masters join it through settings.master.cycleId. */
export interface PlanCycleRec {
  id: string;
  name: string;
  kind: 'budget' | 'forecast';
  fiscalYear: number;
  status: 'open' | 'closed';
  driverDue?: string;
  submitDue?: string;
  signoffDue?: string;
  approveDue?: string;
  basisNote?: string;
  note?: string;
  /** The segment / company group / companies / profit centers the cycle covers; undefined = the whole business. */
  scope?: LeadScope;
  /**
   * What it plans: undefined = the full P&L (Volume & Price, OpEx, depreciation inputs); 'expense' = operating expenses
   * only, for corporate cost centers — the inputs are skipped and masters start from actual history.
   */
  content?: 'expense';
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

export type ContributionStatus = 'submitted' | 'applied' | 'returned' | 'withdrawn';

/** A contributor's numbers for one unit of a master plan (its changes are a separate payload). */
export interface Contribution {
  id: string;
  planId: string;
  unit: string;
  status: ContributionStatus;
  changeCount: number;
  niBefore?: number;
  niAfter?: number;
  note?: string;
  submittedBy: string;
  submittedAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
}

/** What a contribution does to its unit: assumptions added (nodes without the unit prefix) and master assumptions removed. */
export interface ContributionChanges {
  add: Assumption[];
  remove: string[];
  /** Driver volume the contributor changed (its revenue and cost-of-sales effect is in `add`). */
  volume?: VolumeEdit[];
}

/** One driver row's volume as a contributor changed it (price stays the deck's). */
export interface VolumeEdit {
  /** Married row key: company|profit center|product. */
  key: string;
  label: string;
  uom: string;
  before: Series;
  after: Series;
}

export const KIND_LABEL: Record<PlanKind, string> = { budget: 'Budget', forecast: 'Plan', scenario: 'Scenario' };
export const STATUS_LABEL: Record<PlanStatus, string> = { draft: 'Draft', submitted: 'Submitted', approved: 'Approved', archived: 'Archived' };

/** Approved and archived plans are read-only; changing one means a new version. */
export const isReadOnly = (p: PlanRecord) => p.locked || p.status === 'approved' || p.status === 'archived';

/** Seasonality / allocation history of any node, from the model's actuals. */
export function historyViews(h: History, tree: Tree, fy: number): (node: string) => HistoryView {
  const cache = new Map<string, Series | null>();
  const year = (node: string, y: number) => {
    const k = `${node}|${y}`;
    if (!cache.has(k)) cache.set(k, nodeHasData(h, tree, node, y) ? nodeActual(h, tree, node, y) : null);
    return cache.get(k)!;
  };
  return (node) => ({
    fy,
    year: (y) => year(node, y),
    trailing: (n) => trailingMonths(h, fy, n).map(([y, p]) => [p, nodeActual(h, tree, node, y)[p - 1]] as [number, number]),
  });
}

/**
 * Tree of a plan: its stored leaves, plus any account that has plan-year
 * actuals but wasn't in the baseline (so Actual + Plan periods tie to the
 * reports even when new accounts appear).
 */
export function planTree(bundle: Pick<PlanBundle, 'plan' | 'leaves'>, h: History | undefined): Tree {
  const leaves = [...bundle.leaves];
  if (h && bundle.plan.actualsThrough > 0) {
    const have = new Set(leaves.map((l) => l.node));
    const wantBs = bundle.plan.statement !== 'pnl';
    const wantPnl = bundle.plan.statement !== 'bs';
    for (const l of h.leaves.values()) {
      if (have.has(l.node)) continue;
      const bs = l.node.startsWith('bs:');
      if ((bs && !wantBs) || (!bs && !wantPnl)) continue;
      if (bundle.plan.granularity === 'line' && !bs && l.node.includes(':')) continue;
      const a = h.act.get(l.node)?.get(bundle.plan.fiscalYear);
      if (a?.some((x, i) => i < bundle.plan.actualsThrough && Math.abs(x) > 0.005)) leaves.push(l);
    }
  }
  return buildTree(leaves);
}

export function engineInput(bundle: PlanBundle, h: History, tree: Tree, assumptions: Assumption[]): EngineInput {
  const { plan } = bundle;
  return {
    tree,
    fy: plan.fiscalYear,
    baseline: bundle.baseline,
    actual: (leaf) => leafActual(h, leaf, plan.fiscalYear),
    actualsThrough: Math.min(plan.actualsThrough, closedIn(h, plan.fiscalYear)),
    start: plan.startPeriod,
    end: plan.endPeriod,
    history: historyViews(h, tree, plan.fiscalYear),
    assumptions,
    settings: plan.settings,
  };
}

/** Calculates a stored plan against the model's history. */
export function calculate(bundle: PlanBundle, h: History, assumptions = bundle.assumptions, byUnit?: Map<string, History>): { tree: Tree; out: PlanOutput } {
  if (bundle.units) return calculateGrouped(bundle, h, assumptions, byUnit ?? new Map());
  const tree = planTree(bundle, h);
  return { tree, out: runPlan(engineInput(bundle, h, tree, assumptions)) };
}

/** One unit of a broken-out plan as a plan of its own. */
export function unitBundle(bundle: PlanBundle, unit: string): PlanBundle {
  const u = bundle.units!;
  return {
    plan: { ...bundle.plan, settings: { ...bundle.plan.settings, groupBy: undefined } },
    leaves: u.leaves[unit] ?? [],
    baseline: new Map(Object.entries(u.baseline[unit] ?? {})),
    assumptions: [],
    audit: [],
  };
}

/** A unit's assumptions with the unit prefix taken off their node. */
export const unitAssumptions = (assumptions: Assumption[], unit: string) => {
  const prefix = unitPrefix(unit);
  return assumptions.filter((a) => a.node.startsWith(prefix)).map((a) => ({ ...a, node: a.node.slice(prefix.length) }));
};

/**
 * A plan broken out by unit: every unit runs through the engine as its own
 * plan (with its own history for seasonality and allocation), then the
 * results are combined for display. The combined tree has each unit as a
 * top-level group holding its whole statement (keys prefixed "unit§"); the
 * grand totals are kept under the plain keys ("rev", "cogs:…") and `pl`.
 */
export function calculateGrouped(bundle: PlanBundle, h: History, assumptions: Assumption[], byUnit: Map<string, History>): { tree: Tree; out: PlanOutput } {
  const units = bundle.units!;
  const nodes = new Map<string, PNode>();
  const values = new Map<string, Series>();
  const prov = new Map<string, PlanOutput['prov'] extends Map<string, infer V> ? V : never>();
  const src = new Map<string, (string | undefined)[]>();
  const base = new Map<string, Series>();
  const unitPl = new Map<string, Pl>();
  const issues: PlanOutput['issues'] = [];
  const total = new Map<string, Series>();
  const totalBase = new Map<string, Series>();
  const leaves: string[] = [];
  const add = (m: Map<string, Series>, k: string, s: Series) => {
    const t = m.get(k) ?? Array.from({ length: 12 }, () => 0);
    for (let i = 0; i < 12; i++) t[i] += s[i] ?? 0;
    m.set(k, t);
  };

  for (const u of units.units) {
    const prefix = unitPrefix(u.key);
    const { tree: t, out } = calculate(unitBundle(bundle, u.key), byUnit.get(u.key) ?? emptyHistory(h.lastClosed), unitAssumptions(assumptions, u.key));
    nodes.set(prefix, { key: prefix, label: u.label, statement: 'pnl', kind: 'group', parent: null, children: t.roots.pnl.map((r) => prefix + r), balance: false, depth: 0 });
    for (const n of t.nodes.values()) {
      nodes.set(prefix + n.key, { ...n, key: prefix + n.key, parent: n.parent ? prefix + n.parent : prefix, children: n.children.map((c) => prefix + c), depth: n.depth + 1 });
      values.set(prefix + n.key, out.values.get(n.key)!);
      prov.set(prefix + n.key, out.prov.get(n.key)!);
      src.set(prefix + n.key, out.src.get(n.key)!);
      base.set(prefix + n.key, out.base.get(n.key)!);
      add(total, n.key, out.values.get(n.key)!);
      add(totalBase, n.key, out.base.get(n.key)!);
    }
    leaves.push(...t.leaves.map((l) => prefix + l));
    if (out.pl) {
      unitPl.set(prefix, out.pl);
      values.set(prefix, out.pl.niat);
      prov.set(prefix, Array.from({ length: 12 }, () => 'sum' as const));
      src.set(prefix, Array.from({ length: 12 }, () => undefined));
      base.set(prefix, Array.from({ length: 12 }, () => 0));
    }
    for (const i of out.issues) issues.push({ ...i, node: i.node ? prefix + i.node : prefix, message: `${u.label}: ${i.message}` });
  }
  for (const [k, v] of total) values.set(k, v);
  for (const [k, v] of totalBase) base.set(k, v);
  const tree: Tree = { nodes, roots: { pnl: units.units.map((u) => unitPrefix(u.key)), bs: [] }, leaves, units: units.units.map((u) => ({ key: unitPrefix(u.key), label: u.label })) };
  return { tree, out: { values, prov, src, base, issues, pl: statementOf(total), unitPl } };
}

/** Totals of a broken-out plan as an ordinary tree and output (for the PlanResult rows, comparisons and lists). */
export function groupedTotal(bundle: PlanBundle, out: PlanOutput): { tree: Tree; out: PlanOutput } {
  const leaves = new Map<string, LeafDef>();
  for (const ls of Object.values(bundle.units?.leaves ?? {})) for (const l of ls) if (!leaves.has(l.node)) leaves.set(l.node, l);
  const tree = buildTree([...leaves.values()]);
  const zero = () => Array.from({ length: 12 }, () => 0);
  const values = new Map([...tree.nodes.keys()].map((k) => [k, out.values.get(k) ?? zero()] as [string, Series]));
  return { tree, out: { ...out, values, pl: out.pl } };
}

/** Lines and subtotals of each unit, for the "unitResults" payload. */
export function unitResultRows(out: PlanOutput): Record<string, Record<string, Series>> {
  const res: Record<string, Record<string, Series>> = {};
  for (const [prefix, pl] of out.unitPl ?? []) {
    const r: Record<string, Series> = {};
    for (const [k, v] of Object.entries(pl)) r[k] = v as Series;
    res[splitUnit(prefix).unit!] = r;
  }
  return res;
}

/** Result rows written to PlanResult: every node, subtotal and margin. */
export function resultRows(tree: Tree, out: PlanOutput): { node: string; label: string; values: Series }[] {
  const rows = [...tree.nodes.values()].map((n) => ({ node: n.key, label: n.label, values: out.values.get(n.key)! }));
  if (out.pl) {
    const pl = out.pl;
    const ratio = (num: Series) => num.map((v, i) => (Math.abs(pl.rev[i]) > 0.5 ? v / pl.rev[i] : 0));
    rows.push(
      { node: 'pl:gm', label: 'Gross margin', values: pl.gm },
      { node: 'pl:ebitda', label: 'EBITDA', values: pl.ebitda },
      { node: 'pl:tc', label: 'Operating income (terminal contribution)', values: pl.tc },
      { node: 'pl:nibt', label: 'Net income before taxes', values: pl.nibt },
      { node: 'pl:niat', label: 'Net income after taxes', values: pl.niat },
      { node: 'pct:gm', label: 'Gross margin %', values: ratio(pl.gm) },
      { node: 'pct:ebitda', label: 'EBITDA margin %', values: ratio(pl.ebitda) },
      { node: 'pct:tc', label: 'Operating margin %', values: ratio(pl.tc) },
      { node: 'pct:niat', label: 'Net margin %', values: ratio(pl.niat) }
    );
  }
  return rows;
}

/** Text of a scope for lists and headers. */
export function scopeText(s: PlanScope): string {
  const pick = (scope: HierarchyScope | undefined, leaves: string[]) => {
    if (scope && scope.columns.length) return scope.tuples.map((t) => t[t.length - 1]).join(', ');
    return leaves.join(', ');
  };
  const c = pick(s.companyScope, s.companies);
  const p = pick(s.profitCenterScope, s.profitCenters);
  return [c && `Company: ${c}`, p && `Profit center: ${p}`].filter(Boolean).join(' · ') || 'All companies';
}

export const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });
