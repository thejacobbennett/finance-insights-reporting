/**
 * Org mapping for roll-ups: profit center → plant, division, sales region, operations region (requirements 1.5–1.7,
 * 7.1–7.3). One table for the app (PlanData under ORG_MAP_ID), edited as CSV.
 *
 * ASSUMED until the budget team's table is loaded (Budget Master / accounting's Expenses sheet):
 * - division from the profit center prefix: P01 Emulsion, P06 Asphalt, P07 Polymer, P033 Marketing,
 *   P165 Admin & Ops Support, anything else Other;
 * - plant = the shared code body after the division prefix (P01002 / P06002 / P07002 → plant 002), named after the
 *   first profit center found with that body; Marketing and Admin profit centers are their own plant;
 * - sales and operations regions blank until someone fills them in.
 */
import type { DaxRow } from '@/services/financials/runDax';

import type { DetailRow } from './detail';
import { parseCsv, toCsv } from './drivers';

/** Fixed id the mapping is stored under (PlanData needs a uuid owner). */
export const ORG_MAP_ID = '00000000-0000-4000-8000-0000000000a1';
export const ORG_MAP_DATA = 'orgMap';

export interface OrgMapRow {
  profitCenter: string;
  pcName: string;
  division: string;
  plant: string;
  plantName: string;
  salesRegion: string;
  opsRegion: string;
  opsManager: string;
}

export interface OrgMap {
  updatedBy: string;
  updatedAt: string;
  rows: OrgMapRow[];
}

const DIVISIONS: [RegExp, string][] = [
  [/^P01/, 'Emulsion'],
  [/^P06/, 'Asphalt'],
  [/^P07/, 'Polymer'],
  [/^P033/, 'Marketing'],
  [/^P165/, 'Admin & Ops Support'],
];

export const divisionOf = (pc: string) => DIVISIONS.find(([re]) => re.test(pc.toUpperCase()))?.[1] ?? 'Other';

/** Plant code: the body after the division prefix for plant divisions (P01002 → 002); else the profit center itself. */
export function plantOf(pc: string): string {
  const p = pc.toUpperCase();
  return /^P0[167]\d+$/.test(p) ? p.slice(3) : p;
}

/** Plant name from a profit center name: "AE Dodge City KS : P01504" / "EM Memphis" → "Dodge City KS" / "Memphis". */
const plantNameFrom = (name: string) =>
  name
    .replace(/\s*:\s*P\d+\s*$/i, '')
    .replace(/^[A-Z]{2}\s+/, '')
    .trim();

/** Default rows for the model's profit centers, keeping anything already in `current`. */
export function defaultOrgMap(pcs: DaxRow[], current: OrgMapRow[] = []): OrgMapRow[] {
  const have = new Map(current.map((r) => [r.profitCenter, r]));
  const plantNames = new Map<string, string>();
  for (const r of current) if (r.plantName) plantNames.set(r.plant, r.plantName);
  const out: OrgMapRow[] = [];
  for (const r of pcs) {
    const pc = String(r.RPRCTR ?? '').toUpperCase();
    if (!/^P\d+/.test(pc) || have.has(pc)) continue;
    const plant = plantOf(pc);
    const name = String(r.ProfitCenter ?? '');
    if (!plantNames.has(plant)) plantNames.set(plant, plantNameFrom(name) || pc);
    out.push({ profitCenter: pc, pcName: name, division: divisionOf(pc), plant, plantName: '', salesRegion: '', opsRegion: '', opsManager: '' });
  }
  return [...current, ...out.map((r) => ({ ...r, plantName: plantNames.get(r.plant) ?? r.profitCenter }))].sort((a, b) => a.profitCenter.localeCompare(b.profitCenter));
}

export const ORG_COLUMNS = ['profit_center', 'pc_name', 'division', 'plant', 'plant_name', 'sales_region', 'ops_region', 'ops_manager'];

export const orgMapCsv = (rows: OrgMapRow[]) =>
  toCsv([ORG_COLUMNS, ...rows.map((r) => [r.profitCenter, r.pcName, r.division, r.plant, r.plantName, r.salesRegion, r.opsRegion, r.opsManager])]);

