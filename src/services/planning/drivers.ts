/**
 * Volume × price drivers: the standard upload files (volume projection, price deck), their checks, the "marry-up"
 * of volume to price, and how a published driver set becomes revenue (and optionally cost of sales) in a plan.
 *
 * Files are CSV with one header row; months run across as fiscal periods p01–p12. Products come from the product
 * map, which ties each product to its revenue GL (and cost-of-sales GL) and unit of measure. Everything here is
 * pure, so the review page, the Budget Builder and the detail spread share one definition.
 */
import type { Series } from './history';
import type { LeafDef } from './structure';
import type { PlanUnits } from './model';
import { unitPrefix } from './org';

export const UOMS = ['TON', 'GAL', 'BBL', 'LB', 'EA'] as const;
export type Uom = (typeof UOMS)[number];
export type PriceType = 'SELL' | 'COST';

export interface ProductDef {
  id: string;
  productCode: string;
  productName: string;
  productLine?: string;
  revenueGl: string;
  cogsGl?: string;
  baseUom: string;
  /** Gallons in one base unit (1 for GAL, ~233 for a short ton of asphalt), to compare with the model's sales volume. */
  galPerUom?: number;
  active: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface DriverUploadRec {
  id: string;
  kind: 'volume' | 'price';
  fiscalYear: number;
  versionName: string;
  fileName: string;
  rowCount: number;
  status: 'current' | 'replaced';
  companies: string;
  uploadedBy: string;
  uploadedAt: string;
}

export interface VolumeRow {
  companyCode: string;
  profitCenter: string;
  productCode: string;
  uom: string;
  customerSegment?: string;
  comment?: string;
  values: Series;
}

export interface PriceRow {
  companyCode: string;
  /** Blank: the company's price for every profit center without its own row. */
  profitCenter?: string;
  productCode: string;
  uom: string;
  priceType: PriceType;
  currency: string;
  /** null = no price for the period. */
  values: (number | null)[];
}

export interface DriverSetRec {
  id: string;
  name: string;
  fiscalYear: number;
  volumeUploadId: string;
  priceUploadId: string;
  revenue: number;
  cost?: number;
  rowCount: number;
  status: 'published' | 'withdrawn';
  note?: string;
  publishedBy: string;
  publishedAt: string;
}

/** How cost of sales follows driver revenue in a plan. */
export type CogsRule =
  | { method: 'basis' }
  /** Each unit (or the plan) keeps its basis gross margin %, period by period. */
  | { method: 'hold' }
  /** One gross margin % (0.25 = 25%) everywhere. */
  | { method: 'gm'; pct: number }
  /** Volume × the deck's COST price on each product's cost-of-sales GL. */
  | { method: 'cost' };

/** A plan's driver settings (PlanSettings.drivers). */
export interface DriverBasis {
  setId: string;
  setName: string;
  cogs: CogsRule;
}

export const COGS_RULES: { value: CogsRule['method']; label: string; help: string }[] = [
  { value: 'hold', label: 'Keep the basis gross margin %', help: 'Cost of sales moves with revenue so each unit keeps its basis gross margin %, period by period.' },
  { value: 'gm', label: 'Set a gross margin %', help: 'Cost of sales is backed into from one gross margin % you enter, applied to every unit and period.' },
  {
    value: 'cost',
    label: 'Volume × cost price',
    help: 'Cost of sales on each product’s cost-of-sales GL = volume × the price deck’s COST rows. Other cost-of-sales accounts keep the basis.',
  },
  { value: 'basis', label: 'Leave cost of sales at the basis', help: 'Only revenue changes; cost of sales stays as the basis has it (gross margin moves with revenue).' },
];

const zeros = (): Series => Array.from({ length: 12 }, () => 0);
const sum = (s: readonly (number | null)[]) => s.reduce<number>((a, b) => a + (b ?? 0), 0);

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

/** Parses CSV text (quoted fields, doubled quotes, CRLF, a leading BOM) into rows of cells. */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell);
      out.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    out.push(row);
  }
  return out.filter((r) => r.some((x) => x.trim() !== ''));
}

const csvCell = (v: unknown) => {
  const t = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t;
};
export const toCsv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

/** "Fiscal Year" / "fiscal_year" / "P1" → "fiscal_year" / "p01". */
const normHeader = (h: string) => {
  const k = h
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  const m = /^p_?(\d{1,2})$/.exec(k);
  return m ? `p${m[1].padStart(2, '0')}` : k;
};
export const PERIOD_COLUMNS = Array.from({ length: 12 }, (_, i) => `p${String(i + 1).padStart(2, '0')}`);

export const VOLUME_COLUMNS = ['fiscal_year', 'version_name', 'company_code', 'profit_center', 'product_code', 'uom', ...PERIOD_COLUMNS, 'customer_segment', 'comment'];
export const PRICE_COLUMNS = ['fiscal_year', 'deck_name', 'company_code', 'profit_center', 'product_code', 'uom', 'price_type', 'currency', ...PERIOD_COLUMNS];
export const PRODUCT_COLUMNS = ['product_code', 'product_name', 'product_line', 'revenue_gl', 'cogs_gl', 'base_uom', 'gal_per_uom', 'active'];
const REQUIRED = {
  volume: ['fiscal_year', 'version_name', 'company_code', 'profit_center', 'product_code', 'uom'],
  price: ['fiscal_year', 'deck_name', 'company_code', 'product_code', 'uom', 'price_type'],
  product: ['product_code', 'product_name', 'revenue_gl', 'base_uom'],
};

