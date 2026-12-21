/**
 * Depreciation import: SAP's asset depreciation projection ("EAE Depreciation EXPORT.XLSX", saved as CSV) loaded as
 * exported. Columns: Company Code | Cost Center | Asset Class | Object | Acquisit. … | Accumulated Depr. |
 * Depr. 01/2027 … Depr. 12/2027. Subtotal rows (blank Object) are skipped.
 *
 * Mapping: profit center = "P0" + cost center (1002 → P01002) unless overridden; GL = 5209201 DEPRECIATION &
 * AMORTIZATION, as accounting's workbook posts it. Each "Depr. MM/YYYY" column goes to the fiscal period of that
 * calendar month (July = period 1) — or, when the labels are fiscal periods, 01 = July. Months outside the cycle's
 * fiscal year are left out and reported.
 *
 * Values are kept in the app's statement sign (expenses negative) so they line up with plan detail rows.
 */
import { treatas } from '@/services/financials/dax';
import type { DaxRow } from '@/services/financials/runDax';

import { parseCsv } from './drivers';
import { trailingKeys } from './validation';
import type { DetailRow } from './detail';
import type { GlLeaf } from './drivers';
import type { Series } from './history';
import { loadMix, overlayLoad, type LoadOverlay } from './loads';
import type { PlanUnits } from './model';

export const DEPRECIATION_GL = '0005209201';
export const DEPRECIATION_GL_NAME = 'DEPRECIATION & AMORTIZATION';

export type PeriodLabels = 'calendar' | 'fiscal';
export type DepreciationSpread = 'monthly' | 'even';

export interface DepreciationOptions {
  fiscalYear: number;
  labels: PeriodLabels;
  spread: DepreciationSpread;
  /** Cost center → profit center, overriding "P0" + cost center. */
  pcOverrides: Map<string, string>;
}

export interface DepreciationAsset {
  companyCode: string;
  costCenter: string;
  assetClass: string;
  asset: string;
  profitCenter: string;
  values: Series;
  /** SAP's "Acquisit." and "Accumulated Depr." columns, as exported (SAP sign), when the file has them. */
  acquisition?: number;
  accumulated?: number;
}

export interface DepreciationImport {
  assets: DepreciationAsset[];
  errors: string[];
  warnings: string[];
}

/** SAP number formats: "1,234.56", "1,234.56-", "(1,234.56)", "$1,234". Blank → 0; unreadable → NaN. */
export function sapNumber(v: string): number {
  let t = v.trim().replace(/[$,\s]/g, '');
  if (!t) return 0;
  let sign = 1;
  if (/^\(.*\)$/.test(t)) {
    sign = -1;
    t = t.slice(1, -1);
  }
  if (t.endsWith('-')) {
    sign = -sign;
    t = t.slice(0, -1);
  }
  const n = Number(t);
  return Number.isFinite(n) ? sign * n : NaN;
}

export const defaultProfitCenter = (costCenter: string) => {
  const cc = costCenter.trim().replace(/^0+(?=\d)/, '');
  return cc ? `P0${cc}` : '';
};

/** Fiscal period (1–12) of a "MM/YYYY" label in fiscal year `fy` (July of fy−1 … June of fy), or null outside it. */
export function fiscalPeriodOf(month: number, year: number, fy: number, labels: PeriodLabels): number | null {
  if (month < 1 || month > 12) return null;
  if (labels === 'fiscal') return year === fy ? month : null;
  if (month >= 7) return year === fy - 1 ? month - 6 : null;
  return year === fy ? month + 6 : null;
}

/** "Overrides" text: one "cost center = profit center" per line. */
export function parseOverrides(text: string): { map: Map<string, string>; errors: string[] } {
  const map = new Map<string, string>();
  const errors: string[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t || t.startsWith('#')) return;
    const m = /^(\S+)\s*[=,:\t]\s*(\S+)$/.exec(t);
    if (!m) errors.push(`Override line ${i + 1} “${t}” isn’t “cost center = profit center”.`);
    else map.set(m[1].replace(/^0+(?=\d)/, ''), m[2].toUpperCase());
  });
  return { map, errors };
}

