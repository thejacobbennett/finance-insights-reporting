import { useMemo } from 'react';

import { useReport } from '@/hooks/ReportContext';
import { useDax, type DaxState } from '@/hooks/useDax';
import { PY_LABEL } from '@/services/financials/dashboards';
import { headerQuery, periodListQuery } from '@/services/financials/dax';
import type { DaxRow } from '@/services/financials/runDax';
import { cashFlow, windowsFor, type BsSnapshot, type CashFlow, type PeriodRow, type Windows } from '@/services/scorecard/calc';
import { bsSidesQuery, scorecardBsKpiQuery, scorecardBsLinesQuery, scorecardPnlQuery } from '@/services/scorecard/dax';

export const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export interface FinancialWindow {
  /** The As Of period list (label + FiscalYearPeriod key). */
  rows: PeriodRow[];
  win: Windows | undefined;
  /** Header text measures (company, profit center, period) for the scope chips. */
  header: DaxState;
  /** P&L (SelectedTime) at the current close (`cur`) and prior-year close (`py`). */
  cur: DaxRow | undefined;
  py: DaxRow | undefined;
  /** Balance-sheet measures (cash, ratios, totals) at a label. */
  kpiAt: (label?: string) => DaxRow | undefined;
  /** Balance sheet by Level 3 line (keyed "Level2|Level3") at a label. */
  snapshot: (label?: string) => BsSnapshot | undefined;
  /** Derived cash flow of the current window and its prior-year twin. */
  cf: CashFlow | undefined;
  pyCf: CashFlow | undefined;
  /** Every query, for loading / error handling. */
  states: DaxState[];
  loading: boolean;
  /** "FY2027 P02" for a label. */
  periodText: (label?: string) => string;
  /** The P&L comparison on screen: "YTD FY2027 P02 vs. YTD FY2026 P02". */
  rangeText: string;
  /** Where the cash flow starts: "FY2027 Opening Balance" (YTD) or "FY2026 P03 Opening Balance" (the window's first period). */
  openingText: string;
  /**
   * The opening balance compared against: "FY2027 Opening" for YTD (the fiscal
   * year's opening), else the window's first period, "FY2026 P03 Opening"
   * (Rolling 12 Months to FY2027 P02) — the balance entering that period.
   */
  openName: string;
  /** The cash-flow comparison: "FY2027 Opening Balance → FY2027 P02 vs. Same Period Last Year". */
  cashRangeText: string;
  /** The prior-year window's name for the Time Displayed: PY, PYQTD, PYTD or Prior R12 (P&L and cash flow; point-in-time balances stay PY). */
  pyLabel: string;
  /** What window-based insights cover: "**YTD** (fiscal year to date) FY2027 P01–P02, compared with **PYTD** FY2026 P01–P02". */
  scopeText: string;
  /** What balance-sheet insights cover: the close, the window's opening balance and PY. */
  balanceScopeText: string;
  /** Extra labels (e.g. a trailing 12 months) queried alongside the window's. */
  labels: string[];
}

/**
 * Data shared by the Overview / CFO pages: the Time Displayed window ending
 * at the As Of period and the same window a year earlier — P&L for both
 * closes, balance sheets at all four balance dates, and the derived cash flow.
 * `extraLabels` adds balance dates (e.g. month-ends for a trend).
 */