export interface FileIssue {
  /** File line (1 = header), or 0 for the whole file. */
  line: number;
  message: string;
}

export interface Parsed<T> {
  rows: T[];
  /** The file's one version name (volume) or deck name (price). */
  version: string;
  fiscalYear: number;
  errors: FileIssue[];
  warnings: FileIssue[];
}

/** SAP keys are kept as text; a GL typed as a number ("3105110") is padded to SAP's 10 digits. */
export const normGl = (v: string) => (/^\d+$/.test(v.trim()) ? v.trim().padStart(10, '0') : v.trim());
const amount = (v: string): number | null => {
  const t = v.trim().replace(/[$,\s]/g, '');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};

function table(text: string, kind: keyof typeof REQUIRED, errors: FileIssue[]) {
  const cells = parseCsv(text);
  if (!cells.length) {
    errors.push({ line: 0, message: 'The file is empty.' });
    return null;
  }
  const head = cells[0].map(normHeader);
  const missing = REQUIRED[kind].filter((c) => !head.includes(c));
  if (missing.length) errors.push({ line: 1, message: `Missing column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}.` });
  if (kind !== 'product') {
    const periods = PERIOD_COLUMNS.filter((c) => !head.includes(c));
    if (periods.length === 12) errors.push({ line: 1, message: 'No period columns (p01 … p12).' });
  }
  if (errors.length) return null;
  const col = (name: string) => head.indexOf(name);
  const get = (r: string[], name: string) => (col(name) < 0 ? '' : (r[col(name)] ?? '').trim());
  return { rows: cells.slice(1), get };
}

/** One version and one fiscal year per file; it must be the year being loaded. */
function oneVersion(rows: string[][], get: (r: string[], n: string) => string, nameCol: string, fy: number, errors: FileIssue[]) {
  const names = [...new Set(rows.map((r) => get(r, nameCol)).filter(Boolean))];
  if (names.length > 1) errors.push({ line: 0, message: `One ${nameCol.replace('_', ' ')} per file; this one has ${names.length}: ${names.slice(0, 4).join(', ')}.` });
  if (!names.length) errors.push({ line: 0, message: `${nameCol.replace('_', ' ')} is blank.` });
  rows.forEach((r, i) => {
    const y = Number(get(r, 'fiscal_year'));
    if (y !== fy) errors.push({ line: i + 2, message: `fiscal_year is ${get(r, 'fiscal_year') || 'blank'}; this upload is for FY${fy}.` });
  });
  return names[0] ?? '';
}

function periodValues(r: string[], get: (r: string[], n: string) => string, line: number, errors: FileIssue[], what: string): (number | null)[] {
  return PERIOD_COLUMNS.map((c) => {
    const v = amount(get(r, c));
    if (v !== null && (Number.isNaN(v) || v < 0)) {
      errors.push({ line, message: `${c} “${get(r, c)}” isn’t a ${what} (a number, 0 or more).` });
      return null;
    }
    return v;
  });
}

const productIndex = (products: ProductDef[]) => new Map(products.map((p) => [p.productCode.toUpperCase(), p]));

/** Checks a volume file against the product map. */
export function parseVolume(text: string, fy: number, products: ProductDef[]): Parsed<VolumeRow> {
  const errors: FileIssue[] = [];
  const warnings: FileIssue[] = [];
  const t = table(text, 'volume', errors);
  if (!t) return { rows: [], version: '', fiscalYear: fy, errors, warnings };
  const version = oneVersion(t.rows, t.get, 'version_name', fy, errors);
  const map = productIndex(products);
  const seen = new Map<string, number>();
  const rows: VolumeRow[] = [];
  t.rows.forEach((r, i) => {
    const line = i + 2;
    const co = t.get(r, 'company_code');
    const pc = t.get(r, 'profit_center').toUpperCase();
    const code = t.get(r, 'product_code').toUpperCase();
    const uom = (t.get(r, 'uom') || map.get(t.get(r, 'product_code').toUpperCase())?.baseUom || '').toUpperCase();
    const seg = t.get(r, 'customer_segment');
    if (!co) errors.push({ line, message: 'company_code is blank.' });
    if (!pc) errors.push({ line, message: 'profit_center is blank (volume is planned by profit center).' });
    const p = map.get(code);
    if (!code) errors.push({ line, message: 'product_code is blank.' });
    else if (!p) errors.push({ line, message: `Product ${code} isn’t in the product map.` });
    else if (!p.active) errors.push({ line, message: `Product ${code} is inactive in the product map.` });
    // The unit is optional: blank takes the product map's; given, it must be a known unit and match the map's (when set).
    if (uom && !UOMS.includes(uom as Uom)) errors.push({ line, message: `uom “${uom}” isn’t one of ${UOMS.join(', ')}.` });
    else if (uom && p?.baseUom && uom !== p.baseUom.toUpperCase()) errors.push({ line, message: `${code} is planned in ${p.baseUom}; this row is in ${uom}.` });
    const values = periodValues(r, t.get, line, errors, 'quantity');
    const key = [co, pc, code, uom, seg.toUpperCase()].join('|');
    if (seen.has(key)) errors.push({ line, message: `Same company, profit center, product and unit as line ${seen.get(key)}.` });
    else seen.set(key, line);
    if (values.every((v) => !v)) warnings.push({ line, message: 'Every period is blank or zero.' });
    rows.push({
      companyCode: co,
      profitCenter: pc,
      productCode: code,
      uom,
      customerSegment: seg || undefined,
      comment: t.get(r, 'comment') || undefined,
      values: values.map((v) => v ?? 0),
    });
  });
  return { rows, version, fiscalYear: fy, errors, warnings };
}