const norm = (h: string) => h.trim().toLowerCase().replace(/\s+/g, ' ');

export function parseDepreciation(text: string, opt: DepreciationOptions): DepreciationImport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const cells = parseCsv(text);
  if (!cells.length) return { assets: [], errors: ['The file is empty.'], warnings };
  // SAP exports sometimes carry title lines above the header: use the first line that has "Cost Center".
  const hi = cells.findIndex((r) => r.some((c) => norm(c) === 'cost center'));
  if (hi < 0) return { assets: [], errors: ['No header row with a “Cost Center” column. Save the SAP export’s sheet as CSV and load that.'], warnings };
  const head = cells[hi].map(norm);
  const col = (name: string) => head.indexOf(name);
  const cc = col('cost center');
  const co = col('company code');
  const cls = col('asset class');
  const obj = head.findIndex((h) => h === 'object' || h === 'asset');
  // "Acquisit. 01/2027" / "Acquisition" and "Accumulated Depr." (shown on the schedule as exported).
  const acq = head.findIndex((h) => h.startsWith('acquisit'));
  const acc = head.findIndex((h) => h.startsWith('accumulated'));
  if (obj < 0) errors.push('No “Object” (asset) column — it is how asset rows are told apart from subtotals.');

  const months: { index: number; period: number }[] = [];
  const outside: string[] = [];
  head.forEach((h, index) => {
    const m = /^depr\.?\s*(\d{1,2})\/(\d{4})$/.exec(h);
    if (!m) return;
    const p = fiscalPeriodOf(Number(m[1]), Number(m[2]), opt.fiscalYear, opt.labels);
    if (p === null) outside.push(`${m[1]}/${m[2]}`);
    else months.push({ index, period: p });
  });
  if (!months.length) errors.push(`No “Depr. MM/YYYY” columns fall in FY${opt.fiscalYear}${outside.length ? ` (the file has ${outside[0]} … ${outside[outside.length - 1]})` : ''}.`);
  if (errors.length) return { assets: [], errors, warnings };
  if (co < 0) warnings.push('No “Company Code” column: rows load with a blank company, so masters broken out by company or company group can’t place them.');
  if (outside.length) warnings.push(`${outside.length} month column(s) fall outside FY${opt.fiscalYear} and were left out: ${outside.join(', ')}.`);
  const covered = new Set(months.map((m) => m.period));
  if (covered.size < 12 && opt.spread === 'monthly')
    warnings.push(`Only ${covered.size} of FY${opt.fiscalYear}’s 12 months are in the file; the others are zero. Check the period labels setting, or spread the annual amount evenly.`);

  const raw: DepreciationAsset[] = [];
  const bad: number[] = [];
  for (let i = hi + 1; i < cells.length; i++) {
    const r = cells[i];
    const asset = (r[obj] ?? '').trim();
    const costCenter = (r[cc] ?? '').trim().replace(/^0+(?=\d)/, '');
    if (!asset || !costCenter) continue; // class / cost-center subtotal or total line
    const values: Series = Array.from({ length: 12 }, () => 0);
    let ok = true;
    for (const m of months) {
      const n = sapNumber(r[m.index] ?? '');
      if (Number.isNaN(n)) ok = false;
      else values[m.period - 1] += n;
    }
    if (!ok) {
      bad.push(i + 1);
      continue;
    }
    raw.push({
      companyCode: co < 0 ? '' : (r[co] ?? '').trim(),
      costCenter,
      assetClass: cls < 0 ? '' : (r[cls] ?? '').trim(),
      asset,
      profitCenter: opt.pcOverrides.get(costCenter) ?? defaultProfitCenter(costCenter),
      values,
      ...(acq >= 0 && Number.isFinite(sapNumber(r[acq] ?? '')) ? { acquisition: sapNumber(r[acq] ?? '') } : {}),
      ...(acc >= 0 && Number.isFinite(sapNumber(r[acc] ?? '')) ? { accumulated: sapNumber(r[acc] ?? '') } : {}),
    });
  }
  if (bad.length) errors.push(`${bad.length} row(s) have amounts that aren’t numbers (lines ${bad.slice(0, 8).join(', ')}${bad.length > 8 ? ', …' : ''}).`);
  if (!raw.length && !bad.length) errors.push('No asset rows (rows with an Object) were found.');

  // SAP's asset report shows depreciation negative; a file of positive amounts is expense amounts. Either way the
  // app keeps expenses negative.
  const total = raw.reduce((a, x) => a + x.values.reduce((b, v) => b + v, 0), 0);
  const flip = total > 0 ? -1 : 1;
  const assets = raw.map((a) => {
    const v = a.values.map((x) => x * flip);
    if (opt.spread === 'even') {
      const annual = v.reduce((s, x) => s + x, 0);
      const each = Math.round((annual / 12) * 100) / 100;
      const out = Array.from({ length: 12 }, () => each);
      out[11] = Math.round((annual - each * 11) * 100) / 100;
      return { ...a, values: out };
    }
    return { ...a, values: v };
  });
  return { assets, errors, warnings };
}

