import { useEffect, useMemo, useRef, useState } from 'react';

import { CompareColumns } from '@/components/cfo/charts';
import { Busy, Card, Commentary, Guard, MiniKpi, PageHeader, Segmented, StatusBadge, StatusLegend } from '@/components/cfo/ui';
import { Waterfall } from '@/components/charts/Waterfall';
import { CFO_INSIGHTS_HELP } from '@/components/help/pageDefinitions';
import { ReportLayout } from '@/components/ReportLayout';
import { SlicerPanel } from '@/components/slicers/SlicerPanel';
import { useReport } from '@/hooks/ReportContext';
import { useDax } from '@/hooks/useDax';
import { num, useFinancialWindow } from '@/hooks/useFinancialWindow';
import { fmtDelta, fmtPct, money, samePlan, short, statusOf } from '@/lib/finance';
import {
  baselineMonths,
  baselineOptions,
  DRIVER_DIM_HELP,
  DRIVER_DIMS,
  driversQuery,
  driverUnits,
  monthIndex,
  monthsText,
  windowMonths,
  type Baseline,
  type DriverDim,
  type DriverMetric,
} from '@/services/cfo/drivers';
import type { DaxRow } from '@/services/financials/runDax';

export function CfoInsightsPage() {
  const { resetKey } = useReport();
  return <Content key={resetKey} />;
}

const METRICS = [
  { key: 'rev', budget: 'bRev', plan: 'pRev', label: 'Revenue' },
  { key: 'gp', budget: 'bGp', plan: 'pGp', label: 'Gross Profit' },
  { key: 'ebitda', budget: 'bEbitda', plan: 'pEbitda', label: 'EBITDA' },
  { key: 'ni', budget: 'bNi', plan: 'pNi', label: 'Net Income' },
] as const;
type Metric = (typeof METRICS)[number];
/** A measure tab: the four headline measures, and Expenses (a cost: lower is better). */
interface TabMetric {
  key: DriverMetric;
  label: string;
  lowerIsBetter?: boolean;
}
const EXPENSES: TabMetric = { key: 'exp', label: 'Expenses', lowerIsBetter: true };
const TAB_METRICS: TabMetric[] = [METRICS[0], METRICS[1], EXPENSES, METRICS[2], METRICS[3]];
const TABS = ['Overall', ...TAB_METRICS.map((m) => m.label)] as const;
type Tab = (typeof TABS)[number];

interface UnitRow {
  name: string;
  cur: number;
  py: number;
  delta: number;
}

/** "▲ $2.51M" / "▼ ($1.14M)" in the report's tone. */
const moveText = (d: number) => `${d >= 0 ? '▲' : '▼'} ${fmtDelta('money', d)}`;

/**
 * CFO Insights & Performance Review: Actual vs prior year vs budget for the
 * four headline P&L measures, a rule-based brief (status, key driver, risk,
 * action), and per-measure contribution by company or profit center.
 */
