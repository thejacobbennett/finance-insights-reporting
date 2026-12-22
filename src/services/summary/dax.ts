/**
 * Financial Summary and Financial Analyzer: the "ISL Financial Summary" and "Financial Analyzer" pages of the
 * ISL Financials Report. That report is a composite model whose local measures switch between the model's
 * SelectedTime measures by a disconnected metric table; here the page picks the measure, and the few local
 * measures with no model equivalent (SG&A plan and prior for the Value Displayed window) are written out as the
 * report writes them.
 */
import type { TimeDisplayed } from '@/services/financials/dashboards';
import { filterArgs, treatas, type Filters } from '@/services/financials/dax';
import { tagged } from '@/services/staticEngine/requests';

const D = 'DATE_FISCALPERIOD';
const TRENDS = 'DATE_FISCALPERIOD_TRENDS';
const PNL_L2 = 'DIM_SAP_HIERARCHY_1INCSTMT[AccountL2]';
const summarize = (args: string[], order?: string) =>
  `EVALUATE\nSUMMARIZECOLUMNS(\n  ${args.join(',\n  ')}\n)${order ? `\nORDER BY ${order}` : ''}`;
/** The Value Displayed window (zHelper_TimeSelection: MTD, QTD, YTD, R12), which every SelectedTime measure reads. */
export const timeArg = (t: TimeDisplayed) => treatas([t], 'zHelper_TimeSelection[Description2]');

/** The report's button labels for the shared Time Displayed. */
export const TIME_SHORT: Record<TimeDisplayed, string> = { 'Current Month': 'MTD', QTD: 'QTD', YTD: 'YTD', 'Rolling 12 Months': 'R12' };

// ---------------------------------------------------------------------------
// Financial Summary
// ---------------------------------------------------------------------------

/** Rows of the summary matrix, top down: Segment › Company Group › Company › Profit Center. */
export const SUMMARY_LEVELS = [
  'DIM_COMPANY[Business Segment]',
  'DIM_COMPANY[CompanyGroup]',
  'DIM_COMPANY[CompanyNameWithCode]',
  'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenter]',
];
export const bareName = (ref: string) => ref.replace(/^.*\[|\]$/g, '');

/** "Report View": the middle column of each metric. */
export type Compare = 'Plan' | 'PY';

export interface SummaryMetric {
  label: string;
  /** Lower is better (Δ coloured the other way). */
  cost?: boolean;
  act: string;
  plan: (t: TimeDisplayed) => string;
  prior: (t: TimeDisplayed) => string;
  /** The trend chart, by fiscal period: the month's actual, plan, 3-year average and prior year. */
  trend: { act: string; plan: string; avg: string; py: string };
}

const sel = (c: string) => `SELECTEDVALUE(${D}[${c}])`;
/**
 * A measure over the Value Displayed window ending at the As Of period, `back` years earlier — the report's
 * "Plan SG&A SelectedTime" / "Actual SG&A SelectedTime Prior", for SG&A, which the model has no SelectedTime plan or prior for.
 */
function windowed(measure: string, t: TimeDisplayed, back = 0): string {
  const fy = `${D}[FiscalYear] = ${sel('FiscalYear')}${back ? ` - ${back}` : ''}`;
  const p = sel('PeriodNum');
  switch (t) {
    case 'Current Month':
      return `CALCULATE(${measure}, ALL(${D}), ${fy} && ${D}[PeriodNum] = ${p})`;
    case 'QTD':
      return `CALCULATE(${measure}, ALL(${D}), ${fy} && ${D}[FiscalQuarter] = ${sel('FiscalQuarter')} && ${D}[PeriodNum] <= ${p})`;
    case 'YTD':
      return `CALCULATE(${measure}, ALL(${D}), ${fy} && ${D}[PeriodNum] <= ${p})`;
    case 'Rolling 12 Months': {
      const end = `MAX(${D}[MonthStartDate_Fiscal])`;
      return `CALCULATE(${measure}, ALL(${D}), DATESBETWEEN(${D}[MonthStartDate_Fiscal], EDATE(${end}, ${-11 - 12 * back}), EDATE(${end}, ${-12 * back})))`;
    }
  }
}

