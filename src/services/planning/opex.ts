/**
 * 1b OpEx: a reusable, app-generated template for operating expenses (AccountL3 "1OPERATING"), wide Jul–Jun, one
 * row per company × profit center × GL account.
 *
 * Pre-fill ("system" amount): each month = the trailing 12 months' actual for the same fiscal month × (1 + escalator,
 * default 3%) — so the seasonality of the last year carries over instead of a flat 1/12. People change months
 * (an override, which needs a reason) or a row's escalator (months still on the pre-fill then follow it).
 *
 * Costs are shown positive in the file; the stored load is in the app's statement sign (expenses negative).
 */
import { EXPENSE_L3 } from '@/services/analysis/model';
import { scopeArgs, treatas } from '@/services/financials/dax';
import type { DaxRow } from '@/services/financials/runDax';

import type { DetailRow } from './detail';
import { normGl, parseCsv, toCsv } from './drivers';
import type { Series } from './history';
import { sapNumber } from './depreciation';
import type { CycleLoad } from './loads';
import type { PlanScope } from './model';
import { trailingKeys } from './validation';

export const OPEX_DATA = 'opex';
export const OPEX_TEMPLATE_DATA = 'opexTemplate';
export const DEFAULT_ESCALATOR = 0.03;
export const MONTHS = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
export const OPEX_COLUMNS = ['company_code', 'profit_center', 'pc_name', 'gl_account', 'gl_name', 't12_actual', 'escalator_pct', ...MONTHS, 'override_reason', 'notes'];

const zeros = (): Series => Array.from({ length: 12 }, () => 0);
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const round0 = (v: number) => Math.round(v) || 0;

/** Trailing 12 months' closed actual operating expense (cost positive) by company × profit center × GL × period. */
export function opexHistoryQuery(scope: PlanScope, lastClosed: number): string {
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
        'DIM_SAP_HIERARCHY_1INCSTMT[RACCT]',
        'DIM_SAP_HIERARCHY_1INCSTMT[MaxHierLevelValue]',
        'DATE_FISCALPERIOD[FISCALPERIOD]',
        treatas(trailingKeys(lastClosed), 'DATE_FISCALPERIOD[FiscalYearPeriod]'),
        treatas([EXPENSE_L3.opex], 'DIM_SAP_HIERARCHY_1INCSTMT[AccountL3Key]'),
        ...scopeArgs(scope),
        '"c", [_c]',
      ].join(',\n  '),
    ')',
  ].join('\n');
}

export interface OpexTemplateRow {
  company: string;
  pc: string;
  pcName: string;
  gl: string;
  glName: string;
  /** Trailing 12 months by fiscal month (Jul = 0), cost positive. */
  profile: Series;
  /** Full-year actuals for the template's `historyYears`, cost positive. */
  history?: number[];
}

/** Full-year closed actual operating expense (cost positive) by company × profit center × GL × fiscal year. */
export function opexYearsQuery(scope: PlanScope, years: number[]): string {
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
        'DIM_SAP_HIERARCHY_1INCSTMT[RACCT]',
        'DATE_FISCALPERIOD[FiscalYear]',
        `TREATAS({${years.join(', ')}}, DATE_FISCALPERIOD[FiscalYear])`,
        treatas([EXPENSE_L3.opex], 'DIM_SAP_HIERARCHY_1INCSTMT[AccountL3Key]'),
        ...scopeArgs(scope),
        '"c", [_c]',
      ].join(',\n  '),
    ')',
  ].join('\n');
}

/** Adds full-year history to template rows (each company × PC × GL × year counted once across masters). */
export function addHistory(rows: OpexTemplateRow[], results: DaxRow[][], years: number[]): void {
  const by = new Map(rows.map((r) => [opexKey(r.company, r.pc, r.gl), r]));
  const seen = new Set<string>();
  for (const list of results)
    for (const r of list) {
      const k = opexKey(str(r.COMPANY_CODE), str(r.RPRCTR), str(r.RACCT));
      const y = Number(r.FiscalYear);
      const i = years.indexOf(y);
      const row = by.get(k);
      if (!row || i < 0 || seen.has(`${k}|${y}`)) continue;
      seen.add(`${k}|${y}`);
      (row.history ??= years.map(() => 0))[i] += num(r.c);
    }
}

/** Builds the template for the cycle's masters: trailing 12 months by month, plus three fiscal years of history. */
export async function buildOpexTemplate(p: {
  scopes: PlanScope[];
  lastClosed: number;
  fiscalYear: number;
  escalator: number;
  user: string;
  run: (q: string) => Promise<DaxRow[]>;
}): Promise<OpexTemplate> {
  const historyYears = [p.fiscalYear - 3, p.fiscalYear - 2, p.fiscalYear - 1];
  const [t12, years] = await Promise.all([Promise.all(p.scopes.map((s) => p.run(opexHistoryQuery(s, p.lastClosed)))), Promise.all(p.scopes.map((s) => p.run(opexYearsQuery(s, historyYears))))]);
  const rows = opexRows(t12);
  addHistory(rows, years, historyYears);
  return { generatedAt: new Date().toISOString(), generatedBy: p.user, fiscalYear: p.fiscalYear, lastClosed: p.lastClosed, escalator: p.escalator, rows, historyYears };
}

