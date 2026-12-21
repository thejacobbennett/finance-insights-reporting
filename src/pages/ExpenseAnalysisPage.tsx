import { Fragment, useEffect, useMemo, useState } from 'react';

import { Bridge, Diverging, StackedColumns, TOTAL } from '@/components/analysis/charts';
import { Crumbs, Head, Kpi, KpiRow, Loaded, Panels, Questions, Rich, Section, td, Toggle } from '@/components/analysis/ui';
import { EXPENSE_ANALYSIS_HELP } from '@/components/help/pageDefinitions';
import { LoadingIndicator } from '@/components/LoadingIndicator';
import { SubVisual } from '@/components/visual/Visual';
import { usePublishInsights } from '@/hooks/InsightsContext';
import { useScopePl } from '@/hooks/useAnalysis';
import { useDax } from '@/hooks/useDax';
import { useReport } from '@/hooks/ReportContext';
import {
  cagr,
  categoryBridge,
  expenses,
  growth,
  isSupport,
  margin,
  seriesBy,
  structureBuckets,
  toDrivers,
  yearsUp,
  type Base,
  type Driver,
  type Pl,
  type Unit,
} from '@/services/analysis/calc';
import { analysisContext } from '@/services/analysis/context';
import { driverAccountsQuery, expenseDriversQuery, type Scope } from '@/services/analysis/dax';
import { mm, pf, pts, sdol, spct, tone } from '@/services/analysis/format';
import { EXPENSE_CATS, UNIT_LEVEL, type DrillStep, type ExpenseCat, type YearWindow } from '@/services/analysis/model';
import { commentary, expenseQuestions, investigate } from '@/services/analysis/narrative';

import { appVariant } from '@/profile';
import { AnalysisShell, nextLevel, useUnits, type ShellInfo } from './analysis/AnalysisShell';

/**
 * Expense Analysis: how fast the cost base
 * (operating + marketing + G&A) grew against gross margin, why, where, and
 * whether it is structural — for any scope the slicers select.
 */
export function ExpenseAnalysisPage() {
  const { resetKey } = useReport();
  return (
    <AnalysisShell key={resetKey} title="Expense Analysis" help={EXPENSE_ANALYSIS_HELP}>
      {(info) => <Content info={info} />}
    </AnalysisShell>
  );
}

/**
 * The lean variant keeps the verdict, the trend, the category bridge, the drivers and the unit drill, and leaves
 * out the acceleration view, the structural split and the narrative sections.
 */
const LEAN = appVariant === 'lean';
/** Number of the "Where — Expense Growth by Unit" section; the selected-unit detail follows it. */
const UNIT_SECTION = LEAN ? 5 : 6;

const isAlloc = (d: Driver) => /ALLOC$/.test(d.key);
const catLabel = Object.fromEntries(EXPENSE_CATS.map((c) => [c.key, c.label])) as Record<ExpenseCat, string>;
const catColor = Object.fromEntries(EXPENSE_CATS.map((c) => [c.key, c.color])) as Record<ExpenseCat, string>;
const expOf = (pl: Pl, c: ExpenseCat) => pl[c].map((v) => -v);

function useDrivers(scope: Scope, window: YearWindow, withAlloc: boolean, drill?: DrillStep[]) {
  const q = useDax(expenseDriversQuery(scope, window, drill));
  const drivers = useMemo(
    () => (q.rows ? toDrivers(q.rows, window.years).filter((d) => withAlloc || !isAlloc(d)) : []),
    [q.rows, window.years, withAlloc]
  );
  return { state: q, drivers };
}