/** Checks a price deck against the product map. */
export function parsePrice(text: string, fy: number, products: ProductDef[]): Parsed<PriceRow> {
  const errors: FileIssue[] = [];
  const warnings: FileIssue[] = [];
  const t = table(text, 'price', errors);
  if (!t) return { rows: [], version: '', fiscalYear: fy, errors, warnings };
  const version = oneVersion(t.rows, t.get, 'deck_name', fy, errors);
  const map = productIndex(products);
  const seen = new Map<string, number>();
  const rows: PriceRow[] = [];
  t.rows.forEach((r, i) => {
    const line = i + 2;
    const co = t.get(r, 'company_code');
    const pc = t.get(r, 'profit_center').toUpperCase();
    const code = t.get(r, 'product_code').toUpperCase();
    const uom = (t.get(r, 'uom') || map.get(t.get(r, 'product_code').toUpperCase())?.baseUom || '').toUpperCase();
    const type = (t.get(r, 'price_type') || 'SELL').toUpperCase();
    const currency = (t.get(r, 'currency') || 'USD').toUpperCase();
    if (!co) errors.push({ line, message: 'company_code is blank.' });
    const p = map.get(code);
    if (!code) errors.push({ line, message: 'product_code is blank.' });
    else if (!p) errors.push({ line, message: `Product ${code} isn’t in the product map.` });
    if (uom && !UOMS.includes(uom as Uom)) errors.push({ line, message: `uom “${uom}” isn’t one of ${UOMS.join(', ')}.` });
    else if (uom && p?.baseUom && uom !== p.baseUom.toUpperCase()) errors.push({ line, message: `${code} is priced per ${p.baseUom}; this row is per ${uom}.` });
    if (type !== 'SELL' && type !== 'COST') errors.push({ line, message: `price_type “${type}” must be SELL or COST.` });
    if (type === 'COST' && p && !p.cogsGl) warnings.push({ line, message: `${code} has no cost-of-sales GL in the product map, so this COST price can’t be used.` });
    if (currency !== 'USD') errors.push({ line, message: `currency ${currency}: only USD is supported.` });
    const values = periodValues(r, t.get, line, errors, 'price');
    const key = [co, pc, code, uom, type].join('|');
    if (seen.has(key)) errors.push({ line, message: `Same company, profit center, product, unit and price type as line ${seen.get(key)}.` });
    else seen.set(key, line);
    rows.push({ companyCode: co, profitCenter: pc || undefined, productCode: code, uom, priceType: type as PriceType, currency, values });
  });
  return { rows, version, fiscalYear: fy, errors, warnings };
}

/** Reads a product map file (replaces or adds products by code). */
export function parseProducts(text: string, user: string, existing: ProductDef[], newId: () => string): Parsed<ProductDef> {
  const errors: FileIssue[] = [];
  const t = table(text, 'product', errors);
  if (!t) return { rows: [], version: '', fiscalYear: 0, errors, warnings: [] };
  const byCode = productIndex(existing);
  const seen = new Set<string>();
  const at = new Date().toISOString();
  const rows: ProductDef[] = [];
  t.rows.forEach((r, i) => {
    const line = i + 2;
    const code = t.get(r, 'product_code').toUpperCase();
    const uom = t.get(r, 'base_uom').toUpperCase();
    const gal = amount(t.get(r, 'gal_per_uom'));
    if (!code) return errors.push({ line, message: 'product_code is blank.' });
    if (seen.has(code)) errors.push({ line, message: `${code} appears twice.` });
    seen.add(code);
    if (!t.get(r, 'revenue_gl')) errors.push({ line, message: 'revenue_gl is blank.' });
    if (uom && !UOMS.includes(uom as Uom)) errors.push({ line, message: `base_uom “${uom}” isn’t one of ${UOMS.join(', ')} (or leave it blank).` });
    if (gal !== null && (Number.isNaN(gal) || gal <= 0)) errors.push({ line, message: 'gal_per_uom must be a positive number.' });
    const active = !/^(no|n|false|0|inactive)$/i.test(t.get(r, 'active'));
    rows.push({
      id: byCode.get(code)?.id ?? newId(),
      productCode: code,
      productName: t.get(r, 'product_name') || code,
      productLine: t.get(r, 'product_line') || undefined,
      revenueGl: normGl(t.get(r, 'revenue_gl')),
      cogsGl: t.get(r, 'cogs_gl') ? normGl(t.get(r, 'cogs_gl')) : undefined,
      baseUom: uom,
      galPerUom: gal ?? (uom === 'GAL' ? 1 : undefined),
      active,
      updatedBy: user,
      updatedAt: at,
    });
  });
  return { rows, version: '', fiscalYear: 0, errors, warnings: [] };
}

