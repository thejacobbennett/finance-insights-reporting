/**
 * Drilling the Unit Economics page from the slicer scope down to one plant, along the Summit Ridge PC Standard
 * Hierarchy: Company → Division (level 3; for Summit Ridge Asphalt & Emulsions the product lines: asphalt,
 * polymer, emulsion, Summit Ridge Armor) → Rollup (level 4) → Plant (the profit center). The model has no
 * product dimension, so the divisions are as close to product as the volume goes.
 *
 * A drill narrows the scope: every tab then shows the node, and the breakdowns split it by the next level
 * that actually splits it (levels with one member, or whose members are single plants, are skipped).
 */
import { aggregate, type Econ, type PcYear, type UnitData } from './calc';

export type DrillLevel = 'company' | 'division' | 'rollup' | 'pc';

export interface DrillLevelDef {
  key: DrillLevel;
  label: string;
  plural: string;
  of: (r: PcYear) => string;
}

export const DRILL_LEVELS: DrillLevelDef[] = [
  { key: 'company', label: 'Company', plural: 'companies', of: (r) => r.company },
  { key: 'division', label: 'Division', plural: 'divisions', of: (r) => r.division },
  { key: 'rollup', label: 'Rollup', plural: 'rollups', of: (r) => r.rollup },
  { key: 'pc', label: 'Plant', plural: 'plants', of: (r) => r.pc },
];

export const DRILL_LEVEL = Object.fromEntries(DRILL_LEVELS.map((l) => [l.key, l])) as Record<DrillLevel, DrillLevelDef>;

/** One step of the drill: the member clicked and its level. */
export interface DrillStep {
  level: DrillLevel;
  value: string;
}

/** "P10123 AE Dodge City KS" → "AE Dodge City KS"; a member outside the hierarchy → "(No division)". */
export function memberLabel(level: DrillLevel, value: string): string {
  if (!value) return `(No ${DRILL_LEVEL[level].label.toLowerCase()})`;
  return level === 'pc' ? value.replace(/^P\d+\s+/, '') : value;
}

/** The rows under the drill path. */
export const inPath = (path: DrillStep[]) => (r: PcYear) => path.every((s) => DRILL_LEVEL[s.level].of(r) === s.value);

/**
 * The level the node's breakdowns show: the first below the path's last step that splits `rows` into two
 * or more members, not all of them single plants (then the plants themselves). Null for a single plant.
 */
export function nextLevel(rows: PcYear[], path: DrillStep[]): DrillLevel | null {
  if (new Set(rows.map((r) => r.pc)).size < 2) return null;
  const from = path.length ? DRILL_LEVELS.findIndex((l) => l.key === path[path.length - 1].level) + 1 : 0;
  for (const l of DRILL_LEVELS.slice(from)) {
    if (l.key === 'pc') return 'pc';
    const members = new Map<string, Set<string>>();
    for (const r of rows) {
      const k = l.of(r);
      if (!members.has(k)) members.set(k, new Set());
      members.get(k)!.add(r.pc);
    }
    if (members.size > 1 && [...members.values()].some((s) => s.size > 1)) return l.key;
  }
  return 'pc';
}

/** A member of the breakdown level with its economics per year (indexed like `UnitData.years`). */
export interface Group {
  level: DrillLevel;
  key: string;
  label: string;
  /** Plants counted in the latest year. */
  pcs: number;
  e: Econ[];
}

/** The node's counted profit centers grouped by `level`, in every year (see {@link present} for one year's). */
export function groupsOf(d: UnitData, level: DrillLevel): Group[] {
  const of = DRILL_LEVEL[level].of;
  const last = d.years[d.years.length - 1];
  const keys = [...new Set(d.rows.map(of))];
  return keys.map((key) => {
    const mine = d.rows.filter((r) => of(r) === key);
    return {
      level,
      key,
      label: memberLabel(level, key),
      pcs: new Set(mine.filter((r) => r.year === last).map((r) => r.pc)).size,
      e: d.years.map((y) => aggregate(mine.filter((r) => r.year === y), d.unit, d.profit)),
    };
  });
}

/** Members with a P&L or volume in year `i`. */
export const present = (groups: Group[], i: number) => groups.filter((g) => g.e[i].pcs > 0);

/** One member's part in the change in the node's profit per unit from year a to year b. */
export interface Contribution {
  group: Group;
  /** Its own profit per unit moving, weighted by its share of volume in b. */
  rate: number;
  /** Its share of volume moving, against the node's average in a (or the member arriving / leaving). */
  mix: number;
  total: number;
}

/**
 * Splits the node's change in profit per unit (a → b) by member: Σ total = the node's change exactly.
 * With s = share of the node's volume and p = profit per unit: rate = s_b × (p_b − p_a), mix =
 * (s_b − s_a) × (p_a − P_a), where P_a is the node's own a. A member arriving or leaving is all mix; one
 * with no volume in either year (overheads under "All in scope") is all rate: its cost over the node's volume.
 */
export function contributions(groups: Group[], a: number, b: number): Contribution[] {
  const V = (i: number) => groups.reduce((s, g) => s + g.e[i].volume, 0);
  const Va = V(a);
  const Vb = V(b);
  if (Va <= 0 || Vb <= 0) return [];
  const Pa = groups.reduce((s, g) => s + g.e[a].profit, 0) / Va;
  return groups.map((group) => {
    const A = group.e[a];
    const B = group.e[b];
    const sa = A.volume / Va;
    const sb = B.volume / Vb;
    const total = B.profit / Vb - A.profit / Va - (sb - sa) * Pa;
    const rate = A.volume > 0 && B.volume > 0 ? sb * (B.profit / B.volume - A.profit / A.volume) : A.volume <= 0 && B.volume <= 0 ? total : 0;
    return { group, rate, mix: total - rate, total };
  });
}
