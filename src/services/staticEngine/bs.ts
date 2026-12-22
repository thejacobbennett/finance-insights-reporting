/**
 * The balance sheet and the "measures at each label" queries over the static data (static build only; see sql.ts):
 * the Scorecard, CFO, Balance Sheet Analysis and Cash Flow pages ask for model measures at a list of As Of labels
 * (SUMMARIZECOLUMNS by DATE_FISCALPERIOD[YearMonthDefaultAll]), each label standing for an As Of period.
 *
 * Follows the Finance Demo model:
 * - Balance sheet lines carry the period's balance (not a movement), so [Act (Balance Sheet)] at a label is the sum
 *   of the label's lines under the legend toggles ([Act (Balance Sheet) Unsigned]), negated where every account of
 *   the row sits under Level2Text "Liabilities & Equity". The blank FinStmtLevel3 row (Minority Interests) keeps
 *   its booked sign, as the model's SELECTEDVALUE(Level2Text) is blank there.
 * - DIM_GLHier_BalSheet's FinStmtLevel2-4 calculated columns, worked out from Level2-5Text as the model does.
 * - The ratio measures (DSO, DPO, DIO, current, quick, equity, debt-to-equity, …) with DIVIDE's blank on a zero or
 *   blank denominator, and R12 revenue / cost of sales from the label's month back eleven.
 * - [Act (P&L) SelectedTime (sign corrected)] by account type and FinStmtLevel3 for the CFO Summary.
 *
 * Pure (no engine import), like sql.ts.
 */
import type { TimeDisplayed } from '@/services/financials/dashboards';
import type { Filters } from '@/services/financials/dax';

import { bsColumn } from './bsColumns';
import type { StaticRequest } from './requests';
import { baseCond, CLASSES, companySql, lit, profitCenterSql, scopeConds, WINDOW_OF, windowCond, type Exec, type Row, type Window } from './sql';

/** DIM_GLHier_BalSheet with its FinStmtLevel2-4 calculated columns. */
export const GL_BS = `(
  WITH g AS (
    SELECT LTRIM(GLAcctCode, '0') AS acct,
           NULLIF(TRIM(Level2Text), '') AS l2, NULLIF(TRIM(Level3Text), '') AS l3, NULLIF(TRIM(Level4Text), '') AS l4,
           NULLIF(TRIM(Level5Text), '') AS l5, NULLIF(TRIM(Level6Text), '') AS l6, NULLIF(TRIM(Level7Text), '') AS l7
    FROM gl_bs
  ), m AS (
    SELECT *, CASE WHEN l7 IS NOT NULL THEN 7 WHEN l6 IS NOT NULL THEN 6 WHEN l5 IS NOT NULL THEN 5 WHEN l4 IS NOT NULL THEN 4
                   WHEN l3 IS NOT NULL THEN 3 WHEN l2 IS NOT NULL THEN 2 ELSE 1 END AS lvl FROM g
  ), f2 AS (
    SELECT *, CASE WHEN lvl < 2 THEN NULL WHEN lvl = 2 THEN l2
                   WHEN l2 = 'Liabilities & Equity' AND l3 = 'Stockholders'' Equity' THEN 'Stockholders'' Equity'
                   WHEN l2 = 'Liabilities & Equity' AND l3 IN ('Current Liabilities', 'Long-Term Debt', 'Other Liabilities') THEN 'Liabilities'
                   WHEN l2 = 'Liabilities & Equity' AND l3 = 'Minority Interests' THEN 'Minority Interests'
                   ELSE l2 END AS fs2 FROM m
  ), f3 AS (
    SELECT *, CASE WHEN fs2 = 'Minority Interests' OR lvl < 3 THEN NULL WHEN lvl = 3 THEN l3
                   WHEN fs2 = 'Stockholders'' Equity' THEN l4 ELSE l3 END AS fs3 FROM f2
  )
  SELECT *, CASE WHEN fs2 = 'Minority Interests' OR fs3 IN ('Current Earnings', 'Members'' Capital', 'Partners'' Capital', 'Retained Earnings') OR lvl < 4 THEN NULL
                 WHEN lvl = 4 THEN l4 WHEN fs2 = 'Stockholders'' Equity' THEN l5 ELSE l4 END AS fs4
  FROM f3
)`;