/** A metric whose model measures follow the usual names: Act / Pln … SelectedTime, … SelectedTime Prior. */
const standard = (label: string, stem: string, o: { prior?: string; ytd?: string; plan?: string; avg?: string; py?: string; cost?: boolean } = {}): SummaryMetric => ({
  label,
  cost: o.cost,
  act: `[Act ${stem} SelectedTime]`,
  plan: () => `[Pln ${stem} SelectedTime]`,
  prior: () => `[${o.prior ?? `Act ${stem} SelectedTime Prior`}]`,
  trend: {
    act: `[${o.ytd ?? `Act ${stem} YTD`}]`,
    plan: `[${o.plan ?? `Pln ${stem} CY Total`}]`,
    avg: `[${o.avg ?? `Act ${stem} CY Total 3 Year Avg`}]`,
    py: `[${o.py ?? `Act ${stem} PY Total`}]`,
  },
});

/** The report's metric list (zHelper_FinancialMetricsSummry, Sales Volume excluded as on the page), in its order. */
export const SUMMARY_METRICS: SummaryMetric[] = [
  standard('Revenue', 'Revenue'),
  standard('Gross Margin', 'Gross Profit'),
  standard('Operating Expenses', 'Operating Expense', {
    cost: true,
    prior: 'Act Operating Expenses SelectedTime Prior',
    ytd: 'Act Operating Expenses YTD',
    plan: 'Pln Operating Expenses CY Total',
  }),
  {
    label: 'SG&A Expenses',
    cost: true,
    act: '[Act SG&A SelectedTime]',
    plan: (t) => windowed('[Pln SG&A]', t),
    // The model's named prior-year windows, as the report uses them; QTD has none, so it is written out.
    prior: (t) =>
      ({ 'Current Month': '[Act SG&A SPLY]', QTD: windowed('[Act SG&A]', 'QTD', 1), YTD: '[Act SG&A PYTD]', 'Rolling 12 Months': '[Act SG&A R12 PY]' })[t],
    trend: { act: '[Act SG&A YTD]', plan: '[Pln SG&A CY Total]', avg: '[Act SG&A CY Total 3 Year Avg]', py: '[Act SG&A PY Total]' },
  },
  standard('EBITDA', 'EBITDA'),
  standard('Net Income', 'Net Income'),
];

/**
 * Summary matrix rows at `depth` (0 = Segment) beneath `under`, or the grand total when `depth` is null:
 * each metric's actual and its Report View comparison (plan or prior year) for the Value Displayed window.
 */
export function summaryMatrixQuery(f: Filters, t: TimeDisplayed, compare: Compare, depth: number | null, under: string[] = []): string {
  return tagged(summarize([
    ...(depth === null ? [] : SUMMARY_LEVELS.slice(0, depth + 1)),
    ...under.map((v, i) => treatas([v], SUMMARY_LEVELS[i])),
    ...filterArgs(f),
    timeArg(t),
    ...SUMMARY_METRICS.flatMap((m, i) => [`"a${i}", ${m.act}`, `"c${i}", ${compare === 'Plan' ? m.plan(t) : m.prior(t)}`]),
  ]), { kind: 'summaryMatrix', f, t, compare, depth, under });
}

/** A matrix row picked for the chart: Segment, then Company Group, Company, Profit Center. */
export const rowArgs = (path: string[]) => path.map((v, i) => treatas([v], SUMMARY_LEVELS[i]));

/**
 * The trend chart: one metric by fiscal period of the As Of year — the month's actual (blank after the As Of
 * period), plan, 3-year average and prior year. The page joins actual and plan into the bars and runs the totals.
 */
/** `row`: the matrix row `extra` filters to (its rowArgs), which the static engine reads instead of the DAX. */
export const summaryTrendQuery = (f: Filters, m: SummaryMetric, extra: string[], row: string[] = []) =>
  (extra.length === row.length ? (dax: string) => tagged(dax, { kind: 'summaryTrend', f, metric: m.label, row }) : (dax: string) => dax)(summarize(
    [
      `${TRENDS}[PeriodNum]`,
      ...filterArgs(f),
      ...extra,
      `"a", ${m.trend.act}`,
      `"p", ${m.trend.plan}`,
      `"avg", ${m.trend.avg}`,
      `"py", ${m.trend.py}`,
    ],
    `${TRENDS}[PeriodNum]`
  ));

