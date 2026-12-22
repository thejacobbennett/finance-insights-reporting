/**
 * The Income Statement trend report views (request kind "pnlTrend") over the static data: [Act (P&L)] of each
 * statement row over the set of fiscal periods a column of zHelper_DisconnectedDateView stands for, as the model's
 * "… Trend (P&L)" measures pick them (pnlTrendRefs.ts):
 * - By period / quarter: the As Of year to date, or the 12 / 24 months to the As Of month, each column its own
 *   period (or quarter, capped at the As Of month); without a column field, the whole window.
 * - TTM: each period's trailing 12 months, for the periods in the As Of year to date, or the last 12 / 24 months.
 * - 3 Yr Comparative: the As Of period in the As Of year and the two before (and 013 with the 013 toggle at year end);
 *   its YTD twin shows each column's year to date where the month itself is non-zero.
 * - Trend by Year: each year to the As Of year, drilled into its periods to the As Of month.
 * Rows and the calculated rows (GROSS PROFIT, Margin %, …) follow pnl.ts.
 *
 * Pure (no engine import), like sql.ts.
 */
import { STATEMENTS } from '@/services/financials/model';

import { CALCULATED, calculated, COSTS, PNL_LEVELS } from './pnl';
import { pnlTrendKind, trendField, type PnlTrendKind, type TrendField } from './pnlTrendRefs';
import type { StaticRequest } from './requests';
import type { Version } from './pnlMeasures';
import { baseCond, CLASSES, companySql, lit, profitCenterSql, scopeConds, type Exec, type Row } from './sql';

type Num = number | null;
const num = (v: unknown): Num => (v === null || v === undefined ? null : Number(v));
const bare = (ref: string) => ref.replace(/^.*\[|\]$/g, '');

interface Period {
  fy: number;
  fp: number;
  fq: number;
  mi: number;
}
export interface Plan {
  fy: number;
  fp: number;
  fq: number;
  mi: number;
  periods: Period[];
}
/** A column: its field values and, per measure, the period condition (null: blank). */
interface Column {
  dims: Row;
  conds: (string | null)[];
  /** Per measure, the month conditions a total adds up (TrendColumn.parts), or null. */
  parts: (string[] | null)[];
  /** For "3 Yr Comparative - YTD": the column's month condition, which must be non-zero. */
  gate: (string | null)[];
}

const pad = (n: number, w: number) => String(n).padStart(w, '0');
const yearPeriod = (p: { fy: number; fp: number }) => `${p.fy}-${pad(p.fp, 2)}`;
const exact = (p: { fy: number; fp: number }) => `D.fy = ${p.fy} AND L.fp = ${p.fp}`;
const months = (from: number, to: number) => `D.month_index BETWEEN ${from} AND ${to}`;

/** One measure's columns by the column fields `fields` (empty: the total). */
/**
 * A column's period condition. Conditions that name their version (`L.ver`) are used as they are; the others are
 * actuals. `parts`: a total that adds up month values (the Projected Yr-End trend's SUMX), Margin % included.
 */
export interface TrendColumn {
  key: string;
  dims: Row;
  cond: string;
  gate?: string;
  parts?: string[];
}

