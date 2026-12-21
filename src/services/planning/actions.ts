/**
 * Plan lifecycle: create, duplicate, version, forecast (Actual + Plan),
 * scenario, status and cutoff changes, delete. Every change is written to
 * the store and to the plan's audit trail.
 */
import { computeBaseline, type BaselineMethod, type BaselineParams } from './baseline';
import { closedIn, type History, type Series } from './history';
import {
  calculate,
  groupedTotal,
  newId,
  resultRows,
  unitAssumptions,
  unitBundle,
  unitResultRows,
  type PlanBundle,
  type PlanKind,
  type PlanRecord,
  type PlanScope,
  type PlanStatus,
  type PlanUnits,
  type StatementChoice,
} from './model';
import { emptyHistory } from './history';
import { unitPrefix, type OrgLevel } from './org';
import type { Assumption, PlanSettings } from './engine';
import type { PlanStore } from './store';
import { DETAIL_SPREADS, detailKey, LEAF_SEP, loadDetailHistory, spreadPlan, unitOf, type DetailRow } from './detail';
import { inMasterScope, keptData, loadMix, type CycleLoad } from './loads';
import { assertCycleOpen } from './workflow';
import { driverDetail, rowFor } from './drivers';
import { glLeafOf, loadDriverSet } from './driverData';
import type { Tree } from './structure';
import type { PlanOutput } from './engine';
import type { LeafDef } from './structure';

export interface NewPlanInput {
  name: string;
  description?: string;
  kind: PlanKind;
  fiscalYear: number;
  startPeriod: number;
  endPeriod: number;
  statement: StatementChoice;
  granularity: 'line' | 'account';
  scope: PlanScope;
  scopeLabel: string;
  baselineMethod: BaselineMethod;
  baselineParams: BaselineParams;
  settings: PlanSettings;
}

const now = () => new Date().toISOString();

/** Plannable leaves of a history for a statement choice. */
export function leavesFor(h: History, statement: StatementChoice, includeModel = false): LeafDef[] {
  const all = new Map(h.leaves);
  // Accounts with only model Budget / Plan values (e.g. "Cost Of Sales (Budget)") join when the baseline comes from the model.
  if (includeModel) for (const [k, l] of h.modelLeaves) if (!all.has(k)) all.set(k, l);
  return [...all.values()].filter((l) => (l.node.startsWith('bs:') ? statement !== 'pnl' : statement !== 'bs'));
}

/** What happened to the company × profit center × GL detail on a save. */
export interface DetailStatus {
  rows: number;
  /** Plan rows with no history to spread by (kept whole as one unallocated row each). */
  unallocated: string[];
  error?: string;
}

/**
 * Calculates and stores a plan's results and headline net income, then its company × profit center × GL detail
 * (PlanDetail). A broken-out plan stores its grand total as PlanResult rows (so lists and comparisons read it like
 * any plan) and each unit's lines and subtotals as the "unitResults" payload. A detail failure doesn't undo the save:
 * it is reported (and recorded in the plan's history) and the next save writes the detail again.
 */
export async function publishResults(
  store: PlanStore,
  bundle: PlanBundle,
  h: History,
  user: string,
  assumptions = bundle.assumptions,
  byUnit?: Map<string, History>,
  progress?: (msg: string) => void
): Promise<{ ni: number | undefined; detail: DetailStatus }> {
  const { tree, out } = calculate(bundle, h, assumptions, byUnit);
  if (bundle.units) {
    const total = groupedTotal(bundle, out);
    await store.saveResults(bundle.plan.id, resultRows(total.tree, total.out));
    await store.saveData(bundle.plan.id, 'unitResults', unitResultRows(out));
    // Every unit's own values: a master plan rebuilds its totals from them when one unit's contribution is applied.
    await store.saveData(bundle.plan.id, 'unitValues', unitValueRows(tree, out));
  } else await store.saveResults(bundle.plan.id, resultRows(tree, out));
  const ni = out.pl ? out.pl.niat.reduce((a, b) => a + b, 0) : undefined;
  await store.updatePlan(bundle.plan.id, { netIncome: ni, updatedAt: now(), updatedBy: user });
  const detail = await publishDetail(store, bundle, h.lastClosed, tree, out, user, progress);
  return { ni, detail };
}

