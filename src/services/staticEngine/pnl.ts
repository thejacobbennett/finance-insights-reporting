/**
 * The Income Statement matrix (matrixQuery for the P&L, request kind "pnlMatrix") over the static data: rows of the
 * statement hierarchy (account type › FinStmtLevel3 › 4 › 5), optionally by a column field (company, business
 * segment, profit center), with one value per column measure (pnlMeasures.ts).
 *
 * Two queries feed it: each row's base sums per version × window, and, for the top level, the income statement
 * buckets (revenue, cost of sales, …) the calculated rows (GROSS PROFIT, Margin %, …) are built from, which ignore
 * the row as the model's Local.IncomeStatement functions do. The measures are then worked out here, following the
 * model's DAX:
 * - [Company PC Blank Filter]: without a company or profit center filter every measure is blank (no rows).
 * - Detail rows: -base for Revenues and Other Income (Expense) (and lines outside the hierarchy), +base for Cost of
 *   Sales, Expenses and Provision for Income Taxes; a blank sum stays blank.
 * - Margin % = DIVIDE(gross profit, revenue, 0): blank without gross profit, 0 when there's no revenue.
 * - Variance % text: FORMAT(v, "+0.0%;-0.0%;0.0%") (zero when it rounds to zero) and 🔺 / 🔻 when unfavourable (costs up, anything else down);
 *   blank on the Margin % row.
 * - Projected totals: SUMX over the As Of year's months of the month's actual (to the As Of month) or plan /
 *   budget (after it), each month's value worked out as above (so Margin % adds monthly margins, as the model does).
 *
 * Pure (no engine import), like sql.ts.
 */
import { STATEMENTS } from '@/services/financials/model';

import { pnlDim, pnlMeasure, type PnlExpr, type PnlWindow, type Version } from './pnlMeasures';
import type { StaticRequest } from './requests';
import { baseCond, CLASSES, companySql, inList, lit, profitCenterSql, scopeConds, windowCond, type Exec, type Row } from './sql';

type PnlRequest = Extract<StaticRequest, { kind: 'pnlMatrix' }>;

const bare = (ref: string) => ref.replace(/^.*\[|\]$/g, '');

/** Hierarchy level i → the SQL of its value, its sort column and the account depth it stands for. */
export const PNL_LEVELS = [
  { expr: 'S.name', gl: 'G.fs2', sort: 'S.sort', depth: 2 },
  { expr: 'G.fs3', gl: 'G.fs3', sort: 'G.fs3_sort', depth: 3 },
  { expr: 'G.fs4', gl: 'G.fs4', sort: 'G.fs4_sort', depth: 4 },
  { expr: 'G.fs5', gl: 'G.fs5', sort: 'G.fs5_sort', depth: 5 },
];

const DIM_SQL = { company: 'C.name_with_code', segment: 'C.segment', profitCenter: 'P.full_name' } as const;
/**
 * A column field's value is written under the field's own column name and under its canonical one (the name runDax
 * gives a model result column: "ProfitCenterFull" comes back as "ProfitCenter"), so either lookup finds it.
 */
const DIM_NAMES = { company: ['CompanyNameWithCode'], segment: ['Business Segment'], profitCenter: ['ProfitCenter'] } as const;

/** Account types whose detail rows show the base as booked (costs); every other row is negated. */
export const COSTS = new Set(['Cost of Sales', 'Expenses', 'Provision for Income Taxes']);
export const CALCULATED = new Set(['GROSS PROFIT', 'Margin %', 'OPERATING INCOME', 'NET INCOME BEFORE TAXES', 'NET INCOME', 'EBITDA']);

/** One version over one window (or one month of the As Of year, for projections). */
interface Atom {
  id: string;
  ver: Version;
  w: PnlWindow | 'M';
  back: number;
  month?: number;
}
const atomId = (ver: Version, w: PnlWindow | 'M', back: number, month?: number) => `${ver}_${w}_${back}${month ? `_${month}` : ''}`;

function atomCond(a: Atom, f: PnlRequest['f']): string {
  const time = a.w === 'M' ? `D.fy = a.fy AND L.fp = ${a.month}` : a.w === 'PM' ? 'D.month_index = a.mi - 1' : windowCond(a.w, a.back);
  return `${baseCond(a.ver, f)} AND ${time}`;
}

