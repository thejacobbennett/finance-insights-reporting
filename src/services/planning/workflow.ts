/**
 * The Budget Builder's guided workflow: one config for the step order, labels, who sees each step, what each
 * step reads and writes, which steps it depends on, and the soft gates shown before it. Components read only
 * this file, so a step can be reordered or renamed here without touching them.
 *
 * Rule for reordering: a step must come after every step in its `dependsOn`. `assertOrder` (run by the
 * tests) fails if it doesn't. Nothing is ever hard-locked: gates warn, they never block.
 */
import { profile } from '@/profile';

/**
 * Planning leads (approvers included) run every step; profit center owners plan and submit the ones assigned to them;
 * viewers (the Viewers Entra group) see the roll-ups read-only.
 */
export type WorkflowRole = 'contributor' | 'admin' | 'viewer';
export const ROLE_LABEL: Record<WorkflowRole, string> = { contributor: 'Profit center owner', admin: 'Planning lead', viewer: 'Viewer (read-only)' };

export type StepStatus = 'not-started' | 'in-progress' | 'submitted' | 'approved';
export const STEP_STATUS_LABEL: Record<StepStatus, string> = { 'not-started': 'Not started', 'in-progress': 'In progress', submitted: 'Submitted', approved: 'Approved' };

export type StepId = 'volume-price' | 'opex' | 'depreciation' | 'masters' | 'my-pcs' | 'review' | 'rollups' | 'sap-export';
export type GateId = 'history-stale' | 'no-driver-set' | 'drivers-after-masters' | 'no-masters' | 'not-assigned' | 'pcs-not-submitted' | 'depreciation-missing' | 'opex-missing' | 'not-approved';

export interface WorkflowStep {
  id: StepId;
  /** Shown in the stepper: "1a", "2", … */
  number: string;
  label: string;
  route: string;
  /** Steps sharing a group can be done in any order (none waits on the others); they show under one parent step (GROUPS). */
  group?: string;
  roles: WorkflowRole[];
  /** One line for Home. */
  desc: string;
  /** Data the step reads and writes (app tables, PlanData payloads, the semantic model). */
  reads: string[];
  writes: string[];
  /** Steps whose output this step needs, with why. Order must respect these. */
  dependsOn: { step: StepId; why: string }[];
  /** Soft gates checked when the step is opened (see GATES). */
  gates: GateId[];
  /** A placeholder: the step's screen isn't built yet. */
  stub?: boolean;
  /** The planning cycle's deadline for this step (Planning Cycles sets them). */
  due?: DueKey;
}

export type DueKey = 'driverDue' | 'submitDue' | 'signoffDue' | 'approveDue';

/** A step's due date in a cycle and whether it has passed (ISO dates; `today` for tests). */
export function dueOf(step: WorkflowStep, cycle: Partial<Record<DueKey, string>> | undefined, today = new Date().toISOString().slice(0, 10)) {
  const date = step.due ? cycle?.[step.due] : undefined;
  if (!date) return undefined;
  const days = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
  return { date, days, overdue: days < 0 };
}

/** Settings sit outside the step flow (gear menu; budget team / admin only). */
export const SETTINGS: { label: string; route: string; desc: string; reads: string[]; writes: string[] }[] = [
  { label: 'Planning Cycles', route: '/planning/cycles', desc: 'Planning leads, budget and plan rounds with their deadlines.', reads: ['PlanCycle', 'PlanRole', 'Plan', 'PlanAssignment', 'PlanContribution'], writes: ['PlanCycle', 'PlanRole'] },
  { label: 'Regions', route: '/planning/regions', desc: 'Profit center → plant, division, sales and operations region; the masters rolled up by each.', reads: ['PlanDetail'], writes: ['CycleData'] },
];

/**
 * The steps in order. Dependency map (also in each step's `dependsOn`):
 *
 *   Settings: Planning Cycles ─┐ (every step reads the active cycle)
 *   Model history (lastClosed) ─┼─► 1a Volume & Price ─┐
 *                               ├─► 1b OpEx Files ─────┼─► 2 Master Plans ─► 3 My Profit Centers ─► 4 Review & Approve ─► 5 Roll-ups ─► 6 SAP Export
 *                               └─► 1c Depreciation ───┘                       (PlanAssignment)       (applies, approves)     (sign-off)    (PlanDetail of approved)
 *
 * Changed from the requested order (see the handoff notes): Volume & Price comes before My Profit Centers because a
 * master freezes the published driver set into its baseline when it is built, and My Profit Centers edits a master's
 * units; Depreciation is an input in parallel with 1a/1b (D&A comes from the basis, not from Sales or OpEx); and
 * "Master Plans" (the existing Budget Builder screen) is a step of its own, since My Profit Centers needs a master.
 */
