/** Income-statement subtotals built from the plan lines, for any per-node series (plan, basis, in-view). */
import { PERIODS } from './calendar';
import type { Series } from './history';
import { OPEX_GROUP } from './structure';

export type SubtotalKey = 'gm' | 'ebitda' | 'tc' | 'nibt' | 'niat';

/** The lines each subtotal adds up (model sign: revenue positive, costs negative). */
export const CALC_LINES: Record<SubtotalKey, string[]> = {
  gm: ['rev', 'cogs'],
  ebitda: ['rev', 'cogs', OPEX_GROUP],
  tc: ['rev', 'cogs', OPEX_GROUP, 'da'],
  nibt: ['rev', 'cogs', OPEX_GROUP, 'da', 'other', 'int'],
  niat: ['rev', 'cogs', OPEX_GROUP, 'da', 'other', 'int', 'tax'],
};

export const SUBTOTAL_LABELS: Record<SubtotalKey, string> = {
  gm: 'Gross margin',
  ebitda: 'EBITDA',
  tc: 'Operating income (terminal contribution)',
  nibt: 'Net income before taxes',
  niat: 'Net income after taxes',
};

/** Running (year-to-date) total of a series by period. */
export function cumulate(s: Series): Series {
  let t = 0;
  return s.map((v) => (t += v));
}

/** A subtotal of any per-node series, from the lines it adds up (`prefix` = a broken-out unit's). Null when a line has no series. */
export function calcSeries(of: (node: string) => Series | null, key: SubtotalKey, prefix = ''): Series | null {
  const parts = CALC_LINES[key].map((k) => of(prefix + k));
  if (parts.some((x) => !x)) return null;
  return PERIODS.map((m) => parts.reduce((t, s) => t + s![m - 1], 0));
}