/** Reads the CSV back; profit centers not in the file keep their current row. */
export function parseOrgMap(text: string, current: OrgMapRow[]): { rows: OrgMapRow[]; changed: number; errors: string[] } {
  const cells = parseCsv(text);
  const head = (cells[0] ?? []).map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  const col = (n: string) => head.indexOf(n);
  if (col('profit_center') < 0) return { rows: current, changed: 0, errors: ['No profit_center column. Start from the downloaded table.'] };
  const get = (r: string[], n: string) => (col(n) < 0 ? undefined : (r[col(n)] ?? '').trim());
  const by = new Map(current.map((r) => [r.profitCenter, r]));
  const errors: string[] = [];
  let changed = 0;
  cells.slice(1).forEach((r, i) => {
    const pc = (get(r, 'profit_center') ?? '').toUpperCase();
    if (!pc) return;
    if (!/^P\d+/.test(pc)) return void errors.push(`Line ${i + 2}: “${pc}” isn’t a profit center.`);
    const old = by.get(pc) ?? { profitCenter: pc, pcName: '', division: divisionOf(pc), plant: plantOf(pc), plantName: '', salesRegion: '', opsRegion: '', opsManager: '' };
    const next: OrgMapRow = {
      profitCenter: pc,
      pcName: get(r, 'pc_name') ?? old.pcName,
      division: get(r, 'division') || old.division,
      plant: get(r, 'plant') || old.plant,
      plantName: get(r, 'plant_name') ?? old.plantName,
      salesRegion: get(r, 'sales_region') ?? old.salesRegion,
      opsRegion: get(r, 'ops_region') ?? old.opsRegion,
      opsManager: get(r, 'ops_manager') ?? old.opsManager,
    };
    if (JSON.stringify(next) !== JSON.stringify(old)) changed++;
    by.set(pc, next);
  });
  return { rows: [...by.values()].sort((a, b) => a.profitCenter.localeCompare(b.profitCenter)), changed, errors };
}

export type RollupLevel = 'division' | 'plant' | 'salesRegion' | 'opsRegion';
export const ROLLUP_LEVELS: { key: RollupLevel; label: string }[] = [
  { key: 'division', label: 'Division' },
  { key: 'plant', label: 'Plant' },
  { key: 'salesRegion', label: 'Sales region' },
  { key: 'opsRegion', label: 'Operations region' },
];

export interface RollupRow {
  key: string;
  revenue: number;
  grossMargin: number;
  opex: number;
  netIncome: number;
  pcs: number;
}

/**
 * Plan detail (statement sign) summed by an org level. `lineOf` classifies a GL: rev / cogs / opex / other. Rows
 * whose profit center isn't mapped go under "(not mapped)"; a region left blank under "(no region)".
 */
export function rollup(rows: DetailRow[], map: OrgMapRow[], level: RollupLevel, lineOf: (gl: string) => 'rev' | 'cogs' | 'opex' | 'other'): RollupRow[] {
  const by = new Map(map.map((r) => [r.profitCenter, r]));
  const out = new Map<string, RollupRow & { pcSet: Set<string> }>();
  for (const d of rows) {
    const m = by.get(d.profitCenter);
    const key = !m ? '(not mapped)' : level === 'plant' ? `${m.plantName || m.plant} (${m.plant})` : m[level] || '(no region)';
    const t = out.get(key) ?? { key, revenue: 0, grossMargin: 0, opex: 0, netIncome: 0, pcs: 0, pcSet: new Set<string>() };
    const v = d.values.reduce((a, b) => a + b, 0);
    const line = lineOf(d.glAccount);
    if (line === 'rev') t.revenue += v;
    if (line === 'rev' || line === 'cogs') t.grossMargin += v;
    if (line === 'opex') t.opex -= v;
    t.netIncome += v;
    t.pcSet.add(d.profitCenter);
    out.set(key, t);
  }
  return [...out.values()].map(({ pcSet, ...r }) => ({ ...r, pcs: pcSet.size })).sort((a, b) => b.revenue - a.revenue);
}