export function useFinancialWindow(
  extraLabels?: (rows: PeriodRow[], asOf: string) => string[],
  /** `periodsOnly`: just the period list, window and header (no P&L or balance sheet queries), for pages that need only those. */
  opts?: { periodsOnly?: boolean }
): FinancialWindow {
  const full = !opts?.periodsOnly;
  const { filters, time } = useReport();
  const header = useDax(headerQuery(filters));
  const periodRows = useDax(periodListQuery());
  const rows = useMemo<PeriodRow[]>(
    () => (periodRows.rows ?? []).map((r) => ({ label: String(r.YearMonthDefaultAll), key: Number(r.key) })),
    [periodRows.rows]
  );
  const win = useMemo(() => windowsFor(rows, filters.period, time), [rows, filters.period, time]);
  const extra = useMemo(() => (rows.length && extraLabels ? extraLabels(rows, filters.period) : []), [rows, extraLabels, filters.period]);
  const labels = useMemo(() => (win ? [...new Set([...win.labels, ...extra])] : []), [win, extra]);

  const closes = win ? [win.cur.close, ...(win.py.close ? [win.py.close] : [])] : [];
  const pnl = useDax(full && win ? scorecardPnlQuery(filters, closes, time) : null);
  const bsLines = useDax(full && labels.length ? scorecardBsLinesQuery(filters, labels) : null);
  const bsKpi = useDax(full && labels.length ? scorecardBsKpiQuery(filters, labels) : null);
  const sides = useDax(full ? bsSidesQuery() : null);
  const sideOf = useMemo(
    () => new Map((sides.rows ?? []).map((r) => [String(r.FinStmtLevel3 ?? ''), String(r.FinStmtLevel2 ?? '')])),
    [sides.rows]
  );

  const find = (state: DaxRow[] | undefined, label?: string) => (label ? state?.find((r) => r.YearMonthDefaultAll === label) : undefined);
  const kpiAt = (label?: string) => find(bsKpi.rows, label);
  const snapshot = (label?: string): BsSnapshot | undefined => {
    if (!label || !bsLines.rows || !bsKpi.rows || !sides.rows) return undefined;
    const lines: Record<string, number> = {};
    for (const r of bsLines.rows) {
      if (r.YearMonthDefaultAll !== label) continue;
      const l3 = String(r.FinStmtLevel3 ?? '');
      lines[`${sideOf.get(l3) ?? ''}|${l3}`] = num(r.v) ?? 0;
    }
    return { lines, cash: num(kpiAt(label)?.cash) ?? 0 };
  };
  const flow = (w: { close?: string; open?: string } | undefined, p: DaxRow | undefined) => {
    const close = snapshot(w?.close);
    const open = snapshot(w?.open);
    return close && open && p ? cashFlow(open, close, num(p.ni) ?? 0, num(p.da) ?? 0) : undefined;
  };

  const cur = find(pnl.rows, win?.cur.close);
  const py = find(pnl.rows, win?.py.close);
  const states = [periodRows, pnl, bsLines, bsKpi, sides];

  const periodText = (label?: string) => {
    const r = rows.find((x) => x.label === label);
    if (!r) return label ?? '—';
    return `FY${Math.floor(r.key / 1000)} P${String(Math.min(r.key % 1000, 12)).padStart(2, '0')}`;
  };
  const closeKey = rows.find((x) => x.label === win?.cur.close)?.key;
  const rangeText = win ? `${time} ${periodText(win.cur.close)}${win.py.close ? ` vs. ${time} ${periodText(win.py.close)}` : ''}` : '';
  // Periods as month indexes (year × 12 + period − 1), so the window's first period is the one after its opening balance.
  const idx = (k: number) => Math.floor(k / 1000) * 12 + Math.min(k % 1000, 12) - 1;
  const ypText = (i: number) => `FY${Math.floor(i / 12)} P${String((i % 12) + 1).padStart(2, '0')}`;
  const curOpenKey = rows.find((x) => x.label === win?.cur.open)?.key;
  const openName =
    time === 'YTD' && closeKey ? `FY${Math.floor(closeKey / 1000)} Opening` : curOpenKey ? `${ypText(idx(curOpenKey) + 1)} Opening` : 'Opening';
  const openingText = `${openName} Balance`;
  const cashRangeText = win ? `${openingText} → ${periodText(win.cur.close)} vs. Same Period Last Year` : '';
  // The months a window covers: the period after its opening balance through its close.
  const keyOf = (label?: string) => rows.find((x) => x.label === label)?.key;
  const spanText = (w?: { open?: string; close?: string }) => {
    const c = keyOf(w?.close);
    const o = keyOf(w?.open);
    if (!c) return '—';
    const last = idx(c);
    const first = o ? idx(o) + 1 : last;
    if (first >= last) return ypText(last);
    return Math.floor(first / 12) === Math.floor(last / 12) ? `${ypText(first)}–P${String((last % 12) + 1).padStart(2, '0')}` : `${ypText(first)} – ${ypText(last)}`;
  };
  const WINDOW: Record<typeof time, string> = {
    'Current Month': 'the As Of month alone',
    QTD: 'fiscal quarter to date',
    YTD: 'fiscal year to date',
    'Rolling 12 Months': 'the latest 12 months',
  };
  const scopeText = win
    ? `**${time}** (${WINDOW[time]}) ${spanText(win.cur)}, compared with **${PY_LABEL[time]}** ${win.py.close ? spanText(win.py) : '—'}`
    : '';
  const balanceScopeText = win
    ? `balances at **${periodText(win.cur.close)}**, compared with the ${openName.replace('Opening', 'opening balance')} (the start of the ${time} window) and with PY at ${periodText(win.py.close)}`
    : '';

  return {
    rows,
    win,
    header,
    cur,
    py,
    kpiAt,
    snapshot,
    cf: flow(win?.cur, cur),
    pyCf: flow(win?.py, py),
    states,
    loading: [header, ...states].some((s) => s.loading),
    periodText,
    rangeText,
    openingText,
    openName,
    cashRangeText,
    pyLabel: PY_LABEL[time],
    scopeText,
    balanceScopeText,
    labels,
  };
}
