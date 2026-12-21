/**
 * Self-service field list: the dimensions and values a user can drop on Rows / Columns / Values / Filters.
 * Every field is a real column or measure of the ECC Financials Model; labels are the business names.
 *
 * Values come in three kinds:
 * - `fact`: defined in the query on FACT_SAP_PCA01 (income-statement accounts only, like the P&L Analysis),
 *   so they split by every dimension, accounts included.
 * - `volume`: sums of FACT_SALES_ORDER_SUMMARY. That table has no account relationship.
 * - `model`: the model's own measures — the financial sections (Revenue … Net Income as Actual / Budget / Plan)
 *   and any other model measure. Fixed statement lines, so they ignore account grouping.
 * `ignores` lists the dimension groups a value doesn't split by (it repeats its total there).
 * Fields on anything the active model profile lacks are left out (src/profile).
 */
import { available } from '@/profile';

export type DimGroup = 'Company' | 'Profit center' | 'Region' | 'Account' | 'Time' | 'Data';
/** Value sections in the field list: the financial lines (named by METRICS), Account amounts, Volume, More model measures. */
export type ValueGroup = string;
export type ValueUnit = 'currency' | 'percent' | 'points' | 'number' | 'ratio';

export interface DimField {
  id: string;
  label: string;
  group: DimGroup;
  /** Grouped together; shown joined by " · " (e.g. GL code and name). The first column is the filter column. */
  cols: string[];
  /** Time fields sort by their value, not by size. */
  ordered?: boolean;
  /** Display text for a raw value (e.g. "2027006" → "FY2027 P06"). */
  display?: (v: string) => string;
  /** A period-013 value (folded into period 012 when the Period 013 toggle is on). */
  isP13?: (v: string) => boolean;
  desc?: string;
}

export interface ValueField {
  id: string;
  label: string;
  group: ValueGroup;
  kind: 'fact' | 'volume' | 'model';
  /** DAX expression evaluated per cell, over the query's DEFINE measures. */
  expr: string;
  /** Or a raw expression the query wraps with the period 013 rule (volumes, per-ton, other model measures). */
  base?: string;
  /** "Revenue · Actual" — the label with its section, where the label alone is ambiguous. */
  fullLabel?: string;
  unit: ValueUnit;
  /** Dimension groups this value doesn't split by. */
  ignores?: DimGroup[];
  desc?: string;
}

const F = 'FACT_SAP_PCA01';
const H = 'DIM_SAP_HIERARCHY_1INCSTMT';
const PC = 'DIM_SAP_HIERARCHY_PCDEMO';
const C = 'DIM_COMPANY';
const D = 'DATE_FISCALPERIOD';
const R = 'DIM_EAE_HIER_FIN';
const S = 'FACT_SALES_ORDER_SUMMARY';

export const TABLES = { F, H, PC, C, D, R, S };

const fyPeriod = (v: string) => (/^\d{7}$/.test(v) ? `FY${v.slice(0, 4)} P${v.slice(5)}` : v);
const fyQuarter = (v: string) => (/^\d{6}$/.test(v) ? `FY${v.slice(0, 4)} Q${Number(v.slice(4))}` : v);
const period = (v: string) => (/^\d{3}$/.test(v) ? `P${v.slice(1)}` : v);