type Num = number | null;
const num = (v: unknown): Num => (v === null || v === undefined ? null : Number(v));
/** DAX arithmetic: blank op blank = blank, otherwise a blank counts as 0. */
const plus = (x: Num, y: Num): Num => (x === null && y === null ? null : (x ?? 0) + (y ?? 0));
const minus = (x: Num, y: Num): Num => (x === null && y === null ? null : (x ?? 0) - (y ?? 0));
const negate = (x: Num): Num => (x === null ? null : -x);
/** DIVIDE(a, b): blank when b is zero or blank. */
const divide = (a: Num, b: Num): Num => (a === null || b === null || b === 0 ? null : a / b);
const times = (a: Num, k: number): Num => (a === null ? null : a * k);
const abs = (a: Num): Num => (a === null ? null : Math.abs(a));

// ---------------------------------------------------------------------------------------------------------------
// Measures at each label
// ---------------------------------------------------------------------------------------------------------------

/** The income statement and balance sheet sums one label's measures are built from. */
interface Sums {
  pnl: (ver: 'A' | 'P' | 'B', w: 'sel' | 'R12', cls: string) => Num;
  bs: (cat: string) => Num;
  /** [Company PC Blank Filter] is non-blank (a company or profit center is filtered). */
  scoped: boolean;
}

/** Extra income statement buckets beyond CLASSES. */
const EXTRA: Record<string, string> = {
  dal3: "G.fs3 = 'Depreciation & Amortization'",
  int: "G.fs3 = 'Interest & Other Financing Costs'",
};
/** Balance sheet categories the measures read (signed sums). */
const BS_CATS: Record<string, string> = {
  cash: "B.fs4 = 'Cash & Cash Equivalents'",
  ar: "B.fs4 = 'Accounts Receivable'",
  inv: "B.fs4 = 'Inventories'",
  ap: "B.fs4 = 'Accounts Payable'",
  ca: "B.fs3 = 'Current Assets'",
  cl: "B.fs3 = 'Current Liabilities'",
  ta: "B.l2 = 'Assets'",
  debt: "B.fs2 = 'Liabilities'",
  eq: "B.fs2 = 'Stockholders'' Equity'",
};

const gp = (s: Sums, ver: 'A' | 'P' | 'B', w: 'sel' | 'R12') => minus(negate(s.pnl(ver, w, 'fsrev')), s.pnl(ver, w, 'cos'));
const oi = (s: Sums, ver: 'A' | 'P' | 'B', w: 'sel' | 'R12') => minus(gp(s, ver, w), s.pnl(ver, w, 'exp'));
const ni = (s: Sums, ver: 'A' | 'P' | 'B', w: 'sel' | 'R12') => minus(plus(oi(s, ver, w), negate(s.pnl(ver, w, 'oie'))), s.pnl(ver, w, 'tax'));
const ebitda = (s: Sums, ver: 'A' | 'P' | 'B', w: 'sel' | 'R12') => plus(oi(s, ver, w), s.pnl(ver, w, 'da'));
const rev = (s: Sums, ver: 'A' | 'P' | 'B', w: 'sel' | 'R12') => negate(s.pnl(ver, w, 'rev'));
const dso = (s: Sums) => times(divide(s.bs('ar'), rev(s, 'A', 'R12')), 365);
const dpo = (s: Sums) => times(divide(s.bs('ap'), s.pnl('A', 'R12', 'cos')), 365);
const dio = (s: Sums) => times(divide(s.bs('inv'), s.pnl('A', 'R12', 'cos')), 365);