// ---------------------------------------------------------------------------
// Marry-up
// ---------------------------------------------------------------------------

/** One volume row with its price, revenue and (with a cost deck) cost. */
export interface Married {
  companyCode: string;
  profitCenter: string;
  productCode: string;
  productName: string;
  productLine?: string;
  uom: string;
  revenueGl: string;
  cogsGl?: string;
  galPerUom?: number;
  volume: Series;
  price: (number | null)[];
  /** Where the sell price came from: the profit center's own row, the company's, or nowhere. */
  priceSource: 'pc' | 'company' | 'none';
  cost: (number | null)[] | null;
  revenue: Series;
  /** Positive amounts; null without COST prices. */
  cogs: Series | null;
  comment?: string;
}

export type Severity = 'must' | 'check' | 'info';
export interface DriverException {
  severity: Severity;
  message: string;
  /** Married row (company|pc|product) it concerns, when one. */
  key?: string;
  /** Revenue at stake, for sorting. */
  amount?: number;
}

/** Prior-year facts by profit center (from the model) for the reasonableness checks. */
export interface PriorYear {
  /** RPRCTR → sales volume in gallons and revenue on the mapped revenue GLs. */
  byPc: Map<string, { gal: number; revenue: number }>;
  year: number;
}

/** What the model knows about a profit center and company (to catch typos). */
export interface KnownOrg {
  pcs: Set<string>;
  companies: Set<string>;
}

export interface MarryResult {
  rows: Married[];
  exceptions: DriverException[];
  revenue: number;
  cost: number | null;
  /** Price rows no volume used. */
  unusedPrices: number;
}

export const marriedKey = (m: Pick<Married, 'companyCode' | 'profitCenter' | 'productCode'>) => `${m.companyCode}|${m.profitCenter}|${m.productCode}`;
const periodList = (ps: number[]) => ps.map((p) => `P${String(p).padStart(2, '0')}`).join(', ');
const money = (v: number) => `${v < 0 ? '−' : ''}$${Math.abs(v) >= 1e6 ? `${(Math.abs(v) / 1e6).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}M` : Math.round(Math.abs(v)).toLocaleString('en-US')}`;

/** Thresholds for the reasonableness checks against the prior year. */
export const VOLUME_TOLERANCE = 0.25;
export const PRICE_TOLERANCE = 0.2;

/**
 * Joins volume to price on company, product and unit (a profit center's own price row wins over the company's),
 * and lists what must be fixed before the pair can be published, what deserves a look, and what is informational.
 */
