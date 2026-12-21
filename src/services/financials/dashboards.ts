/**
 * Queries behind the P&L and Balance Sheet dashboard visuals. Every value,
 * label and color is a model measure used by the Power BI report, so cards
 * read exactly as they do there (e.g. "▼ -$9.9M | -2.4%" in the model's red).
 */
import { filterArgs, treatas, type Filters } from './dax';

export type TimeDisplayed = 'Current Month' | 'QTD' | 'YTD' | 'Rolling 12 Months';
export const TIME_OPTIONS: TimeDisplayed[] = ['Current Month', 'QTD', 'YTD', 'Rolling 12 Months'];
/** The same window one year earlier, named for the Time Displayed: SPLY (same period last year), PYQTD, PYTD, Prior R12. */
export const PY_LABEL: Record<TimeDisplayed, string> = { 'Current Month': 'SPLY', QTD: 'PYQTD', YTD: 'PYTD', 'Rolling 12 Months': 'Prior R12' };

export type ViewBy = 'Company' | 'Profit Center L2' | 'Profit Center L3' | 'Profit Center';
/** In button order (a 2 × 2 grid): Company, PC L2 / PC L3, Profit Center. */
export const VIEW_BY_OPTIONS: ViewBy[] = ['Company', 'Profit Center L2', 'Profit Center L3', 'Profit Center'];

/** Bar-chart category per "View By" button (a level of zParameter_DynamicDimension). */
export const VIEW_BY_COLUMN: Record<ViewBy, string> = {
  Company: 'DIM_COMPANY[CompanyNameWithCode]',
  'Profit Center L2': 'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL2]',
  'Profit Center L3': 'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL3]',
  'Profit Center': 'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenter]',
};

/** The model's bar-chart title names the View By group ("… by Profit Center"); name the level instead. */
export const viewByTitle = (title: unknown, v: ViewBy) => (title ? String(title).replace(/by Profit Center\s*$/i, `by ${v}`) : undefined);

/** A View By's bar label in query results (the bare column name, e.g. "ProfitCenterL2"). */
export const viewByLabel = (v: ViewBy, row: Record<string, unknown>) => String(row[VIEW_BY_COLUMN[v].replace(/^.*\[|\]$/g, '')] ?? '');

export interface KpiDef {
  title: string;
  value: string;
  /** Pre-formatted label measure, e.g. "[Cash Card Label]", when the card shows one. */
  valueLabel?: string;
  kind: 'currency' | 'percent' | 'ratio' | 'days';
  lines: { prefix: string; label: string; color?: string }[];
}

const m = (name: string) => `[${name}]`;

export const PNL_KPIS: KpiDef[] = (
  [
    ['Revenue', 'Act Revenue SelectedTime', 'Revenue', 'currency'],
    ['Gross Profit', 'Act Gross Profit SelectedTime', 'Gross Profit', 'currency'],
    ['Margin %', 'Act Margin % SelectedTime', 'Margin %', 'percent'],
    ['Net Income', 'Act Net Income SelectedTime', 'Net Income', 'currency'],
    ['EBITDA', 'Act EBITDA SelectedTime', 'EBITDA', 'currency'],
  ] as const
).map(([title, value, stem, kind]) => ({
  title,
  value: m(value),
  kind,
  lines: [
    { prefix: 'vs. Plan:', label: m(`${stem} vs. Pln Variance Label`), color: m(`${stem} vs. Pln Variance Color`) },
    { prefix: 'vs. LY:', label: m(`${stem} vs. LY Variance Label`), color: m(`${stem} vs. LY Variance Color`) },
  ],
}));

export const BS_KPIS: KpiDef[] = [
  { title: 'Cash', value: m('Cash'), kind: 'currency', lines: bsLines('Cash') },
  { title: 'Working Capital', value: m('Working Capital'), kind: 'currency', lines: bsLines('Working Capital') },
  { title: 'Total Debt', value: m('Total Debt'), kind: 'currency', lines: bsLines('Total Debt') },
  { title: 'Equity', value: m('Equity'), kind: 'currency', lines: bsLines('Equity') },
  {
    title: 'Current Ratio',
    value: m('Current Ratio Card Label'),
    kind: 'ratio',
    lines: bsLines('Current Ratio'),
  },
  {
    title: 'DSO',
    value: m('Days Sales Outstanding Label'),
    kind: 'days',
    lines: bsLines('Days Sales Outstanding', true),
  },
  {
    title: 'DIO',
    value: m('Days Inventory Outstanding Label'),
    kind: 'days',
    lines: bsLines('Days Inventory Outstanding', true),
  },
  {
    title: 'D/E Ratio',
    value: m('Debt to Equity Ratio Card Label'),
    kind: 'ratio',
    lines: [
      {
        prefix: 'vs. Pr Mth:',
        label: m('Debt to Equity Ratio vs. Prior Mth Variance Label'),
        color: m('Debt to Equity Ratio vs. Prior Mth Variance Color'),
      },
      // The report pairs the "Debt-to-Equity" LY label with the "Debt to Equity Ratio" color.
      {
        prefix: 'vs. Pr Yr:',
        label: m('Debt-to-Equity vs. LY Variance Label'),
        color: m('Debt to Equity Ratio vs. LY Variance Color'),
      },
    ],
  },
];

