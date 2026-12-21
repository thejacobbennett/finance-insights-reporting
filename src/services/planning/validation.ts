/**
 * Validation summary for Review & Approve: profit centers with no submission, and plan revenue that is far from
 * the trailing 12 months' actuals (thresholds in workflow.ts OUTLIER). Also the role source (stubbed).
 */
import { scopeArgs, treatas } from '@/services/financials/dax';
import type { DaxRow } from '@/services/financials/runDax';
import { keyOf, monthOf } from '@/services/close/status';

import type { Assignment, Contribution, PlanScope } from './model';
import { UNASSIGNED, UNIT_SEP } from './org';
import { BUILDER_NAME, OUTLIER, type WorkflowRole } from './workflow';

/** Each master|unit's latest submission. */
export function latestByUnit(list: Contribution[]): Map<string, Contribution> {
  const m = new Map<string, Contribution>();
  for (const c of list) {
    const k = `${c.planId}|${c.unit}`;
    const have = m.get(k);
    if (!have || c.submittedAt > have.submittedAt) m.set(k, c);
  }
  return m;
}

/** Assigned units whose latest submission isn't waiting or applied (none, returned or withdrawn: still owed). */
export function missingSubmissions(assignments: Assignment[], contributions: Contribution[]): { planId: string; unit: string; people: string[] }[] {
  const latest = latestByUnit(contributions);
  const done = new Set([...latest].filter(([, c]) => c.status === 'submitted' || c.status === 'applied').map(([k]) => k));
  const by = new Map<string, { planId: string; unit: string; people: string[] }>();
  for (const a of assignments) {
    if (a.role === 'reviewer') continue;
    for (const unit of a.units) {
      const k = `${a.planId}|${unit}`;
      if (done.has(k)) continue;
      const row = by.get(k) ?? { planId: a.planId, unit, people: [] };
      if (!row.people.includes(a.userEmail)) row.people.push(a.userEmail);
      by.set(k, row);
    }
  }
  return [...by.values()].sort((a, b) => a.unit.localeCompare(b.unit));
}

export interface PersonProgress {
  person: string;
  assigned: number;
  /** Latest submission waiting for review / applied / returned; the rest have none (or were withdrawn). */
  waiting: number;
  applied: number;
  returned: number;
  owed: number;
  /** Earliest due date of their units that are still owed (their own, else the cycle's), and whether it has passed. */
  due?: string;
  overdue: boolean;
  lastSubmittedAt?: string;
}

/** Who is planning what in the cycle, and how far each person has got (reviewers excluded). */
export function teamProgress(assignments: Assignment[], contributions: Contribution[], cycleDue?: string, today = new Date().toISOString().slice(0, 10)): PersonProgress[] {
  const latest = latestByUnit(contributions);
  const by = new Map<string, PersonProgress & { keys: Set<string> }>();
  for (const a of assignments) {
    if (a.role === 'reviewer') continue;
    const p = by.get(a.userEmail) ?? { person: a.userEmail, assigned: 0, waiting: 0, applied: 0, returned: 0, owed: 0, overdue: false, keys: new Set<string>() };
    for (const unit of a.units) {
      const k = `${a.planId}|${unit}`;
      if (p.keys.has(k)) continue;
      p.keys.add(k);
      p.assigned++;
      const c = latest.get(k);
      if (c && (!p.lastSubmittedAt || c.submittedAt > p.lastSubmittedAt)) p.lastSubmittedAt = c.submittedAt;
      if (c?.status === 'submitted') p.waiting++;
      else if (c?.status === 'applied') p.applied++;
      else {
        if (c?.status === 'returned') p.returned++;
        p.owed++;
        const due = a.dueDate ?? cycleDue;
        if (due && (!p.due || due < p.due)) p.due = due;
      }
    }
    by.set(a.userEmail, p);
  }
  return [...by.values()]
    .map(({ keys: _keys, ...p }) => ({ ...p, overdue: !!p.due && p.owed > 0 && p.due < today }))
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || b.owed - a.owed || a.person.localeCompare(b.person));
}

