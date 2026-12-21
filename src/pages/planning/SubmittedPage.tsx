import { Fragment, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { SUBMITTED_HELP } from '@/components/help/planningDefinitions';
import { MasterPanel } from '@/components/planning/MasterPanel';
import { Btn, Busy, inputCls, KindBadge, Notice, PlanningShell, StatusBadge } from '@/components/planning/ui';
import { ValidationSummary } from '@/components/planning/ValidationSummary';
import { TeamProgress } from '@/components/planning/TeamProgress';
import { usePlanList, usePlanning } from '@/hooks/PlanningContext';
import { usePlanningSetup } from '@/hooks/usePlanningSetup';
import { activeCycle } from '@/hooks/useWorkflow';
import { canBeMaster, isMaster, makeMaster } from '@/services/planning/master';
import { fullySigned, SIGN_DATA, type SignState } from '@/services/planning/signoff';
import { ORG_LEVEL } from '@/services/planning/org';
import { publishDetail, setStatus } from '@/services/planning/actions';
import type { DetailRow } from '@/services/planning/detail';
import { lastClosedQuery } from '@/services/planning/dax';
import { runDax } from '@/services/financials/runDax';
import { describe, ordered, type PlanOutput } from '@/services/planning/engine';
import { money } from '@/services/planning/format';
import type { AuditEntry, PlanRecord } from '@/services/planning/model';
import { buildTree } from '@/services/planning/structure';

type Show = 'submitted' | 'draft' | 'all';
const SHOW: { value: Show; label: string; title: string }[] = [
  { value: 'submitted', label: 'Submitted', title: 'Budgets and plans submitted for review (and any approved)' },
  { value: 'draft', label: 'Saved, not submitted', title: 'Saved from the Budget Builder but not submitted yet' },
  { value: 'all', label: 'All', title: 'Every saved budget and plan' },
];

/** Full-year lines of a saved plan, in statement order. */
const SUMMARY: [string, string, boolean?][] = [
  ['rev', 'Revenues'],
  ['cogs', 'Cost of sales'],
  ['pl:gm', 'Gross margin', true],
  ['g:opex', 'Operating expenses (total)'],
  ['pl:ebitda', 'EBITDA', true],
  ['da', 'Depreciation & amortization'],
  ['pl:tc', 'Operating income', true],
  ['other', 'Other income (expense)'],
  ['int', 'Interest & financing'],
  ['pl:nibt', 'Net income before taxes', true],
  ['tax', 'Provision for income taxes'],
  ['pl:niat', 'Net income after taxes', true],
];

const when = (iso: string) => (iso ? new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

/**
 * Submitted Budgets & Plans: the budgets and plans saved from the Budget Builder, which have been submitted
 * (and when, by whom), each with its full-year income statement, the changes it was built with and its history.
 */
export function SubmittedPage() {
  const { plans, loading, error, refresh, store, user } = usePlanList();
  const { canLead, cycles } = usePlanningSetup();
  // Opens on Drafts when that's all there is (a just-built plan is a draft), else on Submitted.
  const [show, setShow] = useState<Show>(() =>
    !plans || plans.some((p) => p.kind !== 'scenario' && (p.status === 'submitted' || p.status === 'approved')) ? 'submitted' : 'draft'
  );
  const [find, setFind] = useState('');
  // ?open=<id> (from Planning Cycles) opens that plan's row.
  const [params] = useSearchParams();
  const [open, setOpen] = useState<string | undefined>(() => params.get('open') ?? undefined);
  const [busy, setBusy] = useState<string>();

  const q = find.trim().toLowerCase();
  const list = (plans ?? [])
    .filter((p) => p.kind !== 'scenario' && p.status !== 'archived')
    .filter((p) => (show === 'all' ? true : show === 'submitted' ? p.status === 'submitted' || p.status === 'approved' : p.status === 'draft'))
    .filter((p) => !q || `${p.name} ${p.scopeLabel} FY${p.fiscalYear} ${p.updatedBy} ${p.createdBy}`.toLowerCase().includes(q))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const counts = {
    submitted: (plans ?? []).filter((p) => p.kind !== 'scenario' && (p.status === 'submitted' || p.status === 'approved')).length,
    draft: (plans ?? []).filter((p) => p.kind !== 'scenario' && p.status === 'draft').length,
  };

  const change = async (p: PlanRecord, status: 'submitted' | 'draft' | 'approved', asMaster = false) => {
    const verb =
      status === 'submitted'
        ? asMaster
          ? 'Submit as a master plan'
          : 'Submit'
        : status === 'approved'
          ? 'Approve and lock'
          : p.status === 'approved'
            ? 'Reopen as a draft'
            : 'Return to draft';
    const extra =
      status === 'approved'
        ? ' It becomes read-only; a change then needs a new version.'
        : asMaster
          ? ` Its ${ORG_LEVEL[p.settings.groupBy!].label.toLowerCase()}s can then be assigned to people, who submit them into it.`
          : '';
    // A master is normally approved once every level of its roll-up is signed off.
    let unsigned = '';
    if (status === 'approved' && isMaster(p)) {
      const st = await store.getData<SignState>(p.id, SIGN_DATA).catch(() => undefined);
      if (!fullySigned(st)) unsigned = '\n\nNot every level of its sign-off (company → group → segment) is signed off yet.';
    }
    if (!confirm(`${verb} “${p.name}”?${extra}${unsigned}`)) return;
    setBusy(p.id);
    try {
      await setStatus(store, user, p, status);
      // Joins the active open cycle for its fiscal year, so it shows on Master Plans and can be assigned at once.
      const cycle = activeCycle(cycles);
      const joins = cycle && cycle.status === 'open' && cycle.fiscalYear === p.fiscalYear ? cycle.id : undefined;
      if (asMaster) await makeMaster(store, user, { ...p, status }, joins);
      await refresh();
    } catch (e) {
      alert(`Couldn't ${verb.toLowerCase()}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(undefined);
    }
  };

  // Drafts only (a submitted one is returned to draft first), and the name must be typed: there is no undo.
  const remove = async (p: PlanRecord) => {
    const typed = prompt(
      `Delete “${p.name}”${p.version > 1 ? ` v${p.version}` : ''} permanently? Its basis, changes, results, company × profit center × GL detail and history are all removed; this can't be undone.

Type the name to confirm:`
    );
    if (typed === null) return;
    if (typed.trim() !== p.name.trim()) {
      alert('The name didn’t match, so nothing was deleted.');
      return;
    }
    setBusy(p.id);
    try {
      await store.deletePlan(p.id);
      if (open === p.id) setOpen(undefined);
      await refresh();
    } catch (e) {
      alert(`Couldn't delete it: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(undefined);
    }
  };

  const context = (
    <>
      <span role="group" aria-label="Show" className="inline-flex rounded border border-gray-300 overflow-hidden">
        {SHOW.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={show === o.value}
            title={o.title}
            onClick={() => setShow(o.value)}
            className={`px-2.5 py-1 text-[11.5px] ${show === o.value ? 'bg-ink text-white font-semibold' : 'bg-white text-gray-700 hover:bg-soft'}`}
          >
            {o.label}
            {o.value !== 'all' && <span className="ml-1 opacity-70">({counts[o.value]})</span>}
          </button>
        ))}
      </span>
      <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find by name, scope, year or person…" aria-label="Find a budget or plan" className={`${inputCls} w-72`} />
      <span className="ml-auto inline-flex items-center gap-2">
        {loading && <Busy label="Loading…" />}
        <Btn small onClick={() => void refresh()} title="Reload the list from the app's database">
          Refresh
        </Btn>
        <Link to="/planning/builder" className="text-[11.5px] underline text-gray-700 hover:text-ink">
          Build a new budget or plan ›
        </Link>
      </span>
    </>
  );

  return (
    <PlanningShell title="Submitted Budgets & Plans" help={SUBMITTED_HELP} context={context}>
      <ValidationSummary />
      <TeamProgress />
      {error && (
        <Notice title="The list couldn't be loaded" tone="error">
          {error}
        </Notice>
      )}
      {plans && !list.length && (
        <Notice title={show === 'submitted' ? 'Nothing has been submitted yet' : 'Nothing to show'}>
          {show === 'submitted' ? (
            <>
              Build a budget or plan in the <Link to="/planning/builder" className="underline">Budget Builder</Link>, save it, then click <b>Submit</b> there. It appears here
              with who submitted it and when.
            </>
          ) : (
            'No saved budgets or plans match.'
          )}
        </Notice>
      )}
      {list.length > 0 && (
        <section className="bg-white rounded-lg border border-line overflow-hidden">
          <table className="w-full text-[12px]">
            <thead className="bg-ink text-white">
              <tr>
                {['', 'Name', 'Type', 'Year', 'Scope', 'Status', 'Net income', 'Submitted / last changed', ''].map((h, i) => (
                  <th key={i} className={`px-3 py-2 font-bold ${i === 6 ? 'text-right' : 'text-left'}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((p) => {
                const isOpen = open === p.id;
                return (
                  <Fragment key={p.id}>
                    <tr className={`border-t border-line ${isOpen ? 'bg-[#FFF8DB]' : 'hover:bg-soft'}`}>
                      <td className="pl-3 py-2 w-6">
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          aria-label={`${isOpen ? 'Hide' : 'Show'} ${p.name}`}
                          onClick={() => setOpen(isOpen ? undefined : p.id)}
                          className="grid place-items-center w-5 h-5 rounded border border-gray-300 bg-white text-gray-600 hover:text-ink"
                        >
                          <svg viewBox="0 0 10 10" className={`w-2.5 h-2.5 transition-transform ${isOpen ? 'rotate-90' : ''}`} aria-hidden>
                            <path d="M3 1.5 7 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
                          </svg>
                        </button>
                      </td>
                      <td className="px-3 py-2 font-semibold text-ink">
                        {p.name}
                        {p.version > 1 && <span className="ml-1 font-normal text-muted">v{p.version}</span>}
                      </td>
                      <td className="px-3 py-2">
                        <KindBadge kind={p.kind} />
                      </td>
                      <td className="px-3 py-2 tabular-nums">FY{p.fiscalYear}</td>
                      <td className="px-3 py-2 max-w-[320px] truncate" title={p.scopeLabel}>
                        {p.scopeLabel}
                      </td>
                      <td className="px-3 py-2">
                        <StatusBadge status={p.status} />
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{money(p.netIncome)}</td>
                      <td className="px-3 py-2 text-gray-600">
                        {when(p.updatedAt)} · {p.updatedBy}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <Link
                          to={`/planning/builder?plan=${encodeURIComponent(p.id)}`}
                          className="mr-2 text-[11px] underline text-gray-600 hover:text-ink"
                          title="Open it in the Budget Builder (read-only if it is submitted, approved, or a master plan you don't own)"
                        >
                          Open
                        </Link>
                        {p.status === 'draft' && (
                          <span className="inline-flex gap-1.5">
                            <Btn small tone="danger" disabled={busy === p.id} onClick={() => void remove(p)} title="Delete this draft and everything stored with it (asks you to type its name)">
                              {busy === p.id ? 'Working…' : 'Delete'}
                            </Btn>
                            {canLead(p) && canBeMaster(p) && !isMaster(p) && (
                              <Btn
                                small
                                disabled={busy === p.id}
                                onClick={() => void change(p, 'submitted', true)}
                                title="Submit it and make it a master plan: its units can then be assigned to people, who submit them into it (planning leads only)"
                              >
                                Submit as master
                              </Btn>
                            )}
                            <Btn small tone="primary" disabled={busy === p.id} onClick={() => void change(p, 'submitted')} title="Submit this saved draft">
                              Submit
                            </Btn>
                          </span>
                        )}
                        {p.status === 'submitted' && (
                          <span className="inline-flex gap-1.5">
                            <Btn
                              small
                              disabled={busy === p.id}
                              onClick={() => void change(p, 'draft')}
                              title="Take it back to a draft (e.g. to change it before submitting again, or to delete it)"
                            >
                              Return to draft
                            </Btn>
                            {canLead(p) && (
                              <Btn
                                small
                                tone="primary"
                                disabled={busy === p.id}
                                onClick={() => void change(p, 'approved')}
                                title="Approve it: it is locked (read-only); a change then needs a new version (planning leads only)"
                              >
                                Approve
                              </Btn>
                            )}
                          </span>
                        )}
                        {p.status === 'approved' && canLead(p) && (
                          <Btn
                            small
                            disabled={busy === p.id}
                            onClick={() => void change(p, 'draft')}
                            title="Unlock it as a draft (planning leads only); the audit records who and when"
                          >
                            Reopen
                          </Btn>
                        )}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-[#FFFCF0]">
                        <td colSpan={9} className="px-4 pb-4 pt-1">
                          <PlanDetail plan={p} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
      {!plans && !error && <Busy label="Loading saved budgets and plans…" />}
    </PlanningShell>
  );
}

/** One plan opened: its full-year income statement, the changes it was built with, and its history. */
function PlanDetail({ plan }: { plan: PlanRecord }) {
  const { store } = usePlanList();
  const [state, setState] = useState<{ results?: Map<string, number[]>; changes?: string[]; audit?: AuditEntry[]; error?: string }>({});
  useEffect(() => {
    let live = true;
    Promise.all([store.getResults(plan.id), store.getPlan(plan.id)]).then(
      ([results, bundle]) => {
        if (!live) return;
        // Lines, groups and accounts by name ("Revenues", "Operating expenses (total)"…).
        const tree = buildTree(bundle.leaves);
        const label = (n: string) => {
          const node = n.includes('§') ? n.slice(n.indexOf('§') + 1) : n;
          return tree.nodes.get(node)?.label ?? node;
        };
        setState({
          results,
          changes: ordered(bundle.assumptions).map((a) => `${a.label ? `${a.label} — ` : ''}${describe(a, label)}`),
          audit: [...bundle.audit].sort((a, b) => b.at.localeCompare(a.at)),
        });
      },
      (e) => live && setState({ error: e instanceof Error ? e.message : String(e) })
    );
    return () => {
      live = false;
    };
  }, [plan.id, store]);

  if (state.error) return <p className="text-[11.5px] text-neg">Couldn't load it: {state.error}</p>;
  if (!state.results) return <Busy label="Loading…" />;
  const fy = (n: string) => {
    const s = state.results!.get(n);
    return s ? s.reduce((a, b) => a + b, 0) : null;
  };
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(320px,420px)_1fr] text-[11.5px]">
      <div>
        <p className="mb-1 font-semibold text-ink">
          FY{plan.fiscalYear} {plan.kind === 'budget' ? 'Budget' : 'Plan'}, full year
        </p>
        <table className="w-full tabular-nums">
          <tbody>
            {SUMMARY.map(([node, label, total]) => {
              const v = fy(node);
              return (
                <tr key={node} className={`border-b border-line ${total ? 'font-semibold bg-[#F4F3EE]' : ''} ${node === 'pl:niat' ? 'bg-brand-soft' : ''}`}>
                  <th scope="row" className="py-0.5 pr-3 text-left font-[inherit]">
                    {label}
                  </th>
                  <td className={`py-0.5 text-right ${v !== null && v < 0 ? 'text-neg' : ''}`}>{v === null ? '—' : money(v)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-1 text-[10.5px] text-muted">Model sign: revenue positive, costs negative.</p>
      </div>
      <div className="grid gap-3 content-start">
        <div>
          <p className="mb-1 font-semibold text-ink">Built from</p>
          <p className="text-gray-700">
            Basis: {plan.baselineMethod === 'existing-plan' ? `the model ${plan.baselineParams.model === 'bgt' ? 'Budget' : 'Plan'} FY${plan.baselineParams.sourceYear}` : plan.baselineMethod === 'actual-plan' ? `FY${plan.baselineParams.sourceYear} Actual + ${plan.baselineParams.model === 'bgt' ? 'Budget' : 'Plan'}` : plan.baselineMethod === 'prior-year' ? `Actuals FY${plan.baselineParams.sourceYear}` : plan.baselineMethod.replace(/-/g, ' ')}
            {' · '}created {when(plan.createdAt)} by {plan.createdBy}
          </p>
        </div>
        <div>
          <p className="mb-1 font-semibold text-ink">Changes to the basis ({state.changes!.length})</p>
          {state.changes!.length ? (
            <ol className="list-decimal pl-5 grid gap-0.5 text-gray-700 max-h-40 overflow-y-auto">
              {state.changes!.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ol>
          ) : (
            <p className="text-muted">None: it equals its basis.</p>
          )}
        </div>
        <DetailBlock plan={plan} niat={fy('pl:niat')} />
        <MasterPanel plan={plan} />
        <div>
          <p className="mb-1 font-semibold text-ink">History</p>
          <ul className="grid gap-0.5 text-gray-700 max-h-32 overflow-y-auto">
            {state.audit!.map((a) => (
              <li key={a.id}>
                <span className="text-muted">{when(a.at)}</span> · {a.actor} · {a.action === 'status' ? `status ${a.detail}` : `${a.action}${a.detail ? `: ${a.detail}` : ''}`}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}


const PERIODS = Array.from({ length: 12 }, (_, i) => `P${String(i + 1).padStart(2, '0')}`);
const csvCell = (v: string | number) => (typeof v === 'number' ? String(Math.round(v * 100) / 100) : /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Saves the detail as a CSV at the submitted grain: one row per company × profit center × GL, P01–P12. */
function downloadCsv(plan: PlanRecord, rows: DetailRow[]) {
  const head = ['Company code', 'Company', 'Profit center', 'Profit center name', 'GL account', 'GL description', ...PERIODS, 'Total'];
  const lines = rows.map((r) =>
    [r.companyCode, r.companyName, r.profitCenter, r.profitCenterName, r.glAccount, r.glDescription, ...r.values, r.values.reduce((a, b) => a + b, 0)].map(csvCell).join(',')
  );
  const blob = new Blob([[head.join(','), ...lines].join('\r\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${plan.name.replace(/[^\w -]+/g, '')} v${plan.version} - FY${plan.fiscalYear} detail.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/**
 * The plan at its submission grain (PlanDetail): how many company × profit center × GL rows, whether they add up to
 * the plan's net income, a CSV of them, and — for plans saved before the detail existed — a way to write it now.
 */
function DetailBlock({ plan, niat }: { plan: PlanRecord; niat: number | null }) {
  const { store, user } = usePlanning();
  const [rows, setRows] = useState<DetailRow[]>();
  const [error, setError] = useState<string>();
  const [step, setStep] = useState<string>();
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let live = true;
    setRows(undefined);
    store.getDetail(plan.id).then(
      (r) => live && setRows(r),
      (e) => live && setError(e instanceof Error ? e.message : String(e))
    );
    return () => {
      live = false;
    };
  }, [plan.id, store, reload]);

  // From the stored results (account rows are among them); broken-out plans keep their unit accounts only in the Builder.
  const write = async () => {
    setError(undefined);
    setStep('Preparing…');
    try {
      const [bundle, results, last] = await Promise.all([store.getPlan(plan.id), store.getResults(plan.id), runDax(lastClosedQuery())]);
      // Its leaves, plus accounts that joined through plan-year actuals (they are among the stored account results).
      const have = new Set(bundle.leaves.map((l) => l.node));
      const extra = [...results.keys()].filter((k) => k.includes(':') && !/^(pl|g|bs|pct):/.test(k) && !have.has(k)).map((k) => ({ node: k, label: k, sort: 9999 }));
      const tree = buildTree([...bundle.leaves, ...extra]);
      const status = await publishDetail(store, bundle, Number(last[0]?.key) || 0, tree, { values: results } as PlanOutput, user, setStep);
      if (status.error) setError(status.error);
      setReload((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStep(undefined);
    }
  };

  const total = rows?.reduce((t, r) => t + r.values.reduce((a, b) => a + b, 0), 0) ?? 0;
  const ties = niat !== null && Math.abs(total - niat) < 1;
  const count = (f: (r: DetailRow) => string) => new Set(rows?.map(f)).size;
  const unallocated = rows?.filter((r) => !r.profitCenter && !r.companyCode).length ?? 0;
  return (
    <div>
      <p className="mb-1 font-semibold text-ink">Company × profit center × GL detail</p>
      {step ? (
        <Busy label={step} />
      ) : !rows ? (
        error ? null : <Busy label="Loading…" />
      ) : rows.length ? (
        <div className="grid gap-1 text-gray-700">
          <p>
            {rows.length.toLocaleString()} rows · {count((r) => r.companyCode)} compan{count((r) => r.companyCode) === 1 ? 'y' : 'ies'} · {count((r) => r.profitCenter)} profit
            centers · {count((r) => r.glAccount)} GL accounts · total {money(total)}{' '}
            {niat !== null && (ties ? <span className="text-[#1F7A4D]">✓ ties to net income</span> : <span className="text-neg">≠ net income {money(niat)}</span>)}
            {unallocated > 0 && <span className="text-[#9A6A00]"> · {unallocated} unallocated</span>}
          </p>
          <p className="flex flex-wrap gap-2">
            <Btn small onClick={() => downloadCsv(plan, rows)} title="One row per company × profit center × GL account, P01–P12 and total (plan signs: revenue positive, costs negative)">
              Download CSV
            </Btn>
            {!plan.settings.groupBy && (
              <Btn small onClick={() => void write()} title="Spread the saved results to company × profit center × GL again (e.g. after the model's history changed)">
                Rewrite detail
              </Btn>
            )}
          </p>
        </div>
      ) : plan.settings.groupBy ? (
        <p className="text-muted">Not written yet (saved before the detail existed). Open it in the Budget Builder and save to write it.</p>
      ) : (
        <p className="flex flex-wrap items-center gap-2 text-muted">
          Not written yet (saved before the detail existed).
          <Btn small tone="primary" onClick={() => void write()} title="Spread the saved results to company × profit center × GL rows and store them">
            Write detail now
          </Btn>
        </p>
      )}
      {error && <p className="mt-1 text-neg">{error}</p>}
    </div>
  );
}
