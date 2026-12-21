import type { ReactNode } from 'react';

import { Busy, Card, Delta, Guard, ModernKpi, PageHeader, TileLabel } from '@/components/cfo/ui';
import { InfoTip } from '@/components/help/InfoTip';
import { MetricLabel } from '@/components/help/MetricInfo';
import { SCORECARD_HELP } from '@/components/help/pageDefinitions';
import { ReportLayout } from '@/components/ReportLayout';
import { SlicerPanel } from '@/components/slicers/SlicerPanel';
import { useReport } from '@/hooks/ReportContext';
import { useTheme } from '@/hooks/useTheme';
import { num, useFinancialWindow } from '@/hooks/useFinancialWindow';
import { fmtDelta, fmtKind, fmtPct, money, samePlan, type Kind } from '@/lib/finance';
import { ratio, type CashFlow } from '@/services/scorecard/calc';

/** One page, remounted on Reset like the others. */
export function ScorecardPage() {
  const { resetKey } = useReport();
  return <ScorecardContent key={resetKey} />;
}

/**
 * Financial Scorecard: headline P&L against budget, closing cash, and four
 * panels (margins, cash, efficiency, solvency) with a cash bridge from
 * opening to closing cash — for the slicers' scope and Time Displayed.
 */
function ScorecardContent() {
  const { win, header, cur, py, cf, pyCf, kpiAt, states, loading, periodText, rangeText, openingText, cashRangeText, pyLabel } = useFinancialWindow();
  const kpi = kpiAt(win?.cur.close);
  const pyKpi = kpiAt(win?.py.close);
  // Modern names the page in its top bar, so the context card leads with the window instead.
  const { ui } = useTheme();
  const abbreviations = (
    <>
      Bgt = budget, Plan = plan (P&amp;L lines and margins; Plan is left out where it equals Budget) · {pyLabel} = same window last year (P&amp;L tiles and cash flow) · PY = same
      date last year (balance-sheet ratios; the model has no balance-sheet budget)
    </>
  );

  return (
    <ReportLayout title="Financial Scorecard" help={SCORECARD_HELP}>
      <SlicerPanel />

      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden flex flex-col gap-3 pr-1">
        <Busy value={loading}>
        <PageHeader
          title={ui === 'modern' ? '' : 'Financial Scorecard'}
          subtitle={rangeText}
          header={header}
          loading={loading}
        />

        <Guard states={states}>
          {!win ? (
            <p className="text-sm text-gray-500 p-4">The As Of period isn’t in the period list.</p>
          ) : (
            <>
              <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
                <Tile title="Revenue" value={num(cur?.rev)} target={num(cur?.bRev)} plan={num(cur?.pRev)} prior={num(py?.rev)} priorLabel={pyLabel} />
                <Tile title="Gross Profit" value={num(cur?.gp)} target={num(cur?.bGp)} plan={num(cur?.pGp)} prior={num(py?.gp)} priorLabel={pyLabel} />
                <Tile title="EBITDA" value={num(cur?.ebitda)} target={num(cur?.bEbitda)} plan={num(cur?.pEbitda)} prior={num(py?.ebitda)} priorLabel={pyLabel} />
                <Tile title="Net Income" value={num(cur?.ni)} target={num(cur?.bNi)} plan={num(cur?.pNi)} prior={num(py?.ni)} priorLabel={pyLabel} />
                {ui === 'modern' ? (
                  <ModernKpi
                    title="Closing Cash"
                    value={money(cf?.closing ?? num(kpi?.cash))}
                    negative={(cf?.closing ?? num(kpi?.cash) ?? 0) < 0}
                    lines={
                      cf
                        ? [{ key: 'open', delta: <Delta v={cf.closing - cf.opening} good={cf.closing >= cf.opening} text={fmtDelta('money', cf.closing - cf.opening)} />, against: `vs opening ${money(cf.opening)}` }]
                        : []
                    }
                  />
                ) : (
                <div className="bg-white rounded-lg border border-line px-4 py-3 min-w-0">
                  <TileLabel>Closing Cash</TileLabel>
                  <p data-kpi-value className="mt-1 text-[24px] leading-tight font-bold tabular-nums">{money(cf?.closing ?? num(kpi?.cash))}</p>
                  {cf && (
                    <p className="mt-1 text-[11px] text-muted">
                      vs. opening {money(cf.opening)} <Delta v={cf.closing - cf.opening} good={cf.closing >= cf.opening} text={fmtDelta('money', cf.closing - cf.opening)} />
                    </p>
                  )}
                </div>
                )}
              </div>
              {ui === 'modern' ? (
                // Modern keeps the key out of the way: one quiet line that opens it.
                <p className="-mt-2 flex items-center gap-1.5 text-[11.5px] text-muted">
                  <InfoTip label="What Bgt, Plan and PY mean" title="Abbreviations">
                    {abbreviations}
                  </InfoTip>
                  Bgt, Plan, {pyLabel} and PY
                </p>
              ) : (
                <p className="-mt-1.5 text-right text-[10.5px] italic text-muted">{abbreviations}</p>
              )}

              <div className="grid gap-3 lg:grid-cols-2">
                <Panel title="Margins" link={{ to: '/pnl', label: 'Income Statement' }}>
                  <Metric label="Gross margin" metric="Gross margin %" v={ratio(num(cur?.gp), num(cur?.rev))} t={ratio(num(cur?.bGp), num(cur?.bRev))} tLabel="Bgt" {...planRatio(ratio(num(cur?.bGp), num(cur?.bRev)), ratio(num(cur?.pGp), num(cur?.pRev)))} kind="pct" />
                  <Metric label="EBITDA margin" v={ratio(num(cur?.ebitda), num(cur?.rev))} t={ratio(num(cur?.bEbitda), num(cur?.bRev))} tLabel="Bgt" {...planRatio(ratio(num(cur?.bEbitda), num(cur?.bRev)), ratio(num(cur?.pEbitda), num(cur?.pRev)))} kind="pct" />
                  <Metric label="Net margin" v={ratio(num(cur?.ni), num(cur?.rev))} t={ratio(num(cur?.bNi), num(cur?.bRev))} tLabel="Bgt" {...planRatio(ratio(num(cur?.bNi), num(cur?.bRev)), ratio(num(cur?.pNi), num(cur?.pRev)))} kind="pct" />
                </Panel>
                <Panel title="Cash" note={`${cashRangeText} · derived from the balance sheet`} links={[{ to: '/bs', label: 'Balance Sheet' }, { to: '/cfo/cash-flow', label: 'Cash Flow' }]}>
                  <Metric label="Operating cash flow" v={cf?.operating} t={pyCf?.operating} tLabel={pyLabel} kind="money" />
                  <Metric label="Cash conversion" v={ratio(cf?.operating, num(cur?.ebitda))} t={ratio(pyCf?.operating, num(py?.ebitda))} tLabel={pyLabel} kind="pct" />
                  <Metric label="Free cash flow" v={cf?.freeCashFlow} t={pyCf?.freeCashFlow} tLabel={pyLabel} kind="money" />
                </Panel>
                <Panel title="Efficiency" note="working capital · point in time" link={{ to: '/bs', label: 'Balance Sheet' }}>
                  <Metric label="Cash conversion cycle" v={num(kpi?.ccc)} t={num(pyKpi?.ccc)} kind="days" lowerIsBetter />
                  <Metric label="DSO" v={num(kpi?.dso)} t={num(pyKpi?.dso)} kind="days" lowerIsBetter />
                  <Metric label="DPO" v={num(kpi?.dpo)} t={num(pyKpi?.dpo)} kind="days" />
                </Panel>
                <Panel title="Solvency & Liquidity" note="balance sheet · point in time" link={{ to: '/bs', label: 'Balance Sheet' }}>
                  <Metric label="Current ratio" v={num(kpi?.currentRatio)} t={num(pyKpi?.currentRatio)} kind="ratio" />
                  <Metric label="Equity ratio" v={num(kpi?.equityRatio)} t={num(pyKpi?.equityRatio)} kind="pct" />
                  <Metric
                    label="Interest coverage"
                    v={ratio(num(cur?.oi), num(cur?.interest))}
                    t={ratio(num(py?.oi), num(py?.interest))}
                    kind="ratio"
                    empty="no interest"
                  />
                </Panel>
              </div>

              {cf && <CashBridge cf={cf} open={openingText} close={periodText(win.cur.close)} />}
            </>
          )}
        </Guard>
        </Busy>
      </main>
    </ReportLayout>
  );
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

/** A margin row's Plan comparison, left out when Plan's margin equals Budget's. */
const planRatio = (b: number | null | undefined, p: number | null | undefined) => (samePlan(b, p, 'pct') ? {} : { t2: p, t2Label: 'Plan' });

/** Headline P&L tile: actual, then budget and plan, each with the variance and its percentage. */
function Tile({
  title,
  value,
  target,
  plan,
  prior,
  priorLabel,
}: {
  title: string;
  value: number | null;
  target: number | null;
  plan: number | null;
  /** The same window a year earlier, labelled PY / PYQTD / PYTD / Prior R12. */
  prior: number | null;
  priorLabel: string;
}) {
  const { ui } = useTheme();
  const variance = (t: number | null) => (value !== null && t !== null ? value - t : null);
  const delta = (t: number | null) => {
    const d = variance(t);
    return d === null ? <span className="text-muted">—</span> : <Delta v={d} good={d >= 0} text={`${fmtDelta('money', d)}${t ? ` (${fmtPct(d, t)})` : ''}`} />;
  };
  if (ui === 'modern')
    return (
      <ModernKpi
        title={title}
        value={money(value)}
        negative={value !== null && value < 0}
        lines={[
          { key: 'bgt', delta: delta(target), against: `vs Bgt ${money(target)}` },
          ...(!samePlan(target, plan) ? [{ key: 'plan', delta: delta(plan), against: `vs Plan ${money(plan)}` }] : []),
          { key: 'py', delta: delta(prior), against: `vs ${priorLabel} ${money(prior)}` },
        ]}
      />
    );
  const line = (label: string, t: number | null) => {
    const variance = value !== null && t !== null ? value - t : null;
    return (
      <p className="flex flex-wrap justify-between gap-x-1.5 text-[11px] text-muted">
        <span>
          {label} {money(t)}
        </span>
        {variance !== null && <Delta v={variance} good={variance >= 0} text={`${fmtDelta('money', variance)}${t ? ` (${fmtPct(variance, t)})` : ''}`} />}
      </p>
    );
  };
  return (
    <div className="bg-white rounded-lg border border-line px-4 py-3 min-w-0">
      <TileLabel>{title}</TileLabel>
      <p data-kpi-value className={`mt-1 text-[24px] leading-tight font-bold tabular-nums ${value !== null && value < 0 ? 'text-neg' : 'text-ink'}`}>{money(value)}</p>
      <div data-kpi-compare className="mt-1 pt-1 border-t border-line space-y-px">
        {line('Bgt', target)}
        {/* Plan only when it differs from budget. */}
        {!samePlan(target, plan) && line('Plan', plan)}
        {line(priorLabel, prior)}
      </div>
    </div>
  );
}

function Panel({
  title,
  note,
  link,
  links,
  children,
}: {
  title: string;
  note?: string;
  link?: { to: string; label: string };
  links?: { to: string; label: string }[];
  children: ReactNode;
}) {
  return (
    <Card title={title} note={note} link={link} links={links}>
      <table className="w-full text-[12.5px] tabular-nums">
        <tbody>{children}</tbody>
      </table>
    </Card>
  );
}

/** Panel row: label, actual, comparison (budget or prior year) and the favourable/unfavourable change. */
function Metric({
  label,
  metric,
  v,
  t,
  tLabel = 'PY',
  t2,
  t2Label,
  kind,
  lowerIsBetter,
  empty,
}: {
  label: string;
  /** Glossary name when it differs from the label (e.g. "Gross margin %" for the ratio). */
  metric?: string;
  v: number | null | undefined;
  t: number | null | undefined;
  tLabel?: string;
  /** A second comparison (e.g. Plan beside Budget). */
  t2?: number | null;
  t2Label?: string;
  kind: Kind;
  lowerIsBetter?: boolean;
  /** Shown instead of "—" when there is no value, e.g. "no interest". */
  empty?: string;
}) {
  const has = (x: number | null | undefined): x is number => x !== null && x !== undefined;
  // Coverage beyond 100x (a trivial interest expense) isn't a meaningful change to show.
  const d = has(v) && has(t) && !(kind === 'ratio' && (Math.abs(v) >= 100 || Math.abs(t) >= 100)) ? v - t : null;
  return (
    <tr className="border-b border-line/60 last:border-0">
      <th scope="row" className="text-left font-normal py-1.5 pr-3 text-gray-700">
        <MetricLabel metric={metric}>{label}</MetricLabel>
      </th>
      <td className={`text-right py-1.5 pr-4 font-semibold ${has(v) && v < 0 && kind === 'money' ? 'text-neg' : 'text-ink'}`}>
        {has(v) ? fmtKind(kind, v) : <span className="font-normal text-muted">{empty ?? '—'}</span>}
      </td>
      <td className="text-right py-1.5 pr-4 text-muted whitespace-nowrap">
        {tLabel} {has(t) ? fmtKind(kind, t) : '—'}
      </td>
      <td className="text-right py-1.5 w-28">
        {d !== null && <Delta v={d} good={lowerIsBetter ? d <= 0 : d >= 0} text={fmtDelta(kind, d)} />}
      </td>
      {t2Label && (
        <>
          <td className="text-right py-1.5 pl-3 pr-4 text-muted whitespace-nowrap">
            {t2Label} {has(t2) ? fmtKind(kind, t2) : '—'}
          </td>
          <td className="text-right py-1.5 w-24">
            {has(v) && has(t2) && <Delta v={v - t2} good={lowerIsBetter ? v - t2 <= 0 : v - t2 >= 0} text={fmtDelta(kind, v - t2)} />}
          </td>
        </>
      )}
    </tr>
  );
}

/** Opening + operating + investing + financing = closing cash, each underlined by its direction. */
function CashBridge({ cf, open, close }: { cf: CashFlow; open: string; close: string }) {
  const gap = cf.opening + cf.operating + cf.investing + cf.financing - cf.closing;
  const part = (label: string, v: number, tone: 'total' | 'flow') => (
    <div className="min-w-[120px] flex-1">
      <p className="text-[11px] text-muted">{label}</p>
      <p
        className={`text-[20px] font-bold tabular-nums pb-1 border-b-[3px] ${
          tone === 'total' ? 'border-ink text-ink' : v >= 0 ? 'border-[#1F7A4D] text-ink' : 'border-neg text-neg'
        }`}
      >
        {money(v)}
      </p>
    </div>
  );
  const op = (s: string) => (
    <span aria-hidden className="self-end pb-2 text-lg text-muted">
      {s}
    </span>
  );
  return (
    <Card title="Cash Bridge" note={`${open} → ${close} · derived from the balance sheet`} link={{ to: '/cfo/cash-flow', label: 'Cash Flow' }}>
      <div className="flex flex-wrap items-stretch gap-x-4 gap-y-3">
        {part('Opening', cf.opening, 'total')}
        {op('+')}
        {part('Operating', cf.operating, 'flow')}
        {op('+')}
        {part('Investing', cf.investing, 'flow')}
        {op('+')}
        {part('Financing', cf.financing, 'flow')}
        {op('=')}
        {part('Closing', cf.closing, 'total')}
      </div>
      {Math.abs(gap) >= 1 && (
        <p className="mt-2 text-[10.5px] text-muted">
          The flows differ from the change in cash by {money(gap)} because the balance sheet doesn’t balance for this scope.
        </p>
      )}
    </Card>
  );
}
