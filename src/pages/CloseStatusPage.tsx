import { Fragment, useMemo, useState } from 'react';

import { Busy, Card, Guard, Segmented } from '@/components/cfo/ui';
import { CLOSE_STATUS_HELP } from '@/components/help/pageDefinitions';
import { ReportLayout } from '@/components/ReportLayout';
import { useVisualTable } from '@/components/visual/registry';
import { useDax } from '@/hooks/useDax';
import { closeStatusQuery, closeStripQuery, companyCloses, keyOf, monthOf, periodName, stateOf, type CloseState, type CompanyClose } from '@/services/close/status';
import { lastClosedQuery } from '@/services/planning/dax';

const SHOW = ['All', 'Open', 'Closed', 'Mixed', 'No data'] as const;
type Show = (typeof SHOW)[number];
/** Months in each company's close strip, ending at the prior month. */
const STRIP = 6;

const STATE_TEXT: Record<CloseState, string> = { closed: 'Closed', open: 'Open', mixed: 'Mixed', none: 'No data' };
const SHOW_STATE: Record<Exclude<Show, 'All'>, CloseState> = { Open: 'open', Closed: 'closed', Mixed: 'mixed', 'No data': 'none' };
const STATE_STYLE: Record<CloseState, string> = {
  closed: 'bg-[#E6F2EA] text-[#1F7A4D] border-[#B9DCC5]',
  open: 'bg-[#FFF4D6] text-[#8A5A00] border-[#F0D58C]',
  mixed: 'bg-[#FBE9E7] text-neg border-[#F1C1BB]',
  none: 'bg-soft text-muted border-line',
};
const STATE_DOT: Record<CloseState, string> = { closed: '#1F7A4D', open: '#C98A00', mixed: '#B42318', none: '#9A9893' };