/**
 * The page heading: the As Of fiscal year and period, its calendar month (for the "Calendar Dates" line) and the
 * business segments in the company selection (the title's prefix, e.g. "ISL").
 */
export const summaryHeaderQuery = (f: Filters) =>
  tagged(summarize([
    ...filterArgs(f),
    `"fy", MAX(${D}[FiscalYear])`,
    `"p", MAX(${D}[PeriodNum])`,
    `"month", MAX(${D}[MonthStartDate_Calendar])`,
    `"segments", CONCATENATEX(FILTER(VALUES(DIM_COMPANY[Business Segment]), NOT ISBLANK(DIM_COMPANY[Business Segment])), DIM_COMPANY[Business Segment], "|")`,
  ]), { kind: 'summaryHeader', f });

/** "ISL " when the company selection sits in one business segment (the report's title prefix), else nothing. */
export function segmentPrefix(segments: unknown): string {
  const list = String(segments ?? '').split('|').filter(Boolean);
  return list.length === 1 ? `${list[0]} ` : '';
}

const ymd = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
/**
 * "Calendar Dates: 7/1/2026 - 9/30/2026" for the Value Displayed window ending at the As Of month (the report's
 * "Page Subtitle - Date Range Selected"). The fiscal year starts `period - 1` months before the As Of month.
 */
export function calendarRange(asOfMonth: string, period: number, t: TimeDisplayed, yearsBack = 0): string {
  const m = /^(\d{4})-(\d{2})/.exec(asOfMonth);
  if (!m) return '';
  const y = Number(m[1]) - yearsBack;
  const mo = Number(m[2]) - 1;
  const p = Math.min(period, 12);
  const back = { 'Current Month': 0, QTD: (p - 1) % 3, YTD: p - 1, 'Rolling 12 Months': 11 }[t];
  return `${ymd(new Date(y, mo - back, 1))} - ${ymd(new Date(y, mo + 1, 0))}`;
}

// ---------------------------------------------------------------------------
// Financial Analyzer
// ---------------------------------------------------------------------------

/** "Report View": the amounts, or the amounts less plan. */
export type AnalyzerView = 'Actuals' | 'Δ vs Plan';

export interface KpiMetric {
  label: string;
  /** The card's short title (the report's "Expenses (Before Tax & Int)"). */
  title: string;
  cost?: boolean;
  act: string;
  plan: string;
  prior: string;
  /** The 12-month trend, by period: the month's actual and plan. */
  r12: string;
  r12Plan: string;
}

const kpi = (label: string, title: string, stem: string, cost?: boolean): KpiMetric => ({
  label,
  title,
  cost,
  act: `[Act ${stem} SelectedTime]`,
  plan: `[Pln ${stem} SelectedTime]`,
  prior: `[Act ${stem} SelectedTime Prior]`,
  r12: `[Act ${stem} R12]`,
  r12Plan: `[Pln ${stem} R12]`,
});

/** The KPI cards and selection list ('Metrics List (for KPI Filters)'), in the report's order. */
export const KPI_METRICS: KpiMetric[] = [
  kpi('Gross Margin', 'Gross Margin', 'Gross Profit'),
  kpi('Expenses (Before Taxes & Interest)', 'Expenses (Before Tax & Int)', 'Expenses Before Taxes & Interest', true),
  kpi('Operating Income', 'Operating Income', 'Operating Income'),
  kpi('EBITDA', 'EBITDA', 'EBITDA'),
  kpi('Net Income', 'Net Income', 'Net Income'),
];