export const STEPS: WorkflowStep[] = [
  {
    id: 'volume-price',
    number: '1a',
    label: 'Volume & Price',
    route: '/planning/drivers',
    due: 'driverDue',
    group: 'Inputs',
    roles: ['admin'],
    desc: 'Monthly tons and price per ton by material per profit center, with gross margin %. Publish them as a revenue basis.',
    reads: ['ProductMap', 'DriverUpload', 'DriverVolume', 'DriverPrice', 'model: FACT_SAP_PCA01 actuals (married up against last year)'],
    writes: ['ProductMap', 'DriverUpload', 'DriverVolume', 'DriverPrice', 'DriverSet (published)'],
    dependsOn: [],
    gates: ['history-stale'],
  },
  {
    id: 'opex',
    number: '1b',
    label: 'OpEx Files',
    route: '/planning/opex',
    group: 'Inputs',
    roles: ['admin'],
    desc: 'Generate the OpEx template (trailing 12 months × (1 + escalator)), take it back with overrides, and apply it to the masters. Runs alongside Volume & Price.',
    reads: ['model: FACT_SAP_PCA01 Expenses (basis)'],
    writes: [],
    dependsOn: [],
    gates: ['history-stale'],
  },
  {
    id: 'depreciation',
    number: '1c',
    label: 'Depreciation',
    route: '/planning/depreciation',
    group: 'Inputs',
    roles: ['admin'],
    desc: 'Load SAP’s depreciation projection and apply it to the masters (GL 5209201 by profit center). Masters without it keep their basis D&A.',
    reads: ['model: FACT_SAP_PCA01 D&A accounts (basis)'],
    writes: [],
    dependsOn: [],
    gates: ['history-stale'],
  },
  {
    id: 'masters',
    number: '2',
    label: 'Master Plans',
    route: '/planning/builder',
    roles: ['admin'],
    desc: 'Build each segment’s master plan from the basis and the published Volume & Price, broken out by profit center.',
    reads: ['model history', 'DriverSet (frozen into the baseline at build)', 'PlanCycle'],
    writes: ['Plan', 'PlanBaseline', 'PlanAssumption', 'PlanResult', 'PlanDetail', 'PlanData: units / unitResults / unitValues', 'PlanAssignment (roster, on this step and on Review & Approve)'],
    dependsOn: [
      { step: 'volume-price', why: 'A master freezes the published driver set into its baseline when it is built.' },
      { step: 'opex', why: 'Operating expenses are part of the basis the master is built from.' },
      { step: 'depreciation', why: 'D&A is part of the basis the master is built from.' },
    ],
    gates: ['history-stale', 'no-driver-set'],
  },
  {
    id: 'my-pcs',
    number: '3',
    label: 'My Profit Centers',
    route: '/planning/contribute',
    due: 'submitDue',
    roles: ['contributor', 'admin'],
    desc: 'The profit centers assigned to you: change their numbers (and driver volume) and submit them.',
    reads: ['Plan (master)', 'PlanAssignment', 'PlanContribution', 'PlanData: signoff / volumes', 'model history'],
    writes: ['PlanContribution', 'master results when a submission is applied at once (autoApply)'],
    dependsOn: [{ step: 'masters', why: 'Profit centers are units of a master plan, assigned to people on it.' }],
    gates: ['history-stale', 'drivers-after-masters', 'no-masters', 'not-assigned'],
  },
  {
    id: 'review',
    number: '4',
    label: 'Review & Approve',
    route: '/planning/submitted',
    due: 'signoffDue',
    roles: ['admin'],
    desc: 'Review, accept or return submissions, compare them, and approve each master. Includes the validation summary.',
    reads: ['Plan', 'PlanContribution', 'PlanResult', 'PlanDetail', 'PlanAssignment', 'model: trailing 12 months revenue'],
    writes: ['PlanContribution (applied / returned)', 'Plan.status (approved)', 'PlanAssignment', 'PlanSignOff'],
    dependsOn: [{ step: 'my-pcs', why: 'Reviews the submissions made there.' }],
    gates: ['pcs-not-submitted'],
  },
  {
    id: 'rollups',
    number: '5',
    label: 'Roll-ups',
    route: '/planning/consolidated',
    due: 'approveDue',
    roles: ['admin', 'viewer'],
    desc: 'The cycle’s masters added up: Drill-down (profit center → company) and Presentation (the leadership view).',
    reads: ['PlanResult of the cycle’s masters', 'PlanData: signoff', 'PlanData: unitResults (drill-down)'],
    // Approval belongs after the roll-up sign-off, so a signed-off master is approved and locked here.
    writes: ['Plan.status (approved, once the master is signed off)'],
    dependsOn: [
      { step: 'my-pcs', why: 'Totals include only what was submitted.' },
      { step: 'review', why: 'Totals include only submissions that were applied to the master.' },
      { step: 'depreciation', why: 'Totals below EBITDA exclude D&A that wasn’t loaded.' },
      { step: 'opex', why: 'EBITDA excludes operating expenses that weren’t loaded.' },
    ],
    gates: ['pcs-not-submitted', 'depreciation-missing', 'opex-missing'],
  },
  {
    id: 'sap-export',
    number: '6',
    label: 'SAP Export',
    route: '/planning/sap-export',
    roles: ['admin'],
    desc: 'Download the approved masters’ monthly company × profit center × GL values for SAP.',
    reads: ['Plan (approved masters)', 'PlanDetail (monthly spread)'],
    writes: [],
    dependsOn: [
      { step: 'review', why: 'Exports approved, monthly-spread values only.' },
      { step: 'rollups', why: 'Masters are approved and locked after their roll-up is signed off.' },
    ],
    gates: ['not-approved'],
  },
];

export const HOME_ROUTE = '/planning';

/** The product's name wherever the workflow names itself ("Summit Ridge Budget Builder"). */
export const BUILDER_NAME = `${profile.orgName} Budget Builder`;

