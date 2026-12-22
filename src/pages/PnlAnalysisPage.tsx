import { useMemo, useState } from 'react';

import { Bridge, LineChart } from '@/components/analysis/charts';
import { Head, Kpi, KpiRow, Loaded, Panels, Questions, Section, Select, td, Toggle } from '@/components/analysis/ui';
import { Sparkline } from '@/components/charts/Sparkline';
import { SubVisual } from '@/components/visual/Visual';
import { PNL_ANALYSIS_HELP } from '@/components/help/pageDefinitions';
import { usePublishInsights } from '@/hooks/InsightsContext';
import { useScopePl } from '@/hooks/useAnalysis';
import { useDax } from '@/hooks/useDax';
import { useReport } from '@/hooks/ReportContext';
import { cagr, expenses, growth, indexed, margin, netIncomeBridge, toDrivers, type Pl } from '@/services/analysis/calc';
import { analysisContext } from '@/services/analysis/context';
import { expenseDriversQuery } from '@/services/analysis/dax';
import { mm, mmn, pf, pts, sdol, spct, tone } from '@/services/analysis/format';
import { EXPENSE_CATS, LINE, LINES, PROFIT_BUILD, UNIT_LEVEL, type LineKey } from '@/services/analysis/model';
import { executiveInsights, leadershipQuestions } from '@/services/analysis/narrative';

import { AnalysisShell, useUnits, type ShellInfo } from './analysis/AnalysisShell';
import { IncomeStatement } from './analysis/IncomeStatement';
import { appVariant } from '@/profile';

/**
 * The lean variant keeps the page to its own question (growth, margins and where profit is earned): the statement
 * and the variance waterfall have their own pages, and the narrative sections are left out.
 */
const LEAN = appVariant === 'lean';
import { HeatMap, ProfitabilityByUnit } from './analysis/units';

/**
 * P&L Analysis: a multi-year financial performance review for any scope the
 * slicers select. Remounts on Reset so every local toggle returns to default.
 */
export function PnlAnalysisPage() {
  const { resetKey } = useReport();
  return (
    <AnalysisShell key={resetKey} title="P&L Analysis" help={PNL_ANALYSIS_HELP}>
      {(info) => <Content info={info} />}
    </AnalysisShell>
  );
}

function scopeName(info: ShellInfo) {
  return info.companyText.replace(/^[^:]*:\s*/, '') || 'Selected scope';
}

function Content({ info }: { info: ShellInfo }) {
  const { window } = info;
  const { state, pl } = useScopePl(info);
  const drv = useDax(expenseDriversQuery(info.scope, window));
  const drivers = useMemo(() => (drv.rows ? toDrivers(drv.rows, window.years) : []), [drv.rows, window.years]);
  const children = useUnits(info, info.topLevel);
  const leaves = useUnits(info, 'pc');
  const name = scopeName(info);

  const context = useMemo(
    () =>
      pl
        ? analysisContext({
            page: 'P&L Analysis (five-year income statement, margins, profitability by unit, net-income bridge)',
            companyText: info.companyText,
            pcText: info.pcText,
            window,
            pl,
            units: { level: UNIT_LEVEL[info.topLevel].label.toLowerCase(), list: children.units },
            drivers,
          })
        : '',
    [pl, info.companyText, info.pcText, window, children.units, drivers, info.topLevel]
  );
  usePublishInsights(context);

  return (
    <Loaded state={state} height="h-64">
      {pl && (
        <>
          {!LEAN && (
            <Section index={1} title="Income Statement" question="drill any line to GL account">
              <IncomeStatement pl={pl} scope={info.scope} window={window} />
            </Section>
          )}
          <Section index={LEAN ? 1 : 2} title="Executive Summary" question="what happened?">
            <Summary pl={pl} info={info} />
          </Section>
          <Section index={LEAN ? 2 : 3} title="Trends & Margin Analysis" question="dollars and margins">
            <Trends pl={pl} info={info} />
          </Section>
          <Section index={LEAN ? 3 : 4} title="Profitability by Unit" question="who earns, who drags">
            <ProfitabilityByUnit info={info} scopeName={name} />
          </Section>
          {!LEAN && (
            <Section index={5} title="Variance & Waterfall" question="why profitability changed" loading={drv.loading}>
              <Variance pl={pl} info={info} drivers={drivers} />
            </Section>
          )}
          <Section index={LEAN ? 4 : 6} title="Profitability Heat Map" question="where management attention is needed">
            <HeatMap info={info} scopeName={name} />
          </Section>
          {!LEAN && (
            <>
              <Section index={7} title="Executive Insights" loading={children.state.loading || leaves.state.loading}>
                <Panels panels={executiveInsights(pl, window.labels, drivers, children.units, leaves.units)} />
              </Section>
              <Section index={8} title="Questions for Leadership">
                <Questions columns={leadershipQuestions(pl, window.labels, children.units)} />
              </Section>
            </>
          )}
        </>
      )}
    </Loaded>
  );
}