/** The schedule at plan detail grain: company × profit center on the depreciation GL. */
export function depreciationDetail(assets: DepreciationAsset[], pcNames: Map<string, string> = new Map()): DetailRow[] {
  const by = new Map<string, DetailRow>();
  for (const a of assets) {
    const k = `${a.companyCode}\u0001${a.profitCenter}`;
    let d = by.get(k);
    if (!d)
      by.set(
        k,
        (d = {
          companyCode: a.companyCode,
          companyName: '',
          profitCenter: a.profitCenter,
          profitCenterName: pcNames.get(a.profitCenter) ?? '',
          glAccount: DEPRECIATION_GL,
          glDescription: DEPRECIATION_GL_NAME,
          node: 'depreciation',
          values: Array.from({ length: 12 }, () => 0),
        })
      );
    a.values.forEach((v, i) => (d.values[i] = Math.round((d.values[i] + v) * 100) / 100));
  }
  return [...by.values()].sort((x, y) => x.profitCenter.localeCompare(y.profitCenter));
}

/** The income statement node actual D&A posts under (accounts 52035xx: terminals, buildings, equipment …). */
export const DA_NODE = '1DEPRAMORT';

/**
 * Actual D&A by company × profit center × fiscal period over the trailing 12 closed months (expense positive in the
 * ledger) — the starting point when there's no SAP export, or to compare against one.
 */
export function depreciationActualsQuery(lastClosed: number, companies: string[] = []): string {
  const F = 'FACT_SAP_PCA01';
  return [
    'DEFINE',
    `  MEASURE ${F}[_c] = CALCULATE(SUM(${F}[ACTUAL]), KEEPFILTERS(${F}[Closed Flag] = "1"))`,
    'EVALUATE',
    'SUMMARIZECOLUMNS(',
    '  ' +
      [
        'DIM_COMPANY[COMPANY_CODE]',
        'DIM_SAP_HIERARCHY_PCDEMO[RPRCTR]',
        'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenter]',
        'DATE_FISCALPERIOD[FISCALPERIOD]',
        treatas(trailingKeys(lastClosed), 'DATE_FISCALPERIOD[FiscalYearPeriod]'),
        treatas([DA_NODE], 'DIM_SAP_HIERARCHY_1INCSTMT[AccountL3Key]'),
        ...(companies.length ? [treatas(companies, 'DIM_COMPANY[COMPANY_CODE]')] : []),
        '"c", [_c]',
      ].join(',\n  '),
    ')',
  ].join('\n');
}

/**
 * Full-year actual D&A by profit center for the given fiscal years (expense positive in the ledger), for the history
 * columns beside the schedule — the income statement's Depreciation & Amortization accounts, as Financial Insights
 * shows them.
 */