const ALL_DIMS: DimField[] = [
  { id: 'segment', label: 'Business segment', group: 'Company', cols: [`${C}[Business Segment]`] },
  { id: 'cgroup', label: 'Company group', group: 'Company', cols: [`${C}[CompanyGroup]`] },
  { id: 'company', label: 'Company', group: 'Company', cols: [`${C}[CompanyNameWithCode]`] },
  { id: 'pcl2', label: 'Profit center L2', group: 'Profit center', cols: [`${PC}[ProfitCenterL2]`] },
  { id: 'pcl3', label: 'Profit center L3', group: 'Profit center', cols: [`${PC}[ProfitCenterL3]`], desc: 'Divisions, e.g. "CR Granite Paving Operations".' },
  { id: 'pcl4', label: 'Profit center L4', group: 'Profit center', cols: [`${PC}[ProfitCenterL4]`] },
  { id: 'pc', label: 'Profit center', group: 'Profit center', cols: [`${PC}[ProfitCenter]`] },
  { id: 'opsRegion', label: 'Ops region', group: 'Region', cols: [`${R}[Ops Region]`], desc: 'EAE regions (a non-SAP mapping); blank outside EAE.' },
  { id: 'salesRegion', label: 'Sales region', group: 'Region', cols: [`${R}[Sales Region]`], desc: 'EAE sales regions; blank outside EAE.' },
  { id: 'plant', label: 'Plant', group: 'Region', cols: [`${R}[Plant Name]`] },
  { id: 'section', label: 'Statement section', group: 'Account', cols: [`${H}[FinStmtLevel2]`], desc: 'Revenues, Cost of Sales, Expenses, Other Income (Expense), Provision for Income Taxes.' },
  { id: 'line', label: 'Statement line', group: 'Account', cols: [`${H}[FinStmtLevel3]`] },
  { id: 'subline', label: 'Account group (L4)', group: 'Account', cols: [`${H}[AccountL4]`] },
  { id: 'gl', label: 'GL account', group: 'Account', cols: [`${H}[RACCT]`, `${H}[MaxHierLevelValue]`] },
  { id: 'fy', label: 'Fiscal year', group: 'Time', cols: [`${D}[FiscalYear]`], ordered: true, display: (v) => `FY${v}` },
  { id: 'fq', label: 'Fiscal quarter', group: 'Time', cols: [`${D}[FiscalYearQuarter]`], ordered: true, display: fyQuarter },
  { id: 'fp', label: 'Fiscal period', group: 'Time', cols: [`${D}[FiscalYearPeriod]`], ordered: true, display: fyPeriod, isP13: (v) => v.endsWith('013'), desc: 'Year and period; P13 holds year-end adjustments.' },
  { id: 'pnum', label: 'Period of year', group: 'Time', cols: [`${D}[FISCALPERIOD]`], ordered: true, display: period, isP13: (v) => v === '013', desc: 'P01–P13 across years, for seasonality.' },
  { id: 'status', label: 'Actual / forecast', group: 'Data', cols: [`${F}[ActPlanStatus]`], desc: 'Open periods carry forecast in actuals ("Plan").' },
  { id: 'closed', label: 'Closed flag', group: 'Data', cols: [`${F}[Closed Flag]`], desc: '1 = books closed for the company and period.' },
];
/** Fields the active model can answer (see src/profile). */
export const DIMS = ALL_DIMS.filter((d) => available(d.cols.join(' ')));

/**
 * The financial sections: each a set of the model's own measures (Actual / Budget / Plan), so they match the
 * report pages exactly. They are fixed lines of the statement, so they don't split by account fields.
 * Costs (Cost of Sales, Total Expenses) come back positive, as the model returns them.
 */
export interface Metric {
  key: string;
  label: string;
  /** Model measure (or expression) per scenario. */
  act: string;
  bgt: string;
  pln: string;
  unit: 'currency' | 'percent';
  desc: string;
}

export const METRICS: Metric[] = [
  { key: 'rev', label: 'Revenue', act: '[Act Revenue]', bgt: '[Bgt Revenue]', pln: '[Pln Revenue]', unit: 'currency', desc: 'The model’s [Act / Bgt / Pln Revenue].' },
  { key: 'cogs', label: 'Cost of Sales', act: '[Act COGS]', bgt: '[Bgt COGS]', pln: '[Pln COGS]', unit: 'currency', desc: 'The model’s [Act / Bgt / Pln COGS] (positive).' },
  { key: 'gp', label: 'Gross Profit', act: '[Act Gross Profit]', bgt: '[Bgt Gross Profit]', pln: '[Pln Gross Profit]', unit: 'currency', desc: 'The model’s [Act / Bgt / Pln Gross Profit].' },
  { key: 'gm', label: 'Gross Margin %', act: '[Act Margin %]', bgt: '[Bgt Margin %]', pln: '[Pln Margin %]', unit: 'percent', desc: 'The model’s [Act / Bgt / Pln Margin %]: gross profit ÷ revenue. Differences are in percentage points.' },
  { key: 'oi', label: 'Operating Income', act: '[Act Operating Income]', bgt: '[Bgt Operating Income]', pln: '[Pln Operating Income]', unit: 'currency', desc: 'The model’s [Act / Bgt / Pln Operating Income].' },
  {
    key: 'exp',
    label: 'Total Expenses',
    act: '[Act Expenses Before Taxes & Interest]',
    bgt: '([Bgt Gross Profit] - [Bgt Operating Income])',
    pln: '[Pln Expenses Before Taxes & Interest]',
    unit: 'currency',
    desc: 'The statement’s Expenses section (operating, marketing, G&A, D&A), positive: the model’s [Act / Pln Expenses Before Taxes & Interest]. The model has no budget version, so Budget = [Bgt Gross Profit] − [Bgt Operating Income] (the same identity holds for actuals).',
  },
  { key: 'ebitda', label: 'EBITDA', act: '[Act EBITDA]', bgt: '[Bgt EBITDA]', pln: '[Pln EBITDA]', unit: 'currency', desc: 'The model’s [Act / Bgt / Pln EBITDA].' },
  { key: 'ni', label: 'Net Income', act: '[Act Net Income]', bgt: '[Bgt Net Income]', pln: '[Pln Net Income]', unit: 'currency', desc: 'The model’s [Act / Bgt / Pln Net Income].' },
];