/** The Curr Yr and Projected Yr-End trends (zHelper_CurrYrTrendScenario / zHelper_ProjectYrMonthScenario columns). */
function scenarioColumns(kind: PnlTrendKind, field: TrendField | undefined, plan: Plan, f: Filters): TrendColumn[] {
  const fy = plan.fy;
  const sel = plan.fp === 13 ? 12 : plan.fp; // the As Of month, period 013 aside
  const month = (ver: Version, m: number) => `(${baseCond(ver, f)} AND D.fy = ${fy} AND L.fp = ${m})`;
  const col = (ver: Version, m: number, tag: string): TrendColumn => {
    const yp = `${fy}-${pad(m, 2)}`;
    return { key: `${yp}\n${tag}`, dims: { YearPeriodType: `${yp}\n${tag}` }, cond: month(ver, m) };
  };
  const all = Array.from({ length: 12 }, (_, i) => i + 1);
  const rest: Version = kind === 'cyB' || kind === 'cyAB' || kind === 'projB' ? 'B' : 'P';
  const tag = rest === 'B' ? 'BGT' : 'PLN';
  const actuals = all.filter((m) => m <= sel).map((m) => col('A', m, 'ACT'));
  switch (kind) {
    case 'cyB':
    case 'cyP':
      // Every month of the As Of year's budget / plan; the total is the year's.
      if (!field) return [{ key: '', dims: {}, cond: `(${baseCond(rest, f)} AND D.fy = ${fy} AND L.fp <> 13)` }];
      return all.map((m) => col(rest, m, tag));
    case 'cyAB':
    case 'cyAP':
      // Actuals to the As Of month and every month of the budget / plan; the total is actuals to date plus the rest.
      if (!field)
        return [{ key: '', dims: {}, cond: `((${baseCond('A', f)} AND D.fy = ${fy} AND L.fp <= ${sel}) OR (${baseCond(rest, f)} AND D.fy = ${fy} AND L.fp > ${sel} AND L.fp <> 13))` }];
      return [...actuals, ...all.map((m) => col(rest, m, tag))];
    default: {
      // projP / projB: actuals to the As Of month, then the plan / budget; the total adds the twelve months.
      const cols = [...actuals, ...all.filter((m) => m > sel).map((m) => col(rest, m, tag))];
      if (!field) return [{ key: '', dims: {}, cond: cols.map((c) => c.cond).join(' OR '), parts: cols.map((c) => c.cond) }];
      return cols;
    }
  }
}

export function columnsOf(kind: PnlTrendKind, fields: TrendField[], plan: Plan, f: Filters, expanded: string[]): TrendColumn[] {
  const { periods } = plan;
  const field = fields.length === 2 ? 'YearPeriod' : fields[0];
  const P = (p: Period, cond: string, gate?: string) => ({ key: yearPeriod(p), dims: { YearPeriod: yearPeriod(p) }, cond, gate });
  const total = (cond: string | null) => (cond === null ? [] : [{ key: '', dims: {}, cond }]);
  const back = kind === 'r12P' || kind === 'r12Q' || kind === 'ttmR12' ? 11 : 23;
  switch (kind) {
    case 'cyB':
    case 'cyP':
    case 'cyAB':
    case 'cyAP':
    case 'projP':
    case 'projB':
      return scenarioColumns(kind, field, plan, f);
    case 'ytdP':
      if (!field) return total(`D.fy = ${plan.fy} AND L.fp <= ${plan.fp}`);
      return periods.filter((p) => p.fy === plan.fy && p.fp <= plan.fp).map((p) => P(p, exact(p)));
    case 'r12P':
    case 't24P':
      if (!field) return total(months(plan.mi - back, plan.mi));
      return periods.filter((p) => p.mi >= plan.mi - back && p.mi <= plan.mi).map((p) => P(p, exact(p)));
    case 'ytdQ':
    case 'r12Q':
    case 't24Q': {
      const window = kind === 'ytdQ' ? `D.fy = ${plan.fy} AND D.fq <= ${plan.fq} AND D.month_index <= ${plan.mi}` : months(plan.mi - back, plan.mi);
      if (!field) return total(window);
      const quarters = [...new Map(periods.map((p) => [`${p.fy}-Q${p.fq}`, p])).values()].filter((p) => kind !== 'ytdQ' || (p.fy === plan.fy && p.fq <= plan.fq));
      return quarters.map((p) => ({
        key: `${p.fy}-Q${p.fq}`,
        dims: { YearQuarter: `${p.fy}-Q${p.fq}` },
        cond: kind === 'ytdQ' ? `D.fy = ${p.fy} AND D.fq = ${p.fq} AND D.month_index <= ${plan.mi}` : `D.fy = ${p.fy} AND D.fq = ${p.fq} AND ${window}`,
      }));
    }
    case 'ttmYtd':
    case 'ttmR12':
    case 'ttmR24': {
      const wanted = (fy: number, mi: number) => (kind === 'ttmYtd' ? fy === plan.fy && mi <= plan.mi : mi >= plan.mi - (kind === 'ttmR12' ? 11 : 23) && mi <= plan.mi);
      if (!field) {
        // No column field: MAX over the whole date view (its latest year and month).
        const maxFy = Math.max(...periods.map((p) => p.fy));
        const maxMi = Math.max(...periods.map((p) => p.mi));
        return total(wanted(maxFy, maxMi) ? months(maxMi - 11, maxMi) : null);
      }
      return periods.filter((p) => p.fp !== 13 && wanted(p.fy, p.mi)).map((p) => P(p, months(p.mi - 11, p.mi)));
    }
    case 'cm3':
    case 'ytd3': {
      if (!field) return [];
      const selMonth = plan.fp === 13 ? 12 : plan.fp;
      const years = [plan.fy, plan.fy - 1, plan.fy - 2];
      const per13 = plan.fp === 13 && f.include013;
      return periods
        .filter((p) => years.includes(p.fy) && (p.fp === selMonth || (per13 && p.fp === 13)))
        .map((p) => (kind === 'cm3' ? P(p, exact(p)) : P(p, `D.fy = ${p.fy} AND L.fp <= ${p.fp}`, exact(p))));
    }
    case 'allTime': {
      if (!field) return total('TRUE');
      if (fields.length === 2)
        return periods
          .filter((p) => expanded.includes(String(p.fy)) && p.mi <= plan.mi)
          .map((p) => ({ key: `${p.fy}|${yearPeriod(p)}`, dims: { Year: p.fy, YearPeriod: yearPeriod(p) }, cond: exact(p) }));
      if (field === 'Year')
        return [...new Set(periods.map((p) => p.fy))].filter((y) => y <= plan.fy).map((y) => ({ key: String(y), dims: { Year: y }, cond: `D.fy = ${y}` }));
      return periods.filter((p) => p.mi <= plan.mi).map((p) => P(p, exact(p)));
    }
  }
}