function Summary({ pl, info }: { pl: Pl; info: ShellInfo }) {
  const { labels } = info.window;
  const L = labels.length - 1;
  const exp = expenses(pl);
  const card = (key: LineKey | 'exp', label: string, accent: string) => {
    const s = key === 'exp' ? exp : pl[key];
    const g = cagr(s[0], s[L], L);
    const change = g !== null ? `${L}-yr CAGR ${spct(g)}` : `${labels[0]}→${labels[L]} ${spct(growth(s[0], s[L]))}`;
    const good = key === 'exp' ? s[L] <= s[0] : s[L] >= s[0];
    const ratio = key === 'exp' ? `% of revenue ${pf(margin(s[L], pl.rev[L]))}` : `margin ${pf(margin(s[L], pl.rev[L]))}`;
    return (
      <Kpi
        key={key}
        label={`${labels[L]} ${label}`}
        value={mm(s[L])}
        sub={`${ratio} · ${change}`}
        subTone={good ? 'text-[#2E7D4F]' : 'text-neg'}
        accent={accent}
      >
        <Sparkline values={s} />
      </Kpi>
    );
  };
  return (
    <KpiRow count={5}>
      {card('gm', 'Gross margin', '#53565A')}
      {card('exp', 'Expenses', '#8A8E93')}
      {card('ebitda', 'EBITDA', '#FFCD00')}
      {card('tc', 'Terminal contribution', '#53565A')}
      {card('niat', 'Net income', '#FFCD00')}
    </KpiRow>
  );
}

type TrendMode = 'dollars' | 'pct' | 'index';