/** Measure keys the label queries ask for (requests.ts LabelMeasure) → their value from one label's sums. */
export const LABEL_MEASURES: Record<string, (s: Sums) => Num> = {
  'Act Revenue SelectedTime': (s) => rev(s, 'A', 'sel'),
  'Act Gross Profit SelectedTime': (s) => gp(s, 'A', 'sel'),
  'Act EBITDA SelectedTime': (s) => ebitda(s, 'A', 'sel'),
  'Act Operating Income SelectedTime': (s) => oi(s, 'A', 'sel'),
  'Act Net Income SelectedTime': (s) => ni(s, 'A', 'sel'),
  'Act Operating Expense SelectedTime': (s) => s.pnl('A', 'sel', 'opex'),
  'Bgt Revenue SelectedTime': (s) => rev(s, 'B', 'sel'),
  'Bgt Gross Profit SelectedTime': (s) => gp(s, 'B', 'sel'),
  'Bgt EBITDA SelectedTime': (s) => ebitda(s, 'B', 'sel'),
  'Bgt Net Income SelectedTime': (s) => ni(s, 'B', 'sel'),
  'Pln Revenue SelectedTime': (s) => rev(s, 'P', 'sel'),
  'Pln Gross Profit SelectedTime': (s) => gp(s, 'P', 'sel'),
  'Pln EBITDA SelectedTime': (s) => ebitda(s, 'P', 'sel'),
  'Pln Net Income SelectedTime': (s) => ni(s, 'P', 'sel'),
  /** ABS(CALCULATE([Act (P&L) SelectedTime (sign corrected)], FinStmtLevel3 = …)): blank without a company / PC filter. */
  'D&A L3 Expense': (s) => (s.scoped ? abs(s.pnl('A', 'sel', 'dal3')) : null),
  'Interest L3 Expense': (s) => (s.scoped ? abs(s.pnl('A', 'sel', 'int')) : null),
  'Act Revenue R12': (s) => rev(s, 'A', 'R12'),
  'Act Net Income R12': (s) => ni(s, 'A', 'R12'),
  Cash: (s) => s.bs('cash'),
  'Days Sales Outstanding': dso,
  'Days Payables Outstanding': dpo,
  'Days Inventory Outstanding': dio,
  'Cash Conversion Cycle': (s) => minus(plus(dso(s), dio(s)), dpo(s)),
  'Current Ratio': (s) => divide(s.bs('ca'), s.bs('cl')),
  'Equity Ratio': (s) => divide(s.bs('eq'), s.bs('ta')),
  'Quick Ratio': (s) => divide(minus(s.bs('ca'), s.bs('inv')), s.bs('cl')),
  'Debt-to-Equity': (s) => divide(s.bs('debt'), s.bs('eq')),
  'Total Assets': (s) => s.bs('ta'),
  'Total Debt': (s) => s.bs('debt'),
  Equity: (s) => s.bs('eq'),
  'Current Assets': (s) => s.bs('ca'),
  'Current Liabilities': (s) => s.bs('cl'),
  'Accounts Receivable': (s) => s.bs('ar'),
  Inventory: (s) => s.bs('inv'),
  'Accounts Payable': (s) => s.bs('ap'),
  'Net Debt': (s) => minus(s.bs('debt'), s.bs('cash')),
  'Working Capital': (s) => minus(s.bs('ca'), s.bs('cl')),
};

/** The label's As Of period coordinates (as factFrom's `a`). */
const asOf = (label: string) =>
  `(SELECT MAX(fy) AS fy, MAX(pn) AS pn, MAX(fq) AS fq, MAX(month_index) AS mi FROM period WHERE ymda = ${lit(label)}) a`;