/** Every node of each unit (prefix taken off), from a broken-out plan's calculated output: the "unitValues" payload. */
export function unitValueRows(tree: Tree, out: PlanOutput): Record<string, Record<string, Series>> {
  const res: Record<string, Record<string, Series>> = {};
  for (const u of tree.units ?? []) {
    const unit = u.key.slice(0, -unitPrefix('').length);
    const r: Record<string, Series> = {};
    for (const [k, v] of out.values) if (k.startsWith(u.key) && k !== u.key) r[k.slice(u.key.length)] = v;
    res[unit] = r;
  }
  return res;
}

/**
 * Spreads a calculated plan to company × profit center × GL rows and stores them, replacing the previous ones — or,
 * with `replacePrefix` ("unit§"), only that unit's.
 */
export async function publishDetail(
  store: PlanStore,
  bundle: Pick<PlanBundle, 'plan'>,
  lastClosed: number,
  tree: Tree,
  out: PlanOutput,
  user: string,
  progress?: (msg: string) => void,
  replacePrefix?: string
): Promise<DetailStatus> {
  const { plan } = bundle;
  if (plan.statement === 'bs') return { rows: 0, unallocated: [] };
  try {
    progress?.('Reading the model by company, profit center and GL account…');
    const { history, maps } = await loadDetailHistory(plan, lastClosed, progress);
    const values = new Map<string, Series>();
    const labels = new Map<string, string>();
    for (const leaf of tree.leaves) {
      if (leaf.includes('bs:')) continue;
      const v = out.values.get(leaf);
      if (v) values.set(leaf, v);
      labels.set(leaf, tree.nodes.get(leaf)?.label ?? leaf);
    }
    // A saved budget or plan as the basis: its own stored detail is the mix, matched by company / profit center / GL.
    const prm = plan.baselineParams;
    let sourceDetail: Map<string, Series> | undefined;
    if ((plan.baselineMethod === 'existing-plan' || plan.baselineMethod === 'actual-plan') && !prm.model && prm.sourcePlanId) {
      const byKey = new Map<string, Series>();
      for (const d of await store.getDetail(prm.sourcePlanId)) {
        const k = detailKey({ company: d.companyCode, pc: d.profitCenter, gl: d.glAccount });
        const t = byKey.get(k) ?? Array.from({ length: 12 }, () => 0);
        d.values.forEach((x, i) => (t[i] += x));
        byKey.set(k, t);
      }
      sourceDetail = new Map();
      for (const k of history.leaves.keys()) {
        const v = byKey.get(k.slice(k.indexOf(LEAF_SEP) + 1));
        if (v) sourceDetail.set(k, v);
      }
    }
    // Revenue (and cost-deck cost) rows built from volume × price drivers spread by the drivers' own mix.
    let driverRows: Map<string, Map<string, Series>> | undefined;
    const drv = plan.settings.drivers;
    if (drv) {
      progress?.('Reading the volume × price drivers…');
      const { result } = await loadDriverSet(store, drv.setId);
      const level = plan.settings.groupBy;
      driverRows = driverDetail(
        result.rows,
        glLeafOf(maps, plan.granularity),
        drv.cogs,
        (company, pc, node) => rowFor(level ? unitOf(level, { company, pc, gl: '' }, maps) : null, node),
        (company, pc, gl) => detailKey({ company, pc, gl })
      );
    }
    // D&A laid over from the cycle's SAP depreciation load spreads by the load's own profit center mix.
    for (const kind of ['depreciation', 'opex'] as const) {
      const dep = plan.settings[kind];
      if (!dep) continue;
      progress?.(`Reading the ${kind === 'opex' ? 'OpEx' : 'depreciation'} load…`);
      const load = await store.getCycleData<CycleLoad>(dep.cycleId, kind);
      // Only the load the plan's values came from: a newer upload isn't used until it's applied.
      if (load && load.loadedAt === dep.loadedAt) {
        const level = plan.settings.groupBy;
        // Rows of company × profit center pairs in the master's scope only (another master's otherwise).
        const pairs = new Set([...history.leaves.keys()].map((k) => k.slice(k.indexOf(LEAF_SEP) + 1).split('\u0001').slice(0, 2).join('|')));
        const kept = (await store.getData<DetailRow[]>(plan.id, keptData(kind))) ?? [];
        const mix = loadMix(
          [...load.rows.filter((r) => inMasterScope(pairs, r.companyCode, r.profitCenter)), ...kept],
          glLeafOf(maps, plan.granularity),
          (company, pc, node) => rowFor(level ? unitOf(level, { company, pc, gl: '' }, maps) : null, node),
          (company, pc, gl) => detailKey({ company, pc, gl })
        );
        driverRows ??= new Map();
        for (const [parent, m] of mix) {
          if (!values.has(parent)) continue;
          // Merged with a mix already on the row (Volume & Price, the other load), not replacing it.
          const have = driverRows.get(parent);
          if (!have) driverRows.set(parent, m);
          else for (const [k, s] of m) have.set(k, (have.get(k) ?? Array.from({ length: 12 }, () => 0)).map((v, i) => v + s[i]));
        }
      }
    }
    const res = spreadPlan({ plan, values, labels, detail: history, maps, sourceDetail, driverDetail: driverRows });
    if (replacePrefix) await store.replaceDetail(plan.id, res.rows, replacePrefix, progress);
    else await store.saveDetail(plan.id, res.rows, progress);
    const how = DETAIL_SPREADS.find((d) => d.value === (plan.settings.detailSpread ?? 'baseline'))?.label.toLowerCase();
    await store.addAudit(plan.id, {
      action: 'detail',
      detail: `${res.rows.length.toLocaleString()} company × profit center × GL rows, spread by ${how}${res.unallocated.length ? `; unallocated (no history): ${res.unallocated.slice(0, 10).join(', ')}${res.unallocated.length > 10 ? ` and ${res.unallocated.length - 10} more` : ''}` : ''}`,
      actor: user,
      at: now(),
    });
    return { rows: res.rows.length, unallocated: res.unallocated };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await store.addAudit(plan.id, { action: 'detail failed', detail: error.slice(0, 1000), actor: user, at: now() }).catch(() => undefined);
    return { rows: 0, unallocated: [], error };
  }
}

