import { useEffect, useMemo, useState } from 'react';

import { ComboTrend } from '@/components/charts/ComboTrend';
import { SegmentedButtons } from '@/components/ChartCard';
import { Card } from '@/components/cfo/ui';
import { FINANCIAL_SUMMARY_HELP } from '@/components/help/pageDefinitions';
import { LoadingIndicator } from '@/components/LoadingIndicator';
import { ReportLayout } from '@/components/ReportLayout';
import { ScopeChip } from '@/components/ScopeBar';
import { SlicerPanel } from '@/components/slicers/SlicerPanel';
import { useVisualTable } from '@/components/visual/registry';
import { useReport } from '@/hooks/ReportContext';
import { useDax } from '@/hooks/useDax';
import { toNumber } from '@/lib/format';
import { TIME_OPTIONS } from '@/services/financials/dashboards';
import { headerQuery } from '@/services/financials/dax';
import { runDax } from '@/services/financials/runDax';
import {
  bareName,
  calendarRange,
  rowArgs,
  segmentPrefix,
  SUMMARY_LEVELS,
  SUMMARY_METRICS,
  summaryHeaderQuery,
  summaryMatrixQuery,
  summaryTrendQuery,
  TIME_SHORT,
  type Compare,
} from '@/services/summary/dax';

import { SummaryHeading } from './SummaryHeading';

type Row = Record<string, unknown>;
const key = (path: string[]) => path.join('\u0001');
const thousands = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
/** The report's matrix format: thousands, a minus sign for negatives. */
const k = (v: number | null) => (v === null ? '' : thousands.format(Math.round(v / 1000)).replace('-0', '0'));
const ALL = 'All';

/** Income Statement › Financial Summary: the ISL Financials Report's summary matrix and trend. */
export function FinancialSummaryPage() {
  const { resetKey } = useReport();
  return <Content key={resetKey} />;
}

