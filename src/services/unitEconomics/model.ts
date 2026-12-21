/**
 * Unit Economics: revenue, cost to serve and EBITDA per unit of volume sold, by profit center.
 * Modelled on the "KPIs that run the business" briefing (revenue per gallon − cost to serve per gallon =
 * EBITDA per gallon), on the ECC Financials Model.
 *
 * Volume comes from FACT_SALES_ORDER_SUMMARY (company × profit center × fiscal period), which carries
 * gallons, barrels and short tons for every row, plus invoice and customer counts. Volume figures are
 * limited to the SEG business segment for now.
 */

import { profile } from '@/profile';

/** The business segment the page reports, as queries name it (volume reporting is SEG only for now; profiles map it). */
export const SEGMENT = 'SEG';
/** That segment as page text, and a company in it to suggest. */
export const SEGMENT_NAME = profile.volumeSegment.name;
export const SEGMENT_EXAMPLE = profile.volumeSegment.example;

export type VolumeUnit = 'gal' | 'bbl' | 'ton';

export interface UnitDef {
  key: VolumeUnit;
  /** Slicer button text. */
  button: string;
  /** "gallon", used in "per gallon". */
  singular: string;
  plural: string;
  /** Short form for axis and table headings: "gal". */
  abbr: string;
  /** FACT_SALES_ORDER_SUMMARY column. */
  column: string;
  /** A small, meaningful move per unit for "Every … = $X a year". */
  step: number;
  stepText: string;
  /** Gallons show per-unit amounts under $1 in cents (49¢), as the briefing does. */
  cents: boolean;
}

export const UNITS: Record<VolumeUnit, UnitDef> = {
  gal: { key: 'gal', button: 'Gallon', singular: 'gallon', plural: 'gallons', abbr: 'gal', column: 'Total QTY Gallons', step: 0.01, stepText: '1¢ a gallon', cents: true },
  bbl: { key: 'bbl', button: 'Barrel', singular: 'barrel', plural: 'barrels', abbr: 'bbl', column: 'Total QTY Barrels', step: 0.1, stepText: '10¢ a barrel', cents: false },
  ton: { key: 'ton', button: 'Short Ton', singular: 'short ton', plural: 'short tons', abbr: 'ton', column: 'Total QTY Short Ton', step: 1, stepText: '$1 a ton', cents: false },
};

export const UNIT_KEYS: VolumeUnit[] = ['gal', 'bbl', 'ton'];

/** Which profit centers' P&L the per-unit figures divide by volume. */
export type PcBasis = 'volume' | 'all';

/**
 * Cost to serve, in the briefing's six lines. Operating, Marketing and G&A share the same Level 4
 * groups (Salaries, Rental & Throughput, …), keyed `1OPER…`, `1MKT…`, `1ADM…`; each line takes the
 * listed suffixes from all three. Cost of sales is the statement's Cost of Sales section.
 */
export type CostKey = 'cogs' | 'people' | 'plant' | 'contract' | 'office' | 'corp' | 'da' | 'other' | 'int' | 'tax';
export type LineKey = 'rev' | CostKey;

export interface CostLine {
  key: CostKey;
  label: string;
  /** What it holds, for the help panel and the KPI tree. */
  holds: string;
  /** Who moves it (the briefing's bottom row). */
  lever: string;
  color: string;
  /** Level 4 suffixes (after 1OPER / 1MKT / 1ADM); cost of sales has none. */
  suffixes?: string[];
  /** Takes whatever Operating / Marketing / G&A the other lines don't. */
  rest?: boolean;
  /** Below EBITDA: the P&L Analysis line it reads (same account nodes as that page). */
  analysis?: 'da' | 'other' | 'int' | 'tax';
}

const PREFIXES = ['1OPER', '1MKT', '1ADM'];