/** A calculated plan used as a baseline source (Existing plan, Actual + Plan). */
export interface SourcePlan {
  values: Map<string, Series>;
  leaves: LeafDef[];
}

/** Calculated leaf values of a stored plan, for use as another plan's baseline. */
export function sourceOf(bundle: PlanBundle, h: History, byUnit?: Map<string, History>): SourcePlan {
  if (bundle.units) {
    // A broken-out plan as a source: its grand total by account.
    const { out } = calculate(bundle, h, bundle.assumptions, byUnit);
    const total = groupedTotal(bundle, out);
    return {
      values: new Map(total.tree.leaves.map((l) => [l, total.out.values.get(l)!])),
      leaves: total.tree.leaves.map((l) => bundle.leaves.find((x) => x.node === l) ?? { node: l, label: total.tree.nodes.get(l)!.label, sort: 9999 }),
    };
  }
  const { tree, out } = calculate(bundle, h);
  return {
    values: new Map(tree.leaves.map((l) => [l, out.values.get(l)!])),
    leaves: tree.leaves.map((l) => bundle.leaves.find((x) => x.node === l) ?? { node: l, label: tree.nodes.get(l)!.label, sort: 9999 }),
  };
}

/** Plannable leaves plus any account only the source plan has. */
export function planLeaves(h: History, statement: StatementChoice, source?: SourcePlan, includeModel = false): LeafDef[] {
  const leaves = leavesFor(h, statement, includeModel);
  for (const l of source?.leaves ?? []) if (!leaves.some((x) => x.node === l.node) && (l.node.startsWith('bs:') ? statement !== 'pnl' : statement !== 'bs')) leaves.push(l);
  return leaves;
}