function Content() {
  const { filters, time, setTime } = useReport();
  const [compare, setCompare] = useState<Compare>('Plan');
  const [metricName, setMetricName] = useState(ALL);
  /** Matrix row picked for the chart (cross-filter). */
  const [picked, setPicked] = useState<string[] | null>(null);

  const head = useDax(summaryHeaderQuery(filters));
  const scope = useDax(headerQuery(filters));
  const h = head.rows?.[0];
  const period = Number(h?.p ?? 0);
  const title = `${segmentPrefix(h?.segments)}Financial Summary`;
  /** The PY comparison window: the same periods a fiscal year earlier. */
  const priorWindow = `FY ${Number(h?.fy ?? 0) - 1} Period ${period} ${TIME_SHORT[time]}`;

  // ---- Matrix: Segment rows and the total first; a row's children when it is expanded.
  const sig = JSON.stringify([filters, time, compare]);
  const [nodes, setNodes] = useState<Record<string, Row[]>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const top = useDax(summaryMatrixQuery(filters, time, compare, 0));
  const total = useDax(summaryMatrixQuery(filters, time, compare, null));
  useEffect(() => {
    setNodes({});
    setExpanded(new Set());
  }, [sig]);
  const toggle = (path: string[]) => {
    const id = key(path);
    setExpanded((e) => {
      const n = new Set(e);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
    if (!nodes[id])
      runDax(summaryMatrixQuery(filters, time, compare, path.length, path)).then(
        (rows) => setNodes((x) => ({ ...x, [id]: rows })),
        () => setNodes((x) => ({ ...x, [id]: [] }))
      );
  };
  const rowsOf = (path: string[]): Row[] => {
    const list = path.length ? nodes[key(path)] : top.rows;
    const col = bareName(SUMMARY_LEVELS[path.length]);
    // Rows that would read 0 (or blank) all the way across, in thousands, are left out.
    return [...(list ?? [])].filter((r) => r[col] !== null && r[col] !== '' && values(r).some((v) => v !== null && Math.abs(v) >= 500)).sort((a, b) => String(a[col]).localeCompare(String(b[col])));
  };
  const values = (r: Row | undefined) =>
    SUMMARY_METRICS.flatMap((_, i) => {
      const a = toNumber(r?.[`a${i}`]);
      const c = toNumber(r?.[`c${i}`]);
      return [a, c, a === null && c === null ? null : (a ?? 0) - (c ?? 0)];
    });

  // Flattened visible rows, for rendering and the export table.
  const visible = useMemo(() => {
    const out: { path: string[]; row: Row; leaf: boolean }[] = [];
    const walk = (path: string[]) => {
      for (const r of rowsOf(path)) {
        const p = [...path, String(r[bareName(SUMMARY_LEVELS[path.length])])];
        out.push({ path: p, row: r, leaf: p.length === SUMMARY_LEVELS.length });
        if (expanded.has(key(p))) walk(p);
      }
    };
    walk([]);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rowsOf reads these
  }, [top.rows, nodes, expanded]);
  useVisualTable({
    columns: ['Segment › Group › Company (000’s)', ...SUMMARY_METRICS.flatMap((m) => [`${m.label} Actual`, `${m.label} ${compare}`, `${m.label} Δ`])],
    rows: [...visible.map((v) => ['  '.repeat(v.path.length - 1) + v.path[v.path.length - 1], ...values(v.row).map((n) => (n === null ? null : Math.round(n / 1000)))]), ['Total', ...values(total.rows?.[0]).map((n) => (n === null ? null : Math.round(n / 1000)))]],
    kind: 'number',
  });

  // ---- Trend chart: the chart metric ("All" = net income, the report's default), filtered by the picked row.
  const metric = SUMMARY_METRICS.find((m) => m.label === metricName) ?? SUMMARY_METRICS[SUMMARY_METRICS.length - 1];
  const trend = useDax(summaryTrendQuery(filters, metric, picked ? rowArgs(picked) : [], picked ?? []));
  const chart = useMemo(() => {
    const rows = trend.rows ?? [];
    const labels = rows.map((r) => String(r.PeriodNum));
    const a = rows.map((r) => toNumber(r.a));
    const p = rows.map((r) => toNumber(r.p));
    const bars = rows.map((_, i) => a[i] ?? p[i]);
    const run = (vals: (number | null)[]) => {
      let t = 0;
      return vals.map((v) => (t += v ?? 0));
    };
    return {
      labels,
      bars,
      actual: a.map((v) => v !== null),
      lines: [
        { name: `${metric.label} Cumulative`, color: '#9A9A9A', values: run(bars) },
        { name: '3 Yr Avg Cumul.', color: '#E8B600', values: run(rows.map((r) => toNumber(r.avg))) },
        { name: 'Plan Cumul.', color: '#C96A6A', values: run(p) },
        { name: 'Prior Yr Cumul.', color: '#7FB069', values: run(rows.map((r) => toNumber(r.py))) },
      ],
    };
  }, [trend.rows, metric.label]);

  const s = scope.rows?.[0];
  const chips = [s?.company, s?.pc].filter((t) => t !== null && t !== undefined && t !== '').map(String);

  return (
    <ReportLayout
      title={title}
      help={FINANCIAL_SUMMARY_HELP}
      context={
        h
          ? `FY ${String(h.fy)} Period ${period} ${TIME_SHORT[time]} · Calendar Dates: ${calendarRange(String(h.month ?? ''), period, time)}${filters.closedOnly ? ' (Closed Activity Only)' : ''}`
          : undefined
      }
    >
      <SlicerPanel views={{ options: ['Plan', 'PY'], value: compare, onChange: (v) => setCompare(v as Compare) }} />
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden flex flex-col gap-3 pr-1">
        <SummaryHeading
          loading={head.loading}
          compared={h && compare === 'PY' ? `${priorWindow} · Calendar Dates: ${calendarRange(String(h.month ?? ''), period, time, 1)}` : undefined}
        >
          <SegmentedButtons<Compare> label="Report View" options={['Plan', 'PY']} value={compare} onChange={setCompare} />
          <SegmentedButtons label="Value Displayed" options={TIME_OPTIONS} value={time} onChange={setTime} />
        </SummaryHeading>

        <Card title="Financial Summary" note={`Thousands · ${TIME_SHORT[time]} · Actual, ${compare === 'PY' && h ? `PY (${priorWindow})` : compare} and Δ · click a metric or a row to chart it`} loading={top.loading || total.loading}>
          {top.error ? (
            <p className="text-xs text-red-700">
              {top.error.message}{' '}
              <button type="button" onClick={top.retry} className="underline font-semibold">
                Retry
              </button>
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[11.5px] tabular-nums border-collapse">
                <thead>
                  <tr className="bg-[#53565A] text-white">
                    <th className="text-left px-2 py-1 font-semibold">Metric</th>
                    {SUMMARY_METRICS.map((m) => {
                      const on = metricName === m.label;
                      return (
                        <th key={m.label} colSpan={3} className={`p-0 font-semibold text-center border-l border-white/30 ${on ? 'bg-brand text-ink' : ''}`}>
                          <button
                            type="button"
                            aria-pressed={on}
                            onClick={() => setMetricName(on ? ALL : m.label)}
                            title={on ? 'Click to clear the chart filter' : `Click to chart ${m.label}`}
                            className={`w-full px-2 py-1 font-semibold ${on ? '' : 'hover:bg-white/15'}`}
                          >
                            {m.label}
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                  <tr className="bg-[#53565A] text-white">
                    <th className="text-left px-2 py-1 font-semibold">Segment › Group › Company (000’s)</th>
                    {SUMMARY_METRICS.flatMap((m) =>
                      ['Actual', compare, 'Δ'].map((c, j) => (
                        <th key={`${m.label}${c}`} className={`px-2 py-1 font-semibold text-right ${j === 0 ? 'border-l border-white/30' : ''}`}>
                          {c}
                        </th>
                      ))
                    )}
                  </tr>
                </thead>
                <tbody>
                  {visible.map(({ path, row, leaf }) => {
                    const id = key(path);
                    const on = picked && key(picked) === id;
                    return (
                      <tr
                        key={id}
                        onClick={() => setPicked(on ? null : path)}
                        aria-selected={!!on}
                        className={`border-t border-line/70 cursor-pointer ${on ? 'bg-brand-soft' : picked ? 'opacity-60 hover:opacity-100' : 'hover:bg-soft'}`}
                        title="Click to show this row in the chart"
                      >
                        <td className="px-2 py-1 whitespace-nowrap" style={{ paddingLeft: 8 + (path.length - 1) * 16 }}>
                          {!leaf ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggle(path);
                              }}
                              aria-expanded={expanded.has(id)}
                              aria-label={`${expanded.has(id) ? 'Collapse' : 'Expand'} ${path[path.length - 1]}`}
                              className="mr-1 inline-grid place-items-center w-3.5 h-3.5 border border-gray-400 text-[10px] leading-none text-gray-600"
                            >
                              {expanded.has(id) ? '−' : '+'}
                            </button>
                          ) : (
                            <span className="mr-1 inline-block w-3.5" />
                          )}
                          {path[path.length - 1]}
                          {expanded.has(id) && !nodes[id] && <LoadingIndicator label="" />}
                        </td>
                        {values(row).map((v, j) => (
                          <td key={j} className={`px-2 py-1 text-right ${j % 3 === 0 ? 'border-l border-line' : ''}`}>
                            {k(v)}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                  {!visible.length && !top.loading && (
                    <tr>
                      <td colSpan={1 + SUMMARY_METRICS.length * 3} className="px-2 py-3 text-muted">
                        No data for this selection.
                      </td>
                    </tr>
                  )}
                </tbody>
                {total.rows?.[0] && (
                  <tfoot>
                    <tr className="border-t-2 border-ink font-bold bg-[#D9D9D9]">
                      <td className="px-2 py-1">Total</td>
                      {values(total.rows[0]).map((v, j) => (
                        <td key={j} className={`px-2 py-1 text-right ${j % 3 === 0 ? 'border-l border-line' : ''}`}>
                          {k(v)}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
        </Card>

        <Card title={metric.label} loading={trend.loading}>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 mb-1 text-[11px] text-gray-700">
            <Legend swatch="#666666" text={`${metric.label} ${TIME_SHORT.YTD} + Plan`} />
            {chart.lines.map((l) => (
              <Legend key={l.name} line={l.color} text={l.name} />
            ))}
            <label className="ml-auto inline-flex items-center gap-1.5 text-[11px] font-semibold">
              Metric
              <select value={metricName} onChange={(e) => setMetricName(e.target.value)} className="h-7 rounded border border-line bg-white px-1.5 text-[11.5px] font-normal">
                {[ALL, ...SUMMARY_METRICS.map((m) => m.label)].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
          </div>
          {picked && (
            <button
              type="button"
              onClick={() => setPicked(null)}
              title="Remove this filter"
              className="mb-1 inline-flex items-center gap-1 rounded bg-brand-soft border border-[#E0B400] px-2 py-0.5 text-[11px] font-semibold hover:bg-[#FFE88A]"
            >
              {picked.join(' › ')} <span aria-hidden className="text-muted">✕</span>
            </button>
          )}
          {trend.error ? (
            <p className="text-xs text-red-700">{trend.error.message}</p>
          ) : (
            <ComboTrend labels={chart.labels} bars={chart.bars} actual={chart.actual} barName={metric.label} lines={chart.lines} />
          )}
          <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
            {chips.map((t) => (
              <ScopeChip key={t} text={t} />
            ))}
          </div>
        </Card>
      </main>
    </ReportLayout>
  );
}

function Legend({ swatch, line, text }: { swatch?: string; line?: string; text: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {swatch && <span className="w-3 h-3" style={{ background: swatch }} />}
      {line && <span className="w-5 h-[3px]" style={{ background: line }} />}
      {text}
    </span>
  );
}