/** A mailto: link reminding people who still owe submissions (opens the user's own mail app; nothing is sent from here). */
export function reminderMailto(people: PersonProgress[], cycleName: string, appUrl: string): string | undefined {
  const owe = people.filter((p) => p.owed > 0);
  if (!owe.length) return undefined;
  const subject = `Reminder: ${cycleName} — profit centers to submit`;
  const due = owe.map((p) => p.due).filter(Boolean).sort()[0];
  const body = [
    'Hi,',
    '',
    `You still have profit centers to plan and submit in the ${BUILDER_NAME} for ${cycleName}${due ? ` (due ${due})` : ''}.`,
    `Open My Profit Centers: ${appUrl}`,
    '',
    'Thank you.',
  ].join('\n');
  return `mailto:${owe.map((p) => p.person).join(';')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export interface ActivityEvent {
  at: string;
  who: string;
  what: 'submitted' | 'applied' | 'returned' | 'withdrawn';
  unit: string;
  planId: string;
  note?: string;
}

/** What happened in the cycle, newest first: each submission, and each review (applied or returned) of one. */
export function recentActivity(contributions: Contribution[], limit = 12): ActivityEvent[] {
  const out: ActivityEvent[] = [];
  for (const c of contributions) {
    out.push({ at: c.submittedAt, who: c.submittedBy, what: 'submitted', unit: c.unit, planId: c.planId, note: c.note });
    if (c.reviewedAt && (c.status === 'applied' || c.status === 'returned' || c.status === 'withdrawn'))
      // A withdrawal is the submitter's own; an apply with no reviewer was automatic (the master applies on submit).
      out.push({ at: c.reviewedAt, who: c.reviewedBy ?? (c.status === 'withdrawn' ? c.submittedBy : ''), what: c.status, unit: c.unit, planId: c.planId, note: c.reviewNote });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

/** An approver's "reviewed" mark on a master's validation summary (PlanData "validationAck"). */
export const VALIDATION_ACK = 'validationAck';
export interface ValidationAck {
  by: string;
  at: string;
  /** What the summary showed when it was marked (kept for the record). */
  missing: number;
  outliers: number;
  note?: string;
}

/** A mark counts only if nothing changed on the master since (an applied submission or a save moves its updatedAt). */
export const ackCurrent = (ack: ValidationAck | undefined, masterUpdatedAt: string) => !!ack && ack.at >= masterUpdatedAt;

export type OutlierKind = 'high' | 'low' | 'order-of-magnitude';
export interface Outlier {
  unit: string;
  plan: number;
  t12m: number;
  ratio: number;
  kind: OutlierKind;
}

/** Units whose full-year plan revenue is more than OUTLIER.high × or less than OUTLIER.low × their trailing 12 months. */
export function outliers(plan: Map<string, number>, t12m: Map<string, number>, t = OUTLIER): Outlier[] {
  const out: Outlier[] = [];
  for (const [unit, p] of plan) {
    const a = t12m.get(unit) ?? 0;
    if (Math.abs(a) < t.minT12m && Math.abs(p) < t.minT12m) continue;
    if (Math.abs(a) < t.minT12m) {
      out.push({ unit, plan: p, t12m: a, ratio: Infinity, kind: 'order-of-magnitude' });
      continue;
    }
    const ratio = p / a;
    const big = ratio >= t.orderOfMagnitude || (ratio <= 1 / t.orderOfMagnitude);
    if (big) out.push({ unit, plan: p, t12m: a, ratio, kind: 'order-of-magnitude' });
    else if (ratio > t.high) out.push({ unit, plan: p, t12m: a, ratio, kind: 'high' });
    else if (ratio < t.low) out.push({ unit, plan: p, t12m: a, ratio, kind: 'low' });
  }
  return out.sort((x, y) => Math.abs(Math.log(Math.abs(y.ratio) || 1e-9)) - Math.abs(Math.log(Math.abs(x.ratio) || 1e-9)));
}

/** The 12 FiscalYearPeriod keys ending at `lastClosed` (P013 counts as P12). */
export function trailingKeys(lastClosed: number): string[] {
  const end = monthOf(lastClosed);
  return Array.from({ length: 12 }, (_, i) => String(keyOf(end - 11 + i)));
}

/** Trailing 12 months' closed actual revenue by unit (the master's break-out column). */
export function t12mRevenueQuery(scope: PlanScope, unitColumn: string, lastClosed: number): string {
  const F = 'FACT_SAP_PCA01';
  return [
    'DEFINE',
    `  MEASURE ${F}[_a] = -CALCULATE(SUM(${F}[ACTUAL]), KEEPFILTERS(${F}[Closed Flag] = "1"))`,
    'EVALUATE',
    'SUMMARIZECOLUMNS(',
    '  ' +
      [
        unitColumn,
        treatas(trailingKeys(lastClosed), 'DATE_FISCALPERIOD[FiscalYearPeriod]'),
        treatas(['1REVENUES'], 'DIM_SAP_HIERARCHY_1INCSTMT[AccountL2Key]'),
        ...scopeArgs(scope),
        '"a", [_a]',
      ].join(',\n  '),
    ')',
  ].join('\n');
}

/** Rows of {@link t12mRevenueQuery} by unit key (as the break-out names units). */
export function t12mByUnit(rows: DaxRow[], bareColumn: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) {
    const v = r[bareColumn];
    const unit = v === null || v === undefined || v === '' ? UNASSIGNED : String(v).replaceAll(UNIT_SEP, ' ');
    m.set(unit, (m.get(unit) ?? 0) + (typeof r.a === 'number' ? r.a : 0));
  }
  return m;
}

// ---------------------------------------------------------------------------
// Active profit centers missing from every master (the "Dallas warehouse" check)
// ---------------------------------------------------------------------------

/**
 * Profit centers with closed actual postings in the trailing 12 months, with their revenue. `scope` is a master's
 * scope (what it covers); with `companiesOnly`, just its company filter (what it should cover).
 */
export function activePcQuery(lastClosed: number, scope: PlanScope, companiesOnly = false): string {
  const F = 'FACT_SAP_PCA01';
  const C = 'DIM_COMPANY';
  const PC = 'DIM_SAP_HIERARCHY_PCDEMO';
  const filters = scopeArgs(companiesOnly ? { companies: scope.companies, companyScope: scope.companyScope, profitCenters: [] } : scope);
  return [
    'DEFINE',
    `  MEASURE ${F}[_n] = CALCULATE(COUNTROWS(${F}), KEEPFILTERS(${F}[Closed Flag] = "1"), KEEPFILTERS(${F}[ACTUAL] <> 0))`,
    `  MEASURE ${F}[_a] = -CALCULATE(SUM(${F}[ACTUAL]), KEEPFILTERS(${F}[Closed Flag] = "1"), KEEPFILTERS(DIM_SAP_HIERARCHY_1INCSTMT[AccountL2Key] = "1REVENUES"))`,
    'EVALUATE',
    'FILTER(SUMMARIZECOLUMNS(',
    '  ' +
      [`${C}[COMPANY_CODE]`, `${PC}[RPRCTR]`, `${PC}[ProfitCenter]`, treatas(trailingKeys(lastClosed), 'DATE_FISCALPERIOD[FiscalYearPeriod]'), ...filters, '"n", [_n]', '"rev", [_a]'].join(
        ',\n  '
      ),
    '), [n] > 0)',
  ].join('\n');
}

export interface MissingPc {
  companyCode: string;
  profitCenter: string;
  name: string;
  /** Postings in the trailing 12 months, and revenue over them. */
  postings: number;
  t12mRevenue: number;
}

/** Active profit centers (company × profit center) of the masters' companies that no master covers, by revenue. */
export function missingProfitCenters(active: DaxRow[][], covered: DaxRow[][]): MissingPc[] {
  const k = (r: DaxRow) => `${String(r.COMPANY_CODE ?? '')}|${String(r.RPRCTR ?? '')}`;
  const have = new Set(covered.flat().map(k));
  const seen = new Set<string>();
  return active
    .flat()
    .filter((r) => String(r.RPRCTR ?? '') !== '' && !have.has(k(r)) && !seen.has(k(r)) && !!seen.add(k(r)))
    .map((r) => ({
      companyCode: String(r.COMPANY_CODE ?? ''),
      profitCenter: String(r.RPRCTR ?? ''),
      name: String(r.ProfitCenter ?? ''),
      postings: typeof r.n === 'number' ? r.n : 0,
      t12mRevenue: typeof r.rev === 'number' ? r.rev : 0,
    }))
    .sort((a, b) => Math.abs(b.t12mRevenue) - Math.abs(a.t12mRevenue) || b.postings - a.postings);
}

// ---------------------------------------------------------------------------
// Role source
// ---------------------------------------------------------------------------

/**
 * The signed-in person's workflow role, from Planning Cycles › Workflow roles (PlanRole): a "View as" choice on Home
 * (kept in this browser, for previews) wins; then a planning lead (or anyone, while there are no leads), an approver, a
 * master owner or a reviewer → admin (the planning lead's view); someone with profit centers assigned → contributor
 * (a profit center owner); a member of the Viewers group with none → viewer (roll-ups, read-only); else contributor.
 */
export function resolveRole(p: {
  isLead: boolean;
  noLeads: boolean;
  ownsMaster: boolean;
  assignments: Assignment[];
  override?: WorkflowRole;
  stored?: 'lead' | 'sales' | 'operations' | 'approver';
  /** A member of the Viewers Entra group. */
  viewer?: boolean;
}): WorkflowRole {
  // Only today's roles count (an older browser may still hold "sales" etc. from before).
  if (p.override === 'admin' || p.override === 'contributor' || p.override === 'viewer') return p.override;
  // A lead (the app's owners always are). With no leads at all, nobody else gets the lead view: only an app owner can
  // name the first lead.
  if (p.isLead) return 'admin';
  // Approvers run the budget like a planning lead (they also collect and load the sales and OpEx files themselves).
  if (p.stored === 'approver' || p.ownsMaster || p.assignments.some((a) => a.role === 'reviewer')) return 'admin';
  // Assigned profit centers make someone an owner; otherwise a member of the Viewers group is a read-only viewer.
  if (!p.assignments.length && p.viewer) return 'viewer';
  return 'contributor';
}
