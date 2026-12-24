import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';

import { Composition, PairBars, type Segment } from '@/components/cfo/charts';
import { Busy, Card, Commentary, Guard, MiniKpi, PageHeader } from '@/components/cfo/ui';
import { Waterfall } from '@/components/charts/Waterfall';
import { FinancialMatrix } from '@/components/FinancialMatrix';
import { BS_ANALYSIS_HELP } from '@/components/help/pageDefinitions';
import { ReportLayout } from '@/components/ReportLayout';
import { SlicerPanel } from '@/components/slicers/SlicerPanel';
import { useReport } from '@/hooks/ReportContext';
import { useDax } from '@/hooks/useDax';
import { useElementWidth } from '@/hooks/useElementWidth';
import { num, useFinancialWindow } from '@/hooks/useFinancialWindow';
import { compare, fmtKind, type Kind } from '@/lib/finance';
import { assetBridge, assetMix, balanceCommentary, bsKpis, dupont, fundingMix, ratioOf, roeBridge, type BsKpis, type Dupont } from '@/services/cfo/calc';
import type { MatrixColumns } from '@/services/financials/dax';
import { r12Query } from '@/services/scorecard/dax';

export function BsAnalysisPage() {
  const { resetKey } = useReport();
  return <Content key={resetKey} />;
}

/** The four views are pages of the Balance Sheet section (tabs beside the page title), one route each. */
const TAB_BY_PATH: Record<string, Tab> = {
  '/cfo/balance-sheet/strength': 'Strength',
  '/cfo/balance-sheet/composition': 'Composition',
  '/cfo/balance-sheet/roe': 'Return on Equity',
};
type Tab = 'Overview' | 'Strength' | 'Composition' | 'Return on Equity';
const ASSET_COLORS = { cash: '#3A506B', ar: '#5C7A99', inventory: '#8FA6BF', otherCurrent: '#C3CFDC', ppe: '#9A9891', otherNonCurrent: '#D8D6CE' };
const FUND_COLORS = { ap: '#B8793F', otherCurrent: '#D9A66F', nonCurrent: '#EBCFAE', equity: '#F3DE8E' };

/**
 * Balance Sheet analysis — actual vs opening balance vs prior year, in four
 * views: key ratios with a total-assets bridge and the statement; opening vs
 * current for the balance-sheet strength measures; composition of assets and
 * funding; and return on equity (DuPont) with its movement.
 */
function Content() {
  const { filters, time } = useReport();
  const tab: Tab = TAB_BY_PATH[useLocation().pathname] ?? 'Overview';
  const w = useFinancialWindow();
  const { win } = w;
  const labels = win ? [win.cur.close, ...(win.cur.open ? [win.cur.open] : []), ...(win.py.close ? [win.py.close] : [])] : [];
  const r12 = useDax(labels.length ? r12Query(filters, labels) : null);

  const k = bsKpis(w.kpiAt(win?.cur.close));
  const ko = bsKpis(w.kpiAt(win?.cur.open));
  const kp = bsKpis(w.kpiAt(win?.py.close));
  // "FY2027 Opening" (YTD) or the window's first period, "FY2026 P03 Opening".
  const openText = w.openName;
  const closeText = w.periodText(win?.cur.close);
  const pyText = w.periodText(win?.py.close);

  return (
    <ReportLayout title="Balance Sheet Analysis" help={BS_ANALYSIS_HELP}>
      <SlicerPanel />
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden flex flex-col gap-3 pr-1">
        <Busy value={w.loading || r12.loading}>
        <PageHeader
          title={tab}
          subtitle={`actual (${closeText}) vs ${openText} balance vs prior year (${pyText}) · opening per Time Displayed: ${time}`}
          header={w.header}
          loading={w.loading || r12.loading}
        />
        <Guard states={[...w.states, r12]}>
          {k && tab === 'Overview' && (
            <AnalysisView k={k} ko={ko} kp={kp} w={w} labels={{ close: win!.cur.close, open: win?.cur.open, py: win?.py.close }} texts={{ openText, closeText, pyText }} />
          )}
          {k && tab === 'Strength' && <StrengthView k={k} ko={ko} openText={openText} closeText={closeText} scope={w.balanceScopeText} />}
          {k && tab === 'Composition' && (
            <Card title="Balance Sheet Composition" note="assets vs liabilities + equity at each date">
              <Composition
                groups={[
                  ...(kp && w.snapshot(win?.py.close) ? [{ name: `${pyText} (PY)`, k: kp, s: w.snapshot(win?.py.close)! }] : []),
                  ...(ko && w.snapshot(win?.cur.open) ? [{ name: openText, k: ko, s: w.snapshot(win?.cur.open)! }] : []),
                  ...(w.snapshot(win?.cur.close) ? [{ name: `${closeText} (current)`, k, s: w.snapshot(win?.cur.close)! }] : []),
                ].map((g) => ({
                  name: g.name,
                  columns: [
                    { label: 'Assets', segments: assetSegments(assetMix(g.k, g.s)) },
                    { label: 'Liabilities + Equity', segments: fundSegments(fundingMix(g.k)) },
                  ],
                }))}
                height={340}
              />
            </Card>
          )}
          {k && tab === 'Return on Equity' && <RoeView w={w} k={k} ko={ko} kp={kp} r12={r12.rows ?? []} texts={{ openText, closeText, pyText }} />}
        </Guard>
        </Busy>
      </main>
    </ReportLayout>
  );
}