type Filters = Extract<StaticRequest, { kind: 'pnlTrend' }>['f'];

/** pnlTrend: rows keyed as runDax keys a matrixQuery result (level columns, column fields, sort, gl, m0…). */
export async function pnlTrend(r: Extract<StaticRequest, { kind: 'pnlTrend' }>, exec: Exec): Promise<Row[]> {
  const f = r.f;
  if (!companySql(f) && !profitCenterSql(f)) return [];
  const kinds = r.refs.map((ref) => pnlTrendKind(ref)!);
  const fields = r.dims.map((d) => trendField(d)!);

  const [a] = await exec(`SELECT MAX(fy) AS fy, MAX(fp) AS fp, MAX(fq) AS fq, MAX(month_index) AS mi FROM period WHERE ymda = ${lit(f.period)}`);
  if (!a || a.fy === null || a.fy === undefined) return [];
  const periods = (await exec('SELECT fy, fp, fq, month_index AS mi FROM period ORDER BY fyp')).map((p) => ({ fy: Number(p.fy), fp: Number(p.fp), fq: Number(p.fq), mi: Number(p.mi) }));
  const plan: Plan = { fy: Number(a.fy), fp: Number(a.fp), fq: Number(a.fq), mi: Number(a.mi), periods };

  // Columns: the union of every measure's, each measure's condition per column.
  const cols = new Map<string, Column>();
  kinds.forEach((k, i) => {
    for (const c of columnsOf(k, fields, plan, f, r.expanded)) {
      if (!cols.has(c.key)) cols.set(c.key, { dims: c.dims, conds: kinds.map(() => null), parts: kinds.map(() => null), gate: kinds.map(() => null) });
      cols.get(c.key)!.conds[i] = c.cond;
      cols.get(c.key)!.parts[i] = c.parts ?? null;
      cols.get(c.key)!.gate[i] = c.gate ?? null;
    }
  });
  const atomIds = new Map<string, number>();
  const atom = (cond: string) => {
    if (!atomIds.has(cond)) atomIds.set(cond, atomIds.size);
    return atomIds.get(cond)!;
  };
  for (const c of cols.values()) [...c.conds, ...c.gate, ...c.parts.flat()].forEach((x) => x && atom(x));
  const atoms = [...atomIds.keys()];
  if (!atoms.length) return [];

  const s = STATEMENTS.pnl;
  const levels = PNL_LEVELS.slice(0, r.depth + 1);
  const levelNames = s.levels.slice(0, r.depth + 1).map((l) => bare(l.column));
  const from = `ledger L
  JOIN period D ON D.fyp = L.fyp
  LEFT JOIN company C ON C.code = L.company
  LEFT JOIN profit_center P ON P.code = L.pc
  LEFT JOIN gl_is G ON G.acct = L.acct
  LEFT JOIN is_struct S ON S.name = G.fs2`;
  const scope = scopeConds(f);
  const base = baseCond('A', f);
  const under = r.under.map((v, i) => `${PNL_LEVELS[i].expr} = ${lit(v)}`);
  // A condition naming its version (the scenario trends) carries its own base; the others are actuals.
  const sum = (cond: string, extra = '') =>
    `CAST(SUM(CASE WHEN ${cond.includes('L.ver') ? `(${cond})` : `${base} AND ${cond}`}${extra} THEN CAST(L.amt AS DECIMAL(38, 2)) END) AS DOUBLE)`;
  const keys = levels.map((l) => l.expr);
  const where = [...scope, ...under];

  const [detail, classes, hierarchy] = await Promise.all([
    exec(`SELECT ${[...keys.map((k, i) => `${k} AS "k${i}"`), ...atoms.map((c, i) => `${sum(c)} AS "x${i}"`)].join(', ')} FROM ${from}${where.length ? ` WHERE ${where.join(' AND ')}` : ''} GROUP BY ${keys.map((_, i) => i + 1).join(', ')}`),
    r.depth === 0
      ? exec(`SELECT ${atoms.flatMap((c, i) => Object.entries(CLASSES).map(([k, cls]) => `${sum(c, ` AND ${cls}`)} AS "c${i}_${k}"`)).join(', ')} FROM ${from} WHERE G.acct IS NOT NULL${scope.length ? ` AND ${scope.join(' AND ')}` : ''}`)
      : Promise.resolve([] as Row[]),
    exec(
      r.depth === 0
        ? `SELECT S.name AS "k0", MIN(S.sort) AS sort, NULL AS gl FROM is_struct S GROUP BY 1`
        : `SELECT ${levels.map((l, i) => `${l.expr} AS "k${i}"`).join(', ')}, MIN(${levels[r.depth].sort}) AS sort,
             CASE WHEN MAX(G.max_level) = ${levels[r.depth].depth} AND COUNT(DISTINCT G.gl_account) = 1 THEN MIN(G.gl_account) END AS gl
           FROM gl_is G LEFT JOIN is_struct S ON S.name = G.fs2 GROUP BY ${levels.map((_, i) => i + 1).join(', ')}`
    ),
  ]);

  const pathKey = (vals: unknown[]) => JSON.stringify(vals.map((v) => (v === undefined ? null : v)));
  const hier = new Map(hierarchy.map((h) => [pathKey(levels.map((_, i) => h[`k${i}`])), h]));
  const out: Row[] = [];
  /** Emits one row per column with a non-blank value; `value(atomIndex)` is the row's [Act (P&L)] over that atom. */
  const emit = (path: (string | null)[], value: (i: number) => Num) => {
    for (const c of cols.values()) {
      const ms = c.conds.map((cond, i) => {
        if (cond === null) return null;
        const gate = c.gate[i];
        if (gate !== null) {
          const g = value(atomIds.get(gate)!);
          if (g === null || g === 0) return null; // [3 Yr Comparative - Curr Mth] <> BLANK()
        }
        const parts = c.parts[i];
        const v = parts
          ? parts.reduce<Num>((t, p) => {
              const x = value(atomIds.get(p)!);
              return t === null && x === null ? null : (t ?? 0) + (x ?? 0);
            }, null)
          : value(atomIds.get(cond)!);
        return v !== null && !Number.isFinite(v) ? null : v;
      });
      if (ms.every((m) => m === null)) continue;
      const h = hier.get(pathKey(path));
      const row: Row = {};
      levelNames.forEach((n, i) => (row[n] = path[i]));
      Object.assign(row, c.dims);
      row.sort = h?.sort ?? null;
      row.gl = h?.gl ?? null;
      ms.forEach((x, i) => (row[`m${i}`] = x));
      out.push(row);
    }
  };

  for (const d of detail) {
    const path = levels.map((_, i) => d[`k${i}`] as string | null);
    const type = path[0];
    if (type !== null && CALCULATED.has(type)) continue;
    if (path.slice(1).some((p) => p === null)) continue;
    const sign = type !== null && COSTS.has(type) ? 1 : -1;
    emit(path, (i) => {
      const x = num(d[`x${i}`]);
      return x === null ? null : sign * x;
    });
  }
  if (r.depth === 0) {
    const c = classes[0];
    for (const type of CALCULATED) {
      if (r.under.length && r.under[0] !== type) continue;
      const v = calculated(type, (id, cls) => (c ? num(c[`c${id}_${cls}`]) : null));
      emit([type], (i) => v(String(i)));
    }
  }
  return out;
}
