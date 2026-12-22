/**
 * The Balance Sheet matrix (/bs) over the static data (static build only; see sql.ts): the report views' text
 * "… Display" measures and their numeric twins (side totals), as the Finance Demo model works them out.
 *
 * Every column is the balance sheet (and its ratios) at one "target": a fiscal year and the fiscal periods its lines
 * are read from, under the legend toggles.
 * - Summary View ("Current Mth"): the As Of period, by [Act (Balance Sheet - Summary View)]'s own toggle rules
 *   (with 013 alone: period 013 at year end, otherwise period 012 of the As Of year, as the model does).
 * - Opening: the prior fiscal year's period 012 (013 with the 013 toggle alone); Prior Mth / Prior Yr: the month
 *   before / the same month a year earlier ([Act (Balance Sheet)] by FiscalPeriodNum, so 012 includes 013's row).
 * - Variances: [Act (Balance Sheet)] at the As Of period less the other column.
 * - Trends by zHelper_DisconnectedDateView[YearPeriod]: each fiscal year period in the window (the As Of year to
 *   date; the 12 months to the As Of month; each earlier year's 012 or 013 and the As Of period for Year-End).
 * Rows: the account rows' signed balances (bs.ts), the Balance Check, and the ratio rows (Current Ratio, DSO, …)
 * from the target's balance sheet sums and the 12 months of revenue and cost of sales to its month. Display
 * measures blank out without a company or profit center filter, format amounts as "$#,0;-$#,0;$0" and each ratio
 * by its own label measure (bsRatioLabel).
 *
 * Pure (no engine import), like sql.ts.
 */
import type { Filters } from '@/services/financials/dax';

import { BALANCE_CHECK, BS_LEVELS, BS_STRUCT, GL_BS5, LABEL_MEASURES, structSql } from './bs';
import { appOpening, type BsKind, bsDisplayKind, bsNumericKind } from './bsDisplayRefs';
import { daxFormat } from './daxFormat';
import type { StaticRequest } from './requests';
import { baseCond, CLASSES, companySql, lit, profitCenterSql, scopeConds, type Exec, type Row } from './sql';

type Num = number | null;
const num = (v: unknown): Num => (v === null || v === undefined ? null : Number(v));
const minus = (x: Num, y: Num): Num => (x === null && y === null ? null : (x ?? 0) - (y ?? 0));
const plus = (x: Num, y: Num): Num => (x === null && y === null ? null : (x ?? 0) + (y ?? 0));
const divide = (a: Num, b: Num): Num => (a === null || b === null || b === 0 ? null : a / b);

// ---------------------------------------------------------------------------------------------------------------
// Ratio rows
// ---------------------------------------------------------------------------------------------------------------

type RatioFmt = 'x' | 'pct' | 'days' | 'money';
/** The ratio rows (zHelper_BalSheet_FinancialsStructure[AccountTypeName]) → their measure and label format. */
const RATIOS: Record<string, { fmt: RatioFmt; value: (s: BsSums) => Num }> = {
  'Current Ratio': { fmt: 'x', value: (s) => LABEL_MEASURES['Current Ratio'](s) },
  'Quick Ratio': { fmt: 'x', value: (s) => LABEL_MEASURES['Quick Ratio'](s) },
  'Working Capital': { fmt: 'money', value: (s) => LABEL_MEASURES['Working Capital'](s) },
  DSO: { fmt: 'days', value: (s) => LABEL_MEASURES['Days Sales Outstanding'](s) },
  DIO: { fmt: 'days', value: (s) => LABEL_MEASURES['Days Inventory Outstanding'](s) },
  DPO: { fmt: 'days', value: (s) => LABEL_MEASURES['Days Payables Outstanding'](s) },
  'Cash Conversion Cycle': { fmt: 'days', value: (s) => LABEL_MEASURES['Cash Conversion Cycle'](s) },
  'Net Debt': { fmt: 'money', value: (s) => LABEL_MEASURES['Net Debt'](s) },
  'Debt-to-Capital': { fmt: 'pct', value: (s) => divide(s.bs('debt'), plus(s.bs('debt'), s.bs('eq'))) },
  'Debt-to-Equity': { fmt: 'x', value: (s) => LABEL_MEASURES['Debt-to-Equity'](s) },
  'Equity Ratio': { fmt: 'pct', value: (s) => LABEL_MEASURES['Equity Ratio'](s) },
  'Cash-to-Debt': { fmt: 'pct', value: (s) => divide(s.bs('cash'), s.bs('debt')) },
};
const RATIO_GROUPS = new Set(['Liquidity', 'Working Capital Effeciency', 'Capital Structure']);