function Content() {
  const { filters, time, setViewBy } = useReport();
  const [tab, setTab] = useState<Tab>('Overall');
  // What the column charts measure Actual against: Plan to start (Budget where Plan isn't shown); clicking a column in any chart changes all four.
  const [picked, setPicked] = useState<CompareTo>('Plan');
  const w = useFinancialWindow();
  const { win, cur, py, pyLabel } = w;
  // The prior-year column is named for the Time Displayed: SPLY, PYQTD, PYTD, Prior R12.
  const priorCol = pyLabel;

  // Drivers: by company, profit center level or GL account; the dashboards' two choices stay in step.
  const [dim, setDimState] = useState<DriverDim>('Profit Center');
  const setDim = (d: DriverDim) => {
    setDimState(d);
    if (d !== 'GL Account') setViewBy(d);
  };
  const dimText = dim === 'GL Account' ? 'GL account' : dim.toLowerCase().replace(/ l(\d)$/, ' L$1');
  // What the measure tabs compare with: the same window a year earlier, the window before, Budget or Plan.
  const offered = baselineOptions(time);
  const [baseline, setBaseline] = useState<Baseline>('py');
  useEffect(() => {
    if (!offered.some((o) => o.value === baseline)) setBaseline('py');
  }, [time]); // eslint-disable-line react-hooks/exhaustive-deps
  const baseOpt = offered.find((o) => o.value === baseline) ?? offered[0];
  const closeKey = w.rows.find((r) => r.label === filters.period)?.key;
  const months = useMemo(() => (closeKey ? windowMonths(monthIndex(Math.floor(closeKey / 1000), closeKey % 1000), time) : []), [closeKey, time]);
  const monthsOf = (b: Baseline) => baselineMonths(months, time, b);
  const queryMonths = [...new Set([...months, ...monthsOf('py'), ...monthsOf(baseOpt.value)])];
  const units = useDax(months.length ? driversQuery(filters, dim, queryMonths) : null);

  // Plan equals Budget in every account and month of the window: Plan isn't offered or shown beside Budget.
  const planSameInWindow =
    !!units.rows &&
    !units.loading &&
    units.rows.every((r) => {
      const m = monthIndex(Number(r.FiscalYear), Number(String(r.FISCALPERIOD ?? r.FiscalPeriod ?? '').replace(/\D/g, '')));
      return !months.includes(m) || Math.abs((num(r.b) ?? 0) - (num(r.p) ?? 0)) < 0.005;
    });
  const offeredShown = planSameInWindow ? offered.filter((o) => o.value !== 'Plan') : offered;
  useEffect(() => {
    if (planSameInWindow && baseline === 'Plan') setBaseline('Budget');
  }, [planSameInWindow, baseline]);

  /** Each unit's actual and baseline for a measure (default: the same window a year earlier). */
  const unitRows = (m: { key: DriverMetric }, b: Baseline = 'py'): UnitRow[] =>
    driverUnits(units.rows ?? [], dim, m.key, months, b, monthsOf(b)).map((u) => ({ name: u.name, cur: u.cur, py: u.base, delta: u.delta }));

  const metric = TAB_METRICS.find((m) => m.label === tab);

  return (
    <ReportLayout title="CFO Insights & Performance Review" help={CFO_INSIGHTS_HELP}>
      <SlicerPanel />
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden flex flex-col gap-3 pr-1">
        <Busy value={w.loading || units.loading}>
        <PageHeader
          title={metric ? `${metric.label} ${time}` : 'CFO Insights'}
          subtitle={`${time} snapshot · ${w.periodText(win?.cur.close)} vs ${w.periodText(win?.py.close)}`}
          header={w.header}
          loading={w.loading || units.loading}
          tabs={
            <div className="flex flex-col items-end gap-1.5">
              <Segmented<Tab> label="Measure" options={TABS} value={tab} onChange={setTab} />
              {metric && (
                <Segmented<Baseline>
                  label="Compare with"
                  options={offeredShown.map((o) => o.value)}
                  labels={Object.fromEntries(offeredShown.map((o) => [o.value, `vs ${o.label}`]))}
                  titles={Object.fromEntries(offeredShown.map((o) => [o.value, o.help]))}
                  value={baseOpt.value}
                  onChange={setBaseline}
                />
              )}
              <Segmented<DriverDim> label="View By" options={DRIVER_DIMS} value={dim} onChange={setDim} titles={DRIVER_DIM_HELP} />
            </div>
          }
        />
        <Guard states={[...w.states, units]}>
          {!metric ? (
            // One card per measure, side by side (two by two in a narrow pane): status, actual, the changes, the
            // comparison chart, the drivers vs PY and where the gap to budget comes from — fits one screen.
            <div className="@container flex flex-col gap-2">
              <div className="grid gap-3 grid-cols-1 @2xl:grid-cols-2 @4xl:grid-cols-4">
                {METRICS.map((m) => {
                  const a = num(cur?.[m.key]);
                  const b = num(cur?.[m.budget]);
                  const pl = num(cur?.[m.plan]);
                  const p = num(py?.[m.key]);
                  const status = statusOf(a, b);
                  // Plan is present when it exists and differs from Budget; otherwise the chart compares with Budget.
                  const planShown = pl !== null && !samePlan(b, pl);
                  const compareTo = picked === 'Plan' && !planShown ? 'Budget' : picked;
                  const compareLabel = compareTo === 'prior' ? priorCol : compareTo;
                  const us = unitRows(m);
                  // One unit at this View By level (e.g. a single profit center L3 selected): it is the whole
                  // scope, so it can't be its own driver or risk, and the narrative names no unit.
                  const single = us.length <= 1;
                  const driver = single ? undefined : us.filter((u) => u.delta > 0).sort((x, y) => y.delta - x.delta)[0];
                  const risk = single ? undefined : us.filter((u) => u.delta < 0).sort((x, y) => x.delta - y.delta)[0];
                  const ub = single ? [] : unitRows(m, 'Budget');
                  const changes: [string, number | null][] = [['Budget', b], ...(planShown ? [['Plan', pl] as [string, number | null]] : []), [pyLabel, p]];
                  return (
                    <Card key={m.key} className="flex flex-col" title={m.label}>
                      <p className="flex items-center gap-2">
                        <span className="text-[22px] font-bold leading-tight text-ink tabular-nums">{money(a)}</span>
                        <StatusBadge status={status} />
                      </p>
                      <dl className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] tabular-nums">
                        {changes.map(([l, t]) => (
                          <div key={l} className="flex gap-1">
                            <dt className="text-muted">vs {l}</dt>
                            <dd className={a === null || t === null ? 'text-muted' : a < t ? 'text-neg font-semibold' : 'text-[#1F7A4D] font-semibold'}>
                              {a === null || t === null ? '—' : `${moveText(a - t)} (${fmtPct(a - t, t) || '—'})`}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <div className="mt-1">
                        <FitColumns
                          compareTo={compareLabel}
                          onCompare={(l) => setPicked(l === priorCol ? 'prior' : (l as CompareTo))}
                          columns={[
                            { label: priorCol, value: p, tone: 'prior' },
                            { label: 'Actual', value: a, tone: 'actual' },
                            { label: 'Budget', value: b, tone: 'target' as const },
                            ...(planShown ? [{ label: 'Plan', value: pl, tone: 'plan' as const }] : []),
                          ]}
                        />
                      </div>
                      <dl className="mt-1.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5 text-[11px] text-gray-700">
                        <dt className="text-muted">Driver</dt>
                        <dd className="truncate" title={driver?.name}>
                          {driver ? <>{driver.name} <span className="text-[#1F7A4D] font-semibold">{moveText(driver.delta)}</span></> : single ? `— (one ${dimText})` : '—'}
                        </dd>
                        <dt className="text-muted">Risk</dt>
                        <dd className="truncate" title={risk?.name}>
                          {risk ? <>{risk.name} <span className="text-neg font-semibold">{moveText(risk.delta)}</span></> : single ? `— (one ${dimText})` : '—'}
                        </dd>
                      </dl>
                      <div className="mt-2 flex-1 border-t border-line pt-2 [&_p]:text-[11.5px] [&_p]:leading-snug">
                        <Commentary lines={narrative(m, cur, py, pyLabel, single ? dimText : null, dimPlural(dim), ub, us)} />
                      </div>
                      <button type="button" onClick={() => setTab(m.label)} className="mt-1.5 self-start text-[11px] text-muted hover:text-ink hover:underline">
                        Contribution by {dimText} ›
                      </button>
                    </Card>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 text-[10.5px] text-muted">
                <StatusLegend basis="Actual vs budget" />
                <span>Driver and risk: the largest {dimText} moves vs {pyLabel}. Click a column to measure Actual against it in every chart.</span>
              </div>
            </div>
          ) : (
            <MetricView
              metric={metric}
              units={unitRows(metric, baseOpt.value)}
              viewBy={dimText}
              baseName={baseOpt.value === 'Budget' || baseOpt.value === 'Plan' ? `${baseOpt.label} ${time}` : baseOpt.label}
              actualName={`Actual ${time}`}
              span={`${time} ${monthsText(months)} vs ${baseOpt.value === 'Budget' || baseOpt.value === 'Plan' ? `${baseOpt.label} for the same months` : `${baseOpt.label} ${monthsText(monthsOf(baseOpt.value))}`}`}
            />
          )}
        </Guard>
        </Busy>
      </main>
    </ReportLayout>
  );
}

/** What the comparison charts measure Actual against. */
type CompareTo = 'prior' | 'Budget' | 'Plan';

/** Comparison columns drawn at the box's own width, so the text stays at reading size in any column count. */
function FitColumns(props: Omit<Parameters<typeof CompareColumns>[0], 'width' | 'height'>) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return <div ref={box}>{w > 0 && <CompareColumns {...props} width={Math.max(w, 200)} height={150} />}</div>;
}

const dimPlural = (d: DriverDim) => (d === 'Company' ? 'companies' : d === 'GL Account' ? 'GL accounts' : `${d.toLowerCase().replace(/ l(\d)$/, ' L$1')}s`);
const signed = (v: number) => fmtDelta('money', v);
const pctText = (v: number) => `${(v * 100).toFixed(1)}%`;
const upDown = (v: number) => `${v >= 0 ? 'up' : 'down'} ${money(Math.abs(v))}`;

const effect = (v: number) => (v >= 0 ? `adds ${money(v)}` : `costs ${money(-v)}`);

/**
 * The narrative under a measure's chart, worked out from the numbers rather than a generic "close the gap":
 * 1. Where the gap to budget comes from — revenue: the growth the budget assumed vs the growth delivered;
 *    gross profit: volume vs margin rate; EBITDA: gross profit vs operating costs; net income: EBITDA vs
 *    the items below it.
 * 2. Which units it sits in, by their own gap to budget: the one that accounts for most of it, or the two
 *    furthest off.
 * 3. Only when something stands out vs the prior-year window: one unit moving more than the whole total,
 *    or a sizeable unit moving against it.
 * `single` is the View By level's name when the scope is one unit at that level (then no unit is named).
 */
function narrative(
  m: Metric,
  cur: DaxRow | undefined,
  py: DaxRow | undefined,
  pyLabel: string,
  single: string | null,
  units: string,
  ub: UnitRow[],
  us: UnitRow[],
): string[] {
  const v = (row: DaxRow | undefined, k: string) => num(row?.[k]);
  const a = v(cur, m.key);
  const b = v(cur, m.budget);
  if (a === null || b === null) return [`No budget for ${m.label.toLowerCase()} in this scope.`];
  const gap = a - b;
  const gapWord = gap < 0 ? 'shortfall' : 'beat';
  const lead = (x: number, y: number) => Math.abs(x) >= Math.abs(y);
  const lines: string[] = [];
  const [rev, bRev, pyRev] = [v(cur, 'rev'), v(cur, 'bRev'), v(py, 'rev')];
  if (m.key === 'rev') {
    if (pyRev) lines.push(`Budget assumed **${fmtPct(b - pyRev, pyRev)} growth** on ${pyLabel}; actual delivered **${fmtPct(a - pyRev, pyRev)}**.`);
  } else if (m.key === 'gp' && rev && bRev) {
    const [am, bm] = [a / rev, b / bRev];
    const vol = (rev - bRev) * bm;
    const rate = gap - vol;
    const pyGp = v(py, 'gp');
    const pm = pyRev && pyGp !== null ? pyGp / pyRev : null;
    const expansion = pm !== null && bm - pm > 0.005 ? ` The budget built in margin expansion from ${pctText(pm)} in ${pyLabel}.` : '';
    lines.push(
      (lead(rate, vol)
        ? `The ${gapWord} is mostly **margin rate**: ${pctText(am)} against ${pctText(bm)} budgeted ${effect(rate)}, while revenue volume ${effect(vol)}.`
        : `The ${gapWord} is mostly **volume**: revenue against budget, at the budgeted margin, ${effect(vol)}; margin rate (${pctText(am)} vs ${pctText(bm)}) ${effect(rate)}.`) + expansion,
    );
  } else if (m.key === 'ebitda') {
    const [gp, bGp] = [v(cur, 'gp'), v(cur, 'bGp')];
    if (gp !== null && bGp !== null) {
      const gpGap = gp - bGp;
      const costGap = gap - gpGap; // + = operating costs under budget
      const costs = `operating costs are ${money(Math.abs(costGap))} ${costGap >= 0 ? 'under' : 'over'} budget${rev && bRev ? ` (${pctText((gp - a) / rev)} of revenue vs ${pctText((bGp - b) / bRev)} budgeted)` : ''}`;
      lines.push(
        gap < 0 && gpGap < 0 && costGap > 0
          ? `A **${money(-gpGap)} gross-profit shortfall** comes straight through; ${costs}, which only partly offsets it.`
          : lead(gpGap, costGap)
            ? `Most of it is **gross profit** (${signed(gpGap)} against budget); ${costs}.`
            : `Most of it is **operating costs**: ${costs}; gross profit is ${signed(gpGap)} against budget.`,
      );
    }
  } else if (m.key === 'ni') {
    const [e, bE] = [v(cur, 'ebitda'), v(cur, 'bEbitda')];
    if (e !== null && bE !== null) {
      const eGap = e - bE;
      const below = gap - eGap;
      const [da, pyDa, int, pyInt] = [v(cur, 'da'), v(py, 'da'), v(cur, 'interest'), v(py, 'interest')];
      const moves =
        da !== null && pyDa !== null && int !== null && pyInt !== null
          ? ` Against ${pyLabel}, D&A is ${upDown(Math.abs(da) - Math.abs(pyDa))} and interest ${upDown(Math.abs(int) - Math.abs(pyInt))}.`
          : '';
      lines.push(
        (lead(below, eGap)
          ? `Most of it sits **below EBITDA**: D&A, interest, other income and tax are ${signed(below)} against budget, EBITDA ${signed(eGap)}.`
          : `It comes through from **EBITDA** (${signed(eGap)} against budget); items below EBITDA are ${signed(below)}.`) + moves,
      );
    }
  }
  if (single) {
    lines.push(`One ${single} in scope; choose a lower View By level to see where it comes from.`);
    return lines;
  }
  const said = new Set<string>();
  // Where the gap sits: units on the same side of budget as the measure, largest first.
  const side = ub.filter((u) => (gap < 0 ? u.delta < -0.5 : u.delta > 0.5)).sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));
  const total = side.reduce((t, u) => t + Math.abs(u.delta), 0);
  const word = gap < 0 ? 'behind' : 'ahead of';
  const [top, next] = side;
  if (top && total > 0) {
    const share = Math.round((Math.abs(top.delta) / total) * 100);
    said.add(top.name);
    if (side.length === 1) lines.push(`Only **${top.name}** is ${word} its budget (${signed(top.delta)}).`);
    else if (share >= 60) lines.push(`**${top.name}** accounts for ${share}% of it, ${signed(top.delta)} against its own budget.`);
    else {
      said.add(next.name);
      lines.push(`**${top.name}** (${signed(top.delta)}) and **${next.name}** (${signed(next.delta)}) are furthest ${word} budget.`);
    }
  }
  // Called out only when exceptional vs the prior-year window.
  const move = us.reduce((t, u) => t + u.delta, 0);
  if (Math.abs(move) > 0.5) {
    const sameWay = us.filter((u) => Math.sign(u.delta) === Math.sign(move)).sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta))[0];
    const against = us.filter((u) => Math.sign(u.delta) === -Math.sign(move)).sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta))[0];
    if (sameWay && Math.abs(sameWay.delta) > Math.abs(move) * 1.15 && us.length > 1)
      lines.push(
        `${said.has(sameWay.name) ? sameWay.name : `**${sameWay.name}**`} alone is ${signed(sameWay.delta)} vs ${pyLabel}, more than the whole change; the other ${units} together are ${signed(move - sameWay.delta)}.`,
      );
    else if (against && Math.abs(against.delta) >= Math.abs(move) * 0.35)
      lines.push(`Against the trend, ${said.has(against.name) ? against.name : `**${against.name}**`} is ${signed(against.delta)} vs ${pyLabel}.`);
  }
  return lines;
}