export function marry(volume: VolumeRow[], prices: PriceRow[], products: ProductDef[], opts: { prior?: PriorYear; known?: KnownOrg } = {}): MarryResult {
  const map = productIndex(products);
  const priceKey = (co: string, pc: string, code: string, type: PriceType) => `${co}|${pc}|${code}|${type}`;
  const priceIdx = new Map<string, PriceRow>();
  for (const p of prices) priceIdx.set(priceKey(p.companyCode, p.profitCenter ?? '', p.productCode, p.priceType), p);
  const used = new Set<PriceRow>();
  const exceptions: DriverException[] = [];

  // Customer segments are summed: the plan has no customer grain.
  const merged = new Map<string, VolumeRow>();
  for (const v of volume) {
    const k = `${v.companyCode}|${v.profitCenter}|${v.productCode}`;
    const m = merged.get(k);
    if (m) m.values = m.values.map((x, i) => x + v.values[i]);
    else merged.set(k, { ...v, values: [...v.values] });
  }

  const rows: Married[] = [];
  for (const v of merged.values()) {
    const p = map.get(v.productCode);
    const key = `${v.companyCode}|${v.profitCenter}|${v.productCode}`;
    const pick = (type: PriceType) => {
      const own = priceIdx.get(priceKey(v.companyCode, v.profitCenter, v.productCode, type));
      const co = priceIdx.get(priceKey(v.companyCode, '', v.productCode, type));
      const row = own ?? co;
      if (row) used.add(row);
      return { row, source: own ? ('pc' as const) : co ? ('company' as const) : ('none' as const) };
    };
    const sell = pick('SELL');
    const costP = p?.cogsGl ? pick('COST') : { row: undefined, source: 'none' as const };
    const price = v.values.map((_, i) => sell.row?.values[i] ?? null);
    const cost = costP.row ? v.values.map((_, i) => costP.row!.values[i] ?? null) : null;
    const revenue = v.values.map((q, i) => (price[i] === null ? 0 : q * price[i]!));
    const cogs = cost ? v.values.map((q, i) => (cost[i] === null ? 0 : q * cost[i]!)) : null;
    rows.push({
      companyCode: v.companyCode,
      profitCenter: v.profitCenter,
      productCode: v.productCode,
      productName: p?.productName ?? v.productCode,
      productLine: p?.productLine,
      uom: v.uom,
      revenueGl: p?.revenueGl ?? '',
      cogsGl: p?.cogsGl,
      galPerUom: p?.galPerUom,
      volume: v.values,
      price,
      priceSource: sell.source,
      cost,
      revenue,
      cogs,
      comment: v.comment,
    });

    const label = `${v.profitCenter} · ${v.productCode}`;
    if (!p) exceptions.push({ severity: 'must', key, message: `${label}: product ${v.productCode} isn’t in the product map, so it has no revenue GL.`, amount: sum(revenue) });
    const missing = v.values.map((q, i) => (q > 0 && price[i] === null ? i + 1 : 0)).filter(Boolean);
    if (missing.length)
      exceptions.push({
        severity: 'must',
        key,
        message: `${label}: volume with no ${v.companyCode} sell price in ${missing.length === 12 ? 'any period' : periodList(missing)}.`,
        amount: sum(v.values.filter((_, i) => missing.includes(i + 1))),
      });
    if (cost) {
      const noCost = v.values.map((q, i) => (q > 0 && cost[i] === null ? i + 1 : 0)).filter(Boolean);
      if (noCost.length) exceptions.push({ severity: 'check', key, message: `${label}: no cost price in ${periodList(noCost)}; those periods add no cost of sales.` });
    }
    if (opts.known) {
      if (!opts.known.companies.has(v.companyCode))
        exceptions.push({ severity: 'must', key, message: `${label}: company ${v.companyCode} isn’t in the model.`, amount: sum(revenue) });
      if (!opts.known.pcs.has(v.profitCenter))
        exceptions.push({ severity: 'must', key, message: `${label}: profit center ${v.profitCenter} isn’t in the model.`, amount: sum(revenue) });
    }
  }

  // Against last year, by profit center (the model has sales volume by profit center, not by product).
  if (opts.prior) {
    const byPc = new Map<string, { gal: number; revenue: number; convertible: boolean }>();
    for (const m of rows) {
      const t = byPc.get(m.profitCenter) ?? { gal: 0, revenue: 0, convertible: true };
      t.gal += sum(m.volume) * (m.galPerUom ?? 0);
      if (!m.galPerUom) t.convertible = false;
      t.revenue += sum(m.revenue);
      byPc.set(m.profitCenter, t);
    }
    for (const [pc, t] of byPc) {
      const py = opts.prior.byPc.get(pc);
      if (!py || py.gal <= 0 || !t.convertible) continue;
      const dv = t.gal / py.gal - 1;
      if (Math.abs(dv) > VOLUME_TOLERANCE)
        exceptions.push({
          severity: 'check',
          message: `${pc}: volume ${dv > 0 ? '+' : '−'}${Math.abs(dv * 100).toFixed(0)}% vs FY${opts.prior.year} (more than ±${VOLUME_TOLERANCE * 100}%).`,
          amount: t.revenue,
        });
      if (py.revenue > 0 && t.gal > 0) {
        const dp = t.revenue / t.gal / (py.revenue / py.gal) - 1;
        if (Math.abs(dp) > PRICE_TOLERANCE)
          exceptions.push({
            severity: 'check',
            message: `${pc}: revenue per gallon ${dp > 0 ? '+' : '−'}${Math.abs(dp * 100).toFixed(0)}% vs FY${opts.prior.year} (more than ±${PRICE_TOLERANCE * 100}%).`,
            amount: t.revenue,
          });
      }
    }
  }

  const fallback = rows.filter((r) => r.priceSource === 'company').length;
  if (fallback) exceptions.push({ severity: 'info', message: `${fallback} row${fallback === 1 ? '' : 's'} use the company price (no profit-center price row).` });
  const unusedPrices = prices.filter((p) => !used.has(p)).length;
  if (unusedPrices) exceptions.push({ severity: 'info', message: `${unusedPrices} price row${unusedPrices === 1 ? '' : 's'} match no volume.` });

  const order: Record<Severity, number> = { must: 0, check: 1, info: 2 };
  exceptions.sort((a, b) => order[a.severity] - order[b.severity] || (b.amount ?? 0) - (a.amount ?? 0));
  const hasCost = rows.some((r) => r.cogs);
  return { rows, exceptions, revenue: rows.reduce((t, r) => t + sum(r.revenue), 0), cost: hasCost ? rows.reduce((t, r) => t + (r.cogs ? sum(r.cogs) : 0), 0) : null, unusedPrices };
}

export const mustFix = (r: MarryResult) => r.exceptions.filter((e) => e.severity === 'must').length;

/**
 * Prior-year revenue bridge by profit center: last year's revenue → volume (change in gallons at last year's
 * revenue per gallon) → price & mix (the rest). Only profit centers whose products convert to gallons and which
 * sold last year are bridged; the remainder is reported separately.
 */