/** One row as edited on screen (Budget Lines): its escalator, its months (cost positive) and the reason for overrides. */
export interface OpexEdit {
  escalator: number;
  months: Series;
  reason: string;
}

/**
 * The OpEx load after on-screen edits: every template row, from the edit if there is one, else the current load,
 * else the pre-fill. Rows with months off the pre-fill (at their escalator) are overrides and need a reason.
 */
export function applyOpexEdits(
  t: OpexTemplate,
  current: DetailRow[] | undefined,
  edits: Map<string, OpexEdit>,
  saved: Record<string, { escalator: number }> = {}
): { rows: DetailRow[]; overrides: number; errors: string[] } {
  const have = new Map((current ?? []).map((r) => [opexKey(r.companyCode, r.profitCenter, r.glAccount), r]));
  const errors: string[] = [];
  let overrides = 0;
  const rows = t.rows.map((r) => {
    const k = opexKey(r.company, r.pc, r.gl);
    const e = edits.get(k);
    const cur = have.get(k);
    const months = e ? e.months : cur ? cur.values.map((v) => -v || 0) : systemAmounts(r.profile, t.escalator);
    const sys = systemAmounts(r.profile, e?.escalator ?? saved[k]?.escalator ?? t.escalator);
    if (months.some((v, i) => Math.abs(v - sys[i]) >= 1)) {
      overrides++;
      if (e && !e.reason.trim()) errors.push(`${r.pc} ${r.glName || r.gl}: months differ from the pre-fill — add a reason.`);
    }
    return { companyCode: r.company, companyName: '', profitCenter: r.pc, profitCenterName: r.pcName, glAccount: r.gl, glDescription: r.glName, node: 'opex', values: months.map((v) => -v || 0) };
  });
  // Rows already loaded that this template doesn't cover (another company's, from a template built for one company
  // on screen) are kept as they are, never dropped.
  const inTemplate = new Set(t.rows.map((r) => opexKey(r.company, r.pc, r.gl)));
  for (const [k, r] of have) if (!inTemplate.has(k)) rows.push(r);
  return { rows, overrides, errors };
}

/** What was handed out: the pre-fill is checked against it when the file comes back. */
export interface OpexTemplate {
  generatedAt: string;
  generatedBy: string;
  fiscalYear: number;
  lastClosed: number;
  escalator: number;
  rows: OpexTemplateRow[];
  /** Fiscal years of each row's `history` (templates made before it was kept have none). */
  historyYears?: number[];
}

export const opexKey = (company: string, pc: string, gl: string) => `${company}|${pc}|${normGl(gl)}`;

/** Template rows from the history query (one or more scopes' rows; duplicates across masters are counted once). */
export function opexRows(results: DaxRow[][]): OpexTemplateRow[] {
  const by = new Map<string, OpexTemplateRow>();
  const seen = new Set<string>();
  for (const rows of results)
    for (const r of rows) {
      const p = Math.min(Number(str(r.FISCALPERIOD ?? r.FiscalPeriod).replace(/\D/g, '')) || 0, 12);
      if (p < 1) continue;
      const row = { company: str(r.COMPANY_CODE), pc: str(r.RPRCTR), gl: normGl(str(r.RACCT)) };
      if (!row.pc) continue;
      const k = opexKey(row.company, row.pc, row.gl);
      // The same cell from a second master's (overlapping) scope isn't added twice.
      const cell = `${k}|${str(r.FISCALPERIOD ?? r.FiscalPeriod)}`;
      if (seen.has(cell)) continue;
      seen.add(cell);
      let t = by.get(k);
      if (!t) by.set(k, (t = { ...row, pcName: str(r.ProfitCenter), glName: str(r.MaxHierLevelValue), profile: zeros() }));
      t.profile[p - 1] += num(r.c);
    }
  return [...by.values()].filter((r) => r.profile.some((v) => Math.abs(v) >= 0.5)).sort((a, b) => a.pc.localeCompare(b.pc) || a.gl.localeCompare(b.gl));
}

export const systemAmounts = (profile: Series, escalator: number) => profile.map((v) => round0(v * (1 + escalator)));

/** The template as CSV, pre-filled. */
export function opexTemplateCsv(t: OpexTemplate): string {
  return toCsv([
    OPEX_COLUMNS,
    ...t.rows.map((r) => [r.company, r.pc, r.pcName, r.gl, r.glName, round0(r.profile.reduce((a, b) => a + b, 0)), `${+(t.escalator * 100).toFixed(2)}%`, ...systemAmounts(r.profile, t.escalator), '', '']),
  ]);
}

