/**
 * Driver sets as the plan sees them: the stored volume and price rows of a published set, married with the
 * product map, and the model lookups that place them (each GL's plan row, each profit center's units, last year's
 * volume and revenue by profit center).
 */
import { scopeArgs, treatas } from '@/services/financials/dax';
import { runDax, type DaxRow } from '@/services/financials/runDax';

import type { DetailMaps } from './detail';
import { marry, type DriverSetRec, type GlLeaf, type MarryResult, type PriorYear } from './drivers';
import { pnlLeafOf } from './history';
import type { PlanScope } from './model';
import type { PlanStore } from './store';

const PC = 'DIM_SAP_HIERARCHY_PCDEMO';
const C = 'DIM_COMPANY';
const H = 'DIM_SAP_HIERARCHY_1INCSTMT';
const F = 'FACT_SAP_PCA01';
const S = 'FACT_SALES_ORDER_SUMMARY';
const D = 'DATE_FISCALPERIOD';

/** A published set's rows, married again from its stored uploads and today's product map. */
export async function loadDriverSet(store: PlanStore, setId: string): Promise<{ set: DriverSetRec; result: MarryResult }> {
  const set = (await store.listDriverSets()).find((s) => s.id === setId);
  if (!set) throw new Error('The volume × price driver set this plan uses no longer exists.');
  const [volume, prices, products] = await Promise.all([store.getVolumeRows(set.volumeUploadId), store.getPriceRows(set.priceUploadId), store.listProducts()]);
  return { set, result: marry(volume, prices, products) };
}

/** Where each GL lands in a plan of this granularity (from the detail maps' GL list), with a sort for new rows. */
export function glLeafOf(maps: Pick<DetailMaps, 'gl'>, granularity: 'line' | 'account', sortOf?: (node: string) => number | undefined): GlLeaf {
  return (gl) => {
    const g = maps.gl.get(gl);
    const leaf = g ? pnlLeafOf(g.row, granularity) : null;
    return leaf ? { node: leaf.node, label: leaf.label, sort: sortOf?.(leaf.node) ?? 0 } : null;
  };
}

/** Company × profit center pairs with postings in a scope over the given years (to keep a set's rows to the plan's scope). */
export const scopePairsQuery = (scope: PlanScope, years: number[]) =>
  [
    'EVALUATE',
    'FILTER(SUMMARIZECOLUMNS(',
    '  ' + [`${C}[COMPANY_CODE]`, `${PC}[RPRCTR]`, `TREATAS({${years.join(', ')}}, ${D}[FiscalYear])`, ...scopeArgs(scope), `"n", COUNTROWS(${F})`].join(',\n  '),
    '), [n] > 0)',
  ].join('\n');

export const pairKey = (company: string, pc: string) => `${company}|${pc}`;
export const pairsFrom = (rows: DaxRow[]) => new Set(rows.map((r) => pairKey(String(r.COMPANY_CODE ?? ''), String(r.RPRCTR ?? ''))));

/** Last year's sales volume (gallons) and revenue on the drivers' revenue GLs, by profit center. */
export const priorYearQuery = (year: number, companies: string[], revenueGls: string[]) =>
  [
    'EVALUATE',
    'SUMMARIZECOLUMNS(',
    '  ' +
      [
        `${PC}[RPRCTR]`,
        `TREATAS({${year}}, ${D}[FiscalYear])`,
        treatas(companies, `${C}[COMPANY_CODE]`),
        `"gal", SUM(${S}[Total QTY Gallons])`,
        `"rev", CALCULATE(-SUM(${F}[ACTUAL]), ${treatas(revenueGls.length ? revenueGls : ['-'], `${H}[RACCT]`)})`,
      ].join(',\n  '),
    ')',
  ].join('\n');

export function priorFrom(rows: DaxRow[], year: number): PriorYear {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return { year, byPc: new Map(rows.map((r) => [String(r.RPRCTR ?? ''), { gal: n(r.gal), revenue: n(r.rev) }])) };
}

/** Loads last year's facts for a set of driver rows. */
export async function loadPrior(result: MarryResult, fy: number): Promise<PriorYear> {
  const companies = [...new Set(result.rows.map((r) => r.companyCode))];
  const gls = [...new Set(result.rows.map((r) => r.revenueGl).filter(Boolean))];
  if (!companies.length) return { year: fy - 1, byPc: new Map() };
  return priorFrom(await runDax(priorYearQuery(fy - 1, companies, gls)), fy - 1);
}
