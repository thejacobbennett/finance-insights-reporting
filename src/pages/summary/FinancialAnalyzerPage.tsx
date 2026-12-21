import { useEffect, useMemo, useState } from 'react';

import { AreaTrend } from '@/components/charts/AreaTrend';
import { ColumnBars } from '@/components/charts/ColumnBars';
import { SignedBars } from '@/components/charts/SignedBars';
import { SegmentedButtons } from '@/components/ChartCard';
import { Card } from '@/components/cfo/ui';
import { FINANCIAL_ANALYZER_HELP } from '@/components/help/pageDefinitions';
import { ReportLayout } from '@/components/ReportLayout';
import { SlicerPanel } from '@/components/slicers/SlicerPanel';
import { useReport } from '@/hooks/ReportContext';
import { useDax } from '@/hooks/useDax';
import { toNumber } from '@/lib/format';
import { TIME_OPTIONS } from '@/services/financials/dashboards';
import { periodListQuery, treatas, type Filters } from '@/services/financials/dax';
import {
  ACCOUNT_LEVELS,
  accountBarsQuery,
  calendarRange,
  categoryQuery,
  KPI_METRICS,
  kpiCardsQuery,
  monthFilters,
  netIncomeQuery,
  r12TrendQuery,
  segmentPrefix,
  summaryHeaderQuery,
  TIME_SHORT,
  VIEW_BY,
  viewByColumn,
  type AnalyzerView,
  type PickedMonth,
  type ViewByLevel,
} from '@/services/summary/dax';

import { SummaryHeading } from './SummaryHeading';

const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
/** "140.8M", "613.4K": the cards' reference values. */
function short(v: number): string {
  const a = Math.abs(v);
  const [d, s] = a >= 1e9 ? [1e9, 'bn'] : a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'K'] : [1, ''];
  return `${v < 0 ? '-' : ''}${(a / d).toFixed(d === 1 ? 0 : d === 1e9 ? 2 : 1)}${s}`;
}
const signed = (v: number) => `${v >= 0 ? '+' : ''}${short(v)}`;

/** "+3.7M | +2.6% ▲" and whether the change is favourable (costs: lower is better). */
function variance(a: number | null, b: number | null, cost?: boolean): { text: string; good: boolean } | null {
  if (a === null || b === null) return null;
  const d = a - b;
  const pct = Math.abs(b) > 0.5 ? d / Math.abs(b) : null;
  return {
    text: `${signed(d)} | ${pct === null ? '—' : `${pct >= 0 ? '+' : ''}${(pct * 100).toFixed(1)}%`} ${d >= 0 ? '▲' : '▼'}`,
    good: cost ? d <= 0 : d >= 0,
  };
}

/** Income Statement › Financial Analyzer: the ISL Financials Report's KPI analyzer. */
export function FinancialAnalyzerPage() {
  const { resetKey } = useReport();
  return <Content key={resetKey} />;
}