/**
 * Per-unit leaves and baselines of a broken-out plan, from each unit's own
 * history. Units with no baseline and no plan-year activity are left out.
 */
export function buildUnits(
  level: OrgLevel,
  byUnit: Map<string, History>,
  method: BaselineMethod,
  params: BaselineParams,
  fy: number,
  sources?: Map<string, SourcePlan>
): PlanUnits {
  const units: PlanUnits = { level, units: [], leaves: {}, baseline: {} };
  for (const unit of [...byUnit.keys()].sort((a, b) => a.localeCompare(b))) {
    const h = byUnit.get(unit)!;
    const source = sources?.get(unit);
    const leaves = planLeaves(h, 'pnl', source, !!params.model);
    const { values } = computeBaseline(method, params, h, fy, leaves.map((l) => l.node), source?.values);
    const any = [...values.values()].some((v) => v.some((x) => Math.abs(x) > 0.005)) || [...h.act.values()].some((m) => m.get(fy)?.some((x) => Math.abs(x) > 0.005));
    if (!any) continue;
    units.units.push({ key: unit, label: unit });
    units.leaves[unit] = leaves;
    units.baseline[unit] = Object.fromEntries(values);
  }
  return units;
}

/** The plan-level (total) leaves and baseline of a broken-out plan: every unit's accounts, summed. */
export function unitTotals(units: PlanUnits): { leaves: LeafDef[]; baseline: Map<string, Series> } {
  const leaves = new Map<string, LeafDef>();
  const baseline = new Map<string, Series>();
  for (const u of units.units) {
    for (const l of units.leaves[u.key] ?? []) if (!leaves.has(l.node)) leaves.set(l.node, l);
    for (const [k, v] of Object.entries(units.baseline[u.key] ?? {})) {
      const t = baseline.get(k) ?? Array.from({ length: 12 }, () => 0);
      v.forEach((x, i) => (t[i] = Math.round((t[i] + x) * 100) / 100));
      baseline.set(k, t);
    }
  }
  return { leaves: [...leaves.values()], baseline };
}

/** Writes a new plan: header, (total) baseline, assumptions and, for a broken-out plan, the per-unit data. */
export async function storeNewPlan(store: PlanStore, plan: PlanRecord, leaves: LeafDef[], baseline: Map<string, Series>, assumptions: Assumption[], units?: PlanUnits) {
  await store.createPlan(plan, leaves, baseline, assumptions);
  if (units) await store.saveData(plan.id, 'units', units);
}

/** Creates a plan from a baseline method; `source` is the calculated plan behind Existing plan / Actual + Plan. */
export async function createPlan(store: PlanStore, user: string, input: NewPlanInput, h: History, source?: SourcePlan): Promise<PlanRecord> {
  const leaves = planLeaves(h, input.statement, source, !!input.baselineParams.model);
  const { values, notes } = computeBaseline(input.baselineMethod, input.baselineParams, h, input.fiscalYear, leaves.map((l) => l.node), source?.values);
  const id = newId();
  const stamp = now();
  const plan: PlanRecord = {
    ...input,
    id,
    status: 'draft',
    // Only actuals of the plan's own year are locked; another year's actuals are just a starting point.
    actualsThrough:
      input.baselineMethod === 'actual-plan' && (input.baselineParams.sourceYear ?? input.fiscalYear) === input.fiscalYear
        ? Math.min(input.baselineParams.cutoff ?? closedIn(h, input.fiscalYear), closedIn(h, input.fiscalYear))
        : 0,
    sourcePlanId: input.baselineParams.sourcePlanId,
    familyId: id,
    version: 1,
    locked: false,
    createdBy: user,
    createdAt: stamp,
    updatedBy: user,
    updatedAt: stamp,
  };
  await store.createPlan(plan, leaves, values, []);
  await store.addAudit(id, { action: 'created', detail: [`Baseline: ${input.baselineMethod}`, ...notes].join(' '), actor: user, at: stamp });
  await publishResults(store, { plan, leaves, baseline: values, assumptions: [], audit: [] }, h, user);
  return plan;
}