export function revenueBridge(rows: Married[], prior: PriorYear) {
  const byPc = new Map<string, { gal: number; revenue: number; ok: boolean }>();
  for (const m of rows) {
    const t = byPc.get(m.profitCenter) ?? { gal: 0, revenue: 0, ok: true };
    t.gal += sum(m.volume) * (m.galPerUom ?? 0);
    t.ok &&= !!m.galPerUom;
    t.revenue += sum(m.revenue);
    byPc.set(m.profitCenter, t);
  }
  let pyRevenue = 0;
  let volume = 0;
  let price = 0;
  let outside = 0;
  for (const [pc, t] of byPc) {
    const py = prior.byPc.get(pc);
    if (!py || py.gal <= 0 || !t.ok) {
      outside += t.revenue;
      continue;
    }
    const pyRate = py.revenue / py.gal;
    pyRevenue += py.revenue;
    volume += (t.gal - py.gal) * pyRate;
    price += t.revenue - t.gal * pyRate;
  }
  return { pyRevenue, volume, price, bridged: pyRevenue + volume + price, outside };
}

// ---------------------------------------------------------------------------
// Into a plan
// ---------------------------------------------------------------------------

/** Where a GL lands in the plan: its plannable leaf (as the planning history files it). */
export type GlLeaf = (gl: string) => { node: string; label: string; sort: number } | null;

export interface OverlayInput {
  rows: Married[];
  glLeaf: GlLeaf;
  /** Broken out: the unit a company + profit center belongs to; null = outside the plan. */
  unitOf?: (company: string, pc: string) => string | null;
  /** Not broken out: whether a company + profit center is in the plan's scope. */
  inScope?: (company: string, pc: string) => boolean;
  leaves: LeafDef[];
  values: Map<string, Series>;
  units?: PlanUnits;
  cogs: CogsRule;
  /** Periods 1..actualsThrough are actuals and keep the basis. */
  actualsThrough: number;
}

export interface OverlayResult {
  leaves: LeafDef[];
  values: Map<string, Series>;
  units?: PlanUnits;
  notes: string[];
  /** Revenue placed in the plan, and left out (outside its scope or on a GL with no plan row). */
  placed: number;
  skipped: number;
}

const isRev = (node: string) => node === 'rev' || node.startsWith('rev:');
const isCogs = (node: string) => node === 'cogs' || node.startsWith('cogs:');

/** The amounts per plan leaf (revenue +, cost −) for one scope's married rows. */
function amountsByLeaf(rows: Married[], glLeaf: GlLeaf, cogs: CogsRule, labels: Map<string, { label: string; sort: number }>) {
  const rev = new Map<string, Series>();
  const cost = new Map<string, Series>();
  let skipped = 0;
  const add = (m: Map<string, Series>, node: string, s: Series, sign: number) => {
    const t = m.get(node) ?? zeros();
    s.forEach((v, i) => (t[i] += sign * v));
    m.set(node, t);
  };
  for (const r of rows) {
    const leaf = r.revenueGl ? glLeaf(r.revenueGl) : null;
    if (!leaf || !isRev(leaf.node)) {
      skipped += sum(r.revenue);
      continue;
    }
    labels.set(leaf.node, { label: leaf.label, sort: leaf.sort });
    add(rev, leaf.node, r.revenue, 1);
    if (cogs.method === 'cost' && r.cogs && r.cogsGl) {
      const c = glLeaf(r.cogsGl);
      if (c && isCogs(c.node)) {
        labels.set(c.node, { label: c.label, sort: c.sort });
        add(cost, c.node, r.cogs, -1);
      }
    }
  }
  return { rev, cost, skipped };
}