function Content() {
  const { filters, time, setTime } = useReport();
  const [view, setView] = useState<AnalyzerView>('Actuals');
  const [kpiIndex, setKpiIndex] = useState(3); // EBITDA, as the report opens
  const [viewBy, setViewBy] = useState<ViewByLevel>('Company Group');
  /** Cross-filters: a company-chart bar, and a trend month. */
  const [category, setCategory] = useState<string>();
  const [month, setMonth] = useState<PickedMonth>();
  /** The Revenue & Expense Summary's drill path (Revenues › …). */
  const [drill, setDrill] = useState<string[]>([]);
  const metric = KPI_METRICS[kpiIndex];

  useEffect(() => setCategory(undefined), [viewBy]);

  const head = useDax(summaryHeaderQuery(filters));
  const h = head.rows?.[0];
  const period = Number(h?.p ?? 0);
  const title = `${segmentPrefix(h?.segments)}Financial Analyzer`;

  // Who each visual is filtered by (Power BI's interactions on the page):
  //   company bar → cards, Revenue & Expense Summary, trend;  trend month → company chart, Revenue & Expense Summary.
  const byCategory = (f: Filters): Filters => (category ? { ...f, extra: [...(f.extra ?? []), treatas([category], viewByColumn(viewBy))] } : f);
  const byMonth = (f: Filters): Filters => (month ? monthFilters(f, month) : f);
  const monthTime = month ? 'Current Month' : time;

  const cards = useDax(kpiCardsQuery(byCategory(filters), time));
  const bars = useDax(categoryQuery(byMonth(filters), monthTime, metric, view, viewBy));
  const accounts = useDax(accountBarsQuery(byMonth(byCategory(filters)), monthTime, view, drill));
  const net = useDax(netIncomeQuery(byMonth(byCategory(filters)), monthTime));
  const trend = useDax(r12TrendQuery(byCategory(filters), metric, view));
  const periods = useDax(periodListQuery());

  const c = cards.rows?.[0];
  const priorLabel = String(c?.priorLabel ?? 'PY:').replace(/:$/, '');
  const col = viewByColumn(viewBy).replace(/^.*\[|\]$/g, '');
  const barList = (bars.rows ?? [])
    .filter((r) => r[col] !== null && r[col] !== '' && toNumber(r.v) !== null)
    .map((r) => ({ label: String(r[col]), value: toNumber(r.v)! }))
    .sort((a, b) => b.value - a.value);
  const accCol = ACCOUNT_LEVELS[drill.length].replace(/^.*\[|\]$/g, '');
  const accList = (accounts.rows ?? [])
    .filter((r) => r[accCol] !== null && r[accCol] !== '' && toNumber(r.v) !== null)
    .map((r) => ({ label: String(r[accCol]), value: toNumber(r.v)! }))
    .sort((a, b) => b.value - a.value);
  const points = useMemo(
    () =>
      (trend.rows ?? []).map((r) => {
        const fy = Number(r.FiscalYear);
        const p = Number(r.PeriodNum);
        return { key: `${fy}-${String(p).padStart(2, '0')}`, label: String(p), group: String(fy), value: toNumber(r.v) };
      }),
    [trend.rows]
  );
  const pickMonth = (k: string | undefined) => {
    if (!k) return setMonth(undefined);
    const [fy, p] = k.split('-').map(Number);
    const row = (periods.rows ?? []).find((r) => Number(r.key) === fy * 1000 + p);
    setMonth(row ? { fy, p, label: String(row.YearMonthDefaultAll) } : undefined);
  };
  const n = net.rows?.[0];
  const na = toNumber(n?.a);
  const fmtFull = (v: number) => whole.format(v);
  const chips = [
    ...(category ? [{ label: `${viewBy}: ${category}`, clear: () => setCategory(undefined) }] : []),
    ...(month ? [{ label: `Period ${month.fy}-${String(month.p).padStart(2, '0')}`, clear: () => setMonth(undefined) }] : []),
  ];

  return (
    <ReportLayout title={title} help={FINANCIAL_ANALYZER_HELP}>
      <SlicerPanel views={{ options: ['Actuals', 'Δ vs Plan'], value: view, onChange: (v) => setView(v as AnalyzerView) }} />
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden flex flex-col gap-3 pr-1">
        <SummaryHeading
          title={h ? `${title}: FY ${String(h.fy)} Period ${period} ${TIME_SHORT[time]}` : title}
          loading={head.loading}
          subtitle=""
          dates={h ? `Calendar Dates: ${calendarRange(String(h.month ?? ''), period, time)}${filters.closedOnly ? ' (Closed Activity Only)' : ''}` : ''}
        >
          <SegmentedButtons<AnalyzerView> label="Report View" options={['Actuals', 'Δ vs Plan']} value={view} onChange={setView} />
          <SegmentedButtons label="Value Displayed" options={TIME_OPTIONS} value={time} onChange={setTime} />
        </SummaryHeading>

        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {chips.map((x) => (
              <button
                key={x.label}
                type="button"
                onClick={x.clear}
                title="Remove this chart filter"
                className="inline-flex items-center gap-1 rounded bg-brand-soft border border-[#E0B400] px-2 py-0.5 font-semibold hover:bg-[#FFE88A]"
              >
                {x.label} <span aria-hidden className="text-muted">✕</span>
              </button>
            ))}
          </div>
        )}

        <div className="flex gap-3 items-stretch">
          {/* KPI cards: click one to chart it (the report's KPI Selection list over the cards). */}
          <div role="radiogroup" aria-label="KPI" className="w-[340px] shrink-0 flex flex-col gap-3">
            {KPI_METRICS.map((m, i) => {
              const a = toNumber(c?.[`a${i}`]);
              const p = toNumber(c?.[`p${i}`]);
              const y = toNumber(c?.[`y${i}`]);
              const on = i === kpiIndex;
              return (
                <button
                  key={m.label}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setKpiIndex(i)}
                  className={`relative flex-1 min-h-[118px] flex items-center justify-center text-left bg-white rounded-xl border-2 px-4 py-3 shadow-sm transition-colors ${on ? 'border-[#3276B9] shadow-md' : 'border-line hover:border-[#9DBFE3]'}`}
                >
                  <span className={`absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] rounded-full border-2 grid place-items-center ${on ? 'border-[#3276B9]' : 'border-gray-300'}`}>
                    {on && <span className="w-2.5 h-2.5 rounded-full bg-[#3276B9]" />}
                  </span>
                  <div className="pl-7 text-center space-y-0.5">
                    <p className="text-[14px] font-semibold text-gray-700">{m.title}</p>
                    <p className="text-[30px] leading-tight text-ink tabular-nums">{a === null ? (cards.loading ? '…' : '—') : fmtFull(a)}</p>
                    <Ref label="Plan" value={p} v={variance(a, p, m.cost)} />
                    <Ref label={priorLabel} value={y} v={variance(a, y, m.cost)} />
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex-1 min-w-0 flex flex-col gap-3">
            <Card title={`${metric.label}${view === 'Δ vs Plan' ? ' vs. Plan' : ''}`} loading={bars.loading}>
              <div className="flex justify-end -mt-1 mb-1">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold">
                  View by
                  <select value={viewBy} onChange={(e) => setViewBy(e.target.value as ViewByLevel)} className="h-7 rounded border border-line bg-white px-1.5 text-[11.5px] font-normal">
                    {VIEW_BY.map((v) => (
                      <option key={v.label}>{v.label}</option>
                    ))}
                  </select>
                </label>
              </div>
              {bars.error ? <p className="text-xs text-red-700">{bars.error.message}</p> : <ColumnBars bars={barList} format={fmtFull} selected={category} onSelect={setCategory} />}
            </Card>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
              <Card title="Revenue & Expense Summary" loading={accounts.loading || net.loading}>
                <div className="text-[11px] mb-1 space-y-0.5">
                  <p className="text-[13px] font-bold text-ink">{na === null ? '—' : `$${short(na)}`} <span className="text-[11px] font-normal text-muted">net income</span></p>
                  <NetRef label="Plan" value={toNumber(n?.p)} v={variance(na, toNumber(n?.p))} />
                  <NetRef label="Prior" value={toNumber(n?.y)} v={variance(na, toNumber(n?.y))} />
                </div>
                {drill.length > 0 && (
                  <nav aria-label="Drill path" className="mb-1 flex flex-wrap items-center gap-1 text-[11px]">
                    <button type="button" onClick={() => setDrill([])} className="underline text-gray-600 hover:text-ink">
                      All lines
                    </button>
                    {drill.map((d, i) => (
                      <span key={d} className="inline-flex items-center gap-1">
                        ›
                        <button type="button" onClick={() => setDrill(drill.slice(0, i + 1))} className={i === drill.length - 1 ? 'font-semibold' : 'underline text-gray-600 hover:text-ink'}>
                          {d}
                        </button>
                      </span>
                    ))}
                  </nav>
                )}
                {accounts.error ? (
                  <p className="text-xs text-red-700">{accounts.error.message}</p>
                ) : (
                  <SignedBars bars={accList} format={short} onDrill={drill.length < ACCOUNT_LEVELS.length - 1 ? (l) => setDrill([...drill, l]) : undefined} />
                )}
              </Card>
              <Card title={`${metric.label} 12 Mth Trend${view === 'Δ vs Plan' ? ' vs. Plan' : ''}`} loading={trend.loading}>
                {trend.error ? (
                  <p className="text-xs text-red-700">{trend.error.message}</p>
                ) : (
                  <AreaTrend points={points} format={(v) => short(v)} axisFormat={(v) => short(v)} selected={month ? `${month.fy}-${String(month.p).padStart(2, '0')}` : undefined} onSelect={pickMonth} />
                )}
              </Card>
            </div>
          </div>
        </div>
      </main>
    </ReportLayout>
  );
}

const GOOD = '#5E9459';
const BAD = '#C8513F';

function Ref({ label, value, v }: { label: string; value: number | null; v: ReturnType<typeof variance> }) {
  return (
    <p className="text-[12.5px] tabular-nums whitespace-nowrap">
      <b className="text-ink">{label}:</b> <span className="text-gray-700">{value === null ? '—' : short(value)}</span>{' '}
      {v && (
        <b style={{ color: v.good ? GOOD : BAD }}>{v.text}</b>
      )}
    </p>
  );
}

function NetRef({ label, value, v }: { label: string; value: number | null; v: ReturnType<typeof variance> }) {
  return (
    <p className="tabular-nums text-gray-600">
      {label}: {value === null ? '—' : short(value)} {v && <span style={{ color: v.good ? GOOD : BAD }}>{v.text}</span>}
    </p>
  );
}
