/**
 * Pure calculations for the CFO pages: P&L breakdowns, the period-analysis
 * table, balance-sheet bridges, DuPont ROE and the rule-based commentary.
 */
import { fmtKind, fmtPct, money, samePlan } from '@/lib/finance';
import type { DaxRow } from '@/services/financials/runDax';
import type { BsSnapshot, CashFlow } from '@/services/scorecard/calc';

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

// ---------------------------------------------------------------------------
// P&L breakdown (sign corrected: income positive, costs negative)
// ---------------------------------------------------------------------------

export interface PnlBreakdown {
  rev: number;
  cogs: number;
  gp: number;
  opex: number;
  mkt: number;
  ga: number;
  da: number;
  oi: number;
  ebitda: number;
  otherIncome: number;
  interest: number;
  nibt: number;
  tax: number;
  ni: number;
}

/** Totals from {@link pnlLinesQuery} rows (AccountTypeName × FinStmtLevel3). */
export function pnlBreakdown(rows: DaxRow[]): PnlBreakdown {
  const sum = (acct: string, l3?: string) =>
    rows.filter((r) => r.AccountTypeName === acct && (l3 === undefined || r.FinStmtLevel3 === l3)).reduce((t, r) => t + n(r.v), 0);
  const rev = sum('Revenues');
  const cogs = sum('Cost of Sales');
  const opex = sum('Expenses', 'Operating Expenses');
  const mkt = sum('Expenses', 'Marketing Expenses');
  const ga = sum('Expenses', 'General & Administrative');
  const da = sum('Expenses', 'Depreciation & Amortization');
  const expenses = sum('Expenses');
  const otherAll = sum('Other Income (Expense)');
  const interest = sum('Other Income (Expense)', 'Interest & Other Financing Costs');
  const tax = sum('Provision for Income Taxes');
  const gp = rev + cogs;
  const oi = gp + expenses;
  const nibt = oi + otherAll;
  // Any expense line outside the four named ones is folded into operating expenses.
  const opexAll = opex + (expenses - opex - mkt - ga - da);
  return { rev, cogs, gp, opex: opexAll, mkt, ga, da, oi, ebitda: oi - da, otherIncome: otherAll - interest, interest, nibt, tax, ni: nibt + tax };
}

// ---------------------------------------------------------------------------
// Period analysis table (month · YTD · full year; costs positive)
// ---------------------------------------------------------------------------

export const PERIOD_KEYS = ['act', 'sply', 'bgt', 'ytd', 'pytd', 'bytd', 'bcy', 'proj'] as const;
export type PeriodKey = (typeof PERIOD_KEYS)[number];

export interface PeriodLineDef {
  label: string;
  /** AccountTypeName of the line, or a Level 3 line under it. */
  acct: string;
  l3?: string;
  /** A cost: increases are unfavourable. */
  cost?: boolean;
  /** Subtotal row (bold, rule above). */
  subtotal?: boolean;
  indent?: boolean;
}

/** The statement lines the Period Analysis shows, in order (the model's AccountTypeName subtotals are capitalised). */
export const PERIOD_LINES: PeriodLineDef[] = [
  { label: 'Revenue', acct: 'Revenues' },
  { label: 'Cost of sales', acct: 'Cost of Sales', cost: true, indent: true },
  { label: 'Gross profit', acct: 'GROSS PROFIT', subtotal: true },
  { label: 'Operating expenses', acct: 'Expenses', l3: 'Operating Expenses', cost: true, indent: true },
  { label: 'Marketing expenses', acct: 'Expenses', l3: 'Marketing Expenses', cost: true, indent: true },
  { label: 'General & administrative', acct: 'Expenses', l3: 'General & Administrative', cost: true, indent: true },
  { label: 'Depreciation & amortization', acct: 'Expenses', l3: 'Depreciation & Amortization', cost: true, indent: true },
  { label: 'Total expenses', acct: 'Expenses', cost: true },
  { label: 'Operating income', acct: 'OPERATING INCOME', subtotal: true },
  { label: 'Other income', acct: 'Other Income (Expense)', l3: 'Other Income', indent: true },
  { label: 'Interest & financing costs', acct: 'Other Income (Expense)', l3: 'Interest & Other Financing Costs', indent: true },
  { label: 'Profit before tax', acct: 'NET INCOME BEFORE TAXES', subtotal: true },
  { label: 'Income taxes', acct: 'Provision for Income Taxes', cost: true, indent: true },
  { label: 'Net income', acct: 'NET INCOME', subtotal: true },
  { label: 'EBITDA', acct: 'EBITDA', subtotal: true },
];

export type PeriodValues = Record<PeriodKey, number | null>;