const VALUE_FMT: Record<RatioFmt, string> = { x: '0.00x', pct: '0.0%', days: '0', money: '$#,0,,.0M;($#,0,,.0M);$0' };
const VAR_FMT: Record<RatioFmt, string> = {
  x: '+0.00x;-0.00x;0.00x',
  pct: '+0.0%;-0.0%;0.0%',
  days: '+0 days;-0 days;0 days',
  money: '+$#,0,,.0M;-$#,0,,.0M;$0',
};
const arrow = (v: Num) => (v !== null && v > 0 ? '▲ ' : v !== null && v < 0 ? '▼ ' : '');

/** A ratio row's "… Label": the value, or the variance (with its % for amounts) against `prior`. */
function ratioLabel(fmt: RatioFmt, cur: Num, prior?: Num): string {
  if (prior === undefined) return daxFormat(cur, VALUE_FMT[fmt]);
  const v = minus(cur, prior);
  const text = arrow(v) + daxFormat(v, VAR_FMT[fmt]);
  return fmt === 'money' ? `${text} | ${daxFormat(divide(v, prior), '+0.0%;-0.0%;0.0%')}` : text;
}

const USD = '$#,0;-$#,0;$0';

// ---------------------------------------------------------------------------------------------------------------
// Targets
// ---------------------------------------------------------------------------------------------------------------

/** Ledger lines of fiscal year `fy`, periods `fps`, under `cond` (the toggles). */
interface Target {
  fy: number;
  fps: number[];
  cond: string;
}
interface AsOf {
  fy: number;
  pn: number;
  mi: number;
}
type BsSums = { pnl: (ver: 'A' | 'P' | 'B', w: 'sel' | 'R12', cls: string) => Num; bs: (cat: string) => Num; scoped: boolean };

const shift = (a: AsOf, months: number): AsOf => {
  const mi = a.mi + months;
  return { fy: Math.floor(mi / 12), pn: (mi % 12) + 1, mi };
};
/** [Act (Balance Sheet)] by FiscalYear and FiscalPeriodNum: period 12 includes 013's row. */
const byNum = (a: AsOf, f: Filters): Target => ({ fy: a.fy, fps: a.pn === 12 ? [12, 13] : [a.pn], cond: baseCond('A', f) });

/** [Act (Balance Sheet - Summary View)]'s target at the As Of period. */
function summaryTarget(a: AsOf, f: Filters): Target {
  if (f.closedOnly && f.include013) return { fy: a.fy, fps: a.pn === 12 ? [13] : [], cond: "L.ver = 'A' AND L.closed = 1" };
  // 013 alone: FACT period 013 at year end, else 012, still within the As Of label's Date rows (so empty mid-year).
  if (f.include013) return { fy: a.fy, fps: a.pn === 12 ? [13] : [], cond: "L.ver = 'A'" };
  return byNum(a, f);
}
const openingTarget = (a: AsOf, f: Filters): Target => ({
  fy: a.fy - 1,
  fps: [f.include013 && !f.closedOnly ? 13 : 12],
  cond: baseCond('A', f),
});

// ---------------------------------------------------------------------------------------------------------------
// One target's rows and sums
// ---------------------------------------------------------------------------------------------------------------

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

interface Ctx {
  f: Filters;
  depth: number;
  under: (string | null)[];
  exec: Exec;
}

const from = () => `ledger L JOIN period D ON D.fyp = L.fyp
  LEFT JOIN company C ON C.code = L.company LEFT JOIN profit_center P ON P.code = L.pc
  JOIN ${GL_BS5} B ON B.acct = L.acct
  LEFT JOIN ${structSql()} S ON S.typ = B.fs3`;