/** Step groups: steps with no dependency on each other, shown as one parent step with the members beneath it. */
export const GROUPS: Record<string, { number: string; note: string }> = {
  Inputs: { number: '1', note: 'Do these in any order: none of them waits on the others, so different people can work on them at the same time.' },
};

/** A group's status from its members': approved when all are, not started when none has begun, else in progress. */
export function groupStatus(members: StepStatus[]): StepStatus {
  if (members.length && members.every((s) => s === 'approved')) return 'approved';
  if (members.every((s) => s === 'not-started')) return 'not-started';
  if (members.every((s) => s === 'submitted' || s === 'approved')) return 'submitted';
  return 'in-progress';
}

/** Steps in order, consecutive members of a group gathered under it. */
export function stepTree(steps: WorkflowStep[]): ({ kind: 'step'; step: WorkflowStep } | { kind: 'group'; name: string; steps: WorkflowStep[] })[] {
  const out: ReturnType<typeof stepTree> = [];
  for (const s of steps) {
    const last = out[out.length - 1];
    if (s.group && last?.kind === 'group' && last.name === s.group) last.steps.push(s);
    else if (s.group) out.push({ kind: 'group', name: s.group, steps: [s] });
    else out.push({ kind: 'step', step: s });
  }
  return out;
}

/** Revision (plan, not the original budget): config the revision mode reads. */
export const REVISION = {
  /** Where Home's Continue goes in a revision. */
  continueTo: 'volume-price' as StepId,
  /** Months after the last closed period that may still be changed. */
  editableMonths: 3,
};

/** Outlier thresholds of the validation summary: plan full-year revenue against the trailing 12 months' actuals. */
export const OUTLIER = { high: 3, low: 1 / 3, orderOfMagnitude: 10, minT12m: 1000 };

/** History older than this many months before the cycle was opened counts as not refreshed for the cycle. */
export const HISTORY_MAX_LAG_MONTHS = 2;

/** Revision mode: a submitted or approved budget is read-only while a plan (revision) cycle of its year is open. */
export const budgetFrozen = (plan: { kind: string; fiscalYear: number; status: string }, cycles: { kind: string; fiscalYear: number; status: string }[]) =>
  plan.kind === 'budget' && plan.status !== 'draft' && cycles.some((c) => c.kind === 'forecast' && c.status === 'open' && c.fiscalYear === plan.fiscalYear);

/** A master joined to a closed cycle is locked: nothing in it changes until the cycle is reopened. */
export const cycleLocked = (plan: { settings?: { master?: { cycleId?: string } } }, cycles: { id?: string; status: string }[]) => {
  const id = plan.settings?.master?.cycleId;
  return !!id && cycles.some((c) => c.id === id && c.status === 'closed');
};

/** Throws when the plan's cycle is closed (every write to a master goes through this or assertNotFrozen). */
export async function assertCycleOpen(store: { listCycles(): Promise<{ id: string; status: string }[]> }, plan: { name: string; settings?: { master?: { cycleId?: string } } }): Promise<void> {
  if (plan.settings?.master?.cycleId && cycleLocked(plan, await store.listCycles()))
    throw new Error(`“${plan.name}” belongs to a closed planning cycle, so it is locked. A planning lead can reopen the cycle on Planning Cycles.`);
}

export const stepById = (id: StepId) => STEPS.find((s) => s.id === id)!;
export const stepAt = (path: string) => STEPS.find((s) => s.route === path);
/** Pages that are parts of a step (its on-screen entry), so they show the step's guide too. */
const PART_OF: Record<string, StepId> = {
  '/planning/volume-projection': 'volume-price',
  '/planning/price-projection': 'volume-price',
  '/planning/sales-projections': 'volume-price',
  '/planning/opex-submissions': 'opex',
  '/planning/opex-lines': 'opex',
};
/** The step a page belongs to: its own, or the step it's a part of. */
export const stepFor = (path: string) => stepAt(path) ?? (PART_OF[path] ? stepById(PART_OF[path]) : undefined);
/** The steps a role works through; an expenses-only cycle skips the inputs (masters start from actual history). */
export const visibleSteps = (role: WorkflowRole, expenseOnly = false) => STEPS.filter((s) => s.roles.includes(role) && !(expenseOnly && s.group === 'Inputs'));
export const settingsVisible = (role: WorkflowRole) => role === 'admin';

/**
 * The pages a profit center owner may open (the route guard sends them Home from anything else): Home, My Profit
 * Centers, OpEx Submissions (their own profit centers' expenses), the guide and the documentation. Everything else is
 * the planning leads' (a lead's view of the budget, settings, inputs, masters, review, roll-ups, SAP).
 */
const OWNER_PAGES = ['/planning', '/planning/contribute', '/planning/opex-submissions', '/planning/guide'];
/** A viewer's pages: Home, Roll-ups (read-only), the guide and the documentation. */
const VIEWER_PAGES = ['/planning', '/planning/consolidated', '/planning/guide'];
const docs = (path: string) => path === '/docs' || path.startsWith('/docs/');
const clean = (path: string) => path.replace(/\/+$/, '') || '/';
export const ownerMayOpen = (path: string) => OWNER_PAGES.includes(clean(path)) || docs(path);
/** Whether a role may open a page (leads: every page). */
export const mayOpen = (role: WorkflowRole, path: string) =>
  role === 'admin' || (role === 'viewer' ? VIEWER_PAGES.includes(clean(path)) || docs(path) : ownerMayOpen(path));