/** One label's sums: income statement buckets per version × window and the balance sheet categories. */
async function labelSums(f: Filters, label: string, time: TimeDisplayed | null, needPnl: boolean, needBs: boolean, exec: Exec): Promise<Sums> {
  const w: Window = time ? WINDOW_OF[time] : 'MTD';
  const classes = { ...CLASSES, ...EXTRA };
  const scope = scopeConds(f);
  const pnlVals = new Map<string, Num>();
  if (needPnl) {
    const sums: string[] = [];
    for (const ver of ['A', 'P', 'B'] as const)
      for (const [wid, wc] of [['sel', windowCond(w)], ['R12', windowCond('R12')]] as const)
        for (const [k, cls] of Object.entries(classes))
          sums.push(`CAST(SUM(CASE WHEN ${baseCond(ver, f)} AND ${wc} AND ${cls} THEN L.amt END) AS DOUBLE) AS "${ver}_${wid}_${k}"`);
    const [row] = await exec(`SELECT ${sums.join(',\n  ')}
FROM ledger L JOIN period D ON D.fyp = L.fyp
  LEFT JOIN company C ON C.code = L.company LEFT JOIN profit_center P ON P.code = L.pc
  JOIN gl_is G ON G.acct = L.acct
  CROSS JOIN ${asOf(label)}
WHERE ${['a.fy IS NOT NULL', ...scope].join(' AND ')}`);
    for (const [k, v] of Object.entries(row ?? {})) pnlVals.set(k, num(v));
  }
  const bsVals = new Map<string, Num>();
  if (needBs) {
    const signed = "CASE WHEN B.l2 = 'Liabilities & Equity' THEN -L.amt ELSE L.amt END";
    const sums = Object.entries(BS_CATS).map(([k, c]) => `CAST(SUM(CASE WHEN ${c} THEN ${signed} END) AS DOUBLE) AS "${k}"`);
    const [row] = await exec(`SELECT ${sums.join(', ')}
FROM ledger L JOIN period D ON D.fyp = L.fyp
  LEFT JOIN company C ON C.code = L.company LEFT JOIN profit_center P ON P.code = L.pc
  JOIN ${GL_BS} B ON B.acct = L.acct
WHERE ${[`D.ymda = ${lit(label)}`, baseCond('A', f), ...scope].join(' AND ')}`);
    for (const [k, v] of Object.entries(row ?? {})) bsVals.set(k, num(v));
  }
  return {
    pnl: (ver, wid, cls) => pnlVals.get(`${ver}_${wid}_${cls}`) ?? null,
    bs: (cat) => bsVals.get(cat) ?? null,
    scoped: !!(companySql(f) || profitCenterSql(f)),
  };
}

const BS_KEYS = new Set(['Cash', 'Days Sales Outstanding', 'Days Payables Outstanding', 'Days Inventory Outstanding', 'Cash Conversion Cycle',
  'Current Ratio', 'Equity Ratio', 'Quick Ratio', 'Debt-to-Equity', 'Total Assets', 'Total Debt', 'Equity', 'Current Assets',
  'Current Liabilities', 'Accounts Receivable', 'Inventory', 'Accounts Payable', 'Net Debt', 'Working Capital']);
const NEEDS_PNL = (k: string) => !BS_KEYS.has(k) || /Outstanding|Conversion/.test(k);