/** Query measure name for a metric scenario, e.g. [SS rev act]. */
export const metricRef = (key: string, s: 'act' | 'bgt' | 'pln' | 'py') => `[SS ${key} ${s}]`;

const NO_ACCOUNT: DimGroup[] = ['Account', 'Data'];

function metricValues(m: Metric): ValueField[] {
  const [a, b, p, py] = (['act', 'bgt', 'pln', 'py'] as const).map((s) => metricRef(m.key, s));
  const pts = m.unit === 'percent';
  const base = { group: m.label, kind: 'model' as const, ignores: NO_ACCOUNT };
  const diffUnit: ValueUnit = pts ? 'points' : 'currency';
  const out: ValueField[] = [
    { ...base, id: `${m.key}:act`, label: 'Actual', expr: a, unit: m.unit, desc: m.desc },
    { ...base, id: `${m.key}:bgt`, label: 'Budget', expr: b, unit: m.unit, desc: m.desc },
    { ...base, id: `${m.key}:pln`, label: 'Plan', expr: p, unit: m.unit, desc: m.desc },
    { ...base, id: `${m.key}:py`, label: 'Actual PY', expr: py, unit: m.unit, desc: 'Actual for the same periods one year earlier.' },
    { ...base, id: `${m.key}:vBgt`, label: 'vs Budget', expr: `${a} - ${b}`, unit: diffUnit },
    { ...base, id: `${m.key}:vPln`, label: 'vs Plan', expr: `${a} - ${p}`, unit: diffUnit },
    { ...base, id: `${m.key}:vPy`, label: 'vs PY', expr: `${a} - ${py}`, unit: diffUnit },
  ];
  if (!pts)
    out.push(
      { ...base, id: `${m.key}:vBgtPct`, label: 'vs Budget %', expr: `DIVIDE(${a} - ${b}, ABS(${b}))`, unit: 'percent' },
      { ...base, id: `${m.key}:vPyPct`, label: 'Growth vs PY %', expr: `DIVIDE(${a} - ${py}, ABS(${py}))`, unit: 'percent' },
    );
  return out.map((v) => ({ ...v, fullLabel: `${m.label} · ${v.label}` }));
}

/** The query's own account-level measures, written once into DEFINE (see query.ts). */
export const BASE_MEASURES = {
  act: `-SUM(${F}[ACTUAL])`,
  bgt: `-SUM(${F}[BUDGET])`,
  pln: `-SUM(${F}[PLAN])`,
};

const ACCOUNT: ValueGroup = 'Account amounts';
const vol = (id: string, label: string, col: string, unit: ValueUnit): ValueField => ({ id, label, group: 'Volume', kind: 'volume', base: `SUM(${S}[${col}])`, expr: '', unit, ignores: NO_ACCOUNT });

