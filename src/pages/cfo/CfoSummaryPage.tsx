import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { HWaterfall } from '@/components/cfo/charts';
import { AutoIcon } from '@/components/modern/icons';
import { SECTIONS, type NavSection } from '@/components/navigation';
import { Busy, Card, Commentary, Guard, MiniKpi, PageHeader } from '@/components/cfo/ui';
import { CFO_SUMMARY_HELP } from '@/components/help/pageDefinitions';
import { ReportLayout } from '@/components/ReportLayout';
import { SlicerPanel } from '@/components/slicers/SlicerPanel';
import { useTheme } from '@/hooks/useTheme';
import { useReport } from '@/hooks/ReportContext';
import { useDax } from '@/hooks/useDax';
import { num, useFinancialWindow } from '@/hooks/useFinancialWindow';
import { compare, fmtKind, money, samePlan, type Kind } from '@/lib/finance';
import {
  assetBridge,
  assetMix,
  balanceCommentary,
  bsKpis,
  cashCommentary,
  cfLabel,
  incomeCommentary,
  pnlBreakdown,
  ratioOf,
} from '@/services/cfo/calc';
import { pnlLinesQuery } from '@/services/cfo/dax';

export function CfoSummaryPage() {
  const { resetKey } = useReport();
  return <Content key={resetKey} />;
}

function Column({ title, section, children }: { title: string; section: NavSection['key']; children: ReactNode }) {
  const { ui } = useTheme();
  // The heading opens the statement's section of the app (its first page, as in the navigation).
  const to = SECTIONS.find((s) => s.key === section)?.groups[0]?.pages[0]?.to ?? '/';
  return (
    // Side by side (xl), each column spans the same four rows (heading, KPIs, chart, commentary) of the parent grid,
    // so the tiles, the three charts and the three narratives line up across statements.
    <div className="flex flex-col gap-3 min-w-0 xl:grid xl:grid-rows-subgrid xl:row-span-4">
      {ui === 'modern' ? (
        <h2 className="px-1 pt-1 text-[17px] font-bold text-ink tracking-[-0.01em]">
          <Link to={to} title={`Open ${title}`} className="group inline-flex items-center gap-2.5 hover:underline underline-offset-4">
            <AutoIcon title={title} size="sm" />
            {title}
            <span aria-hidden className="text-muted font-normal group-hover:text-ink">›</span>
          </Link>
        </h2>
      ) : (
        <h2 className="rounded-lg bg-ink text-white text-center text-[13px] font-bold tracking-wide border-b-[3px] border-brand">
          <Link to={to} title={`Open ${title}`} className="block py-1.5 hover:underline underline-offset-4">
            {title} <span aria-hidden className="font-normal opacity-70">›</span>
          </Link>
        </h2>
      )}
      {children}
    </div>
  );
}

/**
 * CFO Executive Summary: the three statements side by side — KPI tiles
 * against budget / prior year / opening balance, a waterfall for each, and
 * commentary generated from the figures.
 */