export const COST_LINES: CostLine[] = [
  { key: 'cogs', label: 'Cost of sales', holds: 'Product, freight and other cost of sales', lever: 'Supply and freight terms', color: '#A5A5A5' },
  { key: 'people', label: 'People (pay + benefits)', holds: 'Salaries; employee taxes, benefits & expenses', lever: 'Staffing, overtime, benefits', color: '#C0504D', suffixes: ['SAL', 'EMP'] },
  {
    key: 'plant',
    label: 'Plants, rent & throughput',
    holds: 'Rental & throughput, utilities & plant fuel, repairs & maintenance, fuel, chemicals, lab, waste, marine, transportation',
    lever: 'Plant and terminal network',
    color: '#C0504D',
    suffixes: ['RENT', 'UTIL', 'REP', 'FUEL', 'CHEM', 'LAB', 'WST', 'MAR', 'TRAN', 'DISC'],
  },
  { key: 'contract', label: 'Contract services', holds: 'Contract services', lever: 'Outside services', color: '#C0504D', suffixes: ['CONT'] },
  {
    key: 'office',
    label: 'Office, insurance, other',
    holds: 'Office supplies, communications, travel, insurance, taxes & licenses, advertising, other supplies — and any other Operating, Marketing or G&A group',
    lever: 'Office, travel, insurance',
    color: '#C0504D',
    // The remainder of Operating + Marketing + G&A, so the six lines always add up to EBITDA.
    rest: true,
  },
  { key: 'corp', label: 'Management fees & allocations', holds: 'Management fees and allocations charged in from other profit centers', lever: 'Set by corporate', color: '#C0504D', suffixes: ['MGMT', 'ALLOC'] },
  { key: 'da', label: 'Depreciation & amortization', holds: 'Depreciation & amortization (1DEPRAMORT)', lever: 'Capital spending', color: '#8A8E93', analysis: 'da' },
  { key: 'other', label: 'Other (income) expense', holds: 'Other non-operating income and expense (income shows as a negative cost)', lever: 'Non-operating items', color: '#8A8E93', analysis: 'other' },
  { key: 'int', label: 'Interest & financing', holds: 'Interest & other financing costs (1INTEREST)', lever: 'Financing', color: '#8A8E93', analysis: 'int' },
  { key: 'tax', label: 'Income taxes', holds: 'Provision for income taxes (1PROVTAXES)', lever: 'Tax', color: '#8A8E93', analysis: 'tax' },
];

export const COST = Object.fromEntries(COST_LINES.map((c) => [c.key, c])) as Record<CostKey, CostLine>;
export const COST_KEYS = COST_LINES.map((c) => c.key);

/**
 * The profit measure the page reports per unit (the Profit Measure slicer). Each takes revenue less the
 * lines listed: Gross margin = cost of sales only; EBITDA adds operating, marketing and G&A (the six
 * cost-to-serve lines); Operating income adds D&A (P&L Analysis's "Terminal contribution"); net income
 * before taxes adds other income / expense and interest; net income adds income taxes.
 */
export type ProfitKey = 'gm' | 'ebitda' | 'oi' | 'nibt' | 'ni';

export interface ProfitDef {
  key: ProfitKey;
  /** "EBITDA", "Operating income" … */
  label: string;
  /** The label inside a sentence: "EBITDA", "operating income". */
  text: string;
  /** Slicer button text. */
  button: string;
  /** What revenue less the profit is called: "Cost to serve" for EBITDA. */
  costLabel: string;
  costText: string;
  lines: CostKey[];
  /** Below operating income much of the line is booked at company level, so profit-center comparisons mostly show where it is booked. */
  companyLevel?: boolean;
}

const OPERATING: CostKey[] = ['cogs', 'people', 'plant', 'contract', 'office', 'corp'];

export const PROFITS: Record<ProfitKey, ProfitDef> = {
  gm: { key: 'gm', label: 'Gross margin', text: 'gross margin', button: 'Gross margin', costLabel: 'Cost of sales', costText: 'cost of sales', lines: ['cogs'] },
  ebitda: { key: 'ebitda', label: 'EBITDA', text: 'EBITDA', button: 'EBITDA', costLabel: 'Cost to serve', costText: 'cost to serve', lines: OPERATING },
  oi: { key: 'oi', label: 'Operating income', text: 'operating income', button: 'Operating income', costLabel: 'Cost incl. D&A', costText: 'cost including D&A', lines: [...OPERATING, 'da'] },
  nibt: { key: 'nibt', label: 'Net income before taxes', text: 'net income before taxes', button: 'NI before taxes', costLabel: 'Cost before taxes', costText: 'cost before taxes', lines: [...OPERATING, 'da', 'other', 'int'], companyLevel: true },
  ni: { key: 'ni', label: 'Net income', text: 'net income', button: 'Net income', costLabel: 'Total cost', costText: 'total cost', lines: [...OPERATING, 'da', 'other', 'int', 'tax'], companyLevel: true },
};

export const PROFIT_KEYS: ProfitKey[] = ['gm', 'ebitda', 'oi', 'nibt', 'ni'];

/** The cost lines a measure takes from revenue, in P&L order. */
export const linesOf = (p: ProfitDef) => COST_LINES.filter((c) => p.lines.includes(c.key));

/** Running costs: the measure's lines other than cost of sales (the "largely fixed" block of the seasonality view). */
export const runningKeys = (p: ProfitDef) => p.lines.filter((k) => k !== 'cogs');

/** The Level 4 keys of a cost line, e.g. people → 1OPERSAL, 1MKTSAL, 1ADMSAL, 1OPEREMP, … (none below EBITDA). */
export const l4Keys = (c: CostLine) => (c.suffixes ?? []).flatMap((s) => PREFIXES.map((p) => `${p}${s}`));

/** Fiscal periods 001–012 run July–June (DATE_FISCALPERIOD[MonthStartDate_Calendar]). */
export const MONTHS = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];

/** Monthly views compare the window's last three years. */
export const MONTHLY_YEARS = 3;