function assetSegments(m: ReturnType<typeof assetMix>): Segment[] {
  return [
    { label: 'Cash', value: m.cash, color: ASSET_COLORS.cash },
    { label: 'Receivables', value: m.ar, color: ASSET_COLORS.ar },
    { label: 'Inventory', value: m.inventory, color: ASSET_COLORS.inventory },
    { label: 'Other current', value: m.otherCurrent, color: ASSET_COLORS.otherCurrent },
    { label: 'PP&E', value: m.ppe, color: ASSET_COLORS.ppe },
    { label: 'Investments & other', value: m.otherNonCurrent, color: ASSET_COLORS.otherNonCurrent },
  ];
}

function fundSegments(m: ReturnType<typeof fundingMix>): Segment[] {
  return [
    { label: 'Payables', value: m.ap, color: FUND_COLORS.ap },
    { label: 'Other current liab.', value: m.otherCurrent, color: FUND_COLORS.otherCurrent },
    { label: 'Non-current liab.', value: m.nonCurrent, color: FUND_COLORS.nonCurrent },
    { label: 'Equity', value: m.equity, color: FUND_COLORS.equity },
  ];
}

function kpiTile(
  title: string,
  get: (x?: BsKpis) => number | null | undefined,
  k: BsKpis,
  ko: BsKpis | undefined,
  kp: BsKpis | undefined,
  openName: string,
  kind: Kind = 'ratio',
  lowerIsBetter = false
) {
  return (
    <MiniKpi
      key={title}
      title={title}
      value={fmtKind(kind, get(k))}
      comparisons={[compare(`vs. ${openName}`, get(k), get(ko), kind, { lowerIsBetter }), compare('vs PY', get(k), get(kp), kind, { lowerIsBetter })]}
    />
  );
}

const cashRatio = (x?: BsKpis) => (x ? ratioOf(x.cash, x.currentLiabilities) : null);
const debtToAssets = (x?: BsKpis) => (x ? ratioOf(x.totalDebt, x.totalAssets) : null);

/** Balance at another date, for the matrix columns. */
const at = (label: string) => `CALCULATE([Act (Balance Sheet)], TREATAS({"${label.replace(/"/g, '""')}"}, DATE_FISCALPERIOD[YearMonthDefaultAll]))`;

/** Actual · Opening · vs Opening · PY · vs PY, as matrix columns (the matrix supplies rows, drill and side totals). */
function statementColumns(open: string | undefined, py: string | undefined, texts: { openText: string; pyText: string }): MatrixColumns {
  const act = '[Act (Balance Sheet)]';
  return {
    measures: [
      { label: 'Actual', ref: act },
      ...(open
        ? [
            { label: texts.openText, ref: at(open) },
            { label: `vs. ${texts.openText}`, ref: `${act} - ${at(open)}` },
          ]
        : []),
      ...(py
        ? [
            { label: `PY ${texts.pyText}`, ref: at(py) },
            { label: 'vs PY', ref: `${act} - ${at(py)}` },
          ]
        : []),
    ],
  };
}