function Trends({ pl, info }: { pl: Pl; info: ShellInfo }) {
  const { labels, short } = info.window;
  const L = labels.length - 1;
  const [mode, setMode] = useState<TrendMode>('dollars');
  const [on, setOn] = useState<Set<LineKey>>(new Set(PROFIT_BUILD));
  const valuesOf = (k: LineKey): (number | null)[] =>
    mode === 'dollars' ? pl[k] : mode === 'pct' ? pl[k].map((v, i) => margin(v, pl.rev[i])) : indexed(pl[k]);
  const fmt = mode === 'dollars' ? mm : mode === 'pct' ? (v: number) => pf(v) : (v: number) => v.toFixed(0);
  const axis = mode === 'dollars' ? undefined : mode === 'pct' ? (v: number) => `${Math.round(v * 100)}%` : (v: number) => v.toFixed(0);
  const shown = LINES.filter((l) => on.has(l.key));
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <Toggle
          label="Trend basis"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'dollars', label: 'Dollars' },
            { value: 'pct', label: '% of Rev' },
            { value: 'index', label: `Indexed (${short[0]} = 100)` },
          ]}
        />
        <div className="flex flex-wrap items-center gap-1 text-[10.5px]">
          {LINES.map((l) => (
            <button
              key={l.key}
              type="button"
              aria-pressed={on.has(l.key)}
              onClick={() => setOn((s) => { const n = new Set(s); if (n.has(l.key)) n.delete(l.key); else n.add(l.key); return n; })}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${on.has(l.key) ? 'border-gray-400 bg-white' : 'border-gray-200 bg-gray-50 text-gray-400'}`}
            >
              <span className="w-2 h-2 rounded-full" style={{ background: on.has(l.key) ? l.color : '#D4D4D4' }} />
              {l.label}
            </button>
          ))}
          <span className="text-gray-500 ml-1">
            <button type="button" className="underline" onClick={() => setOn(new Set(LINES.map((l) => l.key)))}>all</button>{' · '}
            <button type="button" className="underline" onClick={() => setOn(new Set(PROFIT_BUILD))}>profit build</button>{' · '}
            <button type="button" className="underline" onClick={() => setOn(new Set())}>none</button>
          </span>
        </div>
      </div>
      {/* Short: three years of a few lines read fine flat, and the section stays above the fold with the summary. */}
      <LineChart
        labels={labels}
        format={fmt}
        axis={axis}
        height={180}
        baseline={mode === 'index' ? 100 : undefined}
        series={shown.map((l) => ({ key: l.key, name: l.label, color: l.color, values: valuesOf(l.key) }))}
      />
      {shown.length > 0 && (
        <table className="min-w-full border-collapse text-[12.5px] tabular-nums text-ink mt-2">
          <Head first="Line" cells={[...labels, `Δ ${short[0]}→${short[L]}`]} />
          <tbody>
            {shown.map((l) => {
              const v = valuesOf(l.key);
              const first = v[0];
              const lastV = v[L];
              const delta = first !== null && lastV !== null ? lastV - first : null;
              return (
                <tr key={l.key} className="border-t border-line/60">
                  <td className="px-2.5 py-[5px] text-left whitespace-nowrap">
                    <span className="inline-block w-2.5 h-2.5 rounded-sm mr-1.5 align-middle" style={{ background: l.color }} />
                    {l.label}
                  </td>
                  {v.map((x, i) => (
                    <td key={i} className={td}>
                      {x === null ? '–' : fmt(x)}
                    </td>
                  ))}
                  <td className={`${td} ${tone(delta)}`}>{delta === null ? '–' : mode === 'dollars' ? sdol(delta) : mode === 'pct' ? pts(delta) : `${delta > 0 ? '+' : ''}${delta.toFixed(0)}`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}

function Variance({ pl, info, drivers }: { pl: Pl; info: ShellInfo; drivers: ReturnType<typeof toDrivers> }) {
  const { labels } = info.window;
  const L = labels.length - 1;
  const periods = [
    ...labels.slice(1).map((l, i) => ({ value: `${i}-${i + 1}`, label: `${labels[i]} → ${l}` })),
    { value: `0-${L}`, label: `${labels[0]} → ${labels[L]}` },
  ];
  const [period, setPeriod] = useState(`0-${L}`);
  const [a, b] = period.split('-').map(Number);
  const moves = drivers.map((d) => ({ ...d, d: d.values[b] - d.values[a] })).filter((d) => Math.abs(d.d) > 1);
  const worst = [...moves].sort((x, y) => y.d - x.d).filter((x) => x.d > 0).slice(0, 8);
  const best = [...moves].sort((x, y) => x.d - y.d).filter((x) => x.d < 0).slice(0, 3);
  const cat = Object.fromEntries(EXPENSE_CATS.map((c) => [c.key, c.label]));
  return (
    <>
      <div className="mb-2">
        <Select label="Period" value={period} onChange={setPeriod} options={periods} />
      </div>
      <SubVisual title={`Net income bridge · ${labels[a]} → ${labels[b]}`} className="mb-3">
        <Bridge steps={netIncomeBridge(pl, a, b, labels)} />
        <p className="text-[10.5px] text-gray-500">
          Each step is the change in that line from {labels[a]} to {labels[b]}; the bridge closes to net income {labels[b]} ({mm(pl.niat[b])}).
        </p>
      </SubVisual>
      <div className="grid gap-3 lg:grid-cols-2">
        <SubVisual title="Line-item variance">
          <table className="min-w-full border-collapse text-[12.5px] tabular-nums text-ink">
            <Head first="Line" cells={[labels[a], labels[b], 'Δ $', 'Growth']} />
            <tbody>
              {LINES.map((l) => {
                const d = pl[l.key][b] - pl[l.key][a];
                return (
                  <tr key={l.key} className={l.subtotal ? 'bg-soft font-bold border-t border-line' : 'border-t border-line/60'}>
                    <td className="px-2.5 py-[5px] text-left whitespace-nowrap">{LINE[l.key].label}</td>
                    <td className={td}>{mmn(pl[l.key][a])}</td>
                    <td className={td}>{mmn(pl[l.key][b])}</td>
                    <td className={`${td} ${tone(d)}`}>{sdol(d)}</td>
                    <td className={`${td} ${tone(d)}`}>{spct(growth(pl[l.key][a], pl[l.key][b]))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </SubVisual>
        <SubVisual title="Expense drivers — largest movements">
          <table className="min-w-full border-collapse text-[12.5px] tabular-nums text-ink">
            <Head first="Expense driver" cells={['Category', labels[a], labels[b], 'Δ $']} />
            <tbody>
              {[...worst, ...best].map((d) => (
                <tr key={d.key} className="border-t border-line/60">
                  <td className="px-2.5 py-[5px] text-left whitespace-nowrap">{d.name}</td>
                  <td className="px-2.5 py-[5px] text-left text-gray-600">{cat[d.cat]}</td>
                  <td className={td}>{mm(d.values[a])}</td>
                  <td className={td}>{mm(d.values[b])}</td>
                  <td className={`${td} ${tone(d.d, true)}`}>{sdol(d.d)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[10.5px] text-gray-500 mt-1">Costs shown as positive amounts; the top eight increases, then the three largest decreases. Allocation credits appear as negative costs.</p>
        </SubVisual>
      </div>
    </>
  );
}
