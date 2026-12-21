import { Fragment } from 'react';
import { useLocation } from 'react-router-dom';

import { ACTUAL, Composition, GroupedBars, PRIOR } from '@/components/cfo/charts';
import { Busy, Card, Commentary, Guard, MiniKpi, PageHeader } from '@/components/cfo/ui';
import { TrendLine } from '@/components/charts/TrendLine';
import { Waterfall } from '@/components/charts/Waterfall';
import { CF_ANALYSIS_HELP } from '@/components/help/pageDefinitions';
import { ReportLayout } from '@/components/ReportLayout';
import { SlicerPanel } from '@/components/slicers/SlicerPanel';
import { useReport } from '@/hooks/ReportContext';
import { useDax } from '@/hooks/useDax';
import { num, useFinancialWindow } from '@/hooks/useFinancialWindow';
import { axisLabel, formatKind } from '@/lib/format';
import { compare, money } from '@/lib/finance';
import { bsKpis, cashCommentary, cfLabel, ratioOf } from '@/services/cfo/calc';
import { cashFlow, quarterWindows, trailingLabels, type CashFlow, type CfSection, type PeriodRow } from '@/services/scorecard/calc';
import { scorecardPnlQuery } from '@/services/scorecard/dax';

export function CfAnalysisPage() {
  const { resetKey } = useReport();
  return <Content key={resetKey} />;
}

/** The two views are pages of the Cash Flow section (tabs beside the page title). */
type Tab = 'Cash Flow Statement' | 'Liquidity Analysis';
const SECTIONS: { key: CfSection; label: string }[] = [
  { key: 'operating', label: 'Operating activities' },
  { key: 'investing', label: 'Investing activities' },
  { key: 'financing', label: 'Financing activities' },
];

/** Balance dates the Liquidity view needs besides the window's: the trailing 12 month-ends and the last four quarters. */
const liquidityLabels = (rows: PeriodRow[], asOf: string) => [
  ...trailingLabels(rows, asOf, 12),
  ...quarterWindows(rows, asOf, 4).flatMap((q) => [q.close, q.open]),
];

/**
 * Cash flow analysis — the derived (indirect) cash flow statement against the
 * prior year with its movement waterfall, and liquidity: cash, net debt and
 * coverage over the last 12 months, free cash flow by quarter, and current
 * assets against current obligations.
 */
function Content() {
  const { filters } = useReport();
  const tab: Tab = useLocation().pathname === '/cfo/liquidity' ? 'Liquidity Analysis' : 'Cash Flow Statement';
  const w = useFinancialWindow(liquidityLabels);
  const { win, cf, pyCf, cur } = w;

  const months = win ? trailingLabels(w.rows, filters.period, 12) : [];
  const quarters = win ? quarterWindows(w.rows, filters.period, 4) : [];
  const monthly = useDax(tab === 'Liquidity Analysis' && months.length ? scorecardPnlQuery(filters, months, 'Current Month') : null);
  const quarterly = useDax(tab === 'Liquidity Analysis' && quarters.length ? scorecardPnlQuery(filters, quarters.map((q) => q.close), 'QTD') : null);

  return (
    <ReportLayout title="Cash Flow Analysis" help={CF_ANALYSIS_HELP}>
      <SlicerPanel />
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden flex flex-col gap-3 pr-1">
        <Busy value={w.loading || monthly.loading || quarterly.loading}>
        <PageHeader
          title={tab}
          subtitle={`${w.cashRangeText} · derived from the balance sheet`}
          header={w.header}
          loading={w.loading || monthly.loading || quarterly.loading}
        />
        <Guard states={[...w.states, monthly, quarterly]}>
          {cf && tab === 'Cash Flow Statement' && <StatementView cf={cf} pyCf={pyCf} ebitda={num(cur?.ebitda)} texts={[w.periodText(win?.cur.open), w.periodText(win?.cur.close)]} pyLabel={w.pyLabel} scope={`cash flow for ${w.scopeText}, derived from the balance sheet`} />}
          {tab === 'Liquidity Analysis' && (
            <LiquidityView w={w} months={months} quarters={quarters} monthly={monthly.rows ?? []} quarterly={quarterly.rows ?? []} />
          )}
        </Guard>
        </Busy>
      </main>
    </ReportLayout>
  );
}

