import { useMemo } from 'react';

import { useDax, useDaxMany, type DaxState } from '@/hooks/useDax';
import { bsHistoryQuery, lastClosedQuery, pnlHistoryParts, pnlHistoryQuery } from '@/services/planning/dax';
import { addBsRows, addPnlRows, emptyHistory, type History } from '@/services/planning/history';
import type { PlanScope, StatementChoice } from '@/services/planning/model';
import type { DaxRow } from '@/services/financials/runDax';
import { ORG_LEVEL, rowsByUnit, type OrgLevel } from '@/services/planning/org';
import { bsSidesQuery } from '@/services/scorecard/dax';

/** The most further years {@link usePlanningHistory} loads beyond the plan year and the three before it. */
export const MAX_OLDER = 4;

export interface PlanningHistory {
  history: History | undefined;
  states: DaxState[];
  loading: boolean;
  error: Error | undefined;
  /** FiscalYearPeriod key of the last closed period (e.g. 2027003), once known. */
  lastClosed: number | undefined;
  /** Broken-out plans: each unit's own history (income statement), keyed by unit. */
  byUnit?: Map<string, History>;
  /** Broken-out plans: where the units don't add up to the totals (the break-out is then withheld). */
  mismatch?: string[];
}

/**
 * The model history a plan needs: income-statement activity for the plan
 * year and the three before it (prior year, multi-year averages, trailing
 * periods), and balance-sheet month-ends for the plan year and two before.
 * `older` loads that many further years of income-statement totals (up to
 * {@link MAX_OLDER}; not for break-outs), for older bases and longer averages.
 * Pass `scope: null` to skip loading.
 */