export type CopyMode = 'duplicate' | 'version' | 'scenario' | 'forecast';

/**
 * Copies a plan:
 * - duplicate / version: same baseline and active assumptions (a version stays in the plan's family);
 * - scenario: a scenario whose baseline is the plan's calculated result;
 * - forecast: Actual + Plan — actuals through the last closed period, then the plan's result.
 * The source plan is never changed.
 */
export async function copyPlan(
  store: PlanStore,
  user: string,
  src: PlanBundle,
  h: History,
  mode: CopyMode,
  name: string,
  description?: string,
  byUnit?: Map<string, History>
): Promise<PlanRecord> {
  const id = newId();
  const stamp = now();
  const s = src.plan;
  let baseline = src.baseline;
  let leaves = src.leaves;
  let assumptions: Assumption[] = src.assumptions.filter((a) => !a.removedAt).map((a) => ({ ...a, id: newId() }));
  let kind: PlanKind = s.kind;
  let actualsThrough = s.actualsThrough;
  let baselineMethod: BaselineMethod = s.baselineMethod;
  let baselineParams: BaselineParams = s.baselineParams;

  let units = src.units;
  if (units && (mode === 'scenario' || mode === 'forecast')) {
    // Broken out: each unit becomes its own snapshot, from its own calculated plan and history.
    const active = src.assumptions.filter((a) => !a.removedAt);
    const sources = new Map<string, SourcePlan>();
    for (const u of units.units) sources.set(u.key, sourceOf({ ...unitBundle(src, u.key), assumptions: unitAssumptions(active, u.key) }, byUnit?.get(u.key) ?? emptyHistory(h.lastClosed)));
    const cutoff = closedIn(h, s.fiscalYear);
    const next: PlanUnits = { level: units.level, units: units.units, leaves: {}, baseline: {} };
    for (const u of units.units) {
      const srcU = sources.get(u.key)!;
      next.leaves[u.key] = srcU.leaves;
      next.baseline[u.key] =
        mode === 'scenario'
          ? Object.fromEntries(srcU.values)
          : Object.fromEntries(computeBaseline('actual-plan', { cutoff, sourcePlanId: s.id }, byUnit?.get(u.key) ?? emptyHistory(h.lastClosed), s.fiscalYear, srcU.leaves.map((l) => l.node), srcU.values).values);
    }
    units = next;
    ({ leaves, baseline } = unitTotals(units));
    assumptions = mode === 'scenario' ? active.filter((a) => a.kind === 'driver').map((a) => ({ ...a, id: newId() })) : [];
    kind = mode === 'scenario' ? 'scenario' : 'forecast';
    baselineMethod = mode === 'scenario' ? 'existing-plan' : 'actual-plan';
    baselineParams = mode === 'scenario' ? { sourcePlanId: s.id } : { cutoff, sourcePlanId: s.id };
    if (mode === 'forecast') actualsThrough = cutoff;
  } else if (mode === 'scenario' || mode === 'forecast') {
    const source = sourceOf(src, h);
    const result = source.values;
    leaves = source.leaves;
    // A scenario keeps the plan's margin / ratio drivers: they are dependency rules (e.g. GM% holds when revenue
    // changes), not values, so they stay in force on the snapshot. A forecast keeps none: its open periods must
    // equal the plan's values, and a full-year driver would rework them around the new actuals.
    assumptions = mode === 'scenario' ? src.assumptions.filter((a) => !a.removedAt && a.kind === 'driver').map((a) => ({ ...a, id: newId() })) : [];
    if (mode === 'scenario') {
      kind = 'scenario';
      baseline = result;
      baselineMethod = 'existing-plan';
      baselineParams = { sourcePlanId: s.id };
    } else {
      kind = 'forecast';
      const cutoff = closedIn(h, s.fiscalYear);
      baseline = computeBaseline('actual-plan', { cutoff, sourcePlanId: s.id }, h, s.fiscalYear, leaves.map((l) => l.node), result).values;
      baselineMethod = 'actual-plan';
      baselineParams = { cutoff, sourcePlanId: s.id };
      actualsThrough = cutoff;
    }
  }

  const plan: PlanRecord = {
    ...s,
    id,
    name,
    description,
    kind,
    status: 'draft',
    locked: false,
    actualsThrough,
    baselineMethod,
    baselineParams,
    sourcePlanId: s.id,
    familyId: mode === 'version' ? s.familyId : id,
    version: mode === 'version' ? s.version + 1 : 1,
    createdBy: user,
    createdAt: stamp,
    updatedBy: user,
    updatedAt: stamp,
  };
  await storeNewPlan(store, plan, leaves, baseline, assumptions, units);
  const what = { duplicate: 'Duplicated from', version: `Version ${plan.version} of`, scenario: 'Scenario built from', forecast: 'Actual + Plan forecast from' }[mode];
  await store.addAudit(id, { action: mode === 'version' ? 'versioned' : 'created', detail: `${what} “${s.name}” (v${s.version}).`, actor: user, at: stamp });
  await store.addAudit(s.id, { action: 'copied', detail: `${mode} → “${name}”.`, actor: user, at: stamp });
  await publishResults(store, { plan, leaves, baseline, assumptions, audit: [], units }, h, user, assumptions, byUnit);
  return plan;
}

