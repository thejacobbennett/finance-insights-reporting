/**
 * The Balance Sheet matrix (/bs) report views' measures the static engine answers (bsDisplay.ts): the model's text
 * "… Display" measures of zHelper_BalSheet_FinancialsStructure, and the numeric twins numericRef gives them for the
 * side totals. Kept free of engine imports: the matrix query builder uses it to decide whether to tag a query.
 */

/** A column's kind: the As Of balance (Summary View), opening, prior month / year, their variances, or a trend. */
export type BsKind = 'sv' | 'open' | 'vsOpen' | 'pm' | 'vsPm' | 'py' | 'vsPy' | 'ytdTrend' | 'r12Trend' | 'ye' | 'appOpen' | 'appVsOpen';

/**
 * The app's own Summary View columns (views.ts withOpeningColumns): the balance at the fiscal-year opening label and
 * the change since, as DAX expressions. Recognised by their shape; `label` is the opening's YearMonthDefaultAll.
 */
export function appOpening(ref: string): { kind: 'appOpen' | 'appVsOpen'; label: string } | undefined {
  if (!/^\s*VAR __row = IF\(ISINSCOPE\(/.test(ref)) return undefined;
  const m = /TREATAS\(\{"((?:[^"]|"")*)"\}, DATE_FISCALPERIOD\[YearMonthDefaultAll\]\)/.exec(ref);
  if (!m) return undefined;
  return { kind: /VAR __d = /.test(ref) ? 'appVsOpen' : 'appOpen', label: m[1].replace(/""/g, '"') };
}

const bare = (ref: string) => ref.trim().replace(/^'?zHelper_BalSheet_FinancialsStructure'?/, '');

const DISPLAY: Record<string, BsKind> = {
  '[Act (Balance Sheet - Summary View) Display]': 'sv',
  '[Act Opening (Balance Sheet) Display]': 'open',
  '[Act vs. Opening (Balance Sheet) Variance Display]': 'vsOpen',
  '[Act Prior Mth (Balance Sheet) Display]': 'pm',
  '[Act vs. Prior Mth (Balance Sheet) Variance Display]': 'vsPm',
  '[Act Prior Yr (Balance Sheet) Display]': 'py',
  '[Act vs. LY (Balance Sheet) Variance Display]': 'vsPy',
  '[Curr Mth YTD Trend (Balance Sheet) Display]': 'ytdTrend',
  '[Curr Mth R12 Balance (Balance Sheet) Display]': 'r12Trend',
  '[Act Year-End (Balance Sheet) Display]': 'ye',
};

/**
 * Numeric twins (numericRef of the Display measures). `null`: numericRef names a measure the model doesn't have
 * ([Act vs. Opening Variance (Balance Sheet)]), so the live query fails and the page shows no side totals.
 */
const NUMERIC: Record<string, BsKind | null> = {
  '[Act (Balance Sheet - Summary View)]': 'sv',
  '[Act Opening (Balance Sheet)]': 'open',
  '[Act vs. Opening Variance (Balance Sheet)]': null,
  '[Act Prior Mth (Balance Sheet)]': 'pm',
  '[Act vs. Prior Mth Variance (Balance Sheet)]': 'vsPm',
  '[Act Prior Yr (Balance Sheet)]': 'py',
  '[Act vs. LY Variance (Balance Sheet)]': 'vsPy',
  '[Curr Mth YTD Trend (Balance Sheet)]': 'ytdTrend',
  '[Curr Mth R12 Balance (Balance Sheet)]': 'r12Trend',
  '[Act Year-End (Balance Sheet)]': 'ye',
};

/** The Display measure a matrix column reference names, if the engine knows it. */
export const bsDisplayKind = (ref: string): BsKind | undefined => DISPLAY[bare(ref)] ?? appOpening(ref)?.kind;
/** The numeric measure a side-totals column names: its kind, null for a measure the model lacks, undefined if unknown. */
export const bsNumericKind = (ref: string): BsKind | null | undefined => (bare(ref) in NUMERIC ? NUMERIC[bare(ref)] : appOpening(ref)?.kind);

/** The column field of the trend views. */
export const BS_TREND_DIM = "'zHelper_DisconnectedDateView'[YearPeriod]";
export const isBsTrendDim = (ref: string) => ref.replace(/'/g, '') === BS_TREND_DIM.replace(/'/g, '');