const targetCond = (t: Target) => (t.fps.length ? [`D.fy = ${t.fy}`, `L.fp IN (${t.fps.join(', ')})`, t.cond] : ['FALSE']);

const levelsOf = (c: Ctx) => BS_LEVELS.slice(0, c.depth + 1);
const underConds = (c: Ctx) => c.under.map((v, i) => (v === null ? `${BS_LEVELS[i].expr} IS NULL` : `${BS_LEVELS[i].expr} = ${lit(v)}`));
const keyOf = (c: Ctx, x: Row) => levelsOf(c).map((l) => String(x[l.name] ?? '\u0000')).join('|');

/** Each account row's signed balance at the target (bs.ts bsMatrix's rules), with the Balance Check row. */
async function rowValues(c: Ctx, t: Target): Promise<Map<string, { base: Row; v: Num }>> {
  const levels = levelsOf(c);
  const keys = levels.map((l) => `${l.expr} AS "${l.name}"`).join(', ');
  const where = [...targetCond(t), ...scopeConds(c.f)];
  const rows = await c.exec(`SELECT ${keys}, CAST(SUM(CAST(L.amt AS DECIMAL(38, 2))) AS DOUBLE) AS v, MIN(B.l2) AS l2min, MAX(B.l2) AS l2max
FROM ${from()}
WHERE ${[...where, ...underConds(c)].join(' AND ')}
GROUP BY ALL`);
  const out = new Map<string, { base: Row; v: Num }>();
  for (const x of rows) {
    const blankGroup = x.AccountTypeGroupName === null || x.AccountTypeGroupName === undefined;
    const flip = !blankGroup && x.l2min === 'Liabilities & Equity' && x.l2max === 'Liabilities & Equity';
    const v = num(x.v);
    out.set(keyOf(c, x), { base: Object.fromEntries(levels.map((l) => [l.name, x[l.name] ?? null])), v: flip && v !== null ? -v : v });
  }
  const underCheck = c.under.every((v, i) => v === (i === 0 ? BALANCE_CHECK.group : BALANCE_CHECK.type));
  if (c.depth <= 1 && underCheck) {
    const [tot] = await c.exec(`SELECT CAST(SUM(CAST(L.amt AS DECIMAL(38, 2))) AS DOUBLE) AS v FROM ${from()} WHERE ${where.join(' AND ')}`);
    const base: Row = c.depth === 0 ? { AccountTypeGroupName: BALANCE_CHECK.group } : { AccountTypeGroupName: BALANCE_CHECK.group, AccountTypeName: BALANCE_CHECK.type };
    out.set(keyOf(c, base), { base, v: num(tot?.v) });
  }
  return out;
}

/** The target's balance sheet categories and 12 months of revenue and cost of sales to `asOf` (the ratios' inputs). */
async function sums(c: Ctx, t: Target, asOf: AsOf): Promise<BsSums> {
  const signed = "CASE WHEN B.l2 = 'Liabilities & Equity' THEN -L.amt ELSE L.amt END";
  const cats = Object.entries(BS_CATS).map(([k, cond]) => `CAST(SUM(CASE WHEN ${cond} THEN CAST(${signed} AS DECIMAL(38, 2)) END) AS DOUBLE) AS "${k}"`);
  const [b] = await c.exec(`SELECT ${cats.join(', ')}
FROM ledger L JOIN period D ON D.fyp = L.fyp
  LEFT JOIN company C ON C.code = L.company LEFT JOIN profit_center P ON P.code = L.pc
  JOIN ${GL_BS5} B ON B.acct = L.acct
WHERE ${[...targetCond(t), ...scopeConds(c.f)].join(' AND ')}`);
  const [p] = await c.exec(`SELECT CAST(SUM(CASE WHEN ${CLASSES.rev} THEN CAST(L.amt AS DECIMAL(38, 2)) END) AS DOUBLE) AS rev,
  CAST(SUM(CASE WHEN ${CLASSES.cos} THEN CAST(L.amt AS DECIMAL(38, 2)) END) AS DOUBLE) AS cos
FROM ledger L JOIN period D ON D.fyp = L.fyp
  LEFT JOIN company C ON C.code = L.company LEFT JOIN profit_center P ON P.code = L.pc
  JOIN gl_is G ON G.acct = L.acct
WHERE ${[baseCond('A', c.f), `D.month_index BETWEEN ${asOf.mi - 11} AND ${asOf.mi}`, ...scopeConds(c.f)].join(' AND ')}`);
  return {
    pnl: (_v, _w, cls) => num(p?.[cls]),
    bs: (cat) => num(b?.[cat]),
    scoped: !!(companySql(c.f) || profitCenterSql(c.f)),
  };
}