/** Values of each {@link PERIOD_LINES} line from the account-level and Level 3 query rows. */
export function periodTable(accounts: DaxRow[], detail: DaxRow[]): { def: PeriodLineDef; values: PeriodValues }[] {
  const pick = (r: DaxRow | undefined) =>
    Object.fromEntries(PERIOD_KEYS.map((k) => [k, r && typeof r[k] === 'number' ? (r[k] as number) : null])) as PeriodValues;
  const eq = (a: unknown, b: string) => String(a ?? '').toLowerCase() === b.toLowerCase();
  return PERIOD_LINES.map((def) => ({
    def,
    values: pick(def.l3 ? detail.find((r) => eq(r.AccountTypeName, def.acct) && eq(r.FinStmtLevel3, def.l3!)) : accounts.find((r) => eq(r.AccountTypeName, def.acct))),
  }));
}

// ---------------------------------------------------------------------------
// Balance sheet
// ---------------------------------------------------------------------------

/** Balance-sheet measures used across the pages, from scorecardBsKpiQuery rows. */
export interface BsKpis {
  cash: number;
  ar: number;
  inventory: number;
  ap: number;
  currentAssets: number;
  currentLiabilities: number;
  totalAssets: number;
  totalDebt: number;
  equity: number;
  workingCapital: number;
  netDebt: number;
  currentRatio: number | null;
  quickRatio: number | null;
  debtToEquity: number | null;
}

export function bsKpis(r: DaxRow | undefined): BsKpis | undefined {
  if (!r) return undefined;
  const o = (k: string) => (typeof r[k] === 'number' ? (r[k] as number) : null);
  return {
    cash: n(r.cash),
    ar: n(r.ar),
    inventory: n(r.inventory),
    ap: n(r.ap),
    currentAssets: n(r.currentAssets),
    currentLiabilities: n(r.currentLiabilities),
    totalAssets: n(r.totalAssets),
    totalDebt: n(r.totalDebt),
    equity: n(r.equity),
    workingCapital: n(r.workingCapital),
    netDebt: n(r.netDebt),
    currentRatio: o('currentRatio'),
    quickRatio: o('quickRatio'),
    debtToEquity: o('debtToEquity'),
  };
}

export const ratioOf = (a: number, b: number) => (Math.abs(b) < 0.5 ? null : a / b);

/** Asset composition at one date: cash, receivables, inventory, other current, PP&E, investments & other. */
export function assetMix(k: BsKpis, s: BsSnapshot) {
  const line = (l3: string) => s.lines[`Assets|${l3}`] ?? 0;
  const nonCurrent = Object.entries(s.lines).filter(([key]) => key.startsWith('Assets|') && key !== 'Assets|Current Assets' && key !== 'Assets|Property, Plant & Equipment');
  return {
    cash: k.cash,
    ar: k.ar,
    inventory: k.inventory,
    otherCurrent: k.currentAssets - k.cash - k.ar - k.inventory,
    ppe: line('Property, Plant & Equipment'),
    otherNonCurrent: nonCurrent.reduce((t, [, v]) => t + v, 0),
  };
}

/** Liabilities + equity composition: payables, other current, non-current liabilities, equity. */
export function fundingMix(k: BsKpis) {
  return {
    ap: k.ap,
    otherCurrent: k.currentLiabilities - k.ap,
    nonCurrent: k.totalDebt - k.currentLiabilities,
    equity: k.totalAssets - k.totalDebt,
  };
}

/** Total assets from opening to closing, explained by the change in each asset group. */
export function assetBridge(open: ReturnType<typeof assetMix>, close: ReturnType<typeof assetMix>) {
  const parts: [string, keyof typeof open][] = [
    ['Cash', 'cash'],
    ['Receivables', 'ar'],
    ['Inventory', 'inventory'],
    ['Other current', 'otherCurrent'],
    ['PP&E', 'ppe'],
    ['Investments & other', 'otherNonCurrent'],
  ];
  const total = (m: typeof open) => Object.values(m).reduce((t, v) => t + v, 0);
  return { opening: total(open), closing: total(close), steps: parts.map(([label, k]) => ({ label, value: close[k] - open[k] })) };
}

// ---------------------------------------------------------------------------
// DuPont return on equity (rolling 12 months)
// ---------------------------------------------------------------------------

export interface Dupont {
  roe: number | null;
  margin: number | null;
  turnover: number | null;
  leverage: number | null;
}

/** ROE = net margin × asset turnover × financial leverage, on rolling-12 net income and revenue. */
export function dupont(ni12: number, rev12: number, assets: number, equity: number): Dupont {
  return { roe: ratioOf(ni12, equity), margin: ratioOf(ni12, rev12), turnover: ratioOf(rev12, assets), leverage: ratioOf(assets, equity) };
}

/** ROE movement split into margin, turnover and leverage effects (sequential substitution). */
export function roeBridge(a: Dupont, b: Dupont) {
  if ([a.margin, a.turnover, a.leverage, b.margin, b.turnover, b.leverage].some((v) => v === null)) return undefined;
  const [m0, t0, l0, m1, t1, l1] = [a.margin!, a.turnover!, a.leverage!, b.margin!, b.turnover!, b.leverage!];
  const roe0 = m0 * t0 * l0;
  const margin = m1 * t0 * l0 - roe0;
  const turnover = m1 * t1 * l0 - m1 * t0 * l0;
  const leverage = m1 * t1 * l1 - m1 * t1 * l0;
  return { opening: roe0, margin, turnover, leverage, closing: m1 * t1 * l1 };
}

