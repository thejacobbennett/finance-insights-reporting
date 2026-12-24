import { useMemo, useState } from 'react';

import { Busy, Card, Guard, PageHeader } from '@/components/cfo/ui';
import { CF_MATRIX_HELP } from '@/components/help/pageDefinitions';
import { ReportLayout } from '@/components/ReportLayout';
import { SlicerPanel } from '@/components/slicers/SlicerPanel';
import { useReport } from '@/hooks/ReportContext';
import { useDax } from '@/hooks/useDax';
import { useMobileLayout } from '@/hooks/useMobileLayout';
import { buildMatrix, CF_VIEWS, flowFrom, isComparison, needs, periodsFor, type CfPeriod, type CfPnl, type CfRow, type CfView } from '@/services/cashflow/matrix';
import { cashAtQuery, cfPnlQuery } from '@/services/cashflow/dax';
import { PY_LABEL } from '@/services/financials/dashboards';
import { headerQuery, periodListQuery } from '@/services/financials/dax';
import type { DaxRow } from '@/services/financials/runDax';
import { cfLabel } from '@/services/cfo/calc';
import type { BsSnapshot, PeriodRow } from '@/services/scorecard/calc';
import { bsSidesQuery, scorecardBsLinesQuery } from '@/services/scorecard/dax';

type Units = '1' | 'K' | 'M';
const UNITS: { value: Units; label: string }[] = [
  { value: '1', label: '$ actual' },
  { value: 'K', label: '$ thousands' },
  { value: 'M', label: '$ millions' },
];
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** One page, remounted on Reset like the others. */
export function CashFlowMatrixPage() {
  const { resetKey } = useReport();
  return <Content key={resetKey} />;
}

/**
 * Cash Flow Matrix: the cash flow statement derived from the balance sheet (indirect method), in the view picked —
 * a summary or line-by-line comparison against last year, or trends by month, quarter or year.
 */
function Content() {
  const { filters, time } = useReport();
  const mobile = useMobileLayout();
  const [view, setView] = useState<CfView>('ytd');
  const [units, setUnits] = useState<Units>('1');
  const header = useDax(headerQuery(filters));
  const periodRows = useDax(periodListQuery());
  const rows = useMemo<PeriodRow[]>(() => (periodRows.rows ?? []).map((r) => ({ label: String(r.YearMonthDefaultAll), key: Number(r.key) })), [periodRows.rows]);
  const periods = useMemo(() => (rows.length ? periodsFor(view, rows, filters.period, time) : []), [view, rows, filters.period, time]);
  const need = useMemo(() => needs(periods), [periods]);
  const pnlTime = periods[0]?.time;
  const pnlLabels = pnlTime ? (need.pnl.get(pnlTime) ?? []) : [];

  const bsLines = useDax(need.labels.length ? scorecardBsLinesQuery(filters, need.labels) : null);
  const cash = useDax(need.labels.length ? cashAtQuery(filters, need.labels) : null);
  const sides = useDax(bsSidesQuery());
  const pnl = useDax(pnlTime && pnlLabels.length ? cfPnlQuery(filters, pnlLabels, pnlTime) : null);
  const states = [periodRows, bsLines, cash, sides, pnl];
  const loading = [header, ...states].some((s) => s.loading);

  const matrix = useMemo(() => {
    if (!bsLines.rows || !cash.rows || !sides.rows || !pnl.rows || !periods.length) return undefined;
    const sideOf = new Map(sides.rows.map((r) => [String(r.FinStmtLevel3 ?? ''), String(r.FinStmtLevel2 ?? '')]));
    const at = (rs: DaxRow[], label?: string) => (label ? rs.find((r) => r.YearMonthDefaultAll === label) : undefined);
    const snapshot = (label?: string): BsSnapshot | undefined => {
      if (!label || !at(cash.rows!, label)) return undefined;
      const lines: Record<string, number> = {};
      for (const r of bsLines.rows!) {
        if (r.YearMonthDefaultAll !== label) continue;
        const l3 = String(r.FinStmtLevel3 ?? '');
        lines[`${sideOf.get(l3) ?? ''}|${l3}`] = num(r.v) ?? 0;
      }
      return { lines, cash: num(at(cash.rows!, label)?.cash) ?? 0 };
    };
    const pnlOf = (p: CfPeriod): CfPnl | undefined => {
      const r = at(pnl.rows!, p.close);
      if (!r) return undefined;
      return { ni: num(r.ni) ?? 0, da: num(r.da) ?? 0 };
    };
    const pyName = view === 'ytd' ? PY_LABEL.YTD : view === 'month' ? PY_LABEL['Current Month'] : PY_LABEL[time];
    return buildMatrix(view, periods, (p) => flowFrom(snapshot(p.open), snapshot(p.close), pnlOf(p)), pyName);
  }, [bsLines.rows, cash.rows, sides.rows, pnl.rows, periods, view, time]);

  const def = CF_VIEWS.find((v) => v.value === view)!;
  const span = periods.length ? (isComparison(view) ? `${periods[0].time} to ${periodText(rows, periods[0].close)}` : `${periods[0].name} – ${periods[periods.length - 1].name}`) : '';

  return (
    <ReportLayout title="Cash Flow Matrix" help={CF_MATRIX_HELP}>
      <SlicerPanel />
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden flex flex-col gap-3 pr-1 max-md:pr-0 max-md:gap-1.5">
        <Busy value={loading}>
          <PageHeader title={`Cash Flow · ${def.label}`} subtitle={`${span} · derived from the balance sheet (indirect method)`} header={header} loading={loading} time={view === 'summary'} />
          <Card title="Cash Flow Statement" note={mobile ? undefined : def.help} className="max-md:px-1 max-md:py-1.5">
            {mobile ? <div className="flex flex-wrap gap-1.5 mb-2 items-center">
              <select aria-label="Report view" value={view} onChange={e => setView(e.target.value as CfView)} className="min-w-0 max-w-full flex-1 rounded-[4px] border border-line bg-white text-ink py-1 px-1.5">{CF_VIEWS.map(v => <option key={v.value} value={v.value}>{v.label}</option>)}</select>
              <select aria-label="Amounts in" value={units} onChange={e => setUnits(e.target.value as Units)} className="min-w-0 max-w-full rounded-[4px] border border-line bg-white text-ink py-1 px-1.5">{UNITS.map(u => <option key={u.value} value={u.value}>{u.label}</option>)}</select>
            </div> : <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-2">
              <span role="group" aria-label="Report view" className="inline-flex flex-wrap rounded-md border border-line bg-soft p-0.5 gap-0.5">
                {CF_VIEWS.map((v) => (
                  <button
                    key={v.value}
                    type="button"
                    title={v.help}
                    aria-pressed={view === v.value}
                    onClick={() => setView(v.value)}
                    className={`px-2.5 py-1 rounded text-[11.5px] font-semibold border-b-2 ${view === v.value ? 'bg-white text-ink shadow-sm border-brand' : 'text-gray-600 border-transparent hover:text-ink'}`}
                  >
                    {v.label}
                  </button>
                ))}
              </span>
              <span role="group" aria-label="Amounts in" className="ml-auto inline-flex rounded-md border border-line overflow-hidden">
                {UNITS.map((u) => (
                  <button
                    key={u.value}
                    type="button"
                    aria-pressed={units === u.value}
                    onClick={() => setUnits(u.value)}
                    className={`px-2.5 py-1 text-[11.5px] ${units === u.value ? 'bg-ink text-white font-semibold' : 'bg-white text-gray-700 hover:bg-soft'}`}
                  >
                    {u.label}
                  </button>
                ))}
              </span>
            </div>}
            <Guard states={states}>
              {matrix ? <MatrixTable matrix={matrix} units={units} /> : <p className="text-[12px] text-muted p-2">Loading…</p>}
            </Guard>
          </Card>
        </Busy>
      </main>
    </ReportLayout>
  );
}

