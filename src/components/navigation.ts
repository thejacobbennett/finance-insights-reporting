import { profile, routeEnabled, salesModelName } from '@/profile';

/** Volume reporting's business segment, as page text. */
const SEG = profile.volumeSegment.name;
import { UNIT_ECONOMICS_VIEWS } from '@/services/unitEconomics/views';
import { BUILDER_NAME, HOME_ROUTE, SETTINGS, STEPS } from '@/services/planning/workflow';

/**
 * The app's sections and pages: the landing page's cards and the header's two tab rows both read this.
 * Page labels are short because the section names the statement.
 */
export interface NavPage {
  to: string;
  label: string;
  /** One line on the landing page. */
  desc: string;
  /** Views of the page, listed under it while it is open (the first is the page itself). */
  subs?: NavPage[];
}

export interface NavSection {
  key: 'executive' | 'income' | 'balance' | 'cash' | 'sales' | 'planning' | 'explore';
  label: string;
  /** What the section is for, on its landing card. */
  blurb: string;
  /** Pages in tab order; a section with sub-groups (Planning / Scenarios) names each group. */
  groups: { label?: string; pages: NavPage[] }[];
}

/** Pages (and their views) of the feature areas this build's model profile supports; emptied groups and sections drop out. */
function enabledOnly(sections: NavSection[]): NavSection[] {
  const keep = (p: NavPage): NavPage | null =>
    routeEnabled(p.to) ? { ...p, ...(p.subs ? { subs: p.subs.filter((s) => routeEnabled(s.to)) } : {}) } : null;
  return sections
    .map((s) => ({
      ...s,
      groups: s.groups
        .map((g) => ({ ...g, pages: g.pages.map(keep).filter((p): p is NavPage => !!p) }))
        .filter((g) => g.pages.length),
    }))
    .filter((s) => s.groups.length);
}