export function depreciationYearsQuery(years: number[], companies: string[] = []): string {
  const F = 'FACT_SAP_PCA01';
  return [
    'DEFINE',
    `  MEASURE ${F}[_c] = CALCULATE(SUM(${F}[ACTUAL]), KEEPFILTERS(${F}[Closed Flag] = "1"))`,
    'EVALUATE',
    'SUMMARIZECOLUMNS(',
    '  ' +
      [
        'DIM_SAP_HIERARCHY_PCDEMO[RPRCTR]',
        'DATE_FISCALPERIOD[FiscalYear]',
        `TREATAS({${years.join(', ')}}, DATE_FISCALPERIOD[FiscalYear])`,
        treatas([DA_NODE], 'DIM_SAP_HIERARCHY_1INCSTMT[AccountL3Key]'),
        ...(companies.length ? [treatas(companies, 'DIM_COMPANY[COMPANY_CODE]')] : []),
        '"c", [_c]',
      ].join(',\n  '),
    ')',
  ].join('\n');
}

/**
 * Trailing-12-month actual D&A as next year's starting schedule: each fiscal month takes last year's same month, on
 * GL 5209201, expense negative (the app's sign). Profit centers with no D&A are left out.
 */
export function depreciationFromActuals(rows: DaxRow[]): DetailRow[] {
  const by = new Map<string, DetailRow>();
  for (const r of rows) {
    const v = Number(r.c) || 0;
    // executeQueries names the column "FiscalPeriod" ("001") although the model lists it as FISCALPERIOD.
    const period = Number(String(r.FISCALPERIOD ?? r.FiscalPeriod ?? '').replace(/\D/g, ''));
    if (!v || !(period >= 1 && period <= 12)) continue;
    const companyCode = String(r.COMPANY_CODE ?? '');
    const profitCenter = String(r.RPRCTR ?? '');
    const k = `${companyCode}\u0001${profitCenter}`;
    let d = by.get(k);
    if (!d)
      by.set(
        k,
        (d = {
          companyCode,
          companyName: '',
          profitCenter,
          profitCenterName: String(r.ProfitCenter ?? ''),
          glAccount: DEPRECIATION_GL,
          glDescription: DEPRECIATION_GL_NAME,
          node: 'depreciation',
          values: Array.from({ length: 12 }, () => 0),
        })
      );
    d.values[period - 1] = Math.round((d.values[period - 1] - v) * 100) / 100;
  }
  return [...by.values()].filter((d) => d.values.some((x) => Math.abs(x) >= 0.5)).sort((x, y) => x.profitCenter.localeCompare(y.profitCenter));
}

/** A stored depreciation load for a planning cycle (PlanData "depreciation" under the cycle's id). */
export interface DepreciationLoad {
  fileName: string;
  loadedBy: string;
  loadedAt: string;
  fiscalYear: number;
  labels: PeriodLabels;
  spread: DepreciationSpread;
  overrides: string;
  assetCount: number;
  rows: DetailRow[];
  /** The assets as loaded (for the asset-level schedule); missing on loads made before it was kept. */
  assets?: DepreciationAsset[];
}

export const DEPRECIATION_DATA = 'depreciation';

// ---------------------------------------------------------------------------
// Laying a load over a master (shared with OpEx: loads.ts)
// ---------------------------------------------------------------------------

/** Sets each unit's depreciation row to the load for its profit centers in open periods (see {@link overlayLoad}). */
export function overlayDepreciation(input: { units: PlanUnits; rows: DetailRow[]; glLeaf: GlLeaf; unitOf: (company: string, pc: string) => string; actualsThrough: number }): LoadOverlay {
  if (!input.glLeaf(DEPRECIATION_GL)) return { units: input.units, placed: 0, notes: [`GL ${DEPRECIATION_GL} isn’t in the model’s income statement, so depreciation wasn’t applied.`] };
  return overlayLoad({ ...input, what: 'D&A' });
}

export const depreciationMix = loadMix;