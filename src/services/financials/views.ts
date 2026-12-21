import {
  dimensionsLevel2ParamQuery,
  dimensionsParamQuery,
  measuresParamQuery,
  unquoteRef,
  viewListQuery,
  type MatrixColumns,
} from './dax';
import { HIDDEN_VIEWS, STATEMENTS, type StatementKey } from './model';
import { runDax } from './runDax';

export interface ViewConfig {
  views: string[];
  columnsFor(view: string): MatrixColumns;
}

// Value4 casing is not consistent in the model (e.g. "Yr-End total" vs
// "Yr-End Total"); the model's relationships ignore case, so do the same.
const norm = (s: unknown) => String(s ?? '').trim().toLowerCase();

async function load(key: StatementKey): Promise<ViewConfig> {
  const s = STATEMENTS[key];
  const level2 = dimensionsLevel2ParamQuery(s);
  const [views, measures, dims, dims2] = await Promise.all([
    runDax(viewListQuery(s)),
    runDax(measuresParamQuery(s)),
    runDax(dimensionsParamQuery(s)),
    level2 ? runDax(level2) : Promise.resolve([]),
  ]);
  return {
    views: views.map((r) => String(r.view)).filter((v) => !HIDDEN_VIEWS.some((re) => re.test(v))),
    columnsFor(view) {
      const v = norm(view);
      const dim = dims.find((d) => norm(d.view) === v);
      const dim2 = dims2.find((d) => norm(d.view) === v);
      return {
        measures: measures
          .filter((r) => norm(r.view) === v)
          .map((r) => ({ label: String(r.label), ref: unquoteRef(String(r.fields)) })),
        dimension: dim ? unquoteRef(String(dim.fields)) : undefined,
        dimension2: dim && dim2 ? unquoteRef(String(dim2.fields)) : undefined,
      };
    },
  };
}

const loaded = new Map<StatementKey, Promise<ViewConfig>>();

/** Report View options and the columns each one shows, read once from the model. */
export function loadViewConfig(key: StatementKey): Promise<ViewConfig> {
  if (!loaded.has(key)) {
    const p = load(key);
    loaded.set(key, p);
    p.catch(() => loaded.delete(key)); // a failed load must not stick until reload
  }
  return loaded.get(key)!;
}

/** The model's Balance Sheet "Summary View" (Current Mth · Prior Mth · vs. Prior Mth · Prior Yr · vs. Prior Yr). */
export const isBsSummaryView = (statement: StatementKey, view: string) => statement === 'bs' && norm(view) === 'summary view';

/**
 * Ratio rows of the Balance Sheet views (Liquidity, Working Capital Efficiency, Capital Structure) and the
 * model measure behind each. `[Act (Balance Sheet)]` is blank on these rows, so their opening comes from here.
 */
const BS_RATIO_ROWS: [row: string, measure: string, kind: 'ratio' | 'days' | 'percent' | 'currency'][] = [
  ['Current Ratio', '[Current Ratio]', 'ratio'],
  ['Quick Ratio', '[Quick Ratio]', 'ratio'],
  ['Working Capital', '[Working Capital]', 'currency'],
  ['DSO', '[Days Sales Outstanding]', 'days'],
  ['DIO', '[Days Inventory Outstanding]', 'days'],
  ['DPO', '[Days Payables Outstanding]', 'days'],
  ['Cash Conversion Cycle', '[Cash Conversion Cycle]', 'days'],
  ['Net Debt', '[Net Debt]', 'currency'],
  ['Debt-to-Capital', '[Debt-to-Capital]', 'percent'],
  ['Debt-to-Equity', '[Debt-to-Equity]', 'ratio'],
  ['Equity Ratio', '[Equity Ratio]', 'percent'],
  ['Cash-to-Debt', '[Cash-to-Debt]', 'percent'],
];