/** Every card's actual, plan and prior-year window, and the prior window's name (SPLY, PY QTD, PYTD, R12 PY). */
export const kpiCardsQuery = (f: Filters, t: TimeDisplayed) =>
  summarize([
    ...filterArgs(f),
    timeArg(t),
    ...KPI_METRICS.flatMap((m, i) => [`"a${i}", ${m.act}`, `"p${i}", ${m.plan}`, `"y${i}", ${m.prior}`]),
    '"priorLabel", [PriorPeriod_SelectedTime]',
  ]);

/** The bar chart's "View by" levels (the report's CompanyPCHierParameter). */
export const VIEW_BY = [
  { label: 'Company Group', column: 'DIM_COMPANY[CompanyGroup]' },
  { label: 'Company', column: 'DIM_COMPANY[CompanyNameWithCode]' },
  { label: 'Profit Center L3', column: 'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL3]' },
  { label: 'Profit Center L4', column: 'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL4]' },
  { label: 'Profit Center L5', column: 'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL5]' },
] as const;
export type ViewByLevel = (typeof VIEW_BY)[number]['label'];
export const viewByColumn = (v: ViewByLevel) => VIEW_BY.find((x) => x.label === v)!.column;

const amountOf = (m: KpiMetric, view: AnalyzerView) => (view === 'Actuals' ? m.act : `${m.act} - ${m.plan}`);

/** The selected KPI by the View by level, as the amount or less plan. */
export const categoryQuery = (f: Filters, t: TimeDisplayed, m: KpiMetric, view: AnalyzerView, by: ViewByLevel) =>
  summarize([viewByColumn(by), ...filterArgs(f), timeArg(t), `"v", ${amountOf(m, view)}`]);

/** Income-statement levels of the Revenue & Expense Summary, which drills from Revenues / Cost of Sales / Expenses down. */
export const ACCOUNT_LEVELS = ['AccountL2', 'AccountL3', 'AccountL4', 'AccountL5'].map((c) => `DIM_SAP_HIERARCHY_1INCSTMT[${c}]`);
const TOP_ACCOUNTS = ['Revenues', 'Cost of Sales', 'Expenses'];

/**
 * Revenue & Expense Summary: the income statement's revenue, cost of sales and expense lines (sign-switched, so
 * revenue is positive and costs negative) at the level beneath `path`, as the amount or less plan.
 */
export function accountBarsQuery(f: Filters, t: TimeDisplayed, view: AnalyzerView, path: string[]): string {
  const act = '-[Act SelectedTime]';
  const v = view === 'Actuals' ? act : `${act} - -[Pln SelectedTime]`;
  return summarize([
    ACCOUNT_LEVELS[path.length],
    path.length ? '' : treatas(TOP_ACCOUNTS, PNL_L2),
    ...path.map((p, i) => treatas([p], ACCOUNT_LEVELS[i])),
    ...filterArgs(f),
    timeArg(t),
    `"v", ${v}`,
  ].filter(Boolean));
}

/** The chart header: net income (revenue less every cost line) against plan and the prior-year window. */
export const netIncomeQuery = (f: Filters, t: TimeDisplayed) =>
  summarize([
    `FILTER(ALL(${PNL_L2}), NOT ISBLANK(${PNL_L2}))`,
    ...filterArgs(f),
    timeArg(t),
    '"a", -[Act SelectedTime]',
    '"p", -[Pln SelectedTime]',
    '"y", -[Act SelectedTime Prior]',
  ]);

/** The selected KPI over the 12 months to the As Of period, month by month, as the amount or less plan. */
export const r12TrendQuery = (f: Filters, m: KpiMetric, view: AnalyzerView) =>
  summarize(
    [`${TRENDS}[FiscalYear]`, `${TRENDS}[PeriodNum]`, ...filterArgs(f), `"v", ${view === 'Actuals' ? m.r12 : `${m.r12} - ${m.r12Plan}`}`],
    `${TRENDS}[FiscalYear], ${TRENDS}[PeriodNum]`
  );

/** A trend month picked in the chart: the other visuals show that month (its Current Month window) instead. */
export interface PickedMonth {
  fy: number;
  p: number;
  /** Its DATE_FISCALPERIOD[YearMonthDefaultAll] label. */
  label: string;
}
export const monthFilters = (f: Filters, m: PickedMonth): Filters => ({ ...f, period: m.label });
