/**
 * Rebuild a master from the latest published Volume & Price, in place.
 *
 * A master freezes its driver set into its baseline when it is built. When Volume & Price is republished, this lays
 * the newer set over the master's stored baseline (each unit's revenue rows with driver volume take volume × the new
 * price; cost of sales follows the master's own rule), saves it, and recalculates the results. It stays the same
 * plan — same id, assignments, submissions, applied changes and sign-off — so nothing downstream has to be redone.
 *
 * Limits: closed actual periods are untouched (as when built), and a revenue row the old set had but the new set
 * doesn't keeps the old set's value (the stored baseline no longer holds the basis underneath it).
 */
import { publishResults } from './actions';
import { unitTotals } from './actions';
import type { DetailMaps } from './detail';
import { unitOf } from './detail';
import { overlayDepreciation } from './depreciation';
import { inMasterScope, keptData, keptRows, overlayLoad, type CycleLoad, type LoadKind } from './loads';
import { assertNotFrozen } from './master';
import { runDax } from '@/services/financials/runDax';

import { glLeafOf, pairsFrom, scopePairsQuery } from './driverData';
import { overlayDrivers, type CogsRule, type DriverSetRec, type Married } from './drivers';
import type { History } from './history';
import { isReadOnly, type PlanBundle, type PlanRecord } from './model';
import type { PlanStore } from './store';

const LOAD_NAME: Record<LoadKind, string> = { depreciation: 'depreciation', opex: 'operating expenses' };

/**
 * Lays a cycle load (SAP depreciation, OpEx) over a master's rows for its GLs (open periods), saves the baseline and
 * recalculates, like a rebuild from Volume & Price. Same plan, assignments and submissions.
 */
export async function applyCycleLoad(p: {
  kind: LoadKind;
  store: PlanStore;
  user: string;
  bundle: PlanBundle;
  load: CycleLoad;
  cycleId: string;
  maps: DetailMaps;
  h: History;
  byUnit?: Map<string, History>;
  progress?: (msg: string) => void;
}): Promise<{ notes: string[]; ni: number | undefined; placed: number }> {
  const { store, user, bundle, load, maps, h } = p;
  const { plan } = bundle;
  if (isReadOnly(plan)) throw new Error(`“${plan.name}” is ${plan.status}: approved plans are read-only. Make a new version to change its ${LOAD_NAME[p.kind]}.`);
  const level = plan.settings.groupBy;
  if (!bundle.units || !level) throw new Error(`Only a master broken out by unit can take loaded ${LOAD_NAME[p.kind]}.`);
  if (load.fiscalYear !== plan.fiscalYear) throw new Error(`The ${LOAD_NAME[p.kind]} load is for FY${load.fiscalYear}; “${plan.name}” is FY${plan.fiscalYear}.`);
  await assertNotFrozen(store, plan);
  const sortOf = (node: string) => bundle.leaves.find((l) => l.node === node)?.sort ?? h.leaves.get(node)?.sort ?? h.modelLeaves.get(node)?.sort;

  p.progress?.(`Laying the ${LOAD_NAME[p.kind]} over the master…`);
  const overlay = p.kind === 'depreciation' ? overlayDepreciation : (x: Parameters<typeof overlayDepreciation>[0]) => overlayLoad({ ...x, what: 'operating expenses' });
  // Only company × profit center pairs in the master's scope (posted in the last three years): rows outside it
  // belong to another master even when they fall under the same org unit name.
  // A profit center with no postings yet (new) counts as in scope when its company is.
  const pairs = pairsFrom(await runDax(scopePairsQuery(plan.scope, [plan.fiscalYear - 2, plan.fiscalYear - 1, plan.fiscalYear])));
  const inScope = load.rows.filter((x) => inMasterScope(pairs, x.companyCode, x.profitCenter));
  const glLeaf = glLeafOf(maps, plan.granularity, sortOf);
  const unitOfPair = (company: string, pc: string) => unitOf(level, { company, pc, gl: '' }, maps);
  // Other accounts on the same plan rows (e.g. amortization beside GL 5209201 on the D&A line) keep their current
  // plan amounts: taken from the master's stored detail, and kept with the load so the spread puts them back.
  const kept = keptRows(await store.getDetail(plan.id), inScope, glLeaf, unitOfPair);
  const r = overlay({
    units: bundle.units,
    rows: [...inScope, ...kept],
    glLeaf,
    unitOf: unitOfPair,
    actualsThrough: plan.actualsThrough,
  });
  await store.saveData(plan.id, keptData(p.kind), kept);
  const { leaves, baseline } = unitTotals(r.units);
  p.progress?.('Saving the new baseline…');
  await store.replaceBaseline(plan.id, leaves, baseline);
  await store.saveData(plan.id, 'units', r.units);
  const stamp = new Date().toISOString();
  const settings = { ...plan.settings, [p.kind]: { cycleId: p.cycleId, loadedAt: load.loadedAt, fileName: load.fileName } };
  await store.updatePlan(plan.id, { settings, updatedAt: stamp, updatedBy: user });
  await store.addAudit(plan.id, {
    action: p.kind,
    detail: `${p.kind === 'opex' ? 'OpEx' : 'Depreciation'} from “${load.fileName}” (loaded ${load.loadedAt.slice(0, 10)}): ${Math.round(r.placed).toLocaleString()} in open periods. ${r.notes.join(' ')}`.slice(0, 1000),
    actor: user,
    at: stamp,
  });

  p.progress?.('Recalculating the results…');
  const next: PlanBundle = { ...bundle, plan: { ...plan, settings, updatedAt: stamp, updatedBy: user }, leaves, baseline, units: r.units };
  const { ni, detail } = await publishResults(store, next, h, user, bundle.assumptions, p.byUnit, p.progress);
  const notes = [...r.notes];
  if (detail.error) notes.push(`The profit center / GL detail wasn't rewritten (${detail.error}); the next save writes it.`);
  return { notes, ni, placed: r.placed };
}