/** One measure: baseline vs actual tiles, each unit's status and move, and baseline → unit contributions → actual. */
function MetricView({
  metric,
  units,
  viewBy,
  baseName,
  actualName,
  span,
}: {
  metric: TabMetric;
  units: UnitRow[];
  viewBy: string;
  /** What actual is compared with: SPLY, Prior QTD, Budget YTD, Plan Rolling 12 Months… */
  baseName: string;
  actualName: string;
  /** The months on each side: "YTD FY2027 P01–P03 vs Prior YTD FY2026 P01–P03". */
  span: string;
}) {
  // How many units the list and the chart break out; the rest are summed as "Other". Click Other to break out more.
  const [listN, setListN] = useState(12);
  const [chartN, setChartN] = useState(6);
  useEffect(() => {
    setListN(12);
    setChartN(6);
  }, [viewBy, metric.key]);
  const shownN = Math.min(chartN, units.length);
  // The largest moves are broken out; in the chart, increases come first, then decreases, each largest first.
  const top = [...units.slice(0, shownN)].sort((x, y) => ((x.delta >= 0) === (y.delta >= 0) ? Math.abs(y.delta) - Math.abs(x.delta) : x.delta >= 0 ? -1 : 1));
  const others = units.length - shownN;
  const rest = units.slice(shownN).reduce((t, u) => t + u.delta, 0);
  // Expenses: a fall is the good direction.
  const lower = !!metric.lowerIsBetter;
  const good = (delta: number) => (lower ? delta <= 0 : delta >= 0);
  // The chart is drawn at the card's own width (one chart unit ≈ 1.25 screen pixels), so its text stays at
  // a reading size instead of stretching; many units widen it and it scrolls sideways.
  const box = useRef<HTMLDivElement>(null);
  const [boxW, setBoxW] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el);
    setBoxW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const ZOOM = 1.25;
  const fitW = boxW ? boxW / ZOOM : 560;
  const chartW = Math.max(fitW, (shownN + 3) * 42);
  // Totals from the same rows as the units, so the bridge always closes.
  const cur = units.reduce((t, u) => t + u.cur, 0);
  const py = units.reduce((t, u) => t + u.py, 0);
  const d = cur - py;
  return (
    <div className="grid gap-3 xl:grid-cols-[minmax(300px,1fr)_2fr]">
      <Card title={`${metric.label} by ${viewBy}`} note={`status vs ${baseName}`}>
        <ul className="divide-y divide-line">
          {units.slice(0, listN).map((u) => (
            <li key={u.name} className="py-1.5 text-[11.5px]">
              <div className="flex items-center gap-2">
                <StatusBadge status={statusOf(u.cur, u.py, lower)} />
                <span className="font-semibold text-ink truncate" title={u.name}>
                  {u.name}
                </span>
              </div>
              <p className="mt-0.5 text-gray-700 tabular-nums">
                {money(u.cur)}{' '}
                <span className={good(u.delta) ? 'text-[#1F7A4D] font-semibold' : 'text-neg font-semibold'}>{moveText(u.delta)}</span>{' '}
                <span className="text-muted">{fmtPct(u.delta, u.py) && `${fmtPct(u.delta, u.py)} vs ${baseName}`}</span>
              </p>
            </li>
          ))}
          {units.length > 12 && (
            <li className="py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
              {units.length > listN ? (
                <>
                  <span>
                    {units.length - listN} more with smaller moves ({moveText(units.slice(listN).reduce((t, u) => t + u.delta, 0))} together)
                  </span>
                  <button type="button" onClick={() => setListN((n) => n + 12)} className="underline text-ink hover:text-black">
                    Show {Math.min(12, units.length - listN)} more
                  </button>
                  <button type="button" onClick={() => setListN(units.length)} className="underline text-ink hover:text-black">
                    Show all {units.length}
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => setListN(12)} className="underline text-ink hover:text-black">
                  Show the top 12 only
                </button>
              )}
            </li>
          )}
          {!units.length && <li className="py-1.5 text-[11px] text-muted">No activity in these months.</li>}
        </ul>
      </Card>
      <div className="flex flex-col gap-3 min-w-0">
        <div className="grid gap-2 grid-cols-2 lg:grid-cols-4">
          <MiniKpi title={`${metric.label} ${baseName}`} value={money(py)} comparisons={[]} />
          <MiniKpi title={`${metric.label} ${actualName}`} value={money(cur)} negative={cur < 0} comparisons={[]} />
          <MiniKpi title={`vs ${baseName}`} value={fmtDelta('money', d)} negative={!good(d)} comparisons={[]} />
          <MiniKpi title={`vs ${baseName} %`} value={fmtPct(d, py) || '—'} negative={!good(d)} comparisons={[]} />
        </div>
        <Card title={`${metric.label} contribution analysis`} note={span}>
          {units.length > 6 && (
            <div className="mb-1 flex flex-wrap items-center justify-end gap-2 text-[11px] text-muted">
              <span>{others ? `Showing the ${shownN} largest moves; click Other to break out more` : `All ${units.length} shown`}</span>
              <Segmented<string>
                label="Units in the chart"
                options={['6', '12', '25', ...(units.length <= 60 ? ['All'] : [])]}
                value={chartN >= units.length && units.length <= 60 ? 'All' : String(chartN)}
                onChange={(v) => setChartN(v === 'All' ? units.length : Number(v))}
              />
            </div>
          )}
          {/* A wide chart scrolls sideways rather than squeezing its bars. */}
          <div ref={box} className="overflow-x-auto">
            {/* A chart that fits takes the card's width (so it follows any resize); a wider one scrolls on screen and is shrunk to fit in a PDF. */}
            <div data-pdf-fit style={{ width: boxW && chartW > fitW + 1 ? chartW * ZOOM : '100%' }}>
              <Waterfall
                height={shownN > 6 ? 300 : 250}
                width={chartW}
                rotateLabels
                lowerIsBetter={lower}
                format={short}
                onSelect={(k) => k === 'other' && setChartN((n) => n + 6)}
                steps={[
                  { key: 'base', label: baseName, value: py, total: true, selectable: false },
                  ...top.map((u) => ({ key: u.name, label: u.name, value: u.delta, selectable: false })),
                  ...(others ? [{ key: 'other', label: `Other (${others})`, value: rest, note: 'Click to break out the next 6' }] : []),
                  { key: 'cy', label: actualName, value: cur, total: true, selectable: false },
                ]}
              />
            </div>
          </div>
          <StatusLegend basis={`Change vs ${baseName}${lower ? ' (for expenses, a fall is on track)' : ''}`} />
        </Card>
      </div>
    </div>
  );
}