function StatementView({
  cf,
  pyCf,
  ebitda,
  texts,
  pyLabel,
  scope,
}: {
  cf: CashFlow;
  pyCf?: CashFlow;
  ebitda: number | null;
  texts: [string, string];
  pyLabel: string;
  /** What the commentary covers. */
  scope: string;
}) {
  const tile = (title: string, get: (c?: CashFlow) => number | undefined) => (
    <MiniKpi title={title} value={money(get(cf))} negative={(get(cf) ?? 0) < 0} comparisons={[compare(`vs ${pyLabel}`, get(cf), get(pyCf), 'money')]} />
  );
  const pyLine = (label: string) => pyCf?.lines.find((l) => l.label === label)?.value ?? null;
  const sectionTotal = (c: CashFlow | undefined, s: CfSection) => (c ? c[s] : null);
  const cell = (v: number | null, variance = false) => (
    <td className={`px-2 py-[4px] text-right whitespace-nowrap ${v !== null && v < 0 ? 'text-neg' : variance ? 'text-gray-700' : ''}`}>{v === null ? '—' : money(v)}</td>
  );
  const diff = (a: number | null, b: number | null) => (a === null || b === null ? null : a - b);
  return (
    <div className="grid gap-3 2xl:grid-cols-[3fr_2fr]">
      <div className="flex flex-col gap-3 min-w-0">
        <div className="grid gap-3 lg:grid-cols-[1fr_1.4fr]">
          <Card title="CFO Summary">
            <Commentary scope={scope} lines={cashCommentary(cf, ebitda)} />
          </Card>
          <div className="grid grid-cols-2 gap-2">
            {tile('Free Cash Flow', (c) => c?.freeCashFlow)}
            {tile('CF Operating', (c) => c?.operating)}
            {tile('CF Investing', (c) => c?.investing)}
            {tile('CF Financing', (c) => c?.financing)}
          </div>
        </div>
        <Card title="Cash Flow Movement" note={`${texts[0]} → ${texts[1]}`}>
          <Waterfall
            height={240}
            width={640}
            steps={[
              { key: 'open', label: 'Opening cash', value: cf.opening, total: true, selectable: false },
              ...cf.lines.filter((l) => Math.abs(l.value) >= 0.5).map((l, i) => ({ key: `${l.label}-${i}`, label: cfLabel(l.label), value: l.value, selectable: false })),
              { key: 'close', label: 'Closing cash', value: cf.closing, total: true, selectable: false },
            ]}
          />
        </Card>
      </div>
      <Card title="Cash Flow Statement" note="actual vs same period last year · indirect method">
        <table className="w-full border-collapse text-[12px] tabular-nums text-ink">
          <thead className="bg-ink text-white">
            <tr>
              {['Line', 'Actual', pyLabel, `vs ${pyLabel}`].map((h, i) => (
                <th key={h} className={`px-2 py-1.5 font-bold ${i ? 'text-right' : 'text-left'}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {SECTIONS.map((s) => (
              <Fragment key={s.key}>
                <tr>
                  <th colSpan={4} className="text-left pt-2.5 pb-1 px-2 text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted">
                    {s.label}
                  </th>
                </tr>
                {cf.lines
                  .filter((l) => l.section === s.key)
                  .map((l) => (
                    <tr key={l.label} className="border-t border-line/60">
                      <th scope="row" className="text-left font-normal py-[4px] pl-5 pr-3">
                        {l.label}
                      </th>
                      {cell(l.value)}
                      {cell(pyLine(l.label))}
                      {cell(diff(l.value, pyLine(l.label)), true)}
                    </tr>
                  ))}
                <tr className="bg-soft font-bold border-y border-line">
                  <th scope="row" className="text-left py-[4px] px-2 [font-weight:inherit]">
                    Net cash from {s.label.toLowerCase()}
                  </th>
                  {cell(sectionTotal(cf, s.key))}
                  {cell(sectionTotal(pyCf, s.key))}
                  {cell(diff(sectionTotal(cf, s.key), sectionTotal(pyCf, s.key)), true)}
                </tr>
              </Fragment>
            ))}
            {(
              [
                ['Net change in cash', (c?: CashFlow) => (c ? c.closing - c.opening : null)],
                ['Opening cash', (c?: CashFlow) => c?.opening ?? null],
                ['Closing cash', (c?: CashFlow) => c?.closing ?? null],
              ] as const
            ).map(([label, get]) => (
              <tr key={label} className={label === 'Closing cash' ? 'bg-brand-soft font-bold border-t-2 border-ink' : 'font-semibold border-t border-line'}>
                <th scope="row" className="text-left py-[4px] px-2 [font-weight:inherit]">
                  {label}
                </th>
                {cell(get(cf))}
                {cell(get(pyCf))}
                {cell(diff(get(cf), get(pyCf)), true)}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function LiquidityView({
  w,
  months,
  quarters,
  monthly,
  quarterly,
}: {
  w: ReturnType<typeof useFinancialWindow>;
  months: string[];
  quarters: { name: string; close: string; open: string }[];
  monthly: Record<string, unknown>[];
  quarterly: Record<string, unknown>[];
}) {
  const ks = months.map((l) => bsKpis(w.kpiAt(l)));
  const labels = months.map((l) => w.periodText(l).replace(/^FY(\d{2})(\d{2}) /, 'FY$2 '));
  const opexAt = (l: string) => num(monthly.find((r) => r.YearMonthDefaultAll === l)?.opex);
  // Months of operating expenses the cash balance covers.
  const coverage = months.map((l, i) => {
    const o = opexAt(l);
    return ks[i] && o ? ratioOf(ks[i]!.cash, Math.abs(o)) : null;
  });
  const qFlows = quarters.map((q) => {
    const p = quarterly.find((r) => r.YearMonthDefaultAll === q.close);
    const a = w.snapshot(q.open);
    const b = w.snapshot(q.close);
    return a && b && p ? cashFlow(a, b, num(p.ni) ?? 0, num(p.da) ?? 0) : undefined;
  });
  const k = bsKpis(w.kpiAt(w.win?.cur.close));
  const kp = bsKpis(w.kpiAt(w.win?.py.close));
  const lastCov = coverage.at(-1);
  const lines: string[] = [];
  if (k) {
    lines.push(`Cash of **${money(k.cash)}** against current liabilities of ${money(k.currentLiabilities)}; net debt **${money(k.netDebt)}**.`);
    if (k.currentRatio !== null) lines.push(`Current ratio **${k.currentRatio.toFixed(2)}x**${k.quickRatio !== null ? `, quick ratio ${k.quickRatio.toFixed(2)}x` : ''}${kp?.currentRatio != null ? ` (PY ${kp.currentRatio.toFixed(2)}x)` : ''}.`);
    if (lastCov != null) lines.push(`Cash covers **${lastCov.toFixed(1)} months** of operating expenses.`);
    const last = qFlows.at(-1);
    if (last) lines.push(`Free cash flow in ${quarters.at(-1)!.name} was **${money(last.freeCashFlow)}**.`);
  }
  const mix = (x: ReturnType<typeof bsKpis>) =>
    x
      ? [
          {
            label: 'Current assets',
            segments: [
              { label: 'Cash', value: x.cash, color: ACTUAL },
              { label: 'Receivables', value: x.ar, color: '#5C7A99' },
              { label: 'Inventory', value: x.inventory, color: '#8FA6BF' },
              { label: 'Other', value: x.currentAssets - x.cash - x.ar - x.inventory, color: '#C3CFDC' },
            ],
          },
          {
            label: 'Current liabilities',
            segments: [
              { label: 'Payables', value: x.ap, color: '#B8793F' },
              { label: 'Other', value: x.currentLiabilities - x.ap, color: '#D9A66F' },
            ],
          },
        ]
      : [];
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 lg:grid-cols-3">
        <Card title="CFO Summary">
          <Commentary
            scope={`balances at **${w.periodText(w.win?.cur.close)}** compared with PY at ${w.periodText(w.win?.py.close)}; the trend charts show the last 12 month-ends and 4 quarters whatever the Time Displayed`}
            lines={lines.length ? lines : ['No balance-sheet data for this scope.']}
          />
        </Card>
        <Card title="Cash & Net Debt" note="last 12 month-ends">
          <TrendLine
            labels={labels}
            format={(v) => formatKind('currency', v)}
            axisFormat={(v) => axisLabel('currency', v)}
            series={[
              { name: 'Cash', color: ACTUAL, values: ks.map((x) => x?.cash ?? null) },
              { name: 'Net debt', color: '#C25C5C', values: ks.map((x) => x?.netDebt ?? null) },
            ]}
          />
        </Card>
        <Card title="Current & Quick Ratio" note="last 12 month-ends">
          <TrendLine
            labels={labels}
            format={(v) => formatKind('ratio', v)}
            axisFormat={(v) => axisLabel('ratio', v)}
            series={[
              { name: 'Current', color: ACTUAL, values: ks.map((x) => x?.currentRatio ?? null) },
              { name: 'Quick', color: PRIOR, values: ks.map((x) => x?.quickRatio ?? null) },
            ]}
          />
        </Card>
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        <Card title="Free Cash Flow & Net Debt" note="by quarter (quarter-end net debt)">
          <GroupedBars
            categories={quarters.map((q) => q.name)}
            series={[
              { name: 'Free cash flow', color: ACTUAL, values: qFlows.map((f) => f?.freeCashFlow ?? null) },
              { name: 'Net debt', color: '#E0B07F', values: quarters.map((q) => bsKpis(w.kpiAt(q.close))?.netDebt ?? null) },
            ]}
          />
        </Card>
        <Card title="OPEX Coverage" note="months of operating expenses covered by cash">
          <TrendLine
            labels={labels}
            format={(v) => `${v.toFixed(1)} mo`}
            axisFormat={(v) => `${Math.round(v * 10) / 10}`}
            series={[{ name: 'Months', color: ACTUAL, values: coverage }]}
          />
        </Card>
        <Card title="Liquidity Position" note="current assets vs current liabilities">
          <Composition
            height={250}
            width={400}
            groups={[
              ...(kp ? [{ name: `${w.periodText(w.win?.py.close)} (PY)`, columns: mix(kp) }] : []),
              ...(k ? [{ name: `${w.periodText(w.win?.cur.close)}`, columns: mix(k) }] : []),
            ]}
          />
        </Card>
      </div>
      <p className="text-[10.5px] text-muted">Cash flows are derived from balance-sheet movements (see ? for the method).</p>
    </div>
  );
}
