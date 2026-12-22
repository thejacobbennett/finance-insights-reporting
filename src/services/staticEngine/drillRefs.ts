/**
 * Which P&L drill-through amounts and clicked columns the static engine answers (drill.ts). Kept free of engine
 * imports: the drill's query builders (services/drill/dax.ts) use it to decide whether to tag a query.
 */
import { pnlDim, pnlMeasure } from './pnlMeasures';
import type { PnlTrendKind } from './pnlTrendRefs';
import { trendField } from './pnlTrendRefs';

/** The trend views' drill-thru measures → the trend whose columns they follow. */
const TREND_DRILLS: Record<string, PnlTrendKind> = {
  'Curr Mth Trend (P&L - drill thru)': 'ytdP',
  'Curr Mth R12 Trend (P&L - drill thru)': 'r12P',
  'Curr Mth R24 Trend (P&L - drill thru)': 't24P',
  'Curr Quarter Trend (P&L - drill thru)': 'ytdQ',
  'Curr Quarter R12 Trend (P&L - drill thru)': 'r12Q',
  'Curr Quarter R24 Trend (P&L - drill thru)': 't24Q',
  '3 Yr Comparative - Curr Mth (P&L - drill thru)': 'cm3',
  '3 Yr Comparative - YTD (P&L - drill thru)': 'ytd3',
  'Curr Mth All Time Trend (P&L - drill thru)': 'allTime',
  'TTM - YTD Trend (P&L) Display': 'ttmYtd',
  'TTM - R12 Trend (P&L)': 'ttmR12',
  'TTM - R24 Trend (P&L)': 'ttmR24',
};
/** Drill measures that are the As Of year's actuals to date whatever column was clicked. */
const YEAR_TO_DATE = new Set(['Act & Plan (P&L - Projected Total Yr Total) ACTUALS ONLY', 'Curr Yr Trend (P&L - drill thru)']);

/** A drill amount's window: a trend's columns, "ytd" (the As Of year to date), or undefined (a comparison measure, see pnlMeasure). */
export function drillWindowKind(ref: string): PnlTrendKind | 'ytd' | undefined {
  const n = ref.trim().replace(/^.*\[|\]$/g, '');
  return YEAR_TO_DATE.has(n) ? 'ytd' : TREND_DRILLS[n];
}

/** Whether the engine knows a Displayed Value measure. */
export function drillMeasureKnown(ref: string): boolean {
  if (drillWindowKind(ref)) return true;
  const m = pnlMeasure(ref);
  return !!m && m.expr.k === 'val';
}

/** Whether the engine can read a clicked column's field (a trend period / quarter / year, or a company, segment or profit center). */
export const drillColumnKnown = (ref: string) => !!trendField(ref) || !!pnlDim(ref);