function Content({ info }: { info: ShellInfo }) {
  const { window } = info;
  const { labels } = window;
  const L = labels.length - 1;
  const [withAlloc, setWithAlloc] = useState(true);
  const { state, base, pl } = useScopePl(info, withAlloc);
  const { state: drvState, drivers } = useDrivers(info.scope, window, withAlloc);
  const children = useUnits(info, info.topLevel, [], withAlloc);
  const leaves = useUnits(info, 'pc', [], withAlloc);
  const name = info.companyText.replace(/^[^:]*:\s*/, '') || 'Selected scope';

  const context = useMemo(
    () =>
      pl
        ? analysisContext({
            page: `Expense Analysis (operating + marketing + G&A vs gross margin, ${withAlloc ? 'net of allocations as reported' : 'gross, without allocation credits'})`,
            companyText: info.companyText,
            pcText: info.pcText,
            window,
            pl,
            units: { level: UNIT_LEVEL[info.topLevel].label.toLowerCase(), list: children.units },
            drivers,
            notes: ['"Expenses" means operating + marketing + G&A only; cost of sales and D&A are excluded.'],
          })
        : '',
    [pl, info.companyText, info.pcText, window, children.units, drivers, withAlloc, info.topLevel]
  );
  usePublishInsights(context);

  return (
    <Loaded state={state} height="h-64">
      {pl && base && (
        <>
          <Header base={base} pl={pl} L={L} labels={labels} withAlloc={withAlloc} setWithAlloc={setWithAlloc} />
          <Section index={1} title="Expense Verdict" question="is the cost base outgrowing the business?" loading={drvState.loading}>
            <Verdict pl={pl} labels={labels} />
          </Section>
          <Section index={2} title="Expense Growth Trend" question="how the cost base built up">
            <GrowthTrend pl={pl} labels={labels} />
          </Section>
          {!LEAN && (
            <Section index={3} title="Why — Growth Acceleration" question="expense growth against gross-margin growth, year by year">
              <Acceleration pl={pl} labels={labels} />
            </Section>
          )}
          <Section index={LEAN ? 3 : 4} title="Why — Category Bridge" question="which category added the cost">
            <CategoryBridge pl={pl} labels={labels} />
          </Section>
          <Section index={LEAN ? 4 : 5} title="What — Expense Drivers" question="which lines explain the increase" loading={drvState.loading}>
            <Pareto drivers={drivers} info={info} />
          </Section>
          <UnitSections info={info} withAlloc={withAlloc} scopeName={name} total={pl} />
          {!LEAN && (
            <>
          <Section index={8} title="Structural or Expansion?" question="existing centers versus a changed footprint" loading={leaves.state.loading}>
            <Structure units={leaves.units} labels={labels} />
          </Section>
          <Section index={9} title="What to Investigate">
            <Panels panels={investigate(pl, labels, drivers, children.units)} />
          </Section>
          <Section index={10} title="Executive Commentary">
            <ol className="space-y-2">
              {commentary(pl, labels, drivers).map((c, i) => (
                <li key={c.title} className="flex gap-3 text-xs">
                  <span className="grid place-items-center w-6 h-6 shrink-0 rounded-full bg-[#FFCD00] font-bold">{i + 1}</span>
                  <div>
                    <p className="font-semibold text-[12.5px]">{c.title}</p>
                    <p className="text-gray-700 leading-relaxed">
                      <Rich text={c.body} />
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </Section>
          <Section index={11} title="Questions for Leadership">
            <Questions columns={expenseQuestions(pl, labels, drivers, children.units)} />
          </Section>
            </>
          )}
          <p className="text-[10.5px] text-gray-500 px-1 pb-2">
            Workforce measures (headcount, hiring &amp; attrition) are not part of the ECC Financials Model, so they are not shown here. Salary
            and payroll expense by GL account is available under Expense Drivers.
          </p>
        </>
      )}
    </Loaded>
  );
}

function Header({ base, pl, L, labels, withAlloc, setWithAlloc }: { base: Base; pl: Pl; L: number; labels: string[]; withAlloc: boolean; setWithAlloc: (v: boolean) => void }) {
  const credit = base.opexAlloc[L] + base.mktAlloc[L] + base.gaAlloc[L];
  const net = -(base.opex[L] + base.mkt[L] + base.ga[L]);
  const gross = net + credit;
  return (
    <div className="bg-white rounded shadow-sm px-3 py-2 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
      <Toggle
        label="Allocations"
        value={withAlloc ? 'with' : 'without'}
        onChange={(v) => setWithAlloc(v === 'with')}
        options={[
          { value: 'with', label: 'With allocations (reported)' },
          { value: 'without', label: 'Without allocations (gross)' },
        ]}
      />
      <span>
        Gross expense {labels[L]}: <b className="tabular-nums">{mm(gross)}</b>
      </span>
      <span>
        Less allocation credit: <b className="tabular-nums">{mm(credit)}</b>
      </span>
      <span>
        Net expense as reported: <b className="tabular-nums">{mm(net)}</b>
      </span>
      <span>
        Allocations = <b>{pf(gross > 0 ? credit / gross : null)}</b> of gross
      </span>
      <span className="text-gray-500">Showing {withAlloc ? 'net (as reported)' : 'gross'} · {mm(expenses(pl)[L])}</span>
    </div>
  );
}

function Verdict({ pl, labels }: { pl: Pl; labels: string[] }) {
  const L = labels.length - 1;
  const tot = expenses(pl);
  const eg = growth(tot[0], tot[L]);
  const gg = growth(pl.gm[0], pl.gm[L]);
  const ec = cagr(tot[0], tot[L], L);
  const gc = cagr(pl.gm[0], pl.gm[L], L);
  const per0 = pl.gm[0] > 0 ? tot[0] / pl.gm[0] : null;
  const perL = pl.gm[L] > 0 ? tot[L] / pl.gm[L] : null;
  const cats = EXPENSE_CATS.map((c) => ({ ...c, v: -pl[c.key][L] })).sort((a, b) => b.v - a.v);
  const squeeze = tot[L] - tot[0] - (pl.gm[L] - pl.gm[0]);
  const rev0 = margin(tot[0], pl.rev[0]);
  const revL = margin(tot[L], pl.rev[L]);
  return (
    <>
      <p className="text-sm font-semibold mb-1">
        Expenses {eg !== null && eg >= 0 ? 'grew' : 'fell'} {spct(eg)} while gross margin {gg !== null && gg >= 0 ? 'grew' : 'fell'} {spct(gg)}
      </p>
      <p className="text-xs text-gray-700 mb-3 leading-relaxed">
        From {labels[0]} to {labels[L]} expenses moved {sdol(tot[L] - tot[0])} and gross margin {sdol(pl.gm[L] - pl.gm[0])}
        {squeeze > 0 ? `, a squeeze of ${mm(squeeze)} on profit` : ''}. Compound growth: expenses {spct(ec)} a year against gross margin {spct(gc)}. Each dollar of
        gross margin now carries {perL === null ? '–' : `$${perL.toFixed(2)}`} of expense ({per0 === null ? '–' : `$${per0.toFixed(2)}`} in {labels[0]}).
      </p>
      <KpiRow count={5}>
        <Kpi label={`Expenses ${labels[L]}`} value={mm(tot[L])} sub={`${L}-yr CAGR ${spct(ec)}`} subTone={tone(ec, true)} />
        <Kpi
          label="Expense per gross-margin $"
          value={perL === null ? '–' : `$${perL.toFixed(2)}`}
          sub={per0 !== null && perL !== null ? `${pts(perL - per0)} vs ${labels[0]}` : undefined}
          subTone={tone(per0 !== null && perL !== null ? perL - per0 : null, true)}
          accent="#53565A"
        />
        <Kpi
          label="Expense vs GM growth"
          value={ec !== null && gc !== null ? pts(ec - gc) : '–'}
          sub="CAGR difference per year"
          subTone={tone(ec !== null && gc !== null ? ec - gc : null, true)}
        />
        <Kpi label="Largest category" value={cats[0].label} sub={`${mm(cats[0].v)} · ${pf(tot[L] ? cats[0].v / tot[L] : null)} of expenses`} accent="#53565A" />
        <Kpi label="Expense per revenue $" value={pf(revL)} sub={rev0 !== null && revL !== null ? `${pts(revL - rev0)} vs ${labels[0]}` : undefined} subTone={tone(rev0 !== null && revL !== null ? revL - rev0 : null, true)} />
      </KpiRow>
      <p className="text-[10.5px] text-gray-500 mt-2">
        <b>Read before presenting.</b> "Expenses" means operating + marketing + G&amp;A only; cost of sales and depreciation are excluded. With allocations,
        operating expense is net of the allocation credit.
      </p>
    </>
  );
}

function GrowthTrend({ pl, labels }: { pl: Pl; labels: string[] }) {
  const L = labels.length - 1;
  const [mix, setMix] = useState(false);
  const [on, setOn] = useState<Set<ExpenseCat>>(new Set(EXPENSE_CATS.map((c) => c.key)));
  const cats = EXPENSE_CATS.filter((c) => on.has(c.key));
  const totals = labels.map((_, i) => cats.reduce((s, c) => s + expOf(pl, c.key)[i], 0));
  const all = expenses(pl);
  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_220px]">
      <div>
        <Toggle label="Trend view" value={mix ? 'mix' : 'usd'} onChange={(v) => setMix(v === 'mix')} options={[{ value: 'usd', label: '$ stacked' }, { value: 'mix', label: '% mix' }]} />
        <StackedColumns labels={labels} percent={mix} stacks={cats.map((c) => ({ key: c.key, name: c.label, color: c.color, values: expOf(pl, c.key) }))} />
        <div className="flex text-[10.5px] tabular-nums border-t border-gray-100 pt-1 pl-[58px]">
          {labels.map((l, i) => {
            const g = i ? growth(totals[i - 1], totals[i]) : null;
            return (
              <span key={l} className={`flex-1 text-center ${i ? tone(totals[i] - totals[i - 1], true) : 'text-gray-400'}`}>
                {i ? `YoY ${spct(g)}` : '—'}
              </span>
            );
          })}
        </div>
      </div>
      <div className="space-y-2">
        {EXPENSE_CATS.map((c) => {
          const s = expOf(pl, c.key);
          const active = on.has(c.key);
          return (
            <button
              key={c.key}
              type="button"
              aria-pressed={active}
              onClick={() => setOn((x) => { const n = new Set(x); if (n.has(c.key)) { if (n.size > 1) n.delete(c.key); } else n.add(c.key); return n; })}
              className={`w-full text-left rounded border px-2.5 py-2 ${active ? 'border-gray-300' : 'border-gray-200 opacity-50'}`}
            >
              <p className="text-xs font-semibold flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ background: c.color }} />
                {c.label}
              </p>
              <p className="text-lg font-light tabular-nums">{mm(s[L])}</p>
              <p className={`text-[10.5px] ${tone(s[L] - s[0], true)}`}>
                {sdol(s[L] - s[0])} · {spct(growth(s[0], s[L]))}
              </p>
              <span className="block h-1.5 bg-gray-100 rounded mt-1">
                <span className="block h-full rounded" style={{ width: `${Math.max(0, Math.min(1, s[L] / (all[L] || 1))) * 100}%`, background: c.color }} />
              </span>
              <p className="text-[10px] text-gray-500 mt-0.5">{pf(all[L] ? s[L] / all[L] : null)} of total expense</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Acceleration({ pl, labels }: { pl: Pl; labels: string[] }) {
  const L = labels.length - 1;
  const tot = expenses(pl);
  const pairs = labels.slice(1).map((l, k) => {
    const i = k + 1;
    const e = growth(tot[i - 1], tot[i]);
    const g = growth(pl.gm[i - 1], pl.gm[i]);
    return { label: `${labels[i - 1].replace(/^FY/, '')}→${l.replace(/^FY/, '')}`, e, g, gap: e !== null && g !== null ? e - g : null };
  });
  const ec = cagr(tot[0], tot[L], L);
  const gc = cagr(pl.gm[0], pl.gm[L], L);
  return (
    <>
      <Diverging format={(v) => pts(v).replace(' pts', 'pt')} items={pairs.map((p) => ({ label: p.label, value: p.gap, sub: `${spct(p.e)} vs ${spct(p.g)}` }))} />
      <p className="text-[10.5px] text-gray-500 mb-2">Bars above the line: expenses grew faster than gross margin that year (unfavourable).</p>
      <table className="min-w-full border-collapse text-[12.5px] tabular-nums text-ink">
        <Head first="Growth" cells={[...pairs.map((p) => p.label), `${L}-yr CAGR`]} />
        <tbody>
          <tr className="border-t border-line/60">
            <td className="px-2.5 py-[5px]">Expenses</td>
            {pairs.map((p) => <td key={p.label} className={`${td} ${tone(p.e, true)}`}>{spct(p.e)}</td>)}
            <td className={td}>{spct(ec)}</td>
          </tr>
          <tr className="border-t border-line/60">
            <td className="px-2.5 py-[5px]">Gross margin</td>
            {pairs.map((p) => <td key={p.label} className={`${td} ${tone(p.g)}`}>{spct(p.g)}</td>)}
            <td className={td}>{spct(gc)}</td>
          </tr>
          <tr className="font-semibold bg-gray-50">
            <td className="px-2.5 py-[5px]">Gap</td>
            {pairs.map((p) => <td key={p.label} className={`${td} ${tone(p.gap, true)}`}>{pts(p.gap)}</td>)}
            <td className={`${td} ${tone(ec !== null && gc !== null ? ec - gc : null, true)}`}>{ec !== null && gc !== null ? pts(ec - gc) : '–'}</td>
          </tr>
        </tbody>
      </table>
    </>
  );
}

function CategoryBridge({ pl, labels }: { pl: Pl; labels: string[] }) {
  const L = labels.length - 1;
  const tot = expenses(pl);
  const inc = tot[L] - tot[0];
  const rows = EXPENSE_CATS.map((c) => ({ ...c, s: expOf(pl, c.key) }));
  return (
    <>
      <Bridge steps={categoryBridge(pl, labels)} badPositive />
      <div className="overflow-x-auto mt-2">
        <table className="min-w-full border-collapse text-[12.5px] tabular-nums text-ink">
          <Head first="Category" cells={[...labels, `Δ ${L}-yr`, 'Growth', 'Share of increase', `% of revenue ${labels[0]} → ${labels[L]}`, 'Years up']} />
          <tbody>
            {[...rows, { key: 'total', label: 'Total', color: TOTAL, s: tot }].map((r) => {
              const d = r.s[L] - r.s[0];
              const up = yearsUp(r.s);
              const total = r.key === 'total';
              return (
                <tr key={r.key} className={total ? 'font-semibold bg-gray-50 border-t border-gray-700' : 'border-t border-line/60'}>
                  <td className="px-2.5 py-[5px] whitespace-nowrap">
                    {!total && <span className="inline-block w-2.5 h-2.5 rounded-sm mr-1.5 align-middle" style={{ background: r.color }} />}
                    {r.label}
                  </td>
                  {r.s.map((v, i) => <td key={i} className={td}>{mm(v)}</td>)}
                  <td className={`${td} ${tone(d, true)}`}>{sdol(d)}</td>
                  <td className={`${td} ${tone(d, true)}`}>{spct(growth(r.s[0], r.s[L]))}</td>
                  <td className={td}>{inc > 0 ? pf(d / inc) : '–'}</td>
                  <td className={td}>
                    {pf(margin(r.s[0], pl.rev[0]))} → {pf(margin(r.s[L], pl.rev[L]))}
                  </td>
                  <td className={td}>
                    <span className={`rounded-full px-1.5 py-0.5 text-[10.5px] ${up >= L - 1 ? 'bg-[#F6D5D5] text-[#8E2B2B]' : 'bg-gray-100'}`}>
                      {up} of {L}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Pareto({ drivers, info }: { drivers: Driver[]; info: ShellInfo }) {
  const { window } = info;
  const L = window.labels.length - 1;
  const [persist, setPersist] = useState<'0' | '3' | 'all'>('0');
  const [showAll, setShowAll] = useState(false);
  const [open, setOpen] = useState<string>();
  const min = persist === 'all' ? L : Number(persist);
  const up = drivers.filter((d) => d.delta > 0 && !isAlloc(d)).sort((a, b) => b.delta - a.delta);
  const total = up.reduce((s, d) => s + d.delta, 0);
  const rows = up.filter((d) => d.yearsUp >= min);
  const shown = showAll ? rows : rows.slice(0, 8);
  const max = Math.max(...rows.map((d) => d.delta), 1);
  let cum = 0;
  const cumulative = up.map((d) => (cum += d.delta));
  const half = cumulative.findIndex((c) => c >= total / 2) + 1;
  const top5 = up.slice(0, 5).reduce((s, d) => s + d.delta, 0);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <Toggle
          label="Persistence"
          value={persist}
          onChange={setPersist}
          options={[
            { value: '0', label: 'All lines' },
            { value: '3', label: 'Rose 3+ yrs' },
            { value: 'all', label: 'Rose every yr' },
          ]}
        />
        <span className="text-[10.5px] text-gray-500">
          {up.length ? `The top 5 lines explain ${pf(total ? top5 / total : null)} of the ${mm(total)} gross increase; ${half} line${half === 1 ? '' : 's'} explain half.` : ''}
        </span>
      </div>
      <table className="min-w-full border-collapse text-[12.5px] tabular-nums text-ink">
        <Head first="Expense line" cells={['', `Δ ${L}-yr`, 'Share', 'Cumulative', 'Yrs up']} />
        <tbody>
          {shown.map((d) => {
            const k = up.indexOf(d);
            return (
              <Fragment key={d.key}>
                <tr className="border-t border-line/60 cursor-pointer" onClick={() => setOpen((o) => (o === d.key ? undefined : d.key))}>
                  <td className="px-2.5 py-[5px] whitespace-nowrap">
                    <span className="text-gray-400 mr-1">{open === d.key ? '▾' : '▸'}</span>
                    {d.name} <span className="text-gray-500 text-[10.5px]">· {catLabel[d.cat]}</span>
                  </td>
                  <td className="px-2 w-[35%]">
                    <span className="block h-3 rounded-sm" style={{ width: `${(d.delta / max) * 100}%`, background: catColor[d.cat] }} />
                  </td>
                  <td className={`${td} text-neg`}>{sdol(d.delta)}</td>
                  <td className={td}>{pf(total ? d.delta / total : null)}</td>
                  <td className={td}>{pf(total ? cumulative[k] / total : null)}</td>
                  <td className={td}>{d.yearsUp} of {L}</td>
                </tr>
                {open === d.key && (
                  <tr>
                    <td colSpan={6} className="bg-gray-50 px-6 py-1.5">
                      <DriverAccounts scope={info.scope} window={window} l4Key={d.key} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {rows.length > 8 && (
        <button type="button" className="text-[11px] underline text-gray-600 mt-1" onClick={() => setShowAll((s) => !s)}>
          {showAll ? 'show top 8' : `show all ${rows.length}`}
        </button>
      )}
      {!rows.length && <p className="text-xs text-gray-400 p-2">No expense line meets this filter.</p>}
    </>
  );
}

function DriverAccounts({ scope, window, l4Key, drill }: { scope: Scope; window: YearWindow; l4Key: string; drill?: DrillStep[] }) {
  const q = useDax(driverAccountsQuery(scope, window, l4Key, drill));
  const L = window.labels.length - 1;
  if (q.loading && !q.rows) return <LoadingIndicator />;
  const accts = seriesBy(q.rows ?? [], 'RACCT', 'AccountL5', window.years, -1)
    .map((a) => ({ ...a, d: a.values[L] - a.values[0] }))
    .filter((a) => Math.abs(a.d) > 1)
    .sort((a, b) => b.d - a.d)
    .slice(0, 10);
  if (!accts.length) return <p className="text-[11px] text-gray-500">No GL movement.</p>;
  return (
    <table className="text-[11.5px] tabular-nums">
      <tbody>
        {accts.map((a) => (
          <tr key={a.id}>
            <td className="pr-3 text-gray-500">{a.id.replace(/^0+/, '')}</td>
            <td className="pr-6">{a.name}</td>
            <td className={`pr-4 text-right ${tone(a.d, true)}`}>{sdol(a.d)}</td>
            <td className="text-gray-500">
              {mm(a.values[0])} → {mm(a.values[L])}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Sections 06 (where) and 07 (selected unit detail), which share a drill and a selection. */
function UnitSections({ info, withAlloc, scopeName, total }: { info: ShellInfo; withAlloc: boolean; scopeName: string; total: Pl }) {
  const { labels } = info.window;
  const L = labels.length - 1;
  const [drill, setDrill] = useState<DrillStep[]>([]);
  // The selection keeps its own drill path, so drilling further doesn't lose it.
  const [selected, setSelected] = useState<{ unit: Unit; path: DrillStep[] }>();
  useEffect(() => {
    setDrill([]);
    setSelected(undefined);
  }, [info.scope, info.window, info.topLevel]);
  const level = drill.length ? nextLevel(drill[drill.length - 1].level) : info.topLevel;
  const { state, units } = useUnits(info, level, drill, withAlloc);
  const totD = expenses(total)[L] - expenses(total)[0];
  const ranked = units
    .map((u) => ({ u, e: expenses(u.pl) }))
    .filter((x) => x.e.some((v) => Math.abs(v) > 1))
    .sort((a, b) => b.e[L] - b.e[0] - (a.e[L] - a.e[0]));
  let running = 0;
  const max = Math.max(...ranked.map((x) => Math.abs(x.e[L] - x.e[0])), 1);
  // Refresh the selected unit's figures when the allocation view changes.
  const sel = selected && (units.find((u) => u.name === selected.unit.name && selected.path.length === drill.length + 1) ?? selected.unit);
  return (
    <>
      <Section index={UNIT_SECTION} title="Where — Expense Growth by Unit" question="which units added the cost" loading={state.loading}>
        <Crumbs root={scopeName} path={drill.map((d) => d.value)} onJump={(i) => setDrill((d) => d.slice(0, i))} />
        <Loaded state={state}>
          <ul className="space-y-1">
            {ranked.map(({ u, e }) => {
              const d = e[L] - e[0];
              running += d;
              return (
                <li key={u.name} className={`grid grid-cols-[1.25rem_minmax(0,16rem)_1fr_auto] items-center gap-2 text-[11px] rounded px-1 py-px ${selected?.unit.name === u.name ? 'bg-[#FFF3C4]' : 'hover:bg-gray-50'}`}>
                  {level !== 'pc' ? (
                    <button type="button" aria-label={`Drill into ${u.name}`} className="text-gray-500 hover:text-gray-900" onClick={() => setDrill((x) => [...x, { level, value: u.name }])}>
                      ›
                    </button>
                  ) : (
                    <span />
                  )}
                  <button type="button" className="text-left min-w-0 break-words leading-tight pr-1" title={`Show ${u.name} in section ${String(UNIT_SECTION + 1).padStart(2, '0')}`} onClick={() => setSelected({ unit: u, path: [...drill, { level, value: u.name }] })}>
                    {u.name}
                    <span className="block text-[10px] text-gray-500 break-words">
                      {mm(e[0])} → {mm(e[L])} · {spct(growth(e[0], e[L]))} · {totD > 0 ? `${pf(d / totD)} of increase · running ${pf(running / totD)}` : ''}
                    </span>
                  </button>
                  <span className="h-3 bg-gray-100 rounded-sm overflow-hidden">
                    <span className="block h-full" style={{ width: `${(Math.abs(d) / max) * 100}%`, background: d > 0 ? '#D96B6B' : '#6DA064' }} />
                  </span>
                  <span className={`tabular-nums font-semibold w-16 text-right ${tone(d, true)}`}>{sdol(d)}</span>
                </li>
              );
            })}
          </ul>
          <p className="text-[10.5px] text-gray-500 mt-1">Click a unit to show its detail below; › drills into it.</p>
        </Loaded>
      </Section>
      <Section index={UNIT_SECTION + 1} title="Selected Unit Detail" question={sel ? sel.name : 'pick a unit above'}>
        {sel && selected ? <UnitDetail unit={sel} info={info} drill={selected.path} withAlloc={withAlloc} totalExp={expenses(total)[L]} /> : <p className="text-xs text-gray-500">Select a unit in section {String(UNIT_SECTION).padStart(2, '0')}.</p>}
      </Section>
    </>
  );
}

function UnitDetail({ unit, info, drill, withAlloc, totalExp }: { unit: Unit; info: ShellInfo; drill: DrillStep[]; withAlloc: boolean; totalExp: number }) {
  const { labels } = info.window;
  const L = labels.length - 1;
  const e = expenses(unit.pl);
  const support = isSupport(unit.pl);
  const { state, drivers } = useDrivers(info.scope, info.window, withAlloc, drill);
  const top = drivers.filter((d) => !isAlloc(d)).sort((a, b) => b.delta - a.delta).slice(0, 6);
  const ed = e[L] - e[0];
  return (
    <>
      <KpiRow count={5}>
        <Kpi label={`Expenses ${labels[L]}`} value={mm(e[L])} sub={`${sdol(ed)} since ${labels[0]}`} subTone={tone(ed, true)} />
        <Kpi label={`${L}-yr CAGR`} value={spct(cagr(e[0], e[L], L))} accent="#53565A" />
        <Kpi label="Share of scope expense" value={pf(totalExp ? e[L] / totalExp : null)} />
        <Kpi label="Expense per revenue $" value={support ? 'none' : pf(margin(e[L], unit.pl.rev[L]))} sub={support ? 'support / cost center' : undefined} accent="#53565A" />
        <Kpi label="Years expense rose" value={`${yearsUp(e)} of ${L}`} />
      </KpiRow>
      <SubVisual title={`${unit.name} — expenses by category`} className="mt-2">
        <StackedColumns
          labels={labels}
          stacks={EXPENSE_CATS.map((c) => ({ key: c.key, name: c.label, color: c.color, values: expOf(unit.pl, c.key) }))}
          line={support ? undefined : { name: 'Gross margin', color: '#C0392B', values: unit.pl.gm }}
          height={230}
        />
      </SubVisual>
      <SubVisual title="Top drivers in this unit" className="mt-2">
      <Loaded state={state}>
        <table className="min-w-full border-collapse text-[12.5px] tabular-nums text-ink">
          <Head first="Expense line" cells={[`${labels[0]}→${labels[L]}`, 'Δ', 'Share', 'Yrs up']} />
          <tbody>
            {top.map((d) => (
              <tr key={d.key} className="border-t border-line/60">
                <td className="px-2.5 py-[5px]">
                  {d.name} <span className="text-gray-500 text-[10.5px]">· {catLabel[d.cat]}</span>
                </td>
                <td className={td}>
                  {mm(d.values[0])} → {mm(d.values[L])}
                </td>
                <td className={`${td} ${tone(d.delta, true)}`}>{sdol(d.delta)}</td>
                <td className={td}>{ed > 0 ? pf(d.delta / ed) : '–'}</td>
                <td className={td}>{d.yearsUp} of {L}</td>
              </tr>
            ))}
            <tr className="bg-soft font-bold border-t border-line">
              <td className="px-2.5 py-[5px]">Unit total</td>
              <td className={td}>
                {mm(e[0])} → {mm(e[L])}
              </td>
              <td className={`${td} ${tone(ed, true)}`}>{sdol(ed)}</td>
              <td className={td}>{ed > 0 ? '100%' : '–'}</td>
              <td className={td}>{yearsUp(e)} of {L}</td>
            </tr>
          </tbody>
        </table>
      </Loaded>
      </SubVisual>
    </>
  );
}

function Structure({ units, labels }: { units: Unit[]; labels: string[] }) {
  const L = labels.length - 1;
  const buckets = structureBuckets(units);
  const total = buckets.reduce((s, b) => s + b.delta, 0);
  const start = buckets.reduce((s, b) => s + b.from, 0);
  const steps = [
    { label: `Expenses ${labels[0]}`, value: start, total: true },
    ...buckets.filter((b) => Math.abs(b.delta) >= 5e4).map((b) => ({ label: b.label, value: b.delta })),
    { label: `Expenses ${labels[L]}`, value: start + total, total: true },
  ];
  const nw = buckets.find((b) => b.key === 'new')!;
  return (
    <>
      <Bridge steps={steps} badPositive height={220} />
      <table className="min-w-full border-collapse text-[12.5px] tabular-nums text-ink mt-2">
        <Head first="Bucket" cells={['Centers', labels[0], labels[L], 'Δ', 'Share of change']} />
        <tbody>
          {buckets.map((b) => (
            <tr key={b.key} className="border-t border-line/60">
              <td className="px-2.5 py-[5px]">{b.label}</td>
              <td className={td}>{b.units.length}</td>
              <td className={td}>{mm(b.from)}</td>
              <td className={td}>{mm(b.to)}</td>
              <td className={`${td} ${tone(b.delta, true)}`}>{sdol(b.delta)}</td>
              <td className={td}>{Math.abs(total) > 1 ? pf(b.delta / total) : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {nw.units.length > 0 && (
        <p className="flex flex-wrap gap-1 mt-2 text-[10.5px]">
          <span className="text-gray-500 mr-1">New since {labels[0]}:</span>
          {nw.units.map((u) => (
            <span key={u} className="rounded-full bg-[#FFF3C4] border border-[#E0B400] px-2 py-0.5">
              {u}
            </span>
          ))}
        </p>
      )}
    </>
  );
}