/** One target's values per row key (account rows and, at the account type level, the ratio rows). */
async function valuesAt(c: Ctx, t: Target, asOf: AsOf, ratioRows: Row[], needRatios: boolean, trend = false): Promise<Map<string, { base: Row; v: Num }>> {
  const out = await rowValues(c, t);
  // [Act (Balance Sheet) - Default to WC] (trends): the top level's blank group is neither one group nor a filtered
  // account type, so it shows Working Capital.
  const blankTop = trend && c.depth === 0 ? keyOf(c, { AccountTypeGroupName: null }) : null;
  if ((ratioRows.length && needRatios) || (blankTop && out.has(blankTop))) {
    const s = await sums(c, t, asOf);
    for (const r of ratioRows) out.set(keyOf(c, r), { base: r, v: RATIOS[String(r.AccountTypeName)].value(s) });
    if (blankTop && out.has(blankTop)) out.set(blankTop, { base: { AccountTypeGroupName: null }, v: RATIOS['Working Capital'].value(s) });
  }
  return out;
}

/** Ratio rows at this depth beneath `under` (struct rows only exist at the account type level). */
function ratioRowsOf(c: Ctx): Row[] {
  if (c.depth !== 1) return [];
  return BS_STRUCT.filter(([type, , group]) => RATIOS[type] && (c.under.length === 0 || c.under[0] === group)).map(([type, , group]) => ({
    AccountTypeGroupName: group,
    AccountTypeName: type,
  }));
}