function periodText(rows: PeriodRow[], label?: string) {
  const r = rows.find((x) => x.label === label);
  return r ? `FY${Math.floor(r.key / 1000)} P${String(Math.min(r.key % 1000, 12)).padStart(2, '0')}` : (label ?? '');
}

const SCALE: Record<Units, number> = { '1': 1, K: 1e3, M: 1e6 };

function MatrixTable({ matrix, units }: { matrix: ReturnType<typeof buildMatrix>; units: Units }) {
  const mobile = useMobileLayout();
  const fmt = (v: number | null, pct: boolean) => {
    if (v === null) return '—';
    if (pct) return `${v < 0 ? '−' : '+'}${Math.abs(v * 100).toFixed(1)}%`;
    const s = v / SCALE[units];
    const digits = units === '1' ? 0 : 1;
    const t = Math.abs(s).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    return s < 0 ? `($${t})` : `$${t}`;
  };
  const rowCls = (r: CfRow) =>
    r.kind === 'subtotal'
      ? 'bg-soft font-bold border-y border-line'
      : r.kind === 'cash' && r.key === 'close'
        ? 'bg-brand-soft font-bold border-t-2 border-ink'
        : r.kind === 'change' || r.kind === 'cash'
          ? 'bg-white font-semibold border-t border-line'
          : r.kind === 'fcf'
            ? 'bg-white italic text-gray-700 border-t border-line'
            : 'bg-white border-t border-line/60';
  return (
    <div className="overflow-x-auto rounded-md border border-line">
      <table data-cash-matrix data-resize={mobile ? "off" : undefined} className="min-w-full border-collapse text-[12px] tabular-nums text-ink">
        <thead className="bg-ink text-white">
          <tr>
            <th className="sticky left-0 bg-ink px-3 py-2 text-left font-bold min-w-[280px]">{units === '1' ? '$ actual' : units === 'K' ? '$ in thousands' : '$ in millions'}</th>
            {matrix.columns.map((c) => (
              <th key={c.key} className={`px-2.5 py-2 text-right font-bold whitespace-nowrap ${c.kind === 'variance' || c.kind === 'pct' ? 'text-white/80' : ''} ${c.key === 'total' ? 'border-l border-white/20' : ''}`}>
                {c.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {matrix.rows.map((r) =>
            r.kind === 'header' ? (
              <tr key={r.key}>
                <th colSpan={matrix.columns.length + 1} className="sticky left-0 bg-white text-left pt-3 pb-1 px-3 text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted">
                  {r.label}
                </th>
              </tr>
            ) : (
              <tr key={r.key} className={rowCls(r)}>
                <th scope="row" className={`sticky left-0 bg-inherit text-left whitespace-nowrap py-[5px] pr-4 [font-weight:inherit] ${r.kind === 'line' ? 'pl-6' : 'pl-3'}`}>
                  {r.kind === 'line' ? cfLabel(r.label) : r.label}
                </th>
                {r.values.map((v, i) => {
                  const c = matrix.columns[i];
                  return (
                    <td key={c.key} className={`px-2.5 py-[5px] text-right whitespace-nowrap ${v !== null && v < 0 ? 'text-neg' : c.kind === 'variance' || c.kind === 'pct' ? 'text-gray-700' : ''} ${c.key === 'total' ? 'border-l border-line font-semibold' : ''}`}>
                      {fmt(v, c.kind === 'pct')}
                    </td>
                  );
                })}
              </tr>
            )
          )}
        </tbody>
      </table>
    </div>
  );
}
