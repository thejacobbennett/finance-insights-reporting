/**
 * Basis by line: the plan's basis (prior-year actuals, an N-year average, the current budget or plan …) applies to
 * the whole income statement unless a line says otherwise — e.g. G&A on a 3-year average while revenue takes the
 * current budget. Overrides are kept per statement line (PLAN_LINES) as Builder basis keys (specKey), in
 * PlanSettings.lineBasis, and applied when the plan is built: after the plan's own basis, before Volume & Price and
 * the cycle's OpEx / depreciation loads, which still win on their lines.
 *
 * A saved plan can't be a line's basis (its values come from that plan, not the history); those keys are ignored.
 */
import { computeBaseline } from './baseline';
import { basisBaseline, parseSpec } from './builder';
import type { History, Series } from './history';
import type { PlanUnits } from './model';
import { splitUnit } from './org';
import type { BaseKey } from '@/services/analysis/model';

export type LineBasis = Partial<Record<BaseKey, string>>;

/** The statement line a plan row belongs to ("opex:1OPERSAL" → opex, "Unit§ga" → ga). */
export const lineOfNode = (node: string) => splitUnit(node).node.split(':')[0] as BaseKey;

/** The override for a line, as a basis method (undefined: the plan's own basis). */
function methodFor(key: string | undefined) {
  if (!key || key.startsWith('saved:')) return undefined;
  return basisBaseline(parseSpec(key));
}

/** Replaces the overridden lines' values with their own basis, from the same history. */
export function applyLineBasis(values: Map<string, Series>, nodes: string[], lineBasis: LineBasis | undefined, h: History, fy: number): Map<string, Series> {
  if (!lineBasis || !Object.values(lineBasis).some(Boolean)) return values;
  const out = new Map(values);
  for (const [line, key] of Object.entries(lineBasis) as [BaseKey, string][]) {
    const m = methodFor(key);
    if (!m) continue;
    const rows = nodes.filter((n) => lineOfNode(n) === line);
    if (!rows.length) continue;
    const v = computeBaseline(m.method, m.params, h, fy, rows).values;
    for (const n of rows) out.set(n, v.get(n) ?? Array.from({ length: 12 }, () => 0));
  }
  return out;
}

/** The same for a broken-out plan: each unit from its own history. */
export function applyLineBasisToUnits(units: PlanUnits, byUnit: Map<string, History>, lineBasis: LineBasis | undefined, fy: number): PlanUnits {
  if (!lineBasis || !Object.values(lineBasis).some(Boolean)) return units;
  const baseline: PlanUnits['baseline'] = {};
  for (const u of units.units) {
    const h = byUnit.get(u.key);
    const cur = new Map(Object.entries(units.baseline[u.key] ?? {}));
    baseline[u.key] = h ? Object.fromEntries(applyLineBasis(cur, (units.leaves[u.key] ?? []).map((l) => l.node), lineBasis, h, fy)) : Object.fromEntries(cur);
  }
  return { ...units, baseline };
}
