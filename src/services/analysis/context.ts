/** REPORT CONTEXT text for Insights requests from the analysis pages. */
import { mdTable } from '@/hooks/InsightsContext';

import { expenses, margin, type Driver, type Pl, type Unit } from './calc';
import { mm, pf, sdol } from './format';
import { LINES, type YearWindow } from './model';

export interface ContextInput {
  page: string;
  companyText: string;
  pcText: string;
  window: YearWindow;
  pl: Pl;
  /** Units one level beneath the scope, and their level name. */
  units?: { level: string; list: Unit[] };
  drivers?: Driver[];
  notes?: string[];
}

export function analysisContext({ page, companyText, pcText, window, pl, units, drivers, notes = [] }: ContextInput): string {
  const L = window.labels.length - 1;
  const parts = [
    `Page: ${page}`,
    `Filters: ${[companyText, pcText].filter(Boolean).join(' | ') || 'all companies'}`,
    `Years: ${window.labels.join(', ')} (${window.throughPeriod < 12 ? `periods 1-${window.throughPeriod} of each fiscal year` : 'full fiscal years incl. period 013'}). Actuals, sign-corrected: revenue positive, costs negative.`,
    '',
    'P&L ($M):',
    mdTable(['Line', ...window.labels], LINES.map((l) => [l.label, ...pl[l.key].map((v) => (v / 1e6).toFixed(2))])),
    '',
    'Margins (% of revenue):',
    mdTable(
      ['Line', ...window.labels],
      (['gm', 'ebitda', 'tc', 'niat'] as const).map((k) => [LINES.find((l) => l.key === k)!.label, ...pl[k].map((v, i) => pf(margin(v, pl.rev[i])))])
    ),
    `Expenses (operating + marketing + G&A): ${expenses(pl).map((v) => mm(v)).join(' → ')}`,
  ];
  if (units?.list.length) {
    const sorted = [...units.list].sort((a, b) => a.pl.niat[L] - a.pl.niat[0] - (b.pl.niat[L] - b.pl.niat[0]));
    parts.push(
      '',
      `By ${units.level} (${window.labels[L]}; net-income change since ${window.labels[0]}):`,
      mdTable(
        [units.level, 'Revenue', 'EBITDA', 'Net income', 'NI change'],
        sorted.slice(0, 25).map((u) => [u.name, mm(u.pl.rev[L]), mm(u.pl.ebitda[L]), mm(u.pl.niat[L]), sdol(u.pl.niat[L] - u.pl.niat[0])])
      )
    );
  }
  if (drivers?.length) {
    const top = [...drivers].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 12);
    parts.push(
      '',
      `Largest expense sub-category movements (cost as positive, ${window.labels[0]}→${window.labels[L]}):`,
      mdTable(['Sub-category', 'Category', window.labels[0], window.labels[L], 'Change'], top.map((d) => [d.name, d.cat, mm(d.values[0]), mm(d.values[L]), sdol(d.delta)])),
      'Note: "Allocations" rows are allocation CREDITS (negative cost) charged out to other units. A more negative value means a larger credit, which REDUCES net expense — it is not a cost increase.'
    );
  }
  if (notes.length) parts.push('', ...notes);
  return parts.join('\n');
}