export async function setStatus(store: PlanStore, user: string, plan: PlanRecord, status: PlanStatus): Promise<void> {
  await assertCycleOpen(store, plan);
  const stamp = now();
  await store.updatePlan(plan.id, { status, locked: status === 'approved' || status === 'archived', updatedAt: stamp, updatedBy: user });
  await store.addAudit(plan.id, { action: 'status', detail: `${plan.status} → ${status}`, actor: user, at: stamp });
}

export async function renamePlan(store: PlanStore, user: string, plan: PlanRecord, name: string, description?: string): Promise<void> {
  await assertCycleOpen(store, plan);
  const stamp = now();
  await store.updatePlan(plan.id, { name, description, updatedAt: stamp, updatedBy: user });
  await store.addAudit(plan.id, { action: 'renamed', detail: `“${plan.name}” → “${name}”`, actor: user, at: stamp });
}

/** Actual + Plan: move the actuals cutoff (e.g. to the newly closed period). Planned values are kept for the open periods. */
export async function setCutoff(store: PlanStore, user: string, bundle: PlanBundle, h: History, cutoff: number, byUnit?: Map<string, History>): Promise<void> {
  await assertCycleOpen(store, bundle.plan);
  const stamp = now();
  const c = Math.max(0, Math.min(cutoff, closedIn(h, bundle.plan.fiscalYear)));
  await store.updatePlan(bundle.plan.id, { actualsThrough: c, updatedAt: stamp, updatedBy: user });
  await store.addAudit(bundle.plan.id, { action: 'cutoff', detail: `Actuals through P${String(bundle.plan.actualsThrough).padStart(2, '0')} → P${String(c).padStart(2, '0')}`, actor: user, at: stamp });
  await publishResults(store, { ...bundle, plan: { ...bundle.plan, actualsThrough: c } }, h, user, bundle.assumptions, byUnit);
}

export async function saveSettings(store: PlanStore, user: string, plan: PlanRecord, settings: PlanSettings): Promise<void> {
  await assertCycleOpen(store, plan);
  const stamp = now();
  await store.updatePlan(plan.id, { settings, updatedAt: stamp, updatedBy: user });
  await store.addAudit(plan.id, { action: 'settings', detail: JSON.stringify(settings), actor: user, at: stamp });
}