const ALL_VALUES: ValueField[] = [
  ...METRICS.flatMap(metricValues),
  {
    id: 'act',
    label: 'Actual',
    group: ACCOUNT,
    kind: 'fact',
    expr: '[SS Actual]',
    unit: 'currency',
    desc: 'Income-statement postings for whatever accounts are in the row: revenue and income positive, costs negative (or costs positive with “Costs +”). With no account field it is net income.',
  },
  { id: 'bgt', label: 'Budget', group: ACCOUNT, kind: 'fact', expr: '[SS Budget]', unit: 'currency' },
  { id: 'pln', label: 'Plan', group: ACCOUNT, kind: 'fact', expr: '[SS Plan]', unit: 'currency' },
  { id: 'py', label: 'Actual PY', group: ACCOUNT, kind: 'fact', expr: '[SS Actual PY]', unit: 'currency', desc: 'The same periods one year earlier.' },
  { id: 'vBgt', label: 'Actual vs Budget', group: ACCOUNT, kind: 'fact', expr: '[SS Actual] - [SS Budget]', unit: 'currency' },
  { id: 'vBgtPct', label: 'Actual vs Budget %', group: ACCOUNT, kind: 'fact', expr: 'DIVIDE([SS Actual] - [SS Budget], ABS([SS Budget]))', unit: 'percent' },
  { id: 'vPln', label: 'Actual vs Plan', group: ACCOUNT, kind: 'fact', expr: '[SS Actual] - [SS Plan]', unit: 'currency' },
  { id: 'vPy', label: 'Actual vs PY', group: ACCOUNT, kind: 'fact', expr: '[SS Actual] - [SS Actual PY]', unit: 'currency' },
  { id: 'vPyPct', label: 'Growth vs PY %', group: ACCOUNT, kind: 'fact', expr: 'DIVIDE([SS Actual] - [SS Actual PY], ABS([SS Actual PY]))', unit: 'percent' },
  { id: 'share', label: '% of revenue', group: ACCOUNT, kind: 'fact', expr: `DIVIDE([SS Actual], CALCULATE([SS Actual], REMOVEFILTERS(${H}), ${H}[FinStmtLevel2] = "Revenues"))`, unit: 'percent', desc: 'Actual ÷ the same slice’s revenue.' },
  vol('tons', 'Short tons', 'Total QTY Short Ton', 'number'),
  vol('bbl', 'Barrels', 'Total QTY Barrels', 'number'),
  vol('gal', 'Gallons', 'Total QTY Gallons', 'number'),
  vol('sales', 'Sales (no freight)', 'Total Sales No Freight Amt', 'currency'),
  vol('thruFee', 'Thru fee', 'Total Sales Thru Fee', 'currency'),
  vol('thruCost', 'Thruput cost', 'Total Thruput Cost', 'currency'),
  { id: 'perTon', label: 'Revenue per ton', group: 'Volume', kind: 'model', base: '[Act $/Ton]', expr: '', unit: 'ratio', ignores: NO_ACCOUNT, desc: 'The model’s [Act $/Ton].' },
  { id: 'gmTon', label: 'Gross margin per ton', group: 'Volume', kind: 'model', base: '[GM Actual/Ton]', expr: '', unit: 'ratio', ignores: NO_ACCOUNT, desc: 'The model’s [GM Actual/Ton].' },
];
export const VALUES = ALL_VALUES.filter((v) => available(`${v.base ?? ''} ${v.expr}`));

/** Ids from the first version of the page (kept so saved explorations still open). */
const ALIASES: Record<string, string> = {
  'm:rev': 'rev:act',
  'm:cogs': 'cogs:act',
  'm:gp': 'gp:act',
  'm:ebitda': 'ebitda:act',
  'm:oi': 'oi:act',
  'm:ni': 'ni:act',
  'm:bgtRev': 'rev:bgt',
  'm:bgtNi': 'ni:bgt',
  'm:perTon': 'perTon',
  'm:gmTon': 'gmTon',
};

/** A measure picked from the model's full list (INFO.VIEW.MEASURES), kept by name. */
export const modelValue = (name: string, folder?: string): ValueField => ({
  id: `mm:${name}`,
  label: name,
  group: 'More model measures',
  kind: 'model',
  base: `[${name.replace(/]/g, ']]')}]`,
  expr: '',
  unit: /%|pct|percent|margin %/i.test(name) ? 'percent' : 'currency',
  ignores: NO_ACCOUNT,
  desc: folder ? `Model measure · ${folder.replace(/\\/g, ' › ')}` : 'Model measure',
});

export const dimById = (id: string) => DIMS.find((d) => d.id === id);
export const valueById = (id: string): ValueField | undefined =>
  VALUES.find((v) => v.id === (ALIASES[id] ?? id)) ?? (id.startsWith('mm:') ? modelValue(id.slice(3)) : undefined);
/** A saved or template id in its current form. */
export const canonicalValue = (id: string) => ALIASES[id] ?? id;

/** Visible measures of the model, for "More model measures". */
export const modelMeasuresQuery = () =>
  `EVALUATE SELECTCOLUMNS(FILTER(INFO.VIEW.MEASURES(), NOT [IsHidden] && NOT CONTAINSSTRING([Name], "Color") && NOT CONTAINSSTRING([Name], "Label") && NOT CONTAINSSTRING([Name], "Display")), "name", [Name], "folder", [DisplayFolder]) ORDER BY [name]`;