/** The newest published set of the master's year, when it isn't the one the master was built from. */
export function newerDriverSet(plan: PlanRecord, sets: DriverSetRec[]): DriverSetRec | undefined {
  const latest = sets
    .filter((s) => s.fiscalYear === plan.fiscalYear && s.status === 'published')
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))[0];
  return latest && latest.id !== plan.settings.drivers?.setId ? latest : undefined;
}

export async function rebuildFromDrivers(p: {
  store: PlanStore;
  user: string;
  bundle: PlanBundle;
  set: DriverSetRec;
  rows: Married[];
  maps: DetailMaps;
  h: History;
  byUnit?: Map<string, History>;
  progress?: (msg: string) => void;
}): Promise<{ notes: string[]; ni: number | undefined }> {
  const { store, user, bundle, set, rows, maps, h } = p;
  const { plan } = bundle;
  if (isReadOnly(plan)) throw new Error(`“${plan.name}” is ${plan.status}: approved plans are read-only. Make a new version to rebuild it.`);
  const level = plan.settings.groupBy;
  if (!bundle.units || !level) throw new Error('Only a master broken out by unit can be rebuilt from Volume & Price.');
  await assertNotFrozen(store, plan);
  const cogs: CogsRule = plan.settings.drivers?.cogs ?? { method: 'hold' };
  const sortOf = (node: string) => bundle.leaves.find((l) => l.node === node)?.sort ?? h.leaves.get(node)?.sort ?? h.modelLeaves.get(node)?.sort;

  p.progress?.('Laying the new Volume & Price over the master…');
  const r = overlayDrivers({
    rows,
    glLeaf: glLeafOf(maps, plan.granularity, sortOf),
    unitOf: (company, pc) => unitOf(level, { company, pc, gl: '' }, maps),
    leaves: bundle.leaves,
    values: bundle.baseline,
    units: bundle.units,
    cogs,
    actualsThrough: plan.actualsThrough,
  });
  const units = r.units!;
  const { leaves, baseline } = unitTotals(units);

  p.progress?.('Saving the new baseline…');
  await store.replaceBaseline(plan.id, leaves, baseline);
  await store.saveData(plan.id, 'units', units);
  const stamp = new Date().toISOString();
  const settings = { ...plan.settings, drivers: { setId: set.id, setName: set.name, cogs } };
  await store.updatePlan(plan.id, { settings, updatedAt: stamp, updatedBy: user });
  const from = plan.settings.drivers?.setName ? `“${plan.settings.drivers.setName}”` : 'the basis revenue';
  await store.addAudit(plan.id, { action: 'drivers', detail: `Rebuilt from Volume & Price “${set.name}” (was ${from}). ${r.notes.join(' ')}`.slice(0, 1000), actor: user, at: stamp });

  p.progress?.('Recalculating the results…');
  const next: PlanBundle = { ...bundle, plan: { ...plan, settings, updatedAt: stamp, updatedBy: user }, leaves, baseline, units };
  const { ni, detail } = await publishResults(store, next, h, user, bundle.assumptions, p.byUnit, p.progress);
  const notes = [...r.notes];
  if (detail.error) notes.push(`The profit center / GL detail wasn't rewritten (${detail.error}); the next save writes it.`);
  return { notes, ni };
}
