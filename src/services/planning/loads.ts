/**
 * Cycle input loads (depreciation, OpEx) laid over master plans. A load is company × profit center × GL rows for
 * the cycle's year (DetailRow, app statement sign), stored in PlanData under the cycle's id. Applying it sets each
 * unit's plan rows for those GLs to the loaded amounts in open periods, and the detail spread then takes the load's
 * own company × profit center × GL mix for those rows.
 */
import type { DetailRow } from './detail';
import type { GlLeaf } from './drivers';
import type { Series } from './history';
import type { PlanUnits } from './model';

export type LoadKind = 'depreciation' | 'opex';

/** A stored load (PlanData `kind` under the cycle id). */
export interface CycleLoad {
  fileName: string;
  loadedBy: string;
  loadedAt: string;
  fiscalYear: number;
  rows: DetailRow[];
}

export interface LoadOverlay {
  units: PlanUnits;
  /** Loaded amount placed on this master's units (open periods). */
  placed: number;
  notes: string[];
}

const zeros = (): Series => Array.from({ length: 12 }, () => 0);

/**
 * Sets each unit's plan rows (the leaves the load's GLs map to) to the load's amounts for the unit's profit
 * centers, in open periods. Units with nothing loaded keep their basis (a wrong mapping then shows as a difference
 * instead of wiping the line out). Rows of profit centers outside the master belong to other masters.
 */
export function overlayLoad(input: {
  units: PlanUnits;
  rows: DetailRow[];
  glLeaf: GlLeaf;
  unitOf: (company: string, pc: string) => string;
  actualsThrough: number;
  what: string;
}): LoadOverlay {
  const { rows, glLeaf, actualsThrough: cut } = input;
  const keys = new Set(input.units.units.map((u) => u.key));
  const byUnit = new Map<string, Map<string, { def: { node: string; label: string; sort: number }; s: Series }>>();
  const unmapped = new Set<string>();
  for (const r of rows) {
    const u = input.unitOf(r.companyCode, r.profitCenter);
    if (!keys.has(u)) continue;
    const leaf = glLeaf(r.glAccount);
    if (!leaf) {
      unmapped.add(r.glAccount);
      continue;
    }
    const m = byUnit.get(u) ?? new Map();
    const t = m.get(leaf.node) ?? { def: leaf, s: zeros() };
    r.values.forEach((v, i) => (t.s[i] += v));
    m.set(leaf.node, t);
    byUnit.set(u, m);
  }
  const units: PlanUnits = { ...input.units, leaves: { ...input.units.leaves }, baseline: { ...input.units.baseline } };
  let placed = 0;
  const touched = new Set<string>();
  for (const [u, m] of byUnit) {
    const leaves = [...(units.leaves[u] ?? [])];
    const base = { ...(units.baseline[u] ?? {}) };
    for (const [node, { def, s }] of m) {
      touched.add(node);
      if (!leaves.some((l) => l.node === node)) leaves.push({ node, label: def.label, sort: def.sort });
      const v = [...(base[node] ?? zeros())];
      for (let i = cut; i < 12; i++) {
        v[i] = Math.round(s[i] * 100) / 100;
        placed += v[i];
      }
      base[node] = v;
    }
    units.leaves[u] = leaves;
    units.baseline[u] = base;
  }
  const notes: string[] = [];
  if (unmapped.size) notes.push(`${unmapped.size} GL account(s) aren’t in the model’s income statement and were left out: ${[...unmapped].slice(0, 6).join(', ')}.`);
  const missing = input.units.units.filter(
    (u) => !byUnit.has(u.key) && [...touched].some((n) => Math.abs((input.units.baseline[u.key]?.[n] ?? []).reduce((a, b) => a + b, 0)) >= 0.5)
  );
  if (missing.length)
    notes.push(`${missing.length} unit(s) have ${input.what} in the basis but nothing in the load, so they keep the basis: ${missing.slice(0, 6).map((u) => u.label).join(', ')}${missing.length > 6 ? ', …' : ''}.`);
  if (!byUnit.size) notes.push('None of the load’s profit centers are in this master.');
  return { units, placed, notes };
}

/**
 * Whether a load row belongs to a master: its company × profit center has postings in the master's scope (`pairs`,
 * "company|pc"), or — a profit center with no postings yet — its company does.
 */
export function inMasterScope(pairs: Set<string>, company: string, pc: string): boolean {
  if (pairs.has(`${company}|${pc}`)) return true;
  for (const k of pairs) if (k.slice(0, k.indexOf('|')) === company) return true;
  return false;
}

/** PlanData name of the rows kept beside a load on a master. */
export const keptData = (kind: LoadKind) => `${kind}Kept`;

/**
 * Detail rows on the plan rows a load replaces (same unit and plan leaf) whose GL the load doesn't have — e.g.
 * amortization GLs on a D&A line loaded from GL 5209201 only. They're laid over with the load at their current
 * amounts so replacing the line doesn't drop them.
 */
export function keptRows(current: DetailRow[], load: DetailRow[], glLeaf: GlLeaf, unitOf: (company: string, pc: string) => string): DetailRow[] {
  const touched = new Set<string>();
  const loadedGl = new Set<string>();
  for (const r of load) {
    const leaf = glLeaf(r.glAccount);
    if (!leaf) continue;
    touched.add(`${unitOf(r.companyCode, r.profitCenter)}\u0001${leaf.node}`);
    loadedGl.add(r.glAccount);
  }
  return current.filter((r) => {
    if (!r.profitCenter || loadedGl.has(r.glAccount)) return false;
    const leaf = glLeaf(r.glAccount);
    return !!leaf && touched.has(`${unitOf(r.companyCode, r.profitCenter)}\u0001${leaf.node}`);
  });
}

/** The load as detail mix for the spread: plan row → detail key → amounts. */
export function loadMix(
  rows: DetailRow[],
  glLeaf: GlLeaf,
  rowOf: (company: string, pc: string, node: string) => string | null,
  keyOf: (company: string, pc: string, gl: string) => string
): Map<string, Map<string, Series>> {
  const out = new Map<string, Map<string, Series>>();
  for (const r of rows) {
    const leaf = glLeaf(r.glAccount);
    if (!leaf) continue;
    const parent = rowOf(r.companyCode, r.profitCenter, leaf.node);
    if (!parent) continue;
    const m = out.get(parent) ?? new Map<string, Series>();
    const k = keyOf(r.companyCode, r.profitCenter, r.glAccount);
    const t = m.get(k) ?? zeros();
    r.values.forEach((v, i) => (t[i] += v));
    m.set(k, t);
    out.set(parent, m);
  }
  return out;
}