/** Every atom an expression needs, keyed by id. */
function collect(e: PnlExpr, out: Map<string, Atom>) {
  switch (e.k) {
    case 'val': {
      const id = atomId(e.ver, e.w, e.back);
      out.set(id, { id, ver: e.ver, w: e.w, back: e.back });
      return;
    }
    case 'proj':
      for (let m = 1; m <= 12; m++)
        for (const ver of ['A', e.rest] as const) {
          const id = atomId(ver, 'M', 0, m);
          out.set(id, { id, ver, w: 'M', back: 0, month: m });
        }
      return;
    default:
      collect(e.a, out);
      collect(e.b, out);
  }
}

type Num = number | null;
/** DAX arithmetic: blank op blank = blank, otherwise a blank counts as 0. */
const plus = (x: Num, y: Num): Num => (x === null && y === null ? null : (x ?? 0) + (y ?? 0));
const minus = (x: Num, y: Num): Num => (x === null && y === null ? null : (x ?? 0) - (y ?? 0));
const negate = (x: Num): Num => (x === null ? null : -x);
const num = (v: unknown): Num => (v === null || v === undefined ? null : Number(v));

/** FORMAT(v, "+0.0%;-0.0%;0.0%"): the sign comes from v itself, the digits round half away from zero. */
function formatPct(v: number): string {
  const digits = (Math.round(Math.abs(v) * 1000 + 1e-9) / 10).toFixed(1);
  // A value that rounds to zero takes the zero section, as FORMAT does.
  if (digits === '0.0') return '0.0%';
  return v > 0 ? `+${digits}%` : `-${digits}%`;
}

/** A row's value for one atom: the detail sum, or the calculated row from the buckets. */
type AtomValue = (atom: string) => Num;

export function calculated(type: string, bucket: (atom: string, cls: string) => Num): AtomValue {
  const gp = (a: string) => minus(negate(bucket(a, 'fsrev')), bucket(a, 'cos'));
  const oi = (a: string) => minus(gp(a), bucket(a, 'exp'));
  const nibt = (a: string) => plus(oi(a), negate(bucket(a, 'oie')));
  switch (type) {
    case 'GROSS PROFIT':
      return gp;
    case 'Margin %':
      return (a) => {
        const rev = negate(bucket(a, 'rev'));
        const g = gp(a);
        if (g === null) return null; // DIVIDE of a blank is blank
        return rev === null || rev === 0 ? 0 : g / rev;
      };
    case 'OPERATING INCOME':
      return oi;
    case 'NET INCOME BEFORE TAXES':
      return nibt;
    case 'NET INCOME':
      return (a) => minus(nibt(a), bucket(a, 'tax'));
    default: // EBITDA
      return (a) => plus(oi(a), bucket(a, 'da'));
  }
}

function evaluate(e: PnlExpr, type: string | null, v: AtomValue, asOfMonth: number): Num | string {
  switch (e.k) {
    case 'val':
      return v(atomId(e.ver, e.w, e.back));
    case 'proj': {
      let total: Num = null;
      for (let m = 1; m <= 12; m++) total = plus(total, v(atomId(m <= asOfMonth ? 'A' : e.rest, 'M', 0, m)));
      return total;
    }
    case 'diff':
      return minus(evaluate(e.a, type, v, asOfMonth) as Num, evaluate(e.b, type, v, asOfMonth) as Num);
    case 'pct': {
      const a = evaluate(e.a, type, v, asOfMonth) as Num;
      const b = evaluate(e.b, type, v, asOfMonth) as Num;
      const d = minus(a, b);
      if (d === null || b === null || b === 0) return null;
      const p = d / Math.abs(b);
      if (type === 'Margin %') return null;
      const unfavourable = type !== null && COSTS.has(type) ? p > 0 : p < 0;
      const arrow = p > 0 && unfavourable ? '🔺 ' : p < 0 && unfavourable ? '🔻 ' : '';
      return formatPct(p) + arrow;
    }
  }
}

