/** The Unit Economics page's views: each has its own address and sits under the page in the navigation. */
export const UNIT_ECONOMICS_VIEWS = [
  { tab: 'Summary', label: 'Summary', to: '/analysis/unit-economics', desc: 'The latest year’s headline numbers per unit, with the best and worst profit centers.' },
  { tab: 'Performance', label: 'Performance', to: '/analysis/unit-economics/performance', desc: 'Profit by month against volume, and a bridge of profit per unit between two years.' },
  { tab: 'Cost to Serve', label: 'Cost to Serve', to: '/analysis/unit-economics/cost-to-serve', desc: 'Revenue per unit down to profit per unit, and each cost line by month.' },
  { tab: 'KPIs', label: 'KPIs', to: '/analysis/unit-economics/kpis', desc: 'Each per-unit KPI by profit center.' },
  { tab: 'Scorecard', label: 'Scorecard', to: '/analysis/unit-economics/scorecard', desc: 'Each profit center against its peers: ahead, in line or behind.' },
  { tab: 'Profit Centers', label: 'Profit Centers', to: '/analysis/unit-economics/profit-centers', desc: 'Every profit center’s per-unit figures.' },
  { tab: 'Opportunity', label: 'Opportunity', to: '/analysis/unit-economics/opportunity', desc: 'What closing the gap to the peers’ best quartile on controllable costs is worth.' },
  { tab: 'Findings', label: 'Findings', to: '/analysis/unit-economics/findings', desc: 'Rule-based findings from the figures, with a link to the view behind each.' },
] as const;

export type UnitEconomicsTab = (typeof UNIT_ECONOMICS_VIEWS)[number]['tab'];

export const unitEconomicsTabOf = (path: string): UnitEconomicsTab => UNIT_ECONOMICS_VIEWS.find((v) => v.to === path)?.tab ?? 'Summary';
export const unitEconomicsPathOf = (tab: string) => UNIT_ECONOMICS_VIEWS.find((v) => v.tab === tab)?.to ?? '/analysis/unit-economics';