/** The "sort" and "gl" matrixQuery asks for per row (as bs.ts bsMatrix). */
async function rowMeta(c: Ctx): Promise<Map<string, { sort: unknown; gl: unknown }>> {
  const levels = levelsOf(c);
  const keys = levels.map((l) => `${l.expr} AS "${l.name}"`).join(', ');
  const level = levels[levels.length - 1];
  const conds = underConds(c);
  const meta = await c.exec(`SELECT ${keys},
  ${c.depth === 0 ? 'MIN(S.gsort)' : c.depth === 1 ? 'MIN(S.sort)' : 'MIN(B.racct)'} AS sort,
  ${level.depth === null ? 'NULL' : `CASE WHEN MAX(S.grp) IS NOT NULL AND MAX(B.lvl) = ${level.depth} AND COUNT(DISTINCT B.racct) = 1 THEN MIN(B.racct) END`} AS gl
FROM ${GL_BS5} B LEFT JOIN ${structSql()} S ON S.typ = B.fs3
${conds.length ? `WHERE ${conds.join(' AND ')}` : ''}
GROUP BY ALL`);
  const out = new Map(meta.map((m) => [keyOf(c, m), { sort: m.sort, gl: m.gl }]));
  for (const [type, sort, group, gsort] of BS_STRUCT) {
    const k = keyOf(c, c.depth === 0 ? { AccountTypeGroupName: group } : { AccountTypeGroupName: group, AccountTypeName: type });
    if (!out.has(k) && c.depth <= 1) out.set(k, { sort: c.depth === 0 ? gsort : sort, gl: null });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Columns
// ---------------------------------------------------------------------------------------------------------------

/** A fiscal year period of zHelper_DisconnectedDateView: its YearPeriod text ("2027-04", "2026-13"). */
interface Col {
  fy: number;
  fp: number;
  ms: string;
}
const yearPeriod = (p: Col) => `${p.fy}-${String(p.fp).padStart(2, '0')}`;

interface Plan {
  asOf: AsOf;
  /** The app's opening columns' labels and their periods (views.ts withOpeningColumns). */
  labels: Map<string, AsOf>;
  /** The As Of label's first month start and its last fiscal period (MAX(FiscalPeriod)). */
  asOfStart: string;
  asOfMaxFp: number;
}

async function planOf(c: Ctx, extraLabels: string[] = []): Promise<Plan | null> {
  const [a] = await c.exec(`SELECT MAX(fy) AS fy, MAX(pn) AS pn, MAX(month_index) AS mi, CAST(MAX(month_fiscal) AS VARCHAR) AS ms, MAX(fp) AS fp
FROM period WHERE ymda = ${lit(c.f.period)}`);
  if (!a || a.fy === null || a.fy === undefined) return null;
  const labels = new Map<string, AsOf>();
  for (const label of extraLabels) {
    const [l] = await c.exec(`SELECT MAX(fy) AS fy, MAX(pn) AS pn, MAX(month_index) AS mi FROM period WHERE ymda = ${lit(label)}`);
    if (l && l.fy !== null && l.fy !== undefined) labels.set(label, { fy: Number(l.fy), pn: Number(l.pn), mi: Number(l.mi) });
  }
  return { asOf: { fy: Number(a.fy), pn: Number(a.pn), mi: Number(a.mi) }, asOfStart: String(a.ms), asOfMaxFp: Number(a.fp), labels };
}

/** The trend columns (each with its target) a trend kind has values in. */
async function trendCols(c: Ctx, kind: BsKind, plan: Plan): Promise<{ col: Col; t: Target; asOf: AsOf }[]> {
  const periods = (await c.exec(`SELECT fy, fp, pn, month_index AS mi, CAST(month_fiscal AS VARCHAR) AS ms FROM period ORDER BY fyp`)).map((p) => ({
    fy: Number(p.fy),
    fp: Number(p.fp),
    pn: Number(p.pn),
    mi: Number(p.mi),
    ms: String(p.ms),
  }));
  const at = (p: (typeof periods)[number]) => ({ col: { fy: p.fy, fp: p.fp, ms: p.ms }, t: { fy: p.fy, fps: [p.fp], cond: baseCond('A', c.f) }, asOf: { fy: p.fy, pn: p.pn, mi: p.mi } });
  const start = plan.asOfStart;
  if (kind === 'ytdTrend') return periods.filter((p) => p.ms >= `${plan.asOf.fy}-01-01` && p.ms <= start).map(at);
  if (kind === 'r12Trend') {
    const from = shift(plan.asOf, -11);
    return periods.filter((p) => p.mi >= from.mi && p.mi <= plan.asOf.mi).map(at);
  }
  // Year-End: each earlier year's 012 (013 with the 013 toggle) from 2021, and the As Of year's selected period.
  // CONTAINS(VALUES(Index), "2"): true unless the toggles are filtered to closed periods alone.
  const show13 = c.f.include013 || !c.f.closedOnly;
  const selMonth = plan.asOfMaxFp === 13 ? 12 : plan.asOfMaxFp;
  const curTarget = selMonth === 12 && show13 ? 13 : selMonth;
  const hist = show13 ? 13 : 12;
  return periods
    .filter((p) => (p.fy === plan.asOf.fy && p.fp === curTarget) || (p.fy < plan.asOf.fy && p.fy >= 2021 && p.fp === hist))
    .map(at);
}

// ---------------------------------------------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------------------------------------------

/** views.ts withOpeningColumns' text for a ratio value: "2.87x", "62", "21.0%", "-$69.5M". */
function appValue(fmt: RatioFmt, v: number): string {
  if (fmt === 'x') return `${daxFormat(v, '0.00')}x`;
  if (fmt === 'days') return daxFormat(v, '0');
  if (fmt === 'pct') return daxFormat(v, '0.0%');
  const a = Math.abs(v);
  return `${v < 0 ? '-' : ''}$${a >= 1e6 ? `${daxFormat(a / 1e6, '0.0')}M` : `${daxFormat(a / 1e3, '0.0')}K`}`;
}
/** DAX ROUND: half away from zero. */
const daxRound = (x: number, d: number) => (Math.sign(x) * Math.round(Number((Math.abs(x) * 10 ** d).toFixed(6)))) / 10 ** d;

/** withOpeningColumns' change text for a ratio row: "▲ +1.10x", "▼ -3 days", "▲ +$19.2M | +27.6%". */
function appChange(fmt: RatioFmt, cur: Num, open: Num): string | null {
  if (cur === null || open === null) return null;
  const d = cur - open;
  const a = Math.abs(d);
  const shown = fmt === 'x' ? daxRound(a, 2) : fmt === 'days' ? daxRound(a, 0) : fmt === 'pct' ? daxRound(a * 100, 1) : a >= 1e6 ? daxRound(a / 1e6, 1) : daxRound(a / 1e3, 1);
  const sign = shown === 0 ? '' : d > 0 ? '+' : '-';
  const head = (d >= 0 ? '▲ ' : '▼ ') + sign;
  if (fmt === 'x') return `${head}${daxFormat(a, '0.00')}x`;
  if (fmt === 'days') return `${head}${daxFormat(a, '0')} days`;
  if (fmt === 'pct') return `${head}${daxFormat(a, '0.0%')}`;
  const pct = divide(d, Math.abs(open));
  const tail = pct === null ? '' : ` | ${daxRound(Math.abs(pct) * 100, 1) === 0 ? '' : pct > 0 ? '+' : '-'}${daxFormat(Math.abs(pct), '0.0%')}`;
  return `${head}$${a >= 1e6 ? `${daxFormat(a / 1e6, '0.0')}M` : `${daxFormat(a / 1e3, '0.0')}K`}${tail}`;
}

/** One row's Display value for a non-trend column kind. */
function displayValue(kind: BsKind, base: Row, cur: Num, other: Num | undefined, ratio: string | null): unknown {
  if (kind === 'appOpen') return ratio ? (cur === null ? null : appValue(RATIOS[ratio].fmt, cur)) : cur;
  if (kind === 'appVsOpen') return ratio ? appChange(RATIOS[ratio].fmt, cur, other ?? null) : minus(cur, other ?? null);
  if (ratio) {
    const fmt = RATIOS[ratio].fmt;
    return kind === 'sv' || kind === 'open' || kind === 'pm' || kind === 'py' ? ratioLabel(fmt, cur) : ratioLabel(fmt, cur, other ?? null);
  }
  const balanceCheck = base.AccountTypeGroupName === BALANCE_CHECK.group;
  const v = kind === 'vsOpen' || kind === 'vsPm' || kind === 'vsPy' ? minus(cur, other ?? null) : cur;
  if (v === null) return null;
  if ((kind === 'open' || kind === 'py' || kind === 'vsOpen' || kind === 'vsPy') && v === 0 && !balanceCheck) return null;
  return daxFormat(v, USD);
}

/** A trend Display value: ratio rows by their format group, ratio groups in $M, the rest as "$#,0;-$#,0;$0". */
function trendDisplay(base: Row, v: Num): unknown {
  if (v === null) return null;
  const type = base.AccountTypeName === undefined ? null : String(base.AccountTypeName ?? '');
  if (type && ['Current Ratio', 'Quick Ratio', 'Debt-to-Equity'].includes(type)) return daxFormat(v, '0.00x');
  if (type && ['Debt-to-Capital', 'Equity Ratio', 'Cash-to-Debt'].includes(type)) return daxFormat(v, '0.0%');
  if (type && ['DSO', 'DIO', 'DPO', 'Cash Conversion Cycle'].includes(type)) return daxFormat(v, '0');
  if (RATIO_GROUPS.has(String(base.AccountTypeGroupName))) return daxFormat(v, '$#,0,,.0M;($#,0,,.0M);$0');
  return daxFormat(v, USD);
}

/** The row's SELECTEDVALUE(AccountTypeName) when it is a ratio row. */
const ratioOf = (c: Ctx, base: Row) => (c.depth === 1 && RATIOS[String(base.AccountTypeName)] ? String(base.AccountTypeName) : null);

/** Point (non-trend) columns: each kind's own and comparison targets. */
function pointTargets(kind: BsKind, plan: Plan, f: Filters, label?: string): { t: Target; asOf: AsOf; sv?: boolean }[] {
  const a = plan.asOf;
  if (kind === 'appOpen' || kind === 'appVsOpen') {
    const o = label ? plan.labels.get(label) : undefined;
    // An opening label with no period: nothing at the opening (CALCULATE over no Date rows).
    const open = o ? { t: byNum(o, f), asOf: o } : { t: { fy: 0, fps: [], cond: 'FALSE' }, asOf: a };
    return kind === 'appOpen' ? [open] : [{ t: byNum(a, f), asOf: a }, open];
  }
  const cur = { t: byNum(a, f), asOf: a };
  const pm = { t: byNum(shift(a, -1), f), asOf: shift(a, -1) };
  const py = { t: byNum(shift(a, -12), f), asOf: shift(a, -12) };
  const open = { t: openingTarget(a, f), asOf: { fy: a.fy - 1, pn: 12, mi: (a.fy - 1) * 12 + 11 } };
  switch (kind) {
    case 'sv':
      return [{ t: summaryTarget(a, f), asOf: a, sv: true }];
    case 'open':
      return [open];
    case 'pm':
      return [pm];
    case 'py':
      return [py];
    case 'vsOpen':
      return [cur, open];
    case 'vsPm':
      return [cur, pm];
    default:
      return [cur, py];
  }
}

type Values = Map<string, { base: Row; v: Num }>;

async function pointValues(c: Ctx, kinds: BsKind[], plan: Plan, ratioRows: Row[], needRatios: boolean, labels: (string | undefined)[] = []) {
  const cache = new Map<string, Promise<Values>>();
  const get = (t: Target, asOf: AsOf) => {
    const k = JSON.stringify([t, asOf.mi]);
    if (!cache.has(k)) cache.set(k, valuesAt(c, t, asOf, ratioRows, needRatios));
    return cache.get(k)!;
  };
  return Promise.all(kinds.map(async (kind, i) => Promise.all(pointTargets(kind, plan, c.f, labels[i]).map((p) => get(p.t, p.asOf)))));
}

/** bsDisplay: the /bs matrix rows at `depth` beneath `under`, one text value per Display column (by YearPeriod for trends). */
export async function bsDisplay(r: Extract<StaticRequest, { kind: 'bsDisplay' }>, exec: Exec): Promise<Row[]> {
  const kinds = r.refs.map((ref) => bsDisplayKind(ref)!);
  const labels = r.refs.map((ref) => appOpening(ref)?.label);
  // [Company PC Blank Filter]: every model Display column is blank without a company or profit center filter; the
  // app's opening columns (plain [Act (Balance Sheet)]) are not.
  const scoped = !!(companySql(r.f) || profitCenterSql(r.f));
  if (!scoped && kinds.every((k) => k !== 'appOpen' && k !== 'appVsOpen')) return [];
  const c: Ctx = { f: r.f, depth: r.depth, under: r.under, exec };
  const plan = await planOf(c, labels.filter((l): l is string => !!l));
  if (!plan) return [];
  const ratioRows = ratioRowsOf(c);
  const meta = await rowMeta(c);
  const out: Row[] = [];
  const emit = (base: Row, extra: Row, ms: unknown[]) => {
    if (ms.every((m) => m === null)) return;
    const m = meta.get(keyOf(c, base));
    out.push({ ...base, ...extra, sort: m?.sort ?? null, gl: m?.gl ?? null, ...Object.fromEntries(ms.map((x, i) => [`m${i}`, x])) });
  };

  if (r.dims.length) {
    // Trend views: one column kind (each view has one measure) by YearPeriod.
    const perKind = await Promise.all(kinds.map((k) => trendCols(c, k, plan)));
    const byCol = new Map<string, { col: Col; vals: (Values | null)[] }>();
    for (let i = 0; i < kinds.length; i++)
      for (const tc of perKind[i]) {
        const k = yearPeriod(tc.col);
        if (!byCol.has(k)) byCol.set(k, { col: tc.col, vals: kinds.map(() => null) });
        byCol.get(k)!.vals[i] = await valuesAt(c, tc.t, tc.asOf, ratioRows, true, true);
      }
    for (const [yp, { vals }] of byCol) {
      const keys = new Set(vals.flatMap((v) => (v ? [...v.keys()] : [])));
      for (const k of keys) {
        const base = vals.find((v) => v?.get(k))!.get(k)!.base;
        emit(base, { YearPeriod: yp }, vals.map((v) => trendDisplay(base, v?.get(k)?.v ?? null)));
      }
    }
    return out;
  }

  const vals = await pointValues(c, kinds, plan, ratioRows, true, labels);
  const keys = new Set(vals.flatMap((ts) => ts.flatMap((v) => [...v.keys()])));
  for (const rr of ratioRows) keys.add(keyOf(c, rr));
  for (const k of keys) {
    const base = vals.flatMap((ts) => ts).find((v) => v.get(k))?.get(k)?.base ?? ratioRows.find((rr) => keyOf(c, rr) === k)!;
    const ratio = ratioOf(c, base);
    emit(
      base,
      {},
      kinds.map((kind, i) => {
        if (!scoped && kind !== 'appOpen' && kind !== 'appVsOpen') return null;
        const [a, b] = vals[i];
        return displayValue(kind, base, a.get(k)?.v ?? null, b ? (b.get(k)?.v ?? null) : undefined, ratio);
      })
    );
  }
  return out;
}

/**
 * bsDisplayTotals: each side's numeric twin values (sideTotalsQuery): no company filter needed and no formatting.
 * A column whose twin the model lacks fails the whole query, as live.
 */
export async function bsDisplayTotals(r: Extract<StaticRequest, { kind: 'bsDisplayTotals' }>, exec: Exec): Promise<Row[]> {
  const kinds = r.refs.map((ref) => bsNumericKind(ref));
  if (kinds.some((k) => k === null || k === undefined)) throw new Error('Query (1, 1) The value for a measure cannot be determined (static engine: no such measure).');
  const c: Ctx = { f: r.f, depth: 0, under: [], exec };
  const labels = r.refs.map((ref) => appOpening(ref)?.label);
  const plan = await planOf(c, labels.filter((l): l is string => !!l));
  if (!plan) return [];
  const ks = kinds as BsKind[];
  const keep = (base: Row) => r.sides.includes(String(base.AccountTypeGroupName));
  const out: Row[] = [];
  if (r.dims.length) {
    const perKind = await Promise.all(ks.map((k) => trendCols(c, k, plan)));
    const byCol = new Map<string, (Values | null)[]>();
    for (let i = 0; i < ks.length; i++)
      for (const tc of perKind[i]) {
        const k = yearPeriod(tc.col);
        if (!byCol.has(k)) byCol.set(k, ks.map(() => null));
        byCol.get(k)![i] = await rowValues(c, tc.t);
      }
    for (const [yp, vals] of byCol)
      for (const k of new Set(vals.flatMap((v) => (v ? [...v.keys()] : [])))) {
        const base = vals.find((v) => v?.get(k))!.get(k)!.base;
        const ms = vals.map((v) => v?.get(k)?.v ?? null);
        if (keep(base) && ms.some((m) => m !== null)) out.push({ ...base, YearPeriod: yp, ...Object.fromEntries(ms.map((x, i) => [`m${i}`, x])) });
      }
    return out;
  }
  const vals = await pointValues(c, ks, plan, [], false, labels);
  for (const k of new Set(vals.flatMap((ts) => ts.flatMap((v) => [...v.keys()])))) {
    const base = vals.flatMap((ts) => ts).find((v) => v.get(k))!.get(k)!.base;
    const ms = ks.map((kind, i) => {
      const [a, b] = vals[i];
      const cur = a.get(k)?.v ?? null;
      return kind === 'vsOpen' || kind === 'vsPm' || kind === 'vsPy' || kind === 'appVsOpen' ? minus(cur, b.get(k)?.v ?? null) : cur;
    });
    if (keep(base) && ms.some((m) => m !== null)) out.push({ ...base, ...Object.fromEntries(ms.map((x, i) => [`m${i}`, x])) });
  }
  return out;
}
