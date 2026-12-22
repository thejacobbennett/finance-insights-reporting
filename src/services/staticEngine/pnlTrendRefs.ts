/**
 * The Income Statement trend report views' measures the static engine answers (pnlTrend.ts): the "… Trend (P&L)
 * Display" measures by zHelper_DisconnectedDateView's YearPeriod, YearQuarter or Year. Kept free of engine imports:
 * the matrix query builder uses it to decide whether to tag a query.
 */

export type PnlTrendKind =
  | 'ytdP' | 'r12P' | 't24P'
  | 'ytdQ' | 'r12Q' | 't24Q'
  | 'ttmYtd' | 'ttmR12' | 'ttmR24'
  | 'cm3' | 'ytd3'
  | 'allTime'
  /** The Curr Yr Budget / Plan Trend views (zHelper_CurrYrTrendScenario), alone or with actuals. */
  | 'cyB' | 'cyP' | 'cyAB' | 'cyAP'
  /** The Projected Yr-End Trend views (zHelper_ProjectYrMonthScenario). */
  | 'projP' | 'projB';

const KINDS: Record<string, PnlTrendKind> = {
  'Curr Mth YTD Trend (P&L) Display': 'ytdP',
  'Curr Mth R12 Trend (P&L) Display': 'r12P',
  'Curr Mth T24M Trend (P&L) Display': 't24P',
  'Curr Quarter YTD Trend (P&L) Display': 'ytdQ',
  'Curr Quarter R12 Trend (P&L) Display': 'r12Q',
  'Curr Quarter T24M Trend (P&L) Display': 't24Q',
  'TTM - YTD Trend (P&L) Display': 'ttmYtd',
  'TTM - R12 Trend (P&L) Display': 'ttmR12',
  'TTM - R24 Trend (P&L) Display': 'ttmR24',
  '3 Yr Comparative - Curr Mth (P&L) Display': 'cm3',
  '3 Yr Comparative - YTD (P&L) Display': 'ytd3',
  'Curr Mth All Time Trend (P&L) Display': 'allTime',
  'Curr Yr Bgt Trend (P&L) Display': 'cyB',
  'Curr Yr Pln Trend (P&L) Display': 'cyP',
  'Curr Yr Act & Bgt Trend (P&L) Display': 'cyAB',
  'Curr Yr Act & Pln Trend (P&L) Display': 'cyAP',
  'Act & Plan (P&L) - Projected Total Yr Total Display': 'projP',
  'Act & Budget (P&L) - Projected Total Yr Total Display': 'projB',
};

/** The trend measure a matrix column reference names, if the engine knows it. */
export const pnlTrendKind = (ref: string): PnlTrendKind | undefined => KINDS[ref.trim().replace(/^.*\[|\]$/g, '')];

/**
 * The column fields the trend views put on the column axis: zHelper_DisconnectedDateView's, and the scenario tables'
 * YearPeriodType ("2027-01⏎ACT", "2027-05⏎PLN"…) for the Curr Yr and Projected Yr-End trends.
 */
export type TrendField = 'YearPeriod' | 'YearQuarter' | 'Year' | 'YearPeriodType';
export function trendField(ref: string): TrendField | undefined {
  const m = /^'?zHelper_DisconnectedDateView'?\[(YearPeriod|YearQuarter|Year)\]$/.exec(ref.trim());
  if (m) return m[1] as TrendField;
  return /^'?zHelper_(CurrYrTrendScenario|ProjectYrMonthScenario)'?\[YearPeriodType\]$/.test(ref.trim()) ? 'YearPeriodType' : undefined;
}