function Content() {
  const { filters, time } = useReport();
  const w = useFinancialWindow();
  const { win, cur, py, cf, pyCf } = w;
  const lines = useDax(win ? pnlLinesQuery(filters, win.cur.close, time) : null);
  const p = lines.rows ? pnlBreakdown(lines.rows) : undefined;

  const k = bsKpis(w.kpiAt(win?.cur.close));
  const ko = bsKpis(w.kpiAt(win?.cur.open));
  const kp = bsKpis(w.kpiAt(win?.py.close));
  const sClose = w.snapshot(win?.cur.close);
  const sOpen = w.snapshot(win?.cur.open);
  const bridge = k && ko && sClose && sOpen ? assetBridge(assetMix(ko, sOpen), assetMix(k, sClose)) : undefined;

  const cashRatio = (x?: typeof k) => (x ? ratioOf(x.cash, x.currentLiabilities) : null);
  const debtToAssets = (x?: typeof k) => (x ? ratioOf(x.totalDebt, x.totalAssets) : null);

  const pnlKpi = (title: string, key: 'rev' | 'gp' | 'ebitda' | 'ni', bKey: string, pKey: string) => {
    const v = num(cur?.[key]);
    return (
      <MiniKpi
        compact
        key={title}
        title={title}
        value={money(v)}
        negative={v !== null && v < 0}
        comparisons={[
          compare('vs Bgt', v, num(cur?.[bKey]), 'money', { pct: true }),
          // Plan only when it differs from budget.
          ...(samePlan(num(cur?.[bKey]), num(cur?.[pKey])) ? [] : [compare('vs Plan', v, num(cur?.[pKey]), 'money', { pct: true })]),
          compare(`vs ${w.pyLabel}`, v, num(py?.[key]), 'money', { pct: true }),
        ]}
      />
    );
  };
  const bsKpi = (title: string, get: (x?: typeof k) => number | null | undefined, lowerIsBetter?: boolean, kind: Kind = 'ratio') => (
    <MiniKpi
      compact
      key={title}
      title={title}
      value={fmtKind(kind, get(k))}
      comparisons={[compare(`vs. ${w.openName}`, get(k), get(ko), kind, { lowerIsBetter }), compare('vs PY', get(k), get(kp), kind, { lowerIsBetter })]}
    />
  );
  const cfKpi = (title: string, get: (c?: typeof cf) => number | undefined) => {
    const v = get(cf);
    return <MiniKpi compact key={title} title={title} value={money(v)} negative={v !== undefined && v < 0} comparisons={[compare(`vs ${w.pyLabel}`, v, get(pyCf), 'money')]} />;
  };

  return (
    <ReportLayout title="CFO Executive Summary" help={CFO_SUMMARY_HELP}>
      <SlicerPanel />
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden flex flex-col gap-3 pr-1">
        <Busy value={w.loading || lines.loading}>
        <PageHeader
          title="Executive Summary"
          subtitle={`Financial variance, trends & key drivers · ${w.rangeText}`}
          header={w.header}
          loading={w.loading || lines.loading}
        />
        <Guard states={[...w.states, lines]}>
          <div className="grid gap-3 xl:grid-cols-3">
            <Column title="Income Statement" section="income">
              <div className="grid grid-cols-2 auto-rows-fr gap-2 h-full">
                {pnlKpi('Revenue', 'rev', 'bRev', 'pRev')}
                {pnlKpi('Gross Profit', 'gp', 'bGp', 'pGp')}
                {pnlKpi('EBITDA', 'ebitda', 'bEbitda', 'pEbitda')}
                {pnlKpi('Net Income', 'ni', 'bNi', 'pNi')}
              </div>
              <Card className="h-full" title="Profit build" note={`${time} · revenue to net income`} link={{ to: '/pnl', label: 'Matrix' }}>
                {p && (
                  <HWaterfall
                    steps={[
                      { label: 'Revenue', value: p.rev, total: true },
                      { label: 'Cost of sales', value: p.cogs },
                      { label: 'Gross profit', value: p.gp, total: true },
                      { label: 'Operating expenses', value: p.opex },
                      { label: 'Marketing', value: p.mkt },
                      { label: 'General & admin.', value: p.ga },
                      { label: 'EBITDA', value: p.ebitda, total: true },
                      { label: 'D&A', value: p.da },
                      { label: 'Operating income', value: p.oi, total: true },
                      { label: 'Other income', value: p.otherIncome },
                      { label: 'Interest & financing', value: p.interest },
                      { label: 'Profit before tax', value: p.nibt, total: true },
                      { label: 'Income taxes', value: p.tax },
                      { label: 'Net income', value: p.ni, total: true },
                    ]}
                  />
                )}
              </Card>
              <Card className="h-full" title="Commentary">
                <Commentary
                  scope={`the income statement for ${w.scopeText}, and with budget and plan for the same months`}
                  lines={incomeCommentary({
                    rev: num(cur?.rev) ?? 0,
                    bRev: num(cur?.bRev),
                    pRev: num(cur?.pRev),
                    pNi: num(cur?.pNi),
                    pyRev: num(py?.rev),
                    gp: num(cur?.gp) ?? 0,
                    bGp: num(cur?.bGp),
                    ebitda: num(cur?.ebitda) ?? 0,
                    bEbitda: num(cur?.bEbitda),
                    ni: num(cur?.ni) ?? 0,
                    bNi: num(cur?.bNi),
                  })}
                />
              </Card>
            </Column>

            <Column title="Balance Sheet" section="balance">
              <div className="grid grid-cols-2 auto-rows-fr gap-2 h-full">
                {bsKpi('Current Ratio', (x) => x?.currentRatio)}
                {bsKpi('Cash Ratio', cashRatio)}
                {bsKpi('Debt to Equity', (x) => x?.debtToEquity, true)}
                {bsKpi('Debt to Assets', debtToAssets, true, 'pct')}
              </div>
              <Card className="h-full" title="Total assets bridge" note={`${w.periodText(win?.cur.open)} → ${w.periodText(win?.cur.close)}`} link={{ to: '/cfo/balance-sheet', label: 'Analysis' }}>
                {bridge && (
                  <HWaterfall
                    steps={[
                      { label: 'Opening total assets', value: bridge.opening, total: true },
                      ...bridge.steps,
                      { label: 'Closing total assets', value: bridge.closing, total: true },
                    ]}
                  />
                )}
              </Card>
              <Card className="h-full" title="Commentary">{k && <Commentary scope={w.balanceScopeText} lines={balanceCommentary(k, ko)} />}</Card>
            </Column>

            <Column title="Cash Flow" section="cash">
              <div className="grid grid-cols-2 auto-rows-fr gap-2 h-full">
                {cfKpi('Free Cash Flow', (c) => c?.freeCashFlow)}
                {cfKpi('CF Operating', (c) => c?.operating)}
                {cfKpi('CF Investing', (c) => c?.investing)}
                {cfKpi('CF Financing', (c) => c?.financing)}
              </div>
              <Card className="h-full" title="Cash movement" note={`${w.openingText} → ${w.periodText(win?.cur.close)} · derived from the balance sheet`} link={{ to: '/cfo/cash-flow', label: 'Analysis' }}>
                {cf && (
                  <HWaterfall
                    steps={[
                      { label: 'Opening cash', value: cf.opening, total: true },
                      ...cf.lines.filter((l) => Math.abs(l.value) >= 0.5).map((l) => ({ label: cfLabel(l.label), value: l.value })),
                      { label: 'Closing cash', value: cf.closing, total: true },
                    ]}
                  />
                )}
              </Card>
              <Card className="h-full" title="Commentary">{cf && <Commentary scope={`cash flow for ${w.scopeText}, derived from the balance sheet`} lines={cashCommentary(cf, num(cur?.ebitda))} />}</Card>
            </Column>
          </div>
        </Guard>
        </Busy>
      </main>
    </ReportLayout>
  );
}