/** labelMeasures: one row per label with a non-blank measure, keyed YearMonthDefaultAll plus each output name. */
export async function labelMeasures(r: Extract<StaticRequest, { kind: 'labelMeasures' }>, exec: Exec): Promise<Row[]> {
  const keys = r.measures.map(([, k]) => k);
  const needPnl = keys.some(NEEDS_PNL);
  const needBs = keys.some((k) => BS_KEYS.has(k));
  const out: Row[] = [];
  for (const label of r.labels) {
    const s = await labelSums(r.f, label, r.time, needPnl, needBs, exec);
    const row: Row = { YearMonthDefaultAll: label };
    let any = false;
    for (const [as, k] of r.measures) {
      const v = LABEL_MEASURES[k](s);
      row[as] = v;
      if (v !== null) any = true;
    }
    if (any) out.push(row);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Balance sheet lines and sides
// ---------------------------------------------------------------------------------------------------------------

/** bsLines: [Act (Balance Sheet)] by FinStmtLevel3 (and FinStmtLevel4 with `detail`) at each label. */
export async function bsLines(r: Extract<StaticRequest, { kind: 'bsLines' }>, exec: Exec): Promise<Row[]> {
  const keys = r.detail ? ['B.fs3', 'B.fs4'] : ['B.fs3'];
  const names = r.detail ? ['FinStmtLevel3', 'FinStmtLevel4'] : ['FinStmtLevel3'];
  // Negated when every account in the row is under "Liabilities & Equity" (SELECTEDVALUE(Level2Text)); the blank
  // FinStmtLevel3 row keeps its booked sign.
  const v = `CASE WHEN B.fs3 IS NOT NULL AND MIN(B.l2) = 'Liabilities & Equity' AND MAX(B.l2) = 'Liabilities & Equity' THEN -SUM(L.amt) ELSE SUM(L.amt) END`;
  const rows = await exec(`SELECT D.ymda AS "YearMonthDefaultAll", ${keys.map((k, i) => `${k} AS "${names[i]}"`).join(', ')}, CAST(${v} AS DOUBLE) AS v
FROM ledger L JOIN period D ON D.fyp = L.fyp
  LEFT JOIN company C ON C.code = L.company LEFT JOIN profit_center P ON P.code = L.pc
  JOIN ${GL_BS} B ON B.acct = L.acct
WHERE ${[`D.ymda IN (${r.labels.map(lit).join(', ') || "''"})`, baseCond('A', r.f), ...scopeConds(r.f)].join(' AND ')}
GROUP BY D.ymda, ${keys.join(', ')}`);
  return rows.filter((x) => x.v !== null);
}

/** bsSidesQuery: each FinStmtLevel2 › FinStmtLevel3 pair, with the dimension's blank row. */
export const bsSidesSql = () => `
SELECT fs2 AS "FinStmtLevel2", fs3 AS "FinStmtLevel3" FROM ${GL_BS} B GROUP BY fs2, fs3
UNION SELECT NULL, NULL`;

// ---------------------------------------------------------------------------------------------------------------
// CFO Summary P&L lines
// ---------------------------------------------------------------------------------------------------------------

/**
 * pnlLinesQuery: [Act (P&L) SelectedTime (sign corrected)] by account type × FinStmtLevel3 at one label: the
 * account's sum over the window negated (revenue and other income shown positive, costs negative); the calculated
 * rows are blank with FinStmtLevel3 in scope, and a blank FinStmtLevel3 is blank.
 */
export async function pnlLines(r: Extract<StaticRequest, { kind: 'pnlLines' }>, exec: Exec): Promise<Row[]> {
  if (!companySql(r.f) && !profitCenterSql(r.f)) return [];
  const w = WINDOW_OF[r.time];
  const rows = await exec(`SELECT G.fs2 AS "AccountTypeName", G.fs3 AS "FinStmtLevel3", CAST(-SUM(L.amt) AS DOUBLE) AS v
FROM ledger L JOIN period D ON D.fyp = L.fyp
  LEFT JOIN company C ON C.code = L.company LEFT JOIN profit_center P ON P.code = L.pc
  JOIN gl_is G ON G.acct = L.acct
  CROSS JOIN ${asOf(r.label)}
WHERE ${[baseCond('A', r.f), windowCond(w), 'G.fs2 IS NOT NULL', 'G.fs3 IS NOT NULL', ...scopeConds(r.f)].join(' AND ')}
GROUP BY G.fs2, G.fs3`);
  return rows.filter((x) => x.v !== null);
}

// ---------------------------------------------------------------------------------------------------------------
// Balance sheet matrix (numeric columns: the Balance Sheet Analysis overview)
// ---------------------------------------------------------------------------------------------------------------

/** zHelper_BalSheet_FinancialsStructure as the model holds it: account type, its sort, group and group sort. */
export const BS_STRUCT: [type: string, sort: number, group: string, groupSort: number][] = [
  ['Current Assets', 1, 'Assets', 1], ['Investments', 2, 'Assets', 1], ['Property, Plant & Equipment', 3, 'Assets', 1], ['Other Assets', 4, 'Assets', 1],
  ['Current Liabilities', 1, 'Liabilities', 2], ['Long-Term Debt', 2, 'Liabilities', 2], ['Other Liabilities', 3, 'Liabilities', 2],
  ['Minority Interests', 4, 'Minority Interests', 3],
  ['Common Stock', 5, "Stockholders' Equity", 4], ['Additional Paid in Capital', 6, "Stockholders' Equity", 4], ["Members' Capital", 7, "Stockholders' Equity", 4],
  ["Partners' Capital", 8, "Stockholders' Equity", 4], ['Retained Earnings', 9, "Stockholders' Equity", 4], ['Current Earnings', 10, "Stockholders' Equity", 4],
  ['Accumulated Other Compre. Income', 11, "Stockholders' Equity", 4],
  ['Current Ratio', 12, 'Liquidity', 6], ['Quick Ratio', 13, 'Liquidity', 6], ['Working Capital', 14, 'Liquidity', 6],
  ['DSO', 15, 'Working Capital Effeciency', 7], ['DIO', 16, 'Working Capital Effeciency', 7], ['DPO', 17, 'Working Capital Effeciency', 7],
  ['Cash Conversion Cycle', 18, 'Working Capital Effeciency', 7],
  ['Net Debt', 19, 'Capital Structure', 8], ['Debt-to-Capital', 20, 'Capital Structure', 8], ['Debt-to-Equity', 21, 'Capital Structure', 8],
  ['Equity Ratio', 22, 'Capital Structure', 8], ['Cash-to-Debt', 23, 'Capital Structure', 8],
  ['Assets - Liabilities & Equity', 24, 'Balance Check', 5],
];
export const BALANCE_CHECK = { group: 'Balance Check', type: 'Assets - Liabilities & Equity' };

/** Matrix levels: the group, account type (struct), FinStmtLevel4 and 5; and the account depth each stands for. */
export const BS_LEVELS = [
  { expr: 'S.grp', name: 'AccountTypeGroupName', depth: null },
  { expr: 'B.fs3', name: 'AccountTypeName', depth: 3 },
  { expr: 'B.fs4', name: 'FinStmtLevel4', depth: 4 },
  { expr: 'B.fs5', name: 'FinStmtLevel5', depth: 5 },
];
export const structSql = () => `(SELECT * FROM (VALUES ${BS_STRUCT.map(([t, s, g, gs]) => `(${lit(t)}, ${s}, ${lit(g)}, ${gs})`).join(', ')}) t(typ, sort, grp, gsort))`;
/** GL_BS with FinStmtLevel5 and the padded account (RACCT). */
export const GL_BS5 = `(SELECT X.*, R.GLAccount AS racct,
  CASE WHEN X.fs2 = 'Minority Interests' OR X.fs3 IN ('Current Earnings', 'Members'' Capital', 'Partners'' Capital', 'Retained Earnings') OR X.lvl < 5 THEN NULL
       WHEN X.lvl = 5 THEN X.l5 WHEN X.fs2 = 'Stockholders'' Equity' THEN X.l6 ELSE X.l5 END AS fs5
  FROM ${GL_BS} X JOIN gl_bs R ON LTRIM(R.GLAcctCode, '0') = X.acct)`;

/**
 * bsMatrix: the balance sheet matrix rows at `depth` beneath `under`, one value per column (bsColumn), as the model's
 * [Act (Balance Sheet)] works them out: the signed balance per row; the Balance Check row's unsigned total of every
 * account (0 when it balances) at the group and account type levels; "sort" and "gl" as matrixQuery asks for them.
 */
export async function bsMatrix(r: Extract<StaticRequest, { kind: 'bsMatrix' }>, exec: Exec): Promise<Row[]> {
  const cols = r.refs.map((ref) => bsColumn(ref)!);
  const labelOf = (l: string | null) => l ?? r.f.period;
  const labels = [...new Set(cols.flatMap((c) => ('at' in c ? [c.at] : c.diff)).map(labelOf))];
  const levels = BS_LEVELS.slice(0, r.depth + 1);
  const conds = r.under.map((v, i) => (v === null ? `${BS_LEVELS[i].expr} IS NULL` : `${BS_LEVELS[i].expr} = ${lit(v)}`));
  const scope = scopeConds(r.f);
  const from = `ledger L JOIN period D ON D.fyp = L.fyp
  LEFT JOIN company C ON C.code = L.company LEFT JOIN profit_center P ON P.code = L.pc
  JOIN ${GL_BS5} B ON B.acct = L.acct
  LEFT JOIN ${structSql()} S ON S.typ = B.fs3`;
  const where = [`D.ymda IN (${labels.map(lit).join(', ')})`, baseCond('A', r.f), ...scope];
  const keys = levels.map((l) => `${l.expr} AS "${l.name}"`).join(', ');
  const rows = await exec(`SELECT ${keys}, D.ymda AS label, CAST(SUM(L.amt) AS DOUBLE) AS v, MIN(B.l2) AS l2min, MAX(B.l2) AS l2max
FROM ${from}
WHERE ${[...where, ...conds].join(' AND ')}
GROUP BY ALL`);
  // Sort and gl per row (over the hierarchy's accounts, as IGNORE(MIN(…)) / SELECTEDVALUE read them). The blank
  // group also holds the dimension's blank row in the model, so its SELECTEDVALUE(RACCT) is blank.
  const level = levels[levels.length - 1];
  const meta = await exec(`SELECT ${keys},
  ${r.depth === 0 ? 'MIN(S.gsort)' : r.depth === 1 ? 'MIN(S.sort)' : 'MIN(B.racct)'} AS sort,
  ${level.depth === null ? 'NULL' : `CASE WHEN MAX(S.grp) IS NOT NULL AND MAX(B.lvl) = ${level.depth} AND COUNT(DISTINCT B.racct) = 1 THEN MIN(B.racct) END`} AS gl
FROM ${GL_BS5} B LEFT JOIN ${structSql()} S ON S.typ = B.fs3
${conds.length ? `WHERE ${conds.join(' AND ')}` : ''}
GROUP BY ALL`);
  const keyOf = (x: Row) => levels.map((l) => String(x[l.name] ?? '\u0000')).join('|');
  const metaBy = new Map(meta.map((m) => [keyOf(m), m]));

  // Each row × label: the signed balance (negated when every account is under "Liabilities & Equity", except the blank group).
  const values = new Map<string, Map<string, Num>>();
  const rowsBy = new Map<string, Row>();
  for (const x of rows) {
    const k = keyOf(x);
    const blankGroup = x.AccountTypeGroupName === null || x.AccountTypeGroupName === undefined;
    const flip = !blankGroup && x.l2min === 'Liabilities & Equity' && x.l2max === 'Liabilities & Equity';
    if (!values.has(k)) values.set(k, new Map());
    values.get(k)!.set(String(x.label), flip ? negate(num(x.v)) : num(x.v));
    rowsBy.set(k, Object.fromEntries(levels.map((l) => [l.name, x[l.name] ?? null])));
  }
  // The Balance Check row at the group and account type levels: ROUND(unsigned total of every account, 2).
  const underCheck = r.under.every((v, i) => v === (i === 0 ? BALANCE_CHECK.group : BALANCE_CHECK.type));
  if (r.depth <= 1 && underCheck) {
    const totals = await exec(`SELECT D.ymda AS label, CAST(ROUND(SUM(L.amt), 2) AS DOUBLE) AS v FROM ${from} WHERE ${where.join(' AND ')} GROUP BY ALL`);
    const row: Row = r.depth === 0 ? { AccountTypeGroupName: BALANCE_CHECK.group } : { AccountTypeGroupName: BALANCE_CHECK.group, AccountTypeName: BALANCE_CHECK.type };
    const k = keyOf(row);
    values.set(k, new Map(totals.map((t) => [String(t.label), num(t.v)])));
    rowsBy.set(k, row);
    metaBy.set(k, { sort: r.depth === 0 ? 5 : 24, gl: null });
  }

  const out: Row[] = [];
  for (const [k, base] of rowsBy) {
    const v = values.get(k)!;
    const at = (l: string | null) => v.get(labelOf(l)) ?? null;
    const ms = cols.map((c) => ('at' in c ? at(c.at) : minus(at(c.diff[0]), at(c.diff[1]))));
    if (ms.every((m) => m === null)) continue;
    const m = metaBy.get(k);
    out.push({ ...base, sort: m?.sort ?? null, gl: m?.gl ?? null, ...Object.fromEntries(ms.map((x, i) => [`m${i}`, x])) });
  }
  return out;
}

/** bsSideTotals: each Balance Sheet side's (group's) values for the numeric columns. */
export async function bsSideTotals(r: Extract<StaticRequest, { kind: 'bsSideTotals' }>, exec: Exec): Promise<Row[]> {
  const rows = await bsMatrix({ kind: 'bsMatrix', f: r.f, under: [], depth: 0, refs: r.refs }, exec);
  return rows
    .filter((x) => r.sides.includes(String(x.AccountTypeGroupName)))
    .map(({ sort: _s, gl: _g, ...rest }) => rest);
}

/** rootMembersQuery for the balance sheet: every group with its sort. */
export const bsRoots = (): Row[] =>
  [...new Map(BS_STRUCT.map(([, , g, gs]) => [g, gs])).entries()].map(([g, gs]) => ({ AccountTypeGroupName: g, sort: gs }));