function AnalysisView({
  k,
  ko,
  kp,
  w,
  labels,
  texts,
}: {
  k: BsKpis;
  ko?: BsKpis;
  kp?: BsKpis;
  w: ReturnType<typeof useFinancialWindow>;
  labels: { close: string; open?: string; py?: string };
  texts: { openText: string; closeText: string; pyText: string };
}) {
  const sClose = w.snapshot(labels.close);
  const sOpen = w.snapshot(labels.open);
  const bridge = ko && sClose && sOpen ? assetBridge(assetMix(ko, sOpen), assetMix(k, sClose)) : undefined;
  const { filters } = useReport();
  const { openText, pyText } = texts;
  const columns = useMemo(() => statementColumns(labels.open, labels.py, { openText, pyText }), [labels.open, labels.py, openText, pyText]);
  const chart = useElementWidth();
  // Side by side, the balance sheet takes its full width (no sideways scroll); the summary, KPIs and chart stack in the rest.
  return (
    <div className="grid gap-3 min-[1900px]:grid-cols-[minmax(440px,1fr)_auto]">
      <div className="flex flex-col gap-3 min-w-0">
        <div className="grid gap-3 lg:max-[1899px]:grid-cols-[1fr_1.4fr]">
          <Card title="CFO Summary">
            <Commentary scope={w.balanceScopeText} lines={balanceCommentary(k, ko)} />
          </Card>
          <div className="grid grid-cols-2 gap-2">
            {kpiTile('Current Ratio', (x) => x?.currentRatio, k, ko, kp, openText)}
            {kpiTile('Cash Ratio', cashRatio, k, ko, kp, openText)}
            {kpiTile('Debt to Equity', (x) => x?.debtToEquity, k, ko, kp, openText, 'ratio', true)}
            {kpiTile('Debt to Assets', debtToAssets, k, ko, kp, openText, 'pct', true)}
          </div>
        </div>
        <Card title="Balance Sheet Contribution" note={`total assets, ${texts.openText} → ${texts.closeText}`}>
          <div ref={chart.ref}>
          {bridge && chart.width > 0 && (
            <Waterfall
              height={260}
              width={chart.width}
              textSize={11}
              steps={[
                { key: 'open', label: texts.openText, value: bridge.opening, total: true, selectable: false },
                ...bridge.steps.map((s) => ({ key: s.label, label: s.label, value: s.value, selectable: false })),
                { key: 'close', label: 'Closing', value: bridge.closing, total: true, selectable: false },
              ]}
            />
          )}
          </div>
        </Card>
      </div>
      <Card title="Balance Sheet" note={`actual vs ${texts.openText} vs PY (${texts.pyText}) · expand any line`} link={{ to: '/bs', label: 'Matrix' }}>
        <div className="rounded-md border border-line">
          <FinancialMatrix statement="bs" view="Summary View" columns={columns} filters={filters} hideZeroRows />
        </div>
      </Card>
    </div>
  );
}

function StrengthView({ k, ko, openText, closeText, scope }: { k: BsKpis; ko?: BsKpis; openText: string; closeText: string; scope: string }) {
  const items: { title: string; get: (x: BsKpis) => number; lowerIsBetter?: boolean }[] = [
    { title: 'Accounts Receivable', get: (x) => x.ar, lowerIsBetter: true },
    { title: 'Cash', get: (x) => x.cash },
    { title: 'Total Debt', get: (x) => x.totalDebt, lowerIsBetter: true },
    { title: 'Equity', get: (x) => x.equity },
    { title: 'Working Capital', get: (x) => x.workingCapital },
  ];
  const lines = balanceCommentary(k, ko);
  if (ko) {
    const pct = (a: number, b: number) => (b ? `${Math.abs(((a - b) / Math.abs(b)) * 100).toFixed(1)}%` : 'n/a');
    lines.push(
      `Cash ${k.cash >= ko.cash ? 'up' : 'down'} ${pct(k.cash, ko.cash)}, working capital ${k.workingCapital >= ko.workingCapital ? 'up' : 'down'} ${pct(k.workingCapital, ko.workingCapital)}, total debt ${k.totalDebt <= ko.totalDebt ? 'down' : 'up'} ${pct(k.totalDebt, ko.totalDebt)}.`
    );
  }
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      <Card title="CFO Summary">
        <Commentary scope={scope} lines={lines} />
      </Card>
      {items.map((it) => (
        <Card key={it.title} title={it.title} note={`${openText} vs current`}>
          <PairBars open={ko ? it.get(ko) : null} close={it.get(k)} openLabel={openText} closeLabel={`Current ${closeText}`} lowerIsBetter={it.lowerIsBetter} />
        </Card>
      ))}
    </div>
  );
}