/** Lays one scope's driver amounts over its basis values (in place on a copy). */
function overlayScope(
  leaves: LeafDef[],
  values: Map<string, Series>,
  amounts: ReturnType<typeof amountsByLeaf>,
  labels: Map<string, { label: string; sort: number }>,
  cogs: CogsRule,
  cut: number
): { leaves: LeafDef[]; values: Map<string, Series> } {
  const out = new Map([...values].map(([k, v]) => [k, [...v]] as [string, Series]));
  const have = new Set(leaves.map((l) => l.node));
  const outLeaves = [...leaves];
  const ensure = (node: string) => {
    if (have.has(node)) return;
    have.add(node);
    const l = labels.get(node);
    outLeaves.push({ node, label: l?.label ?? node, sort: l?.sort ?? 0 });
    out.set(node, zeros());
  };
  const total = (pred: (n: string) => boolean, m: Map<string, Series>) => {
    const t = zeros();
    for (const [k, s] of m) if (pred(k)) s.forEach((v, i) => (t[i] += v));
    return t;
  };
  const revBefore = total(isRev, out);
  const cogsBefore = total(isCogs, out);

  for (const [node, s] of amounts.rev) {
    ensure(node);
    const v = out.get(node)!;
    for (let i = cut; i < 12; i++) v[i] = s[i];
  }
  if (cogs.method === 'cost')
    for (const [node, s] of amounts.cost) {
      ensure(node);
      const v = out.get(node)!;
      for (let i = cut; i < 12; i++) v[i] = s[i];
    }

  if (cogs.method === 'hold' || cogs.method === 'gm') {
    const revAfter = total(isRev, out);
    const cogsNodes = [...out.keys()].filter(isCogs);
    const fyRev = sum(revBefore);
    const fyCogs = sum(cogsBefore);
    for (let i = cut; i < 12; i++) {
      // Gross margin = (revenue + cost of sales) / revenue, costs negative. Hold: the period's own basis margin
      // (the full year's where the period had no revenue).
      const gm =
        cogs.method === 'gm' ? cogs.pct : Math.abs(revBefore[i]) > 0.5 ? (revBefore[i] + cogsBefore[i]) / revBefore[i] : Math.abs(fyRev) > 0.5 ? (fyRev + fyCogs) / fyRev : 0;
      const target = -revAfter[i] * (1 - gm);
      const base = cogsNodes.map((n) => out.get(n)![i]);
      const fyMix = cogsNodes.map((n) => sum(out.get(n)!));
      const w = Math.abs(sum(base)) > 0.5 ? base : Math.abs(sum(fyMix)) > 0.5 ? fyMix : null;
      if (!w) {
        // No cost-of-sales history at all: book it on the first driver product's cost-of-sales row, if any.
        const node = cogsNodes[0];
        if (node) out.get(node)![i] = target;
        continue;
      }
      const tw = sum(w);
      cogsNodes.forEach((n, j) => (out.get(n)![i] = (target * w[j]) / tw));
    }
  }
  for (const [k, v] of out)
    out.set(
      k,
      v.map((x) => Math.round(x * 100) / 100)
    );
  return { leaves: outLeaves.sort((a, b) => a.sort - b.sort), values: out };
}

/**
 * Lays a driver set over a plan's basis: each revenue row with driver volume takes volume × price (closed actual
 * periods keep their actuals), and cost of sales follows the chosen rule. Broken out, every unit gets its own rows.
 */
export function overlayDrivers(input: OverlayInput): OverlayResult {
  const { rows, glLeaf, cogs, actualsThrough: cut } = input;
  const notes: string[] = [];
  const labels = new Map<string, { label: string; sort: number }>();
  let placed = 0;
  let skipped = 0;

  if (input.units && input.unitOf) {
    const byUnit = new Map<string, Married[]>();
    for (const r of rows) {
      const u = input.unitOf(r.companyCode, r.profitCenter);
      if (!u || !input.units.units.some((x) => x.key === u)) {
        skipped += sum(r.revenue);
        continue;
      }
      const list = byUnit.get(u) ?? [];
      list.push(r);
      byUnit.set(u, list);
    }
    const units: PlanUnits = { ...input.units, leaves: { ...input.units.leaves }, baseline: { ...input.units.baseline } };
    for (const [u, list] of byUnit) {
      const amounts = amountsByLeaf(list, glLeaf, cogs, labels);
      skipped += amounts.skipped;
      placed += [...amounts.rev.values()].reduce((t, s) => t + sum(s.slice(cut)), 0);
      const vals = new Map(Object.entries(units.baseline[u] ?? {}));
      const res = overlayScope(units.leaves[u] ?? [], vals, amounts, labels, cogs, cut);
      units.leaves[u] = res.leaves;
      units.baseline[u] = Object.fromEntries(res.values);
    }
    // Units without driver volume still follow a set gross margin %.
    if (cogs.method === 'gm')
      for (const u of units.units) {
        if (byUnit.has(u.key)) continue;
        const res = overlayScope(
          units.leaves[u.key] ?? [],
          new Map(Object.entries(units.baseline[u.key] ?? {})),
          { rev: new Map(), cost: new Map(), skipped: 0 },
          labels,
          cogs,
          cut
        );
        units.baseline[u.key] = Object.fromEntries(res.values);
      }
    if (skipped > 0.5) notes.push(`${money(skipped)} of driver revenue is outside this plan’s units or on a GL with no revenue row, and was left out.`);
    notes.push(`Driver revenue placed in ${byUnit.size} of ${input.units.units.length} unit${input.units.units.length === 1 ? '' : 's'}.`);
    return { leaves: input.leaves, values: input.values, units, notes, placed, skipped };
  }

  const mine = input.inScope ? rows.filter((r) => input.inScope!(r.companyCode, r.profitCenter)) : rows;
  skipped += rows.filter((r) => !mine.includes(r)).reduce((t, r) => t + sum(r.revenue), 0);
  const amounts = amountsByLeaf(mine, glLeaf, cogs, labels);
  skipped += amounts.skipped;
  placed = [...amounts.rev.values()].reduce((t, s) => t + sum(s.slice(cut)), 0);
  const res = overlayScope(input.leaves, input.values, amounts, labels, cogs, cut);
  if (skipped > 0.5) notes.push(`${money(skipped)} of driver revenue is outside this plan’s scope or on a GL with no revenue row, and was left out.`);
  return { leaves: res.leaves, values: res.values, notes, placed, skipped };
}