function bsLines(stem: string, colored = false): KpiDef['lines'] {
  return [
    {
      prefix: 'vs. Pr Mth:',
      label: m(`${stem} vs. Prior Mth Variance Label`),
      color: colored ? m(`${stem} vs. Prior Mth Variance Color`) : undefined,
    },
    {
      prefix: 'vs. Pr Yr:',
      label: m(`${stem} vs. LY Variance Label`),
      color: colored ? m(`${stem} vs. LY Variance Color`) : undefined,
    },
  ];
}

const timeFilter = (t: TimeDisplayed) => treatas([t], 'zHelper_TimeSelection[Description2]');
// The model's parameter groups every profit-center level under "Profit Center".
const viewByFilter = (v: ViewBy) => treatas([v === 'Company' ? 'Company' : 'Profit Center'], 'zParameter_DynamicDimension[Value4]');
/** Account the P&L bar and trend show; the waterfall cross-filter swaps it (default Net Income). */
export const DEFAULT_ACCOUNT = 'NET INCOME';
export const ACCOUNT_COLUMN = 'zHelper_IncomeStmt_FinancialsStructure[AccountTypeName]';
/** Account filter; null = none (a matrix-row cross-filter scopes the query instead). */
const account = (name: string | null) => (name ? [treatas([name], ACCOUNT_COLUMN)] : []);

/** One row: k{i} value, k{i}_l{j} label, k{i}_c{j} color. */
export function kpiQuery(kpis: KpiDef[], filters: Filters, time?: TimeDisplayed): string {
  const cols = kpis.flatMap((k, i) => [
    `"k${i}", ${k.value}`,
    ...k.lines.flatMap((l, j) => [
      `"k${i}_l${j}", ${l.label}`,
      ...(l.color ? [`"k${i}_c${j}", ${l.color}`] : []),
    ]),
  ]);
  const args = [...filterArgs(filters), ...(time ? [timeFilter(time)] : [])];
  return `EVALUATE SUMMARIZECOLUMNS(\n  ${[...args, ...cols].join(',\n  ')}\n)`;
}

export function pnlBarQuery(
  filters: Filters,
  time: TimeDisplayed,
  viewBy: ViewBy,
  accountName: string | null = DEFAULT_ACCOUNT
): string {
  return `EVALUATE SUMMARIZECOLUMNS(
  ${[
    VIEW_BY_COLUMN[viewBy],
    ...account(accountName),
    ...filterArgs(filters),
    timeFilter(time),
    viewByFilter(viewBy),
    '"v", [Act (P&L) SelectedTime - Label Abbrev]',
    '"title", IGNORE([IncomeStatementBarChartTitle])',
  ].join(',\n  ')}
)`;
}

/** Revenues → Cost of Sales → Expenses → Other Income → Taxes, as the report's waterfall shows. */
export const WATERFALL_STEPS = [
  'Revenues',
  'Cost of Sales',
  'Expenses',
  'Other Income (Expense)',
  'Provision for Income Taxes',
];

export interface WaterfallStep {
  /** AccountTypeName a click cross-filters to. */
  key: string;
  label: string;
  value: number;
  /** Running-total bar drawn from zero. */
  total?: boolean;
  /** False for bars that aren't an account (D&A), so they can't be clicked. */
  selectable?: boolean;
  /** Hover note explaining how the bar is derived. */
  note?: string;
}

/**
 * A true P&L waterfall from the account totals (sign corrected) and D&A:
 * Revenues → Cost of Sales → Gross Profit → Expenses excl. D&A → EBITDA →
 * D&A → Operating Income → Other Income (Expense) → Pre-Tax Income → Income
 * Taxes → Net Income. Totals are running sums, so the bars always add up.
 */