/** Throws if a step comes before something it depends on (keeps a reorder honest). */
export function assertOrder(steps: WorkflowStep[] = STEPS): void {
  const at = new Map(steps.map((s, i) => [s.id, i]));
  for (const s of steps)
    for (const d of s.dependsOn) {
      const i = at.get(d.step);
      if (i === undefined) throw new Error(`${s.label} depends on unknown step ${d.step}`);
      if (i >= at.get(s.id)!) throw new Error(`${s.label} comes before ${steps[i].label}, which it depends on: ${d.why}`);
    }
}

// ---------------------------------------------------------------------------
// Facts → statuses and gates
// ---------------------------------------------------------------------------

/** What the app knows about the active cycle; built by useWorkflow from the store and the model. */
/** Cycle data: Volume & Price skipped for the cycle (masters take revenue from the historical GL basis). */
export const DRIVERS_SKIP_DATA = 'driversSkip';
export interface DriversSkip {
  skipped: boolean;
  by: string;
  at: string;
}

/**
 * Cycle data: how each input is provided this cycle, picked from the dropdown at the top of its page. `skip`: no input,
 * the masters keep the historical basis; `upload`: completed template files; `screen`: entered or edited on screen.
 * Volume & Price's `skip` is also written to {@link DRIVERS_SKIP_DATA}, which the rest of the workflow reads.
 */
export const INPUT_METHODS_DATA = 'inputMethods';
export type InputKind = 'volume-price' | 'opex' | 'depreciation';
export type InputMethod = 'skip' | 'upload' | 'screen';
export type InputMethods = Partial<Record<InputKind, InputMethod>> & { by?: string; at?: string };

export interface WorkflowFacts {
  isRevision: boolean;
  /** How each input is provided this cycle (unset: not picked yet). */
  inputMethods?: InputMethods;
  /** Volume & Price skipped: revenue comes from the historical GL basis. */
  driversSkipped?: boolean;
  /** An expenses-only cycle (corporate cost centers): no Volume & Price, OpEx files or depreciation inputs. */
  expenseOnly?: boolean;
  /** Model history: last closed FiscalYearPeriod (2027003), and whether it's current for the cycle. */
  lastClosed?: number;
  historyStale: boolean;
  driverUploads: number;
  /** Current volume files and price decks for the cycle's year (the guide asks for one of each). */
  volumeUploads?: number;
  priceUploads?: number;
  /** Active products in the product map: volume and price files are checked against it (undefined: not known). */
  products?: number;
  /** Latest published driver set for the cycle's year (ISO time and id), if any. */
  driverSetAt?: string;
  driverSetId?: string;
  /** The cycle is open (a closed one takes no more work). */
  cycleOpen?: boolean;
  masters: {
    id: string;
    name: string;
    status: 'draft' | 'submitted' | 'approved' | 'archived';
    createdAt: string;
    signed: boolean;
    da: number;
    opex: number;
    /** Driver set the master was built (or rebuilt) from. */
    driverSetId?: string;
    /** Units assigned to someone to plan. */
    assignedUnits?: number;
    /** An approver marked the validation summary reviewed since the master last changed. */
    validated?: boolean;
  }[];
  /** People whose assigned profit centers have no live submission, with how many (for "waiting on …"). */
  waitingOn?: { person: string; units: number }[];
  /** Assigned units across the cycle's masters (or the signed-in person's own, for contributors). */
  assigned: number;
  mineAssigned: number;
  /** Units with a submission waiting for review / applied, and the signed-in person's own. */
  submitted: number;
  applied: number;
  mineSubmitted: number;
  mineApplied: number;
  /** SAP export done for this cycle (kept in the browser). */
  exportedAt?: string;
}