/** pnlMatrix: rows keyed as runDax keys a matrixQuery result (level columns, column fields, sort, gl, m0…). */
export async function pnlMatrix(r: PnlRequest, exec: Exec): Promise<Row[]> {
  const f = r.f;
  if (!companySql(f) && !profitCenterSql(f)) return []; // [Company PC Blank Filter]

  const s = STATEMENTS.pnl;
  const measures = r.refs.map((ref) => {
    const m = pnlMeasure(ref);
    if (!m) throw new Error(`Static engine: no P&L measure for ${ref}`);
    return m;
  });
  const atoms = new Map<string, Atom>();
  measures.forEach((m) => collect(m.expr, atoms));
  const atomList = [...atoms.values()];

  const levels = PNL_LEVELS.slice(0, r.depth + 1);
  const levelNames = s.levels.slice(0, r.depth + 1).map((l) => bare(l.column));
  const dimKinds = r.dims.map((d) => {
    const k = pnlDim(d);
    if (!k) throw new Error(`Static engine: no column field ${d}`);
    return k;
  });
  const dimNames = r.dims.map((d, i) => [...new Set([bare(d), ...DIM_NAMES[dimKinds[i]]])]);
  const dimExprs = dimKinds.map((k) => DIM_SQL[k]);

  const from = `ledger L
  JOIN period D ON D.fyp = L.fyp
  LEFT JOIN company C ON C.code = L.company
  LEFT JOIN profit_center P ON P.code = L.pc
  LEFT JOIN gl_is G ON G.acct = L.acct
  LEFT JOIN is_struct S ON S.name = G.fs2
  CROSS JOIN (SELECT MAX(fy) AS fy, MAX(pn) AS pn, MAX(fq) AS fq, MAX(month_index) AS mi FROM period WHERE ymda = ${lit(f.period)}) a`;
  const scope = [...scopeConds(f)];
  if (r.expanded.length) scope.push(inList(dimExprs[0], r.expanded));
  const underConds = r.under.map((v, i) => `${PNL_LEVELS[i].expr} = ${lit(v)}`);
  const sums = atomList.map((a, i) => `SUM(CASE WHEN ${atomCond(a, f)} THEN L.amt END) AS "x${i}"`);
  const keys = [...levels.map((l) => l.expr), ...dimExprs];
  const keyCols = keys.map((k, i) => `${k} AS "k${i}"`);
  const where = [...scope, ...underConds];

  const [detail, classes, hierarchy, asOf, dimValues] = await Promise.all([
    exec(`SELECT ${[...keyCols, ...sums].join(', ')} FROM ${from}${where.length ? ` WHERE ${where.join(' AND ')}` : ''} GROUP BY ${keys.map((_, i) => i + 1).join(', ')}`),
    // The calculated rows' buckets ignore the row (ALL over the hierarchy), so only the column fields group them.
    r.depth === 0
      ? exec(
          `SELECT ${[
            ...dimExprs.map((d, i) => `${d} AS "d${i}"`),
            ...atomList.flatMap((a, i) => Object.entries(CLASSES).map(([k, cls]) => `SUM(CASE WHEN ${atomCond(a, f)} AND ${cls} THEN L.amt END) AS "c${i}_${k}"`)),
          ].join(', ')} FROM ${from} WHERE G.acct IS NOT NULL${scope.length ? ` AND ${scope.join(' AND ')}` : ''}${dimExprs.length ? ` GROUP BY ${dimExprs.map((_, i) => i + 1).join(', ')}` : ''}`
        )
      : Promise.resolve([] as Row[]),
    // Sort and GL account per row, from the hierarchy alone (IGNORE()'d in the DAX, so not narrowed by the slicers).
    exec(
      r.depth === 0
        ? `SELECT S.name AS "k0", MIN(S.sort) AS sort, NULL AS gl FROM is_struct S GROUP BY 1`
        : `SELECT ${levels.map((l, i) => `${l.expr} AS "k${i}"`).join(', ')}, MIN(${levels[r.depth].sort}) AS sort,
             CASE WHEN MAX(G.max_level) = ${levels[r.depth].depth} AND COUNT(DISTINCT G.gl_account) = 1 THEN MIN(G.gl_account) END AS gl
           FROM gl_is G LEFT JOIN is_struct S ON S.name = G.fs2 GROUP BY ${levels.map((_, i) => i + 1).join(', ')}`
    ),
    exec(`SELECT MAX(pn) AS pn FROM period WHERE ymda = ${lit(f.period)}`),
    // Calculated rows are evaluated for every value of the column fields the slicers leave (crossed, as
    // SUMMARIZECOLUMNS crosses columns of different tables).
    r.depth === 0 && dimKinds.length
      ? Promise.all(
          dimKinds.map((k, i) => {
            const table = k === 'profitCenter' ? 'profit_center P' : 'company C';
            const cond = [k === 'profitCenter' ? profitCenterSql(f) : companySql(f), i === 0 && r.expanded.length ? inList(dimExprs[0], r.expanded) : null].filter(Boolean);
            return exec(`SELECT DISTINCT ${dimExprs[i]} AS v FROM ${table}${cond.length ? ` WHERE ${cond.join(' AND ')}` : ''}`).then((rows) => rows.map((x) => x.v as string | null));
          })
        )
      : Promise.resolve([] as (string | null)[][]),
  ]);

  const asOfMonth = Number(asOf[0]?.pn ?? 12);
  const pathKey = (vals: unknown[]) => JSON.stringify(vals.map((v) => (v === undefined ? null : v)));
  const hier = new Map(hierarchy.map((h) => [pathKey(levels.map((_, i) => h[`k${i}`])), h]));
  const out: Row[] = [];
  const emit = (path: (string | null)[], dims: (string | null)[], type: string | null, v: AtomValue) => {
    const values = measures.map((m) => {
      if (m.noMargin && type === 'Margin %') return null;
      const x = evaluate(m.expr, type, v, asOfMonth);
      return typeof x === 'number' && !Number.isFinite(x) ? null : x;
    });
    if (values.every((x) => x === null)) return;
    const h = hier.get(pathKey(path));
    const row: Row = {};
    levelNames.forEach((n, i) => (row[n] = path[i]));
    dimNames.forEach((names, i) => names.forEach((n) => (row[n] = dims[i])));
    row.sort = h?.sort ?? null;
    row.gl = h?.gl ?? null;
    values.forEach((x, i) => (row[`m${i}`] = x));
    out.push(row);
  };

  for (const d of detail) {
    const path = levels.map((_, i) => d[`k${i}`] as string | null);
    const dims = dimExprs.map((_, i) => d[`k${levels.length + i}`] as string | null);
    const type = path[0];
    if (type !== null && CALCULATED.has(type)) continue;
    // A blank member at a level below the top: the model blanks it (ISINSCOPE and blank SELECTEDVALUE).
    if (path.slice(1).some((p) => p === null)) continue;
    const sign = type !== null && COSTS.has(type) ? 1 : -1;
    const v: AtomValue = (id) => {
      const i = atomList.findIndex((a) => a.id === id);
      const x = num(d[`x${i}`]);
      return x === null ? null : sign * x;
    };
    emit(path, dims, type, v);
  }

  if (r.depth === 0) {
    const byDims = new Map(classes.map((c) => [pathKey(dimExprs.map((_, i) => c[`d${i}`])), c]));
    const combos: (string | null)[][] = dimKinds.length ? dimValues.reduce<(string | null)[][]>((acc, vals) => acc.flatMap((a) => vals.map((x) => [...a, x])), [[]]) : [[]];
    for (const type of CALCULATED) {
      if (r.under.length && r.under[0] !== type) continue;
      for (const dims of combos) {
        const c = byDims.get(pathKey(dims));
        const bucket = (id: string, cls: string) => {
          const i = atomList.findIndex((a) => a.id === id);
          return c ? num(c[`c${i}_${cls}`]) : null;
        };
        emit([type], dims, type, calculated(type, bucket));
      }
    }
  }
  return out;
}

/** usePlanMatchesBudget: GL account × fiscal period pairs of year `fy` whose budget and plan differ. */
export const planMatchesBudgetSql = (r: Extract<StaticRequest, { kind: 'planMatchesBudget' }>) => {
  const scope = scopeConds(r.f);
  return `SELECT CAST(SUM(CASE WHEN ABS(COALESCE(b, 0) - COALESCE(p, 0)) > 0.005 THEN 1 ELSE 0 END) AS DOUBLE) AS diff FROM (
  SELECT G.gl_account, L.fp, SUM(CASE WHEN L.ver = 'B' THEN L.amt_cc END) AS b, SUM(CASE WHEN L.ver = 'P' THEN L.amt_cc END) AS p
  FROM ledger L
    LEFT JOIN company C ON C.code = L.company
    LEFT JOIN profit_center P ON P.code = L.pc
    LEFT JOIN gl_is G ON G.acct = L.acct
  WHERE L.ver IN ('B', 'P') AND L.fyp // 1000 = ${Math.round(r.fy)}${scope.length ? ` AND ${scope.join(' AND ')}` : ''}
  GROUP BY 1, 2
) WHERE b IS NOT NULL OR p IS NOT NULL`;
};