// ---------------------------------------------------------------------------
// Commentary (rule-based, from the figures on the page)
// ---------------------------------------------------------------------------

const vs = (a: number, b: number | null | undefined, what: string) => {
  if (b === null || b === undefined || !b) return '';
  const d = a - b;
  return `${d >= 0 ? 'ahead of' : 'behind'} ${what} by ${money(Math.abs(d))} (${fmtPct(d, b)})`;
};

export function incomeCommentary(p: {
  rev: number;
  bRev: number | null;
  pRev?: number | null;
  pyRev: number | null;
  gp: number;
  bGp: number | null;
  ebitda: number;
  bEbitda: number | null;
  ni: number;
  bNi: number | null;
  pNi?: number | null;
}): string[] {
  const out: string[] = [];
  // Plan is mentioned only where it differs from budget.
  const parts = [vs(p.rev, p.bRev, 'budget'), samePlan(p.bRev, p.pRev) ? '' : vs(p.rev, p.pRev, 'plan'), vs(p.rev, p.pyRev, 'last year')].filter(Boolean);
  out.push(`Revenue of **${money(p.rev)}** is ${parts.join(' and ') || 'reported'}.`);
  const behind = (
    [
      ['gross profit', p.gp, p.bGp],
      ['EBITDA', p.ebitda, p.bEbitda],
      ['net income', p.ni, p.bNi],
    ] as const
  ).filter(([, a, b]) => b !== null && a < b);
  out.push(
    behind.length
      ? `Margin pressure: ${behind.map(([l]) => l).join(', ')} ${behind.length > 1 ? 'are' : 'is'} **below budget**.`
      : 'Gross profit, EBITDA and net income are all **at or above budget**.'
  );
  const niPlan = samePlan(p.bNi, p.pNi) ? '' : vs(p.ni, p.pNi, 'plan');
  if (niPlan) out.push(`Net income is ${niPlan}.`);
  if (p.rev) out.push(`Net margin is **${fmtKind('pct', p.ni / p.rev)}**, EBITDA margin **${fmtKind('pct', p.ebitda / p.rev)}**.`);
  return out;
}

export function balanceCommentary(cur: BsKpis, open: BsKpis | undefined): string[] {
  const out: string[] = [];
  if (open) {
    const d = cur.totalAssets - open.totalAssets;
    out.push(`Total assets ${d >= 0 ? 'grew' : 'fell'} by **${money(Math.abs(d))}** since the opening balance, to ${money(cur.totalAssets)}.`);
    const dAr = cur.ar - open.ar;
    if (Math.abs(dAr) >= 0.5) out.push(`Receivables ${dAr < 0 ? 'fell' : 'rose'} by **${money(Math.abs(dAr))}**${dAr < 0 ? ', releasing cash' : ', absorbing cash'}.`);
  }
  if (cur.currentRatio !== null) {
    const cash = ratioOf(cur.cash, cur.currentLiabilities);
    out.push(
      `Current ratio **${fmtKind('ratio', cur.currentRatio)}**${cash !== null ? ` and cash ratio **${fmtKind('ratio', cash)}**` : ''} — ${
        cur.currentRatio >= 1.5 ? 'comfortable short-term coverage' : cur.currentRatio >= 1 ? 'adequate short-term coverage' : 'current obligations exceed current assets'
      }.`
    );
  }
  return out;
}

export function cashCommentary(cf: CashFlow, ebitda: number | null): string[] {
  const out: string[] = [];
  out.push(`Operating cash flow of **${money(cf.operating)}**${ebitda ? ` converts ${fmtKind('pct', cf.operating / ebitda)} of EBITDA` : ''}; free cash flow **${money(cf.freeCashFlow)}** after ${money(-cf.capex)} of capital expenditure.`);
  const wc = cf.lines.filter((l) => l.section === 'operating' && l.label.startsWith('Change')).reduce((t, l) => t + l.value, 0);
  if (Math.abs(wc) >= 0.5) out.push(`Working capital ${wc < 0 ? 'absorbed' : 'released'} **${money(Math.abs(wc))}**.`);
  out.push(`Cash moved from ${money(cf.opening)} to **${money(cf.closing)}** (investing ${money(cf.investing)}, financing ${money(cf.financing)}).`);
  return out;
}

/** Short cash-flow line label for waterfalls: "Change in current assets (excl. cash)" → "Δ current assets". */
export const cfLabel = (label: string) =>
  label
    .replace(/^Change in /, 'Δ ')
    .replace(' (excl. cash)', '')
    .replace('Depreciation & amortization', 'D&A')
    .replace('Dividends & other equity movements', 'Dividends & other')
    .replace('property, plant & equipment', 'PP&E');