export interface Gate {
  id: GateId;
  message: string;
  /** Where to fix it. */
  fix?: StepId | 'settings';
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function gate(id: GateId, f: WorkflowFacts): Gate | null {
  const notSubmitted = Math.max(0, f.assigned - f.submitted - f.applied);
  const notApproved = f.submitted + f.masters.filter((m) => m.status !== 'approved').length;
  // Expenses only: no Volume & Price to publish or fall behind.
  if ((f.expenseOnly || f.driversSkipped) && (id === 'no-driver-set' || id === 'drivers-after-masters')) return null;
  switch (id) {
    case 'history-stale':
      return f.historyStale ? { id, message: 'Historical data not refreshed for this cycle — bases and comparisons use older actuals.', fix: 'settings' } : null;
    case 'no-driver-set':
      return f.driverSetAt ? null : { id, message: 'No Volume & Price published for this year — masters built now use the basis revenue.', fix: 'volume-price' };
    case 'drivers-after-masters': {
      const old = staleMasters(f);
      return old.length ? { id, message: `Volume & Price was republished after ${plural(old.length, 'master')} was built — ${old.length === 1 ? 'it uses' : 'they use'} the earlier prices. Rebuild ${old.length === 1 ? 'it' : 'them'} on Master Plans.`, fix: 'masters' } : null;
    }
    case 'no-masters':
      return f.masters.length ? null : { id, message: 'No master plans in this cycle yet — there are no profit centers to plan.', fix: 'masters' };
    case 'not-assigned':
      return f.masters.length && !f.assigned ? { id, message: 'No profit centers are assigned to anyone yet (assign them on Master Plans).', fix: 'masters' } : null;
    case 'pcs-not-submitted':
      return notSubmitted ? { id, message: `${plural(notSubmitted, 'profit center')} ${notSubmitted === 1 ? "hasn't" : "haven't"} submitted.`, fix: 'my-pcs' } : null;
    case 'depreciation-missing': {
      if (f.inputMethods?.depreciation === 'skip') return null;
      const n = f.masters.filter((m) => Math.abs(m.da) < 0.5).length;
      return n ? { id, message: `Depreciation not loaded for ${plural(n, 'master')} — roll-up totals exclude it.`, fix: 'depreciation' } : null;
    }
    case 'opex-missing': {
      if (f.inputMethods?.opex === 'skip') return null;
      const n = f.masters.filter((m) => Math.abs(m.opex) < 0.5).length;
      return n ? { id, message: `Operating expenses not loaded for ${plural(n, 'master')} — EBITDA excludes them.`, fix: 'opex' } : null;
    }
    case 'not-approved':
      return notApproved ? { id, message: `${plural(notApproved, 'submission')} not approved (waiting submissions and unapproved masters).`, fix: 'review' } : null;
  }
}

export const gatesFor = (step: WorkflowStep, f: WorkflowFacts) => step.gates.map((g) => gate(g, f)).filter((g): g is Gate => !!g);

/** A step's status from the facts. `mine`: the signed-in person's own work (contributors), else the whole cycle. */
export function stepStatus(id: StepId, f: WorkflowFacts, mine = false): StepStatus {
  const masters = f.masters.length;
  const allApproved = masters > 0 && f.masters.every((m) => m.status === 'approved');
  switch (id) {
    case 'volume-price':
      if (f.driversSkipped) return 'approved';
      return f.driverSetAt ? 'approved' : f.driverUploads ? 'in-progress' : 'not-started';
    case 'opex':
      if (f.inputMethods?.opex === 'skip') return 'approved';
      return !masters ? 'not-started' : f.masters.every((m) => Math.abs(m.opex) >= 0.5) ? 'approved' : 'in-progress';
    case 'depreciation':
      if (f.inputMethods?.depreciation === 'skip') return 'approved';
      return !masters ? 'not-started' : f.masters.every((m) => Math.abs(m.da) >= 0.5) ? 'approved' : 'in-progress';
    case 'masters':
      return !masters ? 'not-started' : allApproved ? 'approved' : f.assigned ? 'submitted' : 'in-progress';
    case 'my-pcs': {
      const [assigned, submitted, applied] = mine ? [f.mineAssigned, f.mineSubmitted, f.mineApplied] : [f.assigned, f.submitted, f.applied];
      if (!assigned || submitted + applied === 0) return 'not-started';
      if (applied >= assigned) return 'approved';
      return submitted + applied >= assigned ? 'submitted' : 'in-progress';
    }
    case 'review':
      if (allApproved) return 'approved';
      if (!f.submitted && !f.applied) return 'not-started';
      return f.submitted ? 'in-progress' : 'submitted';
    case 'rollups':
      return !masters ? 'not-started' : f.masters.every((m) => m.signed) ? 'approved' : 'in-progress';
    case 'sap-export':
      return f.exportedAt ? 'approved' : 'not-started';
  }
}

const done = (s: StepStatus) => s === 'submitted' || s === 'approved';

/** Something a page relies on being done first: what, why, where to do it, and whether it's done. */
export interface PageNeed {
  label: string;
  why: string;
  to: string;
  met: boolean;
  /** Not required: the page can go ahead without it (e.g. masters start from the historical basis). */
  optional?: boolean;
}

/**
 * What the open page needs done before its work can be completed: the step's own dependencies, plus the parts of
 * an input that build on each other (an upload needs the product map; Sales projections and Review & publish need the
 * volume and price projections; the OpEx template covers the masters' profit centers). Shown at the top of the page.
 */
export function pageNeeds(path: string, search: string, f: WorkflowFacts, mine = false): PageNeed[] {
  const tab = new URLSearchParams(search).get('tab');
  const vp = stepById('volume-price').route;
  const productMap: PageNeed = { label: 'Product map', why: 'Volume and price rows are checked against its products.', to: `${vp}?tab=products`, met: (f.products ?? 1) > 0 };
  const volume: PageNeed = { label: 'Volume projection', why: 'This year’s volume file.', to: `${vp}?tab=uploads&kind=volume`, met: (f.volumeUploads ?? f.driverUploads) > 0 || !!f.driverSetAt || !!f.driversSkipped };
  const price: PageNeed = { label: 'Price projection', why: 'This year’s price deck.', to: `${vp}?tab=uploads&kind=price`, met: (f.priceUploads ?? f.driverUploads) > 0 || !!f.driverSetAt || !!f.driversSkipped };
  const masters: PageNeed = { label: 'Master plans', why: 'The OpEx template covers the profit centers of the cycle’s masters.', to: stepById('masters').route, met: f.masters.length > 0 };
  if (path === vp) return tab === 'uploads' ? [productMap] : tab === 'review' || !tab ? [productMap, volume, price] : [];
  if (path === '/planning/sales-projections') return [productMap, volume, price];
  if (path === '/planning/volume-projection' || path === '/planning/price-projection') return [productMap];
  if (path === '/planning/opex' || path === '/planning/opex-submissions' || path === '/planning/opex-lines' || path === '/planning/budget-lines') return [masters];
  const step = stepAt(path);
  if (!step) return [];
  return step.dependsOn
    .filter((d) => !(f.expenseOnly && stepById(d.step).group === 'Inputs')) // an expense cycle has no inputs
    .map((d) => {
      const s = stepById(d.step);
      // Master Plans can go ahead without the inputs: each line starts from the historical basis until an input is applied.
      const optional = step.id === 'masters' && s.group === 'Inputs';
      return { label: s.label, why: d.why, to: s.route, met: done(stepStatus(d.step, f, mine)), optional };
    });
}

/**
 * Where Home's Continue goes: in a revision, straight to Volume & Price; else the remembered step if it's still
 * unfinished, else the first unfinished step the role sees (the last step once everything is done).
 */
export function continueStep(role: WorkflowRole, f: WorkflowFacts, last?: StepId): WorkflowStep {
  const steps = visibleSteps(role, f.expenseOnly);
  const mine = role === 'contributor';
  if (f.isRevision && !f.expenseOnly) return steps.find((s) => s.id === REVISION.continueTo) ?? steps[0];
  const remembered = last && steps.find((s) => s.id === last);
  if (remembered && !done(stepStatus(remembered.id, f, mine))) return remembered;
  return steps.find((s) => !done(stepStatus(s.id, f, mine))) ?? steps[steps.length - 1];
}

/** Revision mode: the months (1–12 of the plan year) that may still be changed — the next {@link REVISION.editableMonths} after the last closed. */
export function editableWindow(actualsThrough: number): { start: number; end: number } {
  // A fully closed year has nothing left to change: start > end.
  const start = actualsThrough + 1;
  return { start, end: Math.min(12, actualsThrough + REVISION.editableMonths) };
}

/** Whether the model's history is current for a cycle: the last closed period is at most HISTORY_MAX_LAG_MONTHS behind the month the cycle opened. */
export function historyIsStale(lastClosed: number | undefined, cycleCreatedAt: string | undefined, fiscalStartMonth = 7): boolean {
  if (!lastClosed || !cycleCreatedAt) return false;
  const d = new Date(cycleCreatedAt);
  if (Number.isNaN(d.getTime())) return false;
  // Fiscal period of the cycle's opening month (the model's FY starts in July: FY2027 P01 = Jul 2026; see calendar.ts).
  const m0 = d.getUTCMonth() + 1;
  const fy = d.getUTCFullYear() + (fiscalStartMonth > 1 && m0 >= fiscalStartMonth ? 1 : 0);
  const p = ((m0 - fiscalStartMonth + 12) % 12) + 1;
  const opened = fy * 12 + p - 1;
  const closed = Math.floor(lastClosed / 1000) * 12 + Math.min(lastClosed % 1000, 12) - 1;
  return opened - closed > HISTORY_MAX_LAG_MONTHS;
}

/** Masters on an older Volume & Price than the latest published (approved ones are locked, so not counted). */
export function staleMasters(f: WorkflowFacts): WorkflowFacts['masters'] {
  if (!f.driverSetAt) return [];
  const open = f.masters.filter((m) => m.status !== 'approved');
  return f.driverSetId ? open.filter((m) => m.driverSetId !== f.driverSetId) : open.filter((m) => m.createdAt < f.driverSetAt!);
}

// ---------------------------------------------------------------------------
// Guided steps: what's needed to move on (TurboTax-style)
// ---------------------------------------------------------------------------

/** Who does a requirement: several people collaborate, so the guide says whose move it is. */
export type Responsible = 'lead' | 'contributors' | 'approvers';
const RESPONSIBLE_ROLES: Record<Responsible, WorkflowRole[]> = { lead: ['admin'], contributors: ['contributor'], approvers: ['admin'] };
export const RESPONSIBLE_LABEL: Record<Responsible, string> = { lead: 'the budget team', contributors: 'profit center owners', approvers: 'approvers' };

export interface Requirement {
  id: string;
  label: string;
  done: boolean;
  /** Needed to move on (else a recommended check). */
  required: boolean;
  who: Responsible;
  /** Progress or who it's waiting on. */
  detail?: string;
  /** Where to do it: a route, optionally with an anchor on that page. */
  action?: { label: string; to: string };
}

/** Whether a requirement is the signed-in person's to do (an admin can do everything). */
export const isMine = (r: Requirement, role: WorkflowRole) => role === 'admin' || RESPONSIBLE_ROLES[r.who].includes(role);

const people = (w: { person: string; units: number }[] | undefined, max = 4) =>
  (w ?? []).length ? `Waiting on ${(w ?? []).slice(0, max).map((x) => `${x.person} (${x.units})`).join(', ')}${(w ?? []).length > max ? ` and ${(w ?? []).length - max} more` : ''}.` : undefined;

/**
 * What a step needs before moving on, from the live facts. `mine`: the signed-in person is a contributor, so their
 * own profit centers are the requirement and the team's are shown as context.
 */
export function requirements(id: StepId, f: WorkflowFacts, mine = false): Requirement[] {
  const m = f.masters;
  const open = m.filter((x) => x.status !== 'archived');
  const names = (list: typeof m) => list.map((x) => x.name).join(', ');
  const vp = stepById('volume-price').route;
  const masters = stepById('masters').route;
  switch (id) {
    case 'volume-price':
      // Skipped for this cycle: one item saying so (revenue from the historical GL basis); undo is on the page.
      if (f.driversSkipped)
        return [
          {
            id: 'skipped',
            label: 'Skipped: masters take revenue from the historical GL basis',
            done: true,
            required: true,
            who: 'lead',
            action: { label: 'Volume & Price', to: `${vp}?tab=review` },
          },
        ];
      return [
        // First: volume and price files are checked against the product map (product, unit of measure, revenue GL).
        {
          id: 'products',
          label: 'Load the product map',
          detail: 'Each product’s revenue GL, unit of measure and gallons per unit. Volume and price files are checked against it.',
          done: (f.products ?? 1) > 0,
          required: true,
          who: 'lead',
          action: { label: 'Product map', to: `${vp}?tab=products` },
        },
        { id: 'volume', label: 'Upload this year’s volume file', done: (f.volumeUploads ?? f.driverUploads) > 0 || !!f.driverSetAt, required: true, who: 'lead', action: { label: 'Enter or upload volume', to: '/planning/volume-projection' } },
        { id: 'price', label: 'Upload this year’s price deck', done: (f.priceUploads ?? f.driverUploads) > 0 || !!f.driverSetAt, required: true, who: 'lead', action: { label: 'Enter or upload prices', to: '/planning/price-projection' } },
        { id: 'publish', label: 'Review them against last year and publish them as a Volume & Price set', done: !!f.driverSetAt, required: true, who: 'lead', action: { label: 'Review & publish', to: `${vp}?tab=review` } },
      ];
    case 'opex':
      if (f.inputMethods?.opex === 'skip')
        return [{ id: 'skipped', label: 'Skipped: masters keep operating expenses from the historical basis', done: true, required: false, who: 'lead', action: { label: 'OpEx', to: '/planning/opex' } }];
      return [
        {
          id: 'opex',
          label: 'Load the OpEx (template, file or on screen) and apply it to the masters',
          done: open.length > 0 && open.every((x) => Math.abs(x.opex) >= 0.5),
          required: false,
          who: 'lead',
          detail: open.length ? (open.some((x) => Math.abs(x.opex) < 0.5) ? `Missing on ${names(open.filter((x) => Math.abs(x.opex) < 0.5))}.` : undefined) : 'Load and review it now; applying it waits for the masters (step 2).',
        },
      ];
    case 'depreciation':
      if (f.inputMethods?.depreciation === 'skip')
        return [{ id: 'skipped', label: 'Skipped: masters keep D&A from the historical basis', done: true, required: false, who: 'lead', action: { label: 'Depreciation', to: '/planning/depreciation' } }];
      return [
        {
          id: 'da',
          label: 'Load SAP’s depreciation and apply it to the masters',
          done: open.length > 0 && open.every((x) => Math.abs(x.da) >= 0.5),
          required: false,
          who: 'lead',
          detail: open.length ? (open.some((x) => Math.abs(x.da) < 0.5) ? `Missing on ${names(open.filter((x) => Math.abs(x.da) < 0.5))}.` : undefined) : 'Load and review it now; applying it waits for the masters (step 2).',
        },
      ];
    case 'masters': {
      const stale = staleMasters(f);
      const unassigned = open.filter((x) => x.assignedUnits !== undefined ? x.assignedUnits === 0 : f.assigned === 0);
      return [
        { id: 'cycle', label: 'A planning cycle is open', done: f.cycleOpen !== false, required: true, who: 'lead', action: { label: 'Planning Cycles', to: '/planning/cycles' } },
        {
          id: 'build',
          label: f.expenseOnly ? 'Build a master from actual history and join it to this cycle' : 'Build a master plan for each segment and join it to this cycle',
          done: open.length > 0,
          required: true,
          who: 'lead',
          detail: open.length ? `${plural(open.length, 'master')}: ${names(open)}.` : undefined,
          action: { label: 'Build a master', to: masters },
        },
        ...(f.expenseOnly ? [] : ([{
          id: 'drivers',
          label: 'Masters use the latest Volume & Price',
          done: stale.length === 0,
          required: false,
          who: 'lead',
          detail: stale.length ? `Older prices on ${names(stale)}.` : f.driverSetAt ? undefined : 'Nothing published yet: masters use the basis revenue.',
          action: stale.length ? { label: 'Rebuild', to: `${masters}#cycle-masters` } : undefined,
        }] satisfies Requirement[])),
        {
          id: 'assign',
          label: 'Assign every master’s profit centers to the people who plan them',
          done: open.length > 0 && unassigned.length === 0,
          required: true,
          who: 'lead',
          detail: unassigned.length && open.length ? `Nobody assigned on ${names(unassigned)}.` : f.assigned ? `${plural(f.assigned, 'profit center')} assigned.` : undefined,
          action: { label: 'Assign', to: `${masters}#cycle-masters` },
        },
      ];
    }
    case 'my-pcs': {
      const pcs = stepById('my-pcs').route;
      const teamLeft = Math.max(0, f.assigned - f.submitted - f.applied);
      const mineLeft = Math.max(0, f.mineAssigned - f.mineSubmitted - f.mineApplied);
      const own: Requirement[] = mine
        ? [
            {
              id: 'mine-assigned',
              label: 'You have profit centers assigned',
              done: f.mineAssigned > 0,
              required: true,
              who: 'lead',
              detail: f.mineAssigned ? undefined : 'The budget team assigns them on Master Plans; ask them if you expect some.',
            },
            {
              id: 'mine-submitted',
              label: 'Plan and submit each of your profit centers',
              done: f.mineAssigned > 0 && mineLeft === 0,
              required: true,
              who: 'contributors',
              detail: f.mineAssigned ? `${f.mineAssigned - mineLeft} of ${f.mineAssigned} submitted.` : undefined,
              action: { label: 'Open my profit centers', to: pcs },
            },
          ]
        : [];
      // A profit center owner sees only their own items; the team's progress is the leads' concern.
      if (mine) return own;
      return [
        {
          id: 'team-submitted',
          label: 'Every assigned profit center is submitted',
          done: f.assigned > 0 && teamLeft === 0,
          required: true,
          who: 'contributors',
          detail: f.assigned ? `${f.assigned - teamLeft} of ${f.assigned} submitted. ${people(f.waitingOn) ?? ''}`.trim() : 'Nothing is assigned yet.',
          action: { label: 'See who’s left', to: `${stepById('review').route}#validation` },
        },
      ];
    }
    case 'review': {
      const rv = stepById('review').route;
      const teamLeft = Math.max(0, f.assigned - f.submitted - f.applied);
      return [
        { id: 'reviewed', label: 'Accept or return every submission waiting for review', done: f.submitted === 0 && f.applied + f.submitted > 0, required: true, who: 'approvers', detail: f.submitted ? `${plural(f.submitted, 'submission')} waiting.` : f.applied ? `${f.applied} applied.` : 'Nothing submitted yet.', action: { label: 'Review', to: rv } },
        { id: 'all-in', label: 'Every assigned profit center is in', done: f.assigned > 0 && teamLeft === 0, required: false, who: 'contributors', detail: teamLeft ? `${plural(teamLeft, 'profit center')} not submitted. ${people(f.waitingOn) ?? ''}`.trim() : undefined },
        {
          id: 'outliers',
          label: 'Check the validation summary for outliers against the trailing 12 months, and mark it reviewed',
          done: open.length > 0 && open.every((x) => x.validated),
          required: false,
          who: 'approvers',
          detail: open.some((x) => x.validated) && !open.every((x) => x.validated) ? `Not reviewed since the last change: ${names(open.filter((x) => !x.validated))}.` : undefined,
          action: { label: 'Validation summary', to: `${rv}#validation` },
        },
      ];
    }
    case 'rollups': {
      const ru = stepById('rollups').route;
      const unsigned = open.filter((x) => !x.signed);
      const unapproved = open.filter((x) => x.status !== 'approved');
      return [
        { id: 'signed', label: 'Sign off each master’s roll-up (company → group → segment)', done: open.length > 0 && unsigned.length === 0, required: true, who: 'approvers', detail: unsigned.length ? `Not signed off: ${names(unsigned)}.` : undefined, action: { label: 'Sign off', to: `${masters}#cycle-masters` } },
        { id: 'approved', label: 'Approve and lock each signed-off master', done: open.length > 0 && unapproved.length === 0, required: true, who: 'approvers', detail: unapproved.length ? `Not approved: ${names(unapproved)}.` : undefined, action: { label: 'Approve', to: ru } },
      ];
    }
    case 'sap-export': {
      const unapproved = open.filter((x) => x.status !== 'approved');
      return [
        { id: 'approved', label: 'Every master is approved', done: open.length > 0 && unapproved.length === 0, required: true, who: 'approvers', detail: unapproved.length ? `Not approved: ${names(unapproved)}.` : undefined, action: { label: 'Roll-ups', to: stepById('rollups').route } },
        { id: 'exported', label: 'Download the SAP file for each approved master', done: !!f.exportedAt, required: true, who: 'lead', detail: f.exportedAt ? `Last exported ${f.exportedAt.slice(0, 10)} (this browser).` : undefined },
      ];
    }
  }
}

export type StepState = 'done' | 'your-move' | 'waiting' | 'optional';

/**
 * Where a step stands for the signed-in person: done (every required item met), your move (something required is
 * theirs), or waiting on others (what's left belongs to someone else) — collaboration means a step can be finished
 * for you and still open for the team.
 */
export function stepState(reqs: Requirement[], role: WorkflowRole): { state: StepState; next?: Requirement } {
  const left = reqs.filter((r) => r.required && !r.done);
  if (!reqs.some((r) => r.required)) return { state: 'optional', next: reqs.find((r) => !r.done) };
  if (!left.length) return { state: 'done' };
  const mineLeft = left.find((r) => isMine(r, role));
  return mineLeft ? { state: 'your-move', next: mineLeft } : { state: 'waiting', next: left[0] };
}

/** Home's "what to do next": the first step on the role's path whose next required item is theirs. */
export function nextAction(role: WorkflowRole, f: WorkflowFacts): { step: WorkflowStep; req: Requirement } | undefined {
  const mine = role === 'contributor';
  for (const s of visibleSteps(role, f.expenseOnly)) {
    const st = stepState(requirements(s.id, f, mine), role);
    if (st.state === 'your-move' && st.next) return { step: s, req: st.next };
  }
  return undefined;
}