/** Always a percentage: "3%" and "3" → 0.03, "0.5" → 0.005 (Excel keeps a "3%" cell as "3%" when it saves CSV). */
export function parseEscalator(v: string): number | null {
  const t = v.trim().replace(/\s/g, '');
  if (!t) return null;
  const n = Number(t.endsWith('%') ? t.slice(0, -1) : t);
  return Number.isFinite(n) ? n / 100 : NaN;
}

const money = (v: string) => sapNumber(v);

export interface OpexParsed {
  rows: DetailRow[];
  overrides: number;
  errors: string[];
  warnings: string[];
}

/** Reads a filled template back against what was handed out. */
export function parseOpex(text: string, t: OpexTemplate): OpexParsed {
  const errors: string[] = [];
  const warnings: string[] = [];
  const cells = parseCsv(text);
  if (!cells.length) return { rows: [], overrides: 0, errors: ['The file is empty.'], warnings };
  const head = cells[0].map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  const col = (n: string) => head.indexOf(n);
  const monthCol = MONTHS.map((m) => {
    const i = head.indexOf(m.toLowerCase());
    return i >= 0 ? i : m === 'Sep' ? head.indexOf('sept') : -1;
  });
  const missing = ['company_code', 'profit_center', 'gl_account'].filter((c) => col(c) < 0);
  if (missing.length) errors.push(`Missing column(s): ${missing.join(', ')}. Start from the template the app generates.`);
  if (monthCol.some((i) => i < 0)) errors.push(`Missing month column(s): ${MONTHS.filter((_, i) => monthCol[i] < 0).join(', ')}.`);
  if (errors.length) return { rows: [], overrides: 0, errors, warnings };

  const tmpl = new Map(t.rows.map((r) => [opexKey(r.company, r.pc, r.gl), r]));
  const got = new Set<string>();
  const rows: DetailRow[] = [];
  let overrides = 0;
  const get = (r: string[], n: string) => (col(n) < 0 ? '' : (r[col(n)] ?? '').trim());
  cells.slice(1).forEach((r, idx) => {
    const line = idx + 2;
    const company = get(r, 'company_code');
    const pc = get(r, 'profit_center').toUpperCase();
    const gl = normGl(get(r, 'gl_account'));
    if (!pc && !gl) return;
    if (!pc || !gl) return void errors.push(`Line ${line}: profit_center and gl_account are both needed.`);
    const k = opexKey(company, pc, gl);
    if (got.has(k)) return void errors.push(`Line ${line}: ${pc} / ${gl} appears twice.`);
    got.add(k);
    const base = tmpl.get(k);
    const escRaw = get(r, 'escalator_pct');
    const esc = parseEscalator(escRaw) ?? t.escalator;
    if (Number.isNaN(esc)) return void errors.push(`Line ${line}: escalator_pct “${escRaw}” isn’t a percentage.`);
    const before = systemAmounts(base?.profile ?? zeros(), t.escalator);
    const after = systemAmounts(base?.profile ?? zeros(), esc);
    const values: Series = zeros();
    let changed = false;
    for (let i = 0; i < 12; i++) {
      const v = money(r[monthCol[i]] ?? '');
      if (Number.isNaN(v)) {
        errors.push(`Line ${line}: ${MONTHS[i]} “${r[monthCol[i]]}” isn’t a number.`);
        continue;
      }
      // Still the pre-fill: follows the row's escalator. Anything else is the person's own number.
      if (Math.abs(v - before[i]) < 1) values[i] = after[i];
      else {
        values[i] = v;
        changed = true;
      }
    }
    if (changed) {
      overrides++;
      if (!get(r, 'override_reason')) errors.push(`Line ${line}: ${pc} / ${gl} has months changed from the pre-fill; say why in override_reason.`);
    }
    rows.push({
      companyCode: company,
      companyName: '',
      profitCenter: pc,
      profitCenterName: get(r, 'pc_name') || base?.pcName || '',
      glAccount: gl,
      glDescription: get(r, 'gl_name') || base?.glName || '',
      node: 'opex',
      values: values.map((v) => -v || 0),
    });
  });
  const dropped = [...tmpl.keys()].filter((k) => !got.has(k));
  if (dropped.length) warnings.push(`${dropped.length} template row(s) aren’t in the file; those profit center × GL rows load as zero.`);
  for (const k of dropped) {
    const b = tmpl.get(k)!;
    rows.push({ companyCode: b.company, companyName: '', profitCenter: b.pc, profitCenterName: b.pcName, glAccount: b.gl, glDescription: b.glName, node: 'opex', values: zeros() });
  }
  return { rows, overrides, errors, warnings };
}

export interface OpexLoad extends CycleLoad {
  overrides: number;
  templateAt: string;
  /** On-screen entry: each edited row's escalator and reason, by opexKey. */
  edits?: Record<string, { escalator: number; reason: string }>;
  /** OpEx Submissions: who submitted each profit center and when, by `company|pc`. */
  submissions?: Record<string, { by: string; at: string }>;
}