/** Revenue rows (and, with a cost deck, cost rows) the drivers set, as plan row → detail key → amounts (plan signs). */
export function driverDetail(
  rows: Married[],
  glLeaf: GlLeaf,
  cogs: CogsRule,
  rowOf: (company: string, pc: string, node: string) => string | null,
  keyOf: (company: string, pc: string, gl: string) => string
): Map<string, Map<string, Series>> {
  const out = new Map<string, Map<string, Series>>();
  const add = (company: string, pc: string, gl: string, s: Series, sign: number) => {
    const leaf = glLeaf(gl);
    if (!leaf) return;
    const parent = rowOf(company, pc, leaf.node);
    if (!parent) return;
    const byKey = out.get(parent) ?? new Map<string, Series>();
    const k = keyOf(company, pc, gl);
    const t = byKey.get(k) ?? zeros();
    s.forEach((v, i) => (t[i] += sign * v));
    byKey.set(k, t);
    out.set(parent, byKey);
  };
  for (const r of rows) {
    if (r.revenueGl) add(r.companyCode, r.profitCenter, r.revenueGl, r.revenue, 1);
    if (cogs.method === 'cost' && r.cogs && r.cogsGl) add(r.companyCode, r.profitCenter, r.cogsGl, r.cogs, -1);
  }
  return out;
}

/** The unit prefix of a plan row ("" when not broken out). */
export const rowFor = (unit: string | null, node: string) => (unit === null ? node : unitPrefix(unit) + node);

// ---------------------------------------------------------------------------
// Volume changed by a profit-center owner (price stays the deck's)
// ---------------------------------------------------------------------------

export interface VolumeChange {
  /** The row as the unit has it now (accepted volume, else the set's). */
  row: Married;
  after: Series;
}

/**
 * What changed volume does to a unit, in $ per plan leaf and period (plan signs): revenue moves by the volume change
 * × the deck's sell price on the product's revenue row; cost of sales follows the plan's rule — the unit's own gross
 * margin % in that period (hold), a set gross margin %, the volume change × the deck's cost price (cost), or not at
 * all (basis). Closed actual periods never move.
 */
export function volumeDeltas(
  changes: VolumeChange[],
  glLeaf: GlLeaf,
  cogs: CogsRule,
  unitValues: Map<string, Series>,
  actualsThrough: number
): { deltas: Map<string, Series>; skipped: string[] } {
  const deltas = new Map<string, Series>();
  const skipped: string[] = [];
  const bump = (node: string, i: number, v: number) => {
    const s = deltas.get(node) ?? zeros();
    s[i] += v;
    deltas.set(node, s);
  };
  const revDelta = zeros();
  for (const { row, after } of changes) {
    const leaf = row.revenueGl ? glLeaf(row.revenueGl) : null;
    if (!leaf || !isRev(leaf.node)) {
      skipped.push(`${row.profitCenter} · ${row.productCode}`);
      continue;
    }
    const costLeaf = cogs.method === 'cost' && row.cost && row.cogsGl ? glLeaf(row.cogsGl) : null;
    for (let i = actualsThrough; i < 12; i++) {
      const dv = (after[i] ?? 0) - (row.volume[i] ?? 0);
      if (!dv) continue;
      const dr = dv * (row.price[i] ?? 0);
      bump(leaf.node, i, dr);
      revDelta[i] += dr;
      if (costLeaf && isCogs(costLeaf.node)) bump(costLeaf.node, i, -dv * (row.cost![i] ?? 0));
    }
  }

  if (cogs.method === 'hold' || cogs.method === 'gm') {
    const total = (pred: (n: string) => boolean) => {
      const t = zeros();
      for (const [k, s] of unitValues) if (pred(k)) s.forEach((v, i) => (t[i] += v));
      return t;
    };
    const rev = total(isRev);
    const cost = total(isCogs);
    const fyRev = sum(rev);
    const fyCost = sum(cost);
    const cogsNodes = [...unitValues.keys()].filter((k) => isCogs(k) && k !== 'cogs');
    for (let i = actualsThrough; i < 12; i++) {
      if (!revDelta[i]) continue;
      // Cost of sales per $ of revenue (negative): 1 − gross margin.
      const ratio =
        cogs.method === 'gm' ? -(1 - cogs.pct) : Math.abs(rev[i]) > 0.5 ? cost[i] / rev[i] : Math.abs(fyRev) > 0.5 ? fyCost / fyRev : 0;
      const dc = revDelta[i] * ratio;
      if (!dc) continue;
      const w = cogsNodes.map((n) => unitValues.get(n)![i]);
      const fy = cogsNodes.map((n) => sum(unitValues.get(n)!));
      const weights = Math.abs(sum(w)) > 0.5 ? w : Math.abs(sum(fy)) > 0.5 ? fy : null;
      if (!weights) {
        if (cogsNodes[0]) bump(cogsNodes[0], i, dc);
        continue;
      }
      const tw = sum(weights);
      cogsNodes.forEach((n, j) => bump(n, i, (dc * weights[j]) / tw));
    }
  }
  for (const [k, s] of deltas)
    deltas.set(
      k,
      s.map((x) => Math.round(x * 100) / 100)
    );
  return { deltas, skipped };
}