export const SECTIONS: NavSection[] = enabledOnly([
  {
    key: 'executive',
    label: 'Executive',
    blurb: 'The headline view: performance against budget, plan and last year across the income statement, balance sheet and cash flow.',
    groups: [
      {
        pages: [
          { to: '/scorecard', label: 'Scorecard', desc: 'Headline KPIs and ratios against budget, plan and prior year.' },
          { to: '/cfo/summary', label: 'CFO Summary', desc: 'Income statement, balance sheet and cash flow side by side, with commentary.' },
          { to: '/cfo/insights', label: 'CFO Insights', desc: 'The CFO brief and what each unit contributed to the change.' },
        ],
      },
    ],
  },
  {
    key: 'income',
    label: 'Income Statement',
    blurb: 'Revenue, margins and expenses: the full statement, trends, drivers and period comparisons.',
    groups: [
      {
        pages: [
          { to: '/pnl', label: 'Matrix', desc: 'The income statement, drillable from lines to GL accounts.' },
          { to: '/pnl/dashboard', label: 'Dashboard', desc: 'KPI cards, the profit waterfall and trends.' },
          { to: '/pnl/summary', label: 'Financial Summary', desc: 'Revenue to net income by company group, company and profit center against plan or last year, with the year’s trend.' },
          { to: '/pnl/analyzer', label: 'Financial Analyzer', desc: 'KPI cards against plan and last year, the selected KPI by company, revenue and expense lines and a 12 month trend.' },
          { to: '/analysis/pnl', label: 'P&L Analysis', desc: 'Multi-year growth, margins, bridges and findings.' },
          { to: '/analysis/expense', label: 'Expense Analysis', desc: 'Where the cost base sits and how it is moving.' },
          { to: '/cfo/income-statement', label: 'Period Analysis', desc: 'Month, YTD and full year against budget, plan and prior year.' },
          { to: '/pnl/pareto', label: 'Pareto', desc: 'Which units or GL lines make up 80% of revenue, costs, profit or a budget miss.' },
          {
            to: '/analysis/unit-economics',
            label: 'Unit Economics',
            desc: `${SEG} revenue, cost to serve and EBITDA per gallon, barrel or ton, by profit center.`,
            subs: [
              ...UNIT_ECONOMICS_VIEWS.map((v) => ({ to: v.to, label: v.label, desc: v.desc })),
              { to: '/analysis/unit-economics/pareto', label: 'Pareto', desc: `Which plants, rollups or divisions make up 80% of ${SEG} volume, sales or EBITDA.` },
            ],
          },
        ],
      },
    ],
  },
  {
    key: 'balance',
    label: 'Balance Sheet',
    blurb: 'Financial position: balances, movements against opening and prior year, strength and returns.',
    groups: [
      {
        pages: [
          { to: '/bs', label: 'Matrix', desc: 'The balance sheet, drillable to GL accounts.' },
          { to: '/bs/dashboard', label: 'Dashboard', desc: 'Balances, composition and trends at a glance.' },
          { to: '/cfo/balance-sheet', label: 'Analysis', desc: 'The statement against the opening balance and last year, drillable.' },
          { to: '/cfo/balance-sheet/strength', label: 'Strength', desc: 'Liquidity and leverage against the opening balance and last year.' },
          { to: '/cfo/balance-sheet/composition', label: 'Composition', desc: 'What assets and funding are made of, and how they moved.' },
          { to: '/cfo/balance-sheet/roe', label: 'Return on Equity', desc: 'ROE broken into margin, turnover and leverage (DuPont, 12-month basis).' },
          { to: '/bs/pareto', label: 'Pareto', desc: 'Which units hold 80% of receivables, inventory, payables, assets or debt.' },
        ],
      },
    ],
  },
  {
    key: 'cash',
    label: 'Cash Flow',
    blurb: 'Cash generation and liquidity, derived from balance-sheet movements.',
    groups: [
      {
        pages: [
          { to: '/cf', label: 'Matrix', desc: 'The cash flow statement by month, quarter or year, or against last year.' },
          { to: '/cfo/cash-flow', label: 'Analysis', desc: 'The cash flow statement against last year, with free cash flow and the cash movement.' },
          { to: '/cfo/liquidity', label: 'Liquidity', desc: 'Cash, net debt and coverage over 12 months, free cash flow by quarter and short-term cover.' },
          { to: '/cf/pareto', label: 'Pareto', desc: 'Which cash flow lines or units account for 80% of the cash used or absorbed by working capital.' },
        ],
      },
    ],
  },
  {
    key: 'sales',
    label: 'Sales',
    blurb: `Invoiced sales, cost and margin from the ${salesModelName}, by customer, ship-to, plant, material and day. ${SEG} only for now.`,
    groups: [
      {
        pages: [
          { to: '/sales/pareto', label: 'Pareto', desc: `Which customers, ship-to locations, plants, materials or profit centers make up 80% of ${SEG} sales, COGS or margin.` },
        ],
      },
    ],
  },
  {
    key: 'planning',
    label: 'Planning',
    blurb: 'Build a budget or plan on top of the actuals, save it and submit it. Plans are saved in the app, separate from reporting.',
    // The guided workflow's steps, in the order and with the labels of services/planning/workflow.ts.
    groups: [
      {
        pages: [
          { to: HOME_ROUTE, label: BUILDER_NAME, desc: 'The planning cycle’s progress, step by step, and Continue to your next step.' },
          ...STEPS.map((s) => ({ to: s.route, label: `${s.number}. ${s.label}`, desc: s.desc })),
        ],
      },
      {
        label: 'Settings',
        pages: [
          ...SETTINGS.map((s) => ({ to: s.route, label: s.label, desc: s.desc })),
          { to: '/planning/guide', label: 'Guide', desc: 'How to use the Budget Builder and the submitted list.' },
        ],
      },
    ],
  },
  {
    key: 'explore',
    label: 'Self-Service',
    blurb: 'Build your own tables, matrices and charts from the model’s actuals, budget, plan and volumes — any value by any field.',
    groups: [{ pages: [{ to: '/explore', label: 'Explore', desc: 'Pick values and fields; see a table, matrix or chart; save it.' }] }],
  },
]);

/** Whether a page is the one open: its own path or one of its views. */
export const pageHas = (p: NavPage, path: string) => p.to === path || !!p.subs?.some((x) => x.to === path);

/** The section a path belongs to (undefined on the landing page). */
export const sectionOf = (path: string) => SECTIONS.find((s) => s.groups.some((g) => g.pages.some((p) => pageHas(p, path))));

/** The open page's views, when it has them. */
export const subsOf = (section: NavSection | undefined, path: string) => section?.groups.flatMap((g) => g.pages).find((p) => pageHas(p, path))?.subs;