const fmtM = (x: number) => `$${(x / 1e6).toFixed(2)}M`;

export function waterfallSteps(values: Record<string, number | undefined>, da: number): WaterfallStep[] {
  if (!WATERFALL_STEPS.some((s) => values[s] !== undefined)) return [];
  const v = (k: string) => values[k] ?? 0;
  const out: WaterfallStep[] = [];
  let run = 0;
  const step = (key: string, label: string, value: number, extra: Partial<WaterfallStep> = {}) => {
    run += value;
    out.push({ key, label, value, ...extra });
  };
  const total = (key: string, label: string) => out.push({ key, label, value: run, total: true });
  step('Revenues', 'Revenues', v('Revenues'));
  step('Cost of Sales', 'Cost of Sales', v('Cost of Sales'));
  total('GROSS PROFIT', 'Gross Profit');
  // Expenses (which include D&A) less D&A; D&A then gets its own bar after EBITDA.
  step('Expenses excl. D&A', 'Exp. excl. D&A', v('Expenses') + da, {
    note: `Expenses ${fmtM(-v('Expenses'))} (incl. D&A) − D&A ${fmtM(da)} = ${fmtM(-(v('Expenses') + da))}`,
  });
  total('EBITDA', 'EBITDA');
  step('Depreciation & Amortization', 'D&A', -da);
  total('OPERATING INCOME', 'Op. Income');
  step('Other Income (Expense)', 'Other Inc. (Exp.)', v('Other Income (Expense)'));
  total('NET INCOME BEFORE TAXES', 'Pre-Tax Income');
  step('Provision for Income Taxes', 'Income Taxes', v('Provision for Income Taxes'));
  total('NET INCOME', 'Net Income');
  return out;
}

export function pnlWaterfallQuery(filters: Filters, time: TimeDisplayed): string {
  return `EVALUATE SUMMARIZECOLUMNS(
  ${[
    'zHelper_IncomeStmt_FinancialsStructure[AccountTypeName]',
    treatas(WATERFALL_STEPS, 'zHelper_IncomeStmt_FinancialsStructure[AccountTypeName]'),
    ...filterArgs(filters),
    timeFilter(time),
    '"v", [Act (P&L) SelectedTime (sign corrected)]',
    // D&A (on the Expenses row) splits Expenses so the waterfall can show EBITDA; its sign varies with grouping, hence ABS.
    `"da", IGNORE(ABS(CALCULATE([Act (P&L) SelectedTime (sign corrected)], ${treatas(['Depreciation & Amortization'], 'DIM_SAP_HIERARCHY_1INCSTMT[FinStmtLevel3]')})))`,
  ].join(',\n  ')}
)`;
}

export function pnlTrendQuery(
  filters: Filters,
  time: TimeDisplayed,
  accountName: string | null = DEFAULT_ACCOUNT
): string {
  return `EVALUATE SUMMARIZECOLUMNS(
  ${[
    'zHelper_DisconnectedDateView[YearPeriod]',
    ...account(accountName),
    ...filterArgs(filters),
    timeFilter(time),
    '"cur", [Curr Mth R12 Trend (P&L) Display]',
    '"ly", IGNORE([SPLY Curr Mth R12 Trend (P&L)])',
    '"pln", IGNORE([Pln Curr Mth R12 Trend (P&L)])',
    '"title", IGNORE([IncomeStatement12MthTrendTitle])',
  ].join(',\n  ')}
)
ORDER BY zHelper_DisconnectedDateView[YearPeriod]`;
}

export function bsBarQuery(filters: Filters, viewBy: ViewBy): string {
  return `EVALUATE SUMMARIZECOLUMNS(
  ${[
    VIEW_BY_COLUMN[viewBy],
    ...filterArgs(filters),
    viewByFilter(viewBy),
    '"v", [Act (Balance Sheet) - Default to WC]',
    '"title", IGNORE([Balance Sheet Analysis Title])',
  ].join(',\n  ')}
)`;
}

export function bsTrendQuery(filters: Filters): string {
  return `EVALUATE SUMMARIZECOLUMNS(
  ${[
    'zHelper_DisconnectedDateView[YearPeriod]',
    ...filterArgs(filters),
    '"cur", [Curr Mth R12 Balance (Balance Sheet)]',
    '"title", IGNORE([Balance Sheet Analysis Title - 12 Mth Trend])',
  ].join(',\n  ')}
)
ORDER BY zHelper_DisconnectedDateView[YearPeriod]`;
}
