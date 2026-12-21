/**
 * Organisational break-out of a plan: the plan's scope split into units
 * (company groups, companies or profit-center levels), each planned as its
 * own income statement. Node keys of a unit carry its key as a prefix:
 * "CR Granite Paving Operations§rev:1REVSPEC"; the unit's own row is "CR Granite Paving Operations§".
 */
import type { DaxRow } from '@/services/financials/runDax';

export type OrgLevel = 'group' | 'company' | 'pcl2' | 'pcl3' | 'pc';

export interface OrgLevelDef {
  key: OrgLevel;
  label: string;
  /** Model column grouped by. */
  column: string;
}

export const ORG_LEVELS: OrgLevelDef[] = [
  { key: 'group', label: 'Company group', column: 'DIM_COMPANY[CompanyGroup]' },
  { key: 'company', label: 'Company', column: 'DIM_COMPANY[CompanyNameWithCode]' },
  { key: 'pcl2', label: 'Profit center L2', column: 'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL2]' },
  { key: 'pcl3', label: 'Profit center L3', column: 'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL3]' },
  { key: 'pc', label: 'Profit center', column: 'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenter]' },
];

export const ORG_LEVEL = Object.fromEntries(ORG_LEVELS.map((l) => [l.key, l])) as Record<OrgLevel, OrgLevelDef>;

export interface Unit {
  key: string;
  label: string;
}

export const UNIT_SEP = '§';
/** Rows with no value for the level (e.g. accounts without a profit center). */
export const UNASSIGNED = '(unassigned)';

export const unitPrefix = (unit: string) => `${unit}${UNIT_SEP}`;
export const isUnitRow = (key: string) => key.endsWith(UNIT_SEP);

/** Splits a combined key into its unit and the node within the unit's statement. */
export function splitUnit(key: string): { unit: string | null; node: string } {
  const i = key.indexOf(UNIT_SEP);
  return i < 0 ? { unit: null, node: key } : { unit: key.slice(0, i), node: key.slice(i + UNIT_SEP.length) };
}

/** Bare result-column name of a level's column ("DIM_COMPANY[CompanyGroup]" → "CompanyGroup"). */
export const bareColumn = (level: OrgLevel) => ORG_LEVEL[level].column.replace(/^.*\[|\]$/g, '');

/** History rows split by unit value. */
export function rowsByUnit(rows: DaxRow[], level: OrgLevel): Map<string, DaxRow[]> {
  const col = bareColumn(level);
  const out = new Map<string, DaxRow[]>();
  for (const r of rows) {
    const v = r[col];
    const unit = v === null || v === undefined || v === '' ? UNASSIGNED : String(v).replaceAll(UNIT_SEP, ' ');
    let list = out.get(unit);
    if (!list) out.set(unit, (list = []));
    list.push(r);
  }
  return out;
}