function RoeView({
  w,
  k,
  ko,
  kp,
  r12,
  texts,
}: {
  w: ReturnType<typeof useFinancialWindow>;
  k: BsKpis;
  ko?: BsKpis;
  kp?: BsKpis;
  r12: Record<string, unknown>[];
  texts: { openText: string; closeText: string; pyText: string };
}) {
  const at = (label?: string) => r12.find((r) => r.YearMonthDefaultAll === label);
  const d = (label: string | undefined, x?: BsKpis): Dupont | undefined => {
    const r = at(label);
    return r && x ? dupont(num(r.ni12) ?? 0, num(r.rev12) ?? 0, x.totalAssets, x.equity) : undefined;
  };
  const cur = d(w.win?.cur.close, k);
  const open = d(w.win?.cur.open, ko);
  const py = d(w.win?.py.close, kp);
  const bridge = open && cur ? roeBridge(open, cur) : undefined;
  const movementChart = useElementWidth();
  const pctFmt = (v: number) => `${v < 0 ? '(' : ''}${Math.abs(v * 100).toFixed(2)}%${v < 0 ? ')' : ''}`;
  const tile = (title: string, key: keyof Dupont, kind: Kind) => (
    <MiniKpi
      title={title}
      value={fmtKind(kind, cur?.[key])}
      comparisons={[compare(`vs. ${texts.openText}`, cur?.[key], open?.[key], kind), compare('vs PY', cur?.[key], py?.[key], kind)]}
    />
  );
  const op = (s: string) => (
    <span aria-hidden data-roe-operator className="self-center text-2xl font-light text-muted">
      {s}
    </span>
  );
  const lines: string[] = [];
  if (cur?.roe !== null && cur?.roe !== undefined) {
    lines.push(`Return on equity (rolling 12 months) is **${fmtKind('pct', cur.roe)}**${open?.roe != null ? `, from ${fmtKind('pct', open.roe)} at the ${texts.openText.replace('Opening', 'opening balance')}` : ''}.`);
    if (bridge) {
      const parts = [
        ['net margin', bridge.margin],
        ['asset turnover', bridge.turnover],
        ['financial leverage', bridge.leverage],
      ] as const;
      const main = [...parts].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
      lines.push(`The largest driver is **${main[0]}**, contributing ${main[1] >= 0 ? '+' : '−'}${Math.abs(main[1] * 100).toFixed(2)} points.`);
      lines.push(`Margin ${bridge.margin >= 0 ? '+' : '−'}${Math.abs(bridge.margin * 100).toFixed(2)} pts, turnover ${bridge.turnover >= 0 ? '+' : '−'}${Math.abs(bridge.turnover * 100).toFixed(2)} pts, leverage ${bridge.leverage >= 0 ? '+' : '−'}${Math.abs(bridge.leverage * 100).toFixed(2)} pts.`);
    }
  }
  return (
    <div data-roe-layout className="flex flex-col gap-3 min-w-0">
      <p data-roe-formula className="text-[11px] text-muted leading-snug">ROE = net margin × asset turnover × financial leverage</p>
      <div data-roe-grid className="grid gap-2 items-stretch">
        {tile('Return on Equity', 'roe', 'pct')}
        {op('=')}
        {tile('Net Margin', 'margin', 'pct')}
        {op('×')}
        {tile('Asset Turnover', 'turnover', 'ratio')}
        {op('×')}
        {tile('Financial Leverage', 'leverage', 'ratio')}
      </div>
      <div className="grid gap-3 lg:grid-cols-[1fr_1.4fr]">
        <Card title="CFO Summary" note="rolling 12 months net income and revenue">
          <Commentary
            scope={`return on equity, net margin and asset turnover over the **rolling 12 months to ${texts.closeText}** whatever the Time Displayed; balances at ${texts.closeText} vs the ${texts.openText.replace('Opening', 'opening balance')}`}
            lines={lines.length ? lines : ['Not enough data for this scope.']}
          />
        </Card>
        <Card title="ROE Movement" note={`${texts.openText} → ${texts.closeText}`}>
          <div ref={movementChart.ref} className="min-w-0">
          {bridge ? (
            movementChart.width > 0 && <Waterfall
              height={220}
              width={Math.min(movementChart.width, 520)}
              textSize={movementChart.width < 500 ? 10 : 8.5}
              format={pctFmt}
              axisFormat={(v) => `${Math.round(v * 1000) / 10}%`}
              steps={[
                { key: 'open', label: 'Opening ROE', value: bridge.opening, total: true, selectable: false },
                { key: 'margin', label: 'Margin impact', value: bridge.margin, selectable: false },
                { key: 'turnover', label: 'Turnover impact', value: bridge.turnover, selectable: false },
                { key: 'leverage', label: 'Leverage impact', value: bridge.leverage, selectable: false },
                { key: 'close', label: 'Closing ROE', value: bridge.closing, total: true, selectable: false },
              ]}
            />
          ) : (
            <p className="text-xs text-muted">Opening balance not available.</p>
          )}
          </div>
        </Card>
      </div>
    </div>
  );
}