function StateBadge({ state }: { state: CloseState }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-px text-[10.5px] font-semibold ${STATE_STYLE[state]}`}>
      <span aria-hidden className="w-1.5 h-1.5 rounded-full" style={{ background: STATE_DOT[state] }} />
      {STATE_TEXT[state]}
    </span>
  );
}

/**
 * Close Status: which company codes have closed the prior month (the model's "Prior Period") and which
 * are still open, by FACT_SAP_PCA01[Closed Flag], with each one's last closed period and its flag for the
 * six months to the prior month. Every company the viewer can see is listed; the sidebar filters don't apply.
 */
export function CloseStatusPage() {
  const prior = useDax(lastClosedQuery());
  const key = typeof prior.rows?.[0]?.key === 'number' ? prior.rows[0].key : Number(prior.rows?.[0]?.key) || null;
  const status = useDax(key ? closeStatusQuery(key) : null);
  const all = useMemo(() => (key && status.rows ? companyCloses(status.rows, key) : []), [key, status.rows]);
  const strip = useMemo(() => (key ? Array.from({ length: STRIP }, (_, i) => keyOf(monthOf(key) - (STRIP - 1 - i))) : []), [key]);
  const months = useDax(strip.length ? closeStripQuery(strip) : null);
  // Each company's flag in each strip month: "CompanyNameWithCode|FISCPER" → state.
  const flags = useMemo(
    () => new Map((months.rows ?? []).map((r) => [`${r.CompanyNameWithCode}|${r.FISCPER}`, stateOf(r.minF, r.maxF)])),
    [months.rows],
  );
  const [show, setShow] = useState<Show>('All');
  const [search, setSearch] = useState('');

  const count = (s: CloseState) => all.filter((c) => c.state === s).length;
  const q = search.trim().toLowerCase();
  const shown = all.filter(
    (c) => (show === 'All' ? c.state !== 'none' : c.state === SHOW_STATE[show]) && (!q || `${c.code} ${c.name} ${c.group}`.toLowerCase().includes(q)),
  );
  const segments = [...new Set(shown.map((c) => c.segment))].sort((a, b) => (a === 'Unassigned' ? 1 : b === 'Unassigned' ? -1 : a.localeCompare(b)));
  const priorText = key ? periodName(key) : '…';

  return (
    <ReportLayout title="Close Status" help={CLOSE_STATUS_HELP} requireSelection={false} resettable={false}>
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden flex flex-col gap-3 pr-1">
        <Busy value={prior.loading || status.loading || months.loading}>
          <Guard states={[prior, status, months]}>
            <section className="bg-white rounded-lg border border-line px-4 py-3 flex flex-wrap items-end gap-x-8 gap-y-3">
              <div className="min-w-[min(100%,320px)] flex-1">
                <h2 className="text-[16px] font-bold text-ink">Close status · {priorText}</h2>
                <p className="mt-0.5 text-[11.5px] text-muted">
                  Which months each company code has closed, by the model’s Closed Flag (1 closed, 0 open): the prior month (the model’s Prior Period),
                  each company’s last closed month and the six months to the prior month. Each company closes on its own calendar; while a month is
                  open its actuals can still change, so reporting for that company may not be final.
                </p>
              </div>
              <div className="flex gap-6">
                {(['closed', 'open', ...(count('mixed') ? (['mixed'] as const) : []), 'none'] as const).map((s) => (
                  <button key={s} type="button" onClick={() => setShow(STATE_TEXT[s] as Show)} className="text-left group" title={`Show ${STATE_TEXT[s].toLowerCase()} companies`}>
                    <span className="block text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted group-hover:text-ink">{STATE_TEXT[s]}</span>
                    <span className="block text-[24px] font-bold leading-tight tabular-nums" style={{ color: s === 'none' ? undefined : STATE_DOT[s] }}>
                      {status.rows ? count(s) : '—'}
                    </span>
                  </button>
                ))}
              </div>
            </section>
            <CloseTable shown={shown} segments={segments} strip={strip} flags={flags} priorText={priorText}>
              <div className="flex flex-wrap items-center gap-2">
                <Segmented<Show>
                  label="Show"
                  options={SHOW.filter((o) => o !== 'Mixed' || count('mixed') > 0)}
                  value={show}
                  onChange={setShow}
                  labels={{ All: 'Open & closed' }}
                  titles={{ 'No data': 'No flagged rows for the month (no actuals, e.g. dormant entities)', Mixed: 'Both 1 and 0 flags in the month — check the source' }}
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search code, company or group"
                  aria-label="Search companies"
                  className="h-7 w-56 rounded-md border border-line bg-white px-2 text-[11.5px] placeholder:text-muted"
                />
              </div>
            </CloseTable>
          </Guard>
        </Busy>
      </main>
    </ReportLayout>
  );
}

function CloseTable({
  shown,
  segments,
  strip,
  flags,
  priorText,
  children,
}: {
  shown: CompanyClose[];
  segments: string[];
  strip: number[];
  flags: Map<string, CloseState>;
  priorText: string;
  children: React.ReactNode;
}) {
  useVisualTable({
    columns: ['Segment', 'Group', 'Code', 'Company', `${priorText}`, 'Last closed', 'Months behind'],
    rows: shown.map((c) => [c.segment, c.group, c.code, c.name, STATE_TEXT[c.state], c.lastClosed ? periodName(c.lastClosed) : null, c.behind]),
    kind: 'number',
  });
  return (
    <Card title="Company codes" note={`status for ${priorText} · last closed period · the ${STRIP} months to ${priorText}`}>
      <div className="mb-2">{children}</div>
      <div className="overflow-x-auto">
        <table className="w-full text-[11.5px]">
          <thead className="bg-white">
            {/* Pinned below the page's context bar while the list scrolls (usePinnedHeaders); opaque so rows don't show through. */}
            <tr className="text-left text-[10.5px] uppercase tracking-[0.06em] text-muted border-b border-line bg-white">
              <th className="py-1.5 pr-3 font-semibold">Code</th>
              <th className="py-1.5 pr-3 font-semibold">Company</th>
              <th className="py-1.5 pr-3 font-semibold">Group</th>
              <th className="py-1.5 pr-3 font-semibold">{priorText}</th>
              <th className="py-1.5 pr-3 font-semibold">Last closed</th>
              <th className="py-1.5 pr-3 font-semibold text-right">Behind</th>
              <th className="py-1.5 font-semibold">
                <span className="flex gap-1">
                  {strip.map((k) => (
                    <span key={k} className="w-6 text-center normal-case tracking-normal">
                      P{String(k % 1000).padStart(2, '0')}
                    </span>
                  ))}
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            {segments.map((seg) => (
              <Fragment key={seg}>
                <tr>
                  <td colSpan={7} className="pt-3 pb-1 text-[11px] font-bold text-ink">
                    {seg} <span className="font-normal text-muted">· {shown.filter((c) => c.segment === seg).length}</span>
                  </td>
                </tr>
                {shown
                  .filter((c) => c.segment === seg)
                  .map((c) => (
                    <tr key={c.code} className="border-t border-line/70 hover:bg-soft">
                      <td className="py-1 pr-3 tabular-nums text-muted">{c.code}</td>
                      <td className="py-1 pr-3 font-semibold text-ink whitespace-nowrap">{c.name}</td>
                      <td className="py-1 pr-3 text-gray-700 whitespace-nowrap">{c.group}</td>
                      <td className="py-1 pr-3">
                        <StateBadge state={c.state} />
                      </td>
                      <td className="py-1 pr-3 tabular-nums text-gray-700 whitespace-nowrap">{c.lastClosed ? periodName(c.lastClosed) : 'Never'}</td>
                      <td className={`py-1 pr-3 text-right tabular-nums ${c.behind ? 'font-semibold text-[#8A5A00]' : 'text-muted'}`}>
                        {c.behind === null ? '—' : c.behind === 0 ? '—' : `${c.behind} mo`}
                      </td>
                      <td className="py-1">
                        <span className="flex gap-1">
                          {strip.map((k) => {
                            const st = flags.get(`${c.nameWithCode}|${k}`) ?? 'none';
                            return (
                              <span
                                key={k}
                                title={`${periodName(k)}: ${STATE_TEXT[st].toLowerCase()}`}
                                className="w-6 h-3 rounded-sm border"
                                style={
                                  st === 'none'
                                    ? { borderStyle: 'dashed', borderColor: 'var(--color-line, #ddd)' }
                                    : st === 'open'
                                      ? { borderColor: STATE_DOT.open }
                                      : { background: STATE_DOT[st], borderColor: STATE_DOT[st] }
                                }
                              />
                            );
                          })}
                        </span>
                      </td>
                    </tr>
                  ))}
              </Fragment>
            ))}
            {!shown.length && (
              <tr>
                <td colSpan={7} className="py-3 text-muted">
                  No companies match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