export function usePlanningHistory(
  scope: PlanScope | null,
  fy: number | undefined,
  statement: StatementChoice,
  granularity: 'line' | 'account',
  groupBy?: OrgLevel,
  older = 0
): PlanningHistory {
  const last = useDax(lastClosedQuery());
  const on = !!scope && !!fy;
  // A break-out covers the income statement only.
  const pnl = on && (statement !== 'bs' || !!groupBy);
  const bs = on && statement !== 'pnl' && !groupBy;
  const unitCol = groupBy ? ORG_LEVEL[groupBy].column : undefined;
  const s = scope ?? { companies: [], profitCenters: [] };
  const y = fy ?? 0;
  // One query per year: identical queries are shared and cached by runDax.
  const p0 = useDaxMany(pnl ? (unitCol ? pnlHistoryParts(s, y - 3, granularity, unitCol) : [pnlHistoryQuery(s, y - 3, granularity)]) : []);
  const c0 = useDax(pnl && unitCol ? pnlHistoryQuery(s, y - 3, 'line') : null);
  const p1 = useDaxMany(pnl ? (unitCol ? pnlHistoryParts(s, y - 2, granularity, unitCol) : [pnlHistoryQuery(s, y - 2, granularity)]) : []);
  const c1 = useDax(pnl && unitCol ? pnlHistoryQuery(s, y - 2, 'line') : null);
  const p2 = useDaxMany(pnl ? (unitCol ? pnlHistoryParts(s, y - 1, granularity, unitCol) : [pnlHistoryQuery(s, y - 1, granularity)]) : []);
  const c2 = useDax(pnl && unitCol ? pnlHistoryQuery(s, y - 1, 'line') : null);
  const p3 = useDaxMany(pnl ? (unitCol ? pnlHistoryParts(s, y, granularity, unitCol) : [pnlHistoryQuery(s, y, granularity)]) : []);
  const c3 = useDax(pnl && unitCol ? pnlHistoryQuery(s, y, 'line') : null);
  // Older years (FY−4 back to FY−7): totals only, one hook each so every year keeps its own rows.
  const old = (i: number) => (pnl && !unitCol && i < older ? pnlHistoryQuery(s, y - 4 - i, granularity) : null);
  const o0 = useDax(old(0));
  const o1 = useDax(old(1));
  const o2 = useDax(old(2));
  const o3 = useDax(old(3));
  const olds = [o0, o1, o2, o3].slice(0, pnl && !unitCol ? Math.min(older, MAX_OLDER) : 0);
  const b0 = useDax(bs ? bsHistoryQuery(s, y - 2) : null);
  const b1 = useDax(bs ? bsHistoryQuery(s, y - 1) : null);
  const b2 = useDax(bs ? bsHistoryQuery(s, y) : null);
  const sides = useDax(bs ? bsSidesQuery() : null);

  const lastClosed = last.rows?.[0]?.key ? Number(last.rows[0].key) : undefined;
  const pnlStates = pnl ? [p0, p1, p2, p3, ...olds, ...(unitCol ? [c0, c1, c2, c3] : [])] : [];
  const bsStates = bs ? [b0, b1, b2, sides] : [];
  const states = [last, ...pnlStates, ...bsStates];
  // Only finished queries: while one re-runs (new scope, year or break-out) its previous rows would describe something else.
  const ready = !!lastClosed && states.every((x) => x.rows && !x.loading);

  /**
   * A break-out must add up: per year and statement section, the units' actual / budget / plan equal the
   * un-broken-out totals. A response the API truncated would fail this, and the break-out is refused.
   */
  const mismatch = useMemo(() => {
    if (!ready || !groupBy) return undefined;
    const tot = (rows: DaxRow[] | undefined) => {
      const m = new Map<string, number>();
      for (const r of rows ?? []) for (const f of ['a', 'b', 'p']) {
        const k = `${String(r.AccountL2Key)}|${f}`;
        m.set(k, (m.get(k) ?? 0) + (typeof r[f] === 'number' ? (r[f] as number) : 0));
      }
      return m;
    };
    const issues: string[] = [];
    [[p0, c0], [p1, c1], [p2, c2], [p3, c3]].forEach(([g, c], i) => {
      const a = tot(g.rows);
      const b = tot(c.rows);
      for (const k of new Set([...a.keys(), ...b.keys()])) {
        const d = (a.get(k) ?? 0) - (b.get(k) ?? 0);
        if (Math.abs(d) > 1) issues.push(`FY${y - 3 + i} ${k.replace('|', ' ')} off by $${Math.round(d).toLocaleString('en-US')}`);
      }
    });
    return issues.length ? issues : undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, groupBy, y, p0.rows, p1.rows, p2.rows, p3.rows, c0.rows, c1.rows, c2.rows, c3.rows]);

  const byUnit = useMemo(() => {
    if (!ready || !lastClosed || !groupBy || mismatch) return undefined;
    const m = new Map<string, History>();
    [p0, p1, p2, p3].forEach((st, i) => {
      for (const [unit, rows] of rowsByUnit(st.rows ?? [], groupBy)) {
        let h = m.get(unit);
        if (!h) m.set(unit, (h = emptyHistory(lastClosed)));
        addPnlRows(h, rows, y - 3 + i, granularity);
      }
    });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, lastClosed, groupBy, y, granularity, mismatch, p0.rows, p1.rows, p2.rows, p3.rows]);

  const history = useMemo(() => {
    if (!ready || !lastClosed) return undefined;
    const h = emptyHistory(lastClosed);
    if (pnl) {
      [p0, p1, p2, p3].forEach((st, i) => addPnlRows(h, st.rows ?? [], y - 3 + i, granularity));
      olds.forEach((st, i) => addPnlRows(h, st.rows ?? [], y - 4 - i, granularity));
    }
    if (bs) {
      const sideOf = new Map((sides.rows ?? []).map((r) => [String(r.FinStmtLevel3 ?? ''), String(r.FinStmtLevel2 ?? '')]));
      [b0, b1, b2].forEach((st, i) => addBsRows(h, st.rows ?? [], y - 2 + i, sideOf));
    }
    return h;
    // The row arrays change identity only when their query re-runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, lastClosed, pnl, bs, y, granularity, p0.rows, p1.rows, p2.rows, p3.rows, olds.length, o0.rows, o1.rows, o2.rows, o3.rows, b0.rows, b1.rows, b2.rows, sides.rows]);

  return {
    history,
    states,
    loading: states.some((x) => x.loading),
    error: states.find((x) => x.error)?.error,
    lastClosed,
    byUnit,
    mismatch,
  };
}