/**
 * Summary View plus the fiscal-year opening balance (the prior year-end close)
 * and the movement since, after the first (Current Mth) column. The model's
 * `[BS Beginning Balance]` is the prior month's close, not the year's opening,
 * so the opening is `[Act (Balance Sheet)]` at `openLabel`. Ratio rows use
 * their own measure (`BS_RATIO_ROWS`) and are written as the model writes them
 * in the other columns: "2.87x", "62", "21.0%", "$69.5M"; the change as
 * "▲ +1.10x", "▼ -3 days", "▼ -1.0%", "▲ +$19.2M | +27.6%".
 */
export function withOpeningColumns(cols: MatrixColumns, openLabel: string, openName: string): MatrixColumns {
  const act = '[Act (Balance Sheet)]';
  const atOpen = `TREATAS({"${openLabel.replace(/"/g, '""')}"}, DATE_FISCALPERIOD[YearMonthDefaultAll])`;
  const open = `CALCULATE(${act}, ${atOpen})`;
  const [first, ...rest] = cols.measures;
  if (!first) return cols;

  const name = STATEMENTS.bs.levels[1].column; // zHelper_BalSheet_FinancialsStructure[AccountTypeName]
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const vars = `
    VAR __row = IF(ISINSCOPE(${name}), SELECTEDVALUE(${name}))
    VAR __kind = SWITCH(__row, ${BS_RATIO_ROWS.map(([r, , k]) => `${q(r)}, "${k}"`).join(', ')})
    VAR __cur = SWITCH(__row, ${BS_RATIO_ROWS.map(([r, m]) => `${q(r)}, ${m}`).join(', ')})
    VAR __open = CALCULATE(SWITCH(__row, ${BS_RATIO_ROWS.map(([r, m]) => `${q(r)}, ${m}`).join(', ')}), ${atOpen})`;
  const money = (v: string) => `IF(${v} < 0, "-", "") & "$" & IF(ABS(${v}) >= 1e6, FORMAT(ABS(${v}) / 1e6, "0.0") & "M", FORMAT(ABS(${v}) / 1e3, "0.0") & "K")`;
  const value = (v: string) =>
    `SWITCH(__kind, "ratio", FORMAT(${v}, "0.00") & "x", "days", FORMAT(${v}, "0"), "percent", FORMAT(${v}, "0.0%"), ${money(v)})`;

  const openRef = `${vars}
    RETURN IF(ISBLANK(__kind), ${open}, IF(NOT ISBLANK(__open), ${value('__open')}))`;
  const vsRef = `${vars}
    VAR __d = __cur - __open
    VAR __shown = SWITCH(__kind, "ratio", ROUND(ABS(__d), 2), "days", ROUND(ABS(__d), 0), "percent", ROUND(ABS(__d) * 100, 1), IF(ABS(__d) >= 1e6, ROUND(ABS(__d) / 1e6, 1), ROUND(ABS(__d) / 1e3, 1)))
    VAR __sign = IF(__shown = 0, "", IF(__d > 0, "+", "-"))
    VAR __pct = DIVIDE(__d, ABS(__open))
    RETURN IF(
      ISBLANK(__kind),
      ${act} - ${open},
      IF(
        NOT ISBLANK(__cur) && NOT ISBLANK(__open),
        IF(__d >= 0, "▲ ", "▼ ") & __sign
          & SWITCH(
            __kind,
            "ratio", FORMAT(ABS(__d), "0.00") & "x",
            "days", FORMAT(ABS(__d), "0") & " days",
            "percent", FORMAT(ABS(__d), "0.0%"),
            "$" & IF(ABS(__d) >= 1e6, FORMAT(ABS(__d) / 1e6, "0.0") & "M", FORMAT(ABS(__d) / 1e3, "0.0") & "K")
              & IF(NOT ISBLANK(__pct), " | " & IF(ROUND(ABS(__pct) * 100, 1) = 0, "", IF(__pct > 0, "+", "-")) & FORMAT(ABS(__pct), "0.0%"))
          )
      )
    )`;
  return {
    ...cols,
    measures: [first, { label: openName, ref: openRef }, { label: 'vs. Opening', ref: vsRef }, ...rest],
  };
}
