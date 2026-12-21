import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { CYCLES_HELP } from '@/components/help/planningDefinitions';
import { StateChip, StatusSummary } from '@/components/planning/Roster';
import { Callout } from '@/components/planning/NextStepCallout';
import { PersonInput } from '@/components/planning/PersonInput';
import { PersonCells, PersonName } from '@/components/planning/PersonLabel';
import { basisText } from '@/services/planning/basisText';
import { Btn, Busy, inputCls, Notice, PlanningShell } from '@/components/planning/ui';
import { usePlanList } from '@/hooks/PlanningContext';
import { usePlanningSetup } from '@/hooks/usePlanningSetup';
import { useDax } from '@/hooks/useDax';
import { useWorkflow } from '@/hooks/useWorkflow';
import { useRlsAccess } from '@/hooks/useRlsAccess';
import { profitCenterMapQuery } from '@/services/planning/detail';
import { resolveScope, SCOPE_LEVEL_LABEL, scopeLabel, scopesOverlap, type CompanyRow, type LeadScope, type ScopeLevel } from '@/services/planning/leadScope';
import { preloadPeople, resolveNote, resolvePerson } from '@/services/planning/resolvePerson';
import { APP_OWNER_GROUP } from '@/services/planning/appOwners';
import { SignInClaims } from '@/components/planning/SignInClaims';
import { accessRequest, grantNotice, mailtoOfDraft, teamsOfDraft, type Grant } from '@/services/planning/notify';
import { assignableUnits, isMaster, unitStatuses, type UnitStatus } from '@/services/planning/master';
import { KIND_LABEL, newId, STATUS_LABEL, type PlanCycleRec, type PlanRecord } from '@/services/planning/model';
import { ORG_LEVEL } from '@/services/planning/org';
import { fullySigned, SIGN_DATA, SIGN_LEVEL_LABEL, type SignLevel, type SignState } from '@/services/planning/signoff';

const day = (iso?: string) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');
const DATES: { key: 'driverDue' | 'submitDue' | 'signoffDue' | 'approveDue'; label: string; help: string }[] = [
  {
    key: 'driverDue',
    label: 'Volume & price loaded',
    help: 'Step 1a. Sales and pricing have uploaded their volume and price files, and a lead has published them, so plans can build revenue from them.',
  },
  {
    key: 'submitDue',
    label: 'Profit centers submit',
    help: 'Steps 2–3. Everyone assigned a profit center has submitted it. Drives “overdue” on the roster, Team progress and reminders. A due date set on a person’s own assignment wins.',
  },
  {
    key: 'signoffDue',
    label: 'Company sign-off',
    help: 'Step 4. Reviewers have accepted (or returned for changes) every submitted profit center, and each company has signed off its numbers.',
  },
  {
    key: 'approveDue',
    label: 'Final approval',
    help: 'Step 5. Planning leads approve and lock the master plans; after this the numbers are final and the SAP upload can be generated.',
  },
];

/**
 * Planning Cycles: who the planning leads are, the budget and plan rounds they run (year, type, deadlines), and a
 * status board across every master plan in each cycle.
 */
export function CyclesPage() {
  const { store, user, plans, refresh } = usePlanList();
  const setup = usePlanningSetup();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [editing, setEditing] = useState<PlanCycleRec>();
  // Everyone shown on this page (leads, roles, who added them), loaded in one query before the rows ask one by one.
  preloadPeople([...setup.roles.flatMap((r) => [r.userEmail, r.addedBy]), ...setup.workflowRoles.map((r) => r.userEmail)]);

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label);
    setError(undefined);
    try {
      await fn();
      await setup.reload();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(undefined);
    }
  };

  const fresh = (): PlanCycleRec => {
    const now = new Date().toISOString();
    // Fiscal years run July–June: FY2027 = Jul 2026 – Jun 2027.
    const current = new Date().getMonth() >= 6 ? new Date().getFullYear() + 1 : new Date().getFullYear();
    // The current year already has a Budget cycle → the usual next one is that year's Plan (re-plan); else next year's Budget.
    const replan = setup.cycles.some((c) => c.kind === 'budget' && c.fiscalYear === current);
    const fy = replan ? current : current + 1;
    const kind: PlanCycleRec['kind'] = replan ? 'forecast' : 'budget';
    return { id: newId(), name: `FY${fy} ${replan ? 'Plan' : 'Budget'}`, kind, fiscalYear: fy, status: 'open', createdBy: user, createdAt: now, updatedBy: user, updatedAt: now };
  };

  // "Open a cycle" from the prompt: the New cycle form full screen, then a "what's next" screen.
  const [focus, setFocus] = useState<'form' | 'done'>();
  const scrollTo = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  const startCycle = () => {
    if (!setup.isFullLead) return scrollTo('cycles');
    setEditing(editing ?? fresh());
    setFocus('form');
  };
  const SAVING_CYCLE = 'Saving the cycle…';
  const saveCycle = (c: PlanCycleRec) => {
    let ok = false;
    void run(SAVING_CYCLE, async () => {
      await store.saveCycle({ ...c, updatedBy: user, updatedAt: new Date().toISOString() });
      ok = true;
    }).then(() => {
      if (!ok) return;
      setEditing(undefined);
      if (focus) setFocus('done');
    });
  };
  const closeFocus = (then?: string) => {
    setFocus(undefined);
    setEditing(undefined);
    if (then) scrollTo(then);
  };
  // After a cycle: the inputs (Volume & Price first), or for an expenses-only cycle straight to building its master.
  const openCycles = setup.cycles.filter((c) => c.status === 'open');
  const expenseOnly = openCycles.length > 0 && openCycles.every((c) => c.content === 'expense');
  // Two ways on, stacked: hand out profit centers (here, below), or the inputs (an expense cycle has none: its master).
  const nextUp = expenseOnly
    ? { title: 'Your expense cycle is open.', body: 'Expenses only: no inputs to collect. Assign profit centers, or build the master from actual history.' }
    : { title: 'Your planning cycle is open.', body: 'Assign profit centers, or kick off the inputs: Volume & Price, with OpEx and Depreciation alongside it.' };
  const nextActions = (inDialog: boolean) => [
    { label: 'Assign profit centers', onClick: () => (inDialog ? closeFocus('pc-assignments') : scrollTo('pc-assignments')) },
    expenseOnly ? { label: 'Build the master', to: '/planning/builder' } : { label: 'Go to inputs', to: '/planning/drivers' },
  ];

  return (
    <PlanningShell
      title="Planning Cycles"
      help={CYCLES_HELP}
      context={
        <>
          <span className="text-gray-700">
            {setup.isAppOwner
              ? 'You are an app owner (Central BI): always a planning lead of everything.'
              : setup.noLeads
              ? 'Nobody is a planning lead yet.'
              : setup.isFullLead
                ? 'You are a planning lead of everything.'
                : setup.isLead
                  ? `You lead ${scopeLabel(setup.myLeadScope)}: you make, manage, approve and sign off its plans. Cycles, Volume & Price and roles are run by leads of everything.`
                  : setup.noLeads
                ? 'Nobody is a planning lead yet.'
                : 'Planning leads run cycles, publish Volume & Price, make masters and approve plans.'}
          </span>
          {busy && <Busy label={busy} />}
          <span className="ml-auto inline-flex gap-2">
            <Link to="/planning/drivers" className="text-[11.5px] underline text-gray-700 hover:text-ink">
              Volume &amp; Price ›
            </Link>
            <Link to="/planning/submitted" className="text-[11.5px] underline text-gray-700 hover:text-ink">
              Submitted Budgets &amp; Plans ›
            </Link>
          </span>
        </>
      }
    >
      {error && (
        <Notice title="That didn't work" tone="error">
          {error}
        </Notice>
      )}
      {setup.error && (
        <Notice title="Couldn't load the leads and cycles" tone="error">
          {setup.error}
        </Notice>
      )}
      {/* The setup path, one prompt at a time: leads → an open cycle → step 1. */}
      {setup.loaded &&
        (!setup.roles.length ? (
          <Callout
            tone="start"
            title="Start by naming your planning leads."
            body={
              setup.isAppOwner
                ? 'Leads open budget cycles, publish Volume & Price, build master plans and approve them. As an app owner you already lead everything; add the others below.'
                : `Leads open budget cycles, publish Volume & Price, build master plans and approve them. The Central BI team (${APP_OWNER_GROUP}) names them.`
            }
          />
        ) : !setup.cycles.some((c) => c.status === 'open') ? (
          <Callout tone="done" title="Now that you’ve named planning leads, open a planning cycle." body="A cycle is one budget or plan round: pick the year and the due dates, and everyone’s steps follow it." onClick={startCycle} cta="Open a cycle" />
        ) : (
          <Callout tone="done" title={nextUp.title} body={nextUp.body} actions={nextActions(false)} />
        ))}
      {focus && (
        // A dialog over the dimmed page. Clicking outside closes it; a half-filled form stays open in the Cycles section.
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-black/40 p-4 sm:p-10"
          onMouseDown={(e) => {
            if (e.target !== e.currentTarget) return;
            // A half-filled form stays in the Cycles section below (so it isn't lost); otherwise just close, in place.
            if (focus === 'form') {
              setFocus(undefined);
              scrollTo('cycles');
            } else closeFocus();
          }}
        >
          <div role="dialog" aria-modal="true" aria-label="Open a planning cycle" className="mt-[6vh] grid w-full max-w-3xl gap-4 rounded-2xl border border-line bg-white p-6 shadow-2xl">
            {focus === 'form' && editing ? (
              <>
                <div>
                  <h2 className="text-[20px] font-bold text-ink">Open a planning cycle</h2>
                  <p className="text-[13px] text-gray-700">
                    A cycle is one budget or plan round. Name it, pick its type and year; deadlines can wait until you know them.
                  </p>
                </div>
                {error && (
                  <Notice title="That didn't work" tone="error">
                    {error}
                  </Notice>
                )}
                <CycleForm value={editing} onCancel={() => closeFocus()} onSave={saveCycle} saving={busy === SAVING_CYCLE} onChange={setEditing} />
                {busy && <Busy label={busy} />}
              </>
            ) : (
              <>
                <Callout tone="done" title={nextUp.title} body={nextUp.body} actions={nextActions(true)} />
                <span>
                  <Btn small onClick={() => closeFocus()}>
                    Close
                  </Btn>
                </span>
              </>
            )}
          </div>
        </div>
      )}
      <Leads busy={!!busy} run={run} />
      <PcAssignments busy={!!busy} run={run} />

      <section id="cycles" className="scroll-mt-4 rounded-lg border border-line bg-white p-3 grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[14px] font-semibold text-ink">Cycles</h2>
            <p className="text-[11.5px] text-muted">
              A cycle is one budget or plan round (e.g. the FY2027 Budget): the deadlines, and the <b>master plans</b> that make it up — usually one per segment or
              division. Masters join a cycle from their row on Submitted Budgets &amp; Plans (or when one is submitted as a master).
            </p>
          </div>
          {setup.isFullLead && !editing && (
            <Btn small tone="primary" onClick={() => setEditing(fresh())}>
              New cycle
            </Btn>
          )}
        </div>
        {editing && !focus && <CycleForm value={editing} onCancel={() => setEditing(undefined)} onSave={saveCycle} saving={busy === SAVING_CYCLE} onChange={setEditing} />}
        {!setup.loaded ? (
          <Busy label="Loading…" />
        ) : !setup.cycles.length ? (
          <p className="text-[12px] text-muted">No cycles yet.{setup.isFullLead ? ' Start one with New cycle.' : ''}</p>
        ) : (
          setup.cycles.map((c) => (
            <CycleCard
              key={c.id}
              cycle={c}
              masters={(plans ?? []).filter((p) => isMaster(p) && p.settings.master?.cycleId === c.id)}
              lead={setup.isFullLead}
              onEdit={() => setEditing(c)}
              onStatus={(status) => void run('Saving…', () => store.saveCycle({ ...c, status, updatedBy: user, updatedAt: new Date().toISOString() }))}
              onDelete={() => confirm(`Delete the cycle “${c.name}”? Its masters stay; they just leave the cycle.`) && void run('Deleting…', () => store.deleteCycle(c.id))}
            />
          ))
        )}
      </section>
      {/* App owners only: what the sign-in carries, for writing data access rules. */}
      <SignInClaims />
    </PlanningShell>
  );
}

const COMPANIES_Q = 'EVALUATE SUMMARIZECOLUMNS(DIM_COMPANY[Business Segment], DIM_COMPANY[CompanyGroup], DIM_COMPANY[CompanyNameWithCode])';

/** Pick what a new lead leads: everything, or narrow segment → company group → company → profit centers. */
/**
 * Pick part of the business top-down (segment → company group → company → profit centers). Without `level` the
 * deepest level picked wins (planning leads). With `level` (cycles) only that level's choice counts, and the levels
 * below it are hidden; the ones above it narrow the list.
 */
function ScopePicker({
  value,
  onChange,
  level,
  summary = 'Leads',
  segmentsAllowed,
}: {
  value: LeadScope | undefined;
  onChange: (s: LeadScope | undefined) => void;
  level?: ScopeLevel;
  summary?: string;
  /** Only these segments may be picked (someone who sees part of a segment can't cover all of it). */
  segmentsAllowed?: Set<string>;
}) {
  const co = useDax(COMPANIES_Q);
  const pcQ = useDax(profitCenterMapQuery());
  const rows: CompanyRow[] = useMemo(
    () => (co.rows ?? []).map((r) => ({ segment: String(r['Business Segment'] ?? ''), group: String(r.CompanyGroup ?? ''), company: String(r.CompanyNameWithCode ?? '') })).filter((r) => r.company),
    [co.rows]
  );
  // Start from the current value (editing a cycle), so opening the picker doesn't clear it.
  const [seg, setSeg] = useState(value?.level === 'segment' ? (value.values[0] ?? '') : '');
  const [grp, setGrp] = useState(value?.level === 'group' ? (value.values[0] ?? '') : '');
  const [com, setCom] = useState(value?.level === 'company' ? (value.values[0] ?? '') : value?.level === 'pc' ? (value.companies[0] ?? '') : '');
  const [pcs, setPcs] = useState<string[]>(value?.level === 'pc' ? value.values : []);
  const [q, setQ] = useState('');
  const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort();
  // The model's row-level security already limits these rows to the companies the person sees.
  const segments = uniq(rows.map((r) => r.segment)).filter((s) => !segmentsAllowed || segmentsAllowed.has(s));
  const groups = uniq(rows.filter((r) => !seg || r.segment === seg).map((r) => r.group));
  const companies = uniq(rows.filter((r) => (!seg || r.segment === seg) && (!grp || r.group === grp)).map((r) => r.company));
  // Profit centers of the chosen company (the PC hierarchy's L2 names the company), else all.
  const code = /\((\w+)\)\s*$/.exec(com)?.[1] ?? com.split(/\s+/)[0];
  const allPcs = (pcQ.rows ?? []).map((r) => ({ name: String(r.ProfitCenter ?? ''), l2: String(r.ProfitCenterL2 ?? '') })).filter((p) => p.name);
  const ofCompany = com ? allPcs.filter((p) => code && (p.l2.includes(code) || p.l2 === com)) : [];
  const pcList = (ofCompany.length ? ofCompany : allPcs).filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase())).slice(0, 200);

  useEffect(() => {
    // Nothing until the companies are known (a group or segment would resolve to no companies).
    if (!rows.length) return;
    if (level) {
      // A fixed level: only its choice counts.
      const pick = { segment: seg, group: grp, company: com }[level as 'segment' | 'group' | 'company'];
      if (level === 'pc') onChange(pcs.length ? resolveScope('pc', pcs, rows, com || undefined) : undefined);
      else onChange(pick ? resolveScope(level, [pick], rows) : undefined);
      return;
    }
    // The deepest level picked wins.
    if (pcs.length) onChange(resolveScope('pc', pcs, rows, com || undefined));
    else if (com) onChange(resolveScope('company', [com], rows));
    else if (grp) onChange(resolveScope('group', [grp], rows));
    else if (seg) onChange(resolveScope('segment', [seg], rows));
    else onChange(undefined);
  }, [seg, grp, com, pcs, rows, level]); // eslint-disable-line react-hooks/exhaustive-deps
  // Picking a lower level fills in the ones above it (a company → its group and segment; a group → its segment), also
  // for a cycle opened for editing once the company list is in.
  const pickGroup = (x: string) => {
    setGrp(x);
    setCom('');
    setPcs([]);
    const r = rows.find((r) => r.group === x);
    if (r) setSeg(r.segment);
  };
  const pickCompany = (x: string) => {
    setCom(x);
    setPcs([]);
    const r = rows.find((r) => r.company === x);
    if (!r) return;
    setSeg(r.segment);
    setGrp(r.group);
  };
  useEffect(() => {
    if (!rows.length) return;
    const r = com ? rows.find((r) => r.company === com) : grp ? rows.find((r) => r.group === grp) : undefined;
    if (!r) return;
    if (!seg) setSeg(r.segment);
    if (com && !grp) setGrp(r.group);
  }, [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const depth: Record<ScopeLevel, number> = { segment: 1, group: 2, company: 3, pc: 4 };
  const upTo = level ? depth[level] : 4;

  const sel = (label: string, v: string, set: (x: string) => void, opts: string[], all: string) => (
    <label className="flex flex-col gap-0.5 text-[11px] text-muted">
      {label}
      <select value={v} onChange={(e) => set(e.target.value)} className={`${inputCls} min-w-[11rem]`} disabled={!rows.length}>
        <option value="">{all}</option>
        {opts.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="grid gap-2 rounded-lg border border-line bg-soft/50 px-3 py-2">
      <p className="text-[11.5px] text-gray-700">
        <b>{summary}:</b>{' '}
        {value
          ? `${SCOPE_LEVEL_LABEL[value.level]} — ${scopeLabel(value)} (${value.companies.length} compan${value.companies.length === 1 ? 'y' : 'ies'})`
          : level
            ? `pick a ${SCOPE_LEVEL_LABEL[level].toLowerCase().replace(/s$/, '')}`
            : 'everything (cycles, Volume & Price, roles and every plan)'}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        {sel(level === 'segment' ? 'Segment' : '1. Segment', seg, (x) => (setSeg(x), setGrp(''), setCom(''), setPcs([])), segments, level === 'segment' ? 'Pick a segment' : 'All segments')}
        {upTo >= 2 && sel(level === 'group' ? 'Company group' : '2. Company group', grp, pickGroup, groups, level === 'group' ? 'Pick a group' : 'All groups')}
        {upTo >= 3 && sel(level === 'company' ? 'Company' : '3. Company', com, pickCompany, companies, level === 'company' || level === 'pc' ? 'Pick a company' : 'All companies')}
        {co.loading && <Busy label="Reading companies…" />}
      </div>
      {com && upTo >= 4 && (
        <div className="grid gap-1">
          <label className="flex items-center gap-2 text-[11px] text-muted">
            {level === 'pc' ? 'Profit centers (pick one or more)' : '4. Profit centers (optional)'}
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className={`${inputCls} w-48`} />
            {pcs.length > 0 && (
              <button type="button" className="underline" onClick={() => setPcs([])}>
                clear {pcs.length}
              </button>
            )}
          </label>
          <div className="max-h-40 overflow-y-auto rounded border border-line bg-white px-2 py-1 grid gap-0.5 sm:grid-cols-2">
            {pcList.map((p) => (
              <label key={p.name} className="flex items-center gap-1.5 text-[11.5px]">
                <input type="checkbox" checked={pcs.includes(p.name)} onChange={(e) => setPcs((l) => (e.target.checked ? [...l, p.name] : l.filter((x) => x !== p.name)))} />
                {p.name}
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Leads({ busy, run }: { busy: boolean; run: (label: string, fn: () => Promise<unknown>) => Promise<void> }) {
  const { store, user } = usePlanList();
  const setup = usePlanningSetup();
  const [add, setAdd] = useState('');
  const [scope, setScope] = useState<LeadScope>();
  const email = add.trim().toLowerCase();
  const me = user.trim().toLowerCase();
  const wf = useWorkflow();
  // People the app already knows (roles and profit-center assignments), for suggestions as a lead is typed.
  const known = [...setup.workflowRoles.map((r) => r.userEmail), ...(wf.loaded?.assignments ?? []).map((a) => a.userEmail), me].filter((p) => !setup.roles.some((r) => r.userEmail === p));
  const [note, setNote] = useState<string>();
  // The typed email is looked up in Entra and the sign-in name (UPN) is stored: that's what the app and RLS match on.
  const addLead = (who: string, s?: LeadScope) =>
    run('Adding…', async () => {
      // Yourself: the signed-in name already is your UPN, nothing to look up.
      const r = who === me ? { upn: me, verified: true } : await resolvePerson(who);
      setNote(who === me ? undefined : resolveNote(who, r));
      if (setup.roles.some((x) => x.userEmail === r.upn)) return setNote(`${r.upn} is already a planning lead.`);
      await store.saveRole({ id: newId(), userEmail: r.upn, role: 'lead', addedBy: user, addedAt: new Date().toISOString(), ...(s ? { scope: s } : {}) });
      if (r.upn !== me) setGranted({ kind: 'lead', person: r.upn, scope: s });
    });
  const [granted, setGranted] = useState<Grant>();
  const remove = (r: (typeof setup.roles)[number]) => {
    const last = setup.roles.length === 1;
    const msg = last
      ? `Remove ${r.userEmail}, the last named planning lead?\n\nThe app's owners (Central BI) still lead everything and can name new leads.`
      : `Remove ${r.userEmail} as a planning lead?`;
    if (confirm(msg)) void run('Removing…', () => store.deleteRole(r.id));
  };
  return (
    <section className="rounded-lg border border-line bg-white p-3 grid gap-2">
      <div>
        <h2 className="text-[14px] font-semibold text-ink">Planning leads</h2>
        <p className="text-[11.5px] text-muted">
          Leads of <b>everything</b> run cycles, publish Volume &amp; Price, manage roles and leads, and lead every plan. A lead of a <b>segment, company group, company or
          profit centers</b> makes, manages, approves and signs off only the plans inside it (plans that name their companies or profit centers).
        </p>
      </div>
      {/* No leads named: only the app's owners (Central BI) may name them; nobody else can make themselves one. */}
      {setup.noLeads && (
        <div className="flex flex-wrap items-center gap-2 rounded border border-brand bg-brand-soft/60 px-2.5 py-1.5 text-[12px]">
          {setup.isAppOwner
            ? 'No planning leads named yet. As an app owner you lead everything: add the others below.'
            : `Nobody is a planning lead yet. The Central BI team (${APP_OWNER_GROUP}) names the first planning lead.`}
        </div>
      )}
      {setup.roles.length > 0 && (
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-[0.08em] text-muted border-b border-line">
              <th className="py-1.5 pr-4 font-semibold">Lead</th>
              <th className="py-1.5 pr-4 font-semibold">Email</th>
              <th className="py-1.5 pr-4 font-semibold">UPN</th>
              <th className="py-1.5 pr-4 font-semibold">Owns</th>
              <th className="py-1.5 pr-4 font-semibold">Covers</th>
              <th className="py-1.5 pr-4 font-semibold">Added</th>
              {setup.isFullLead && <th className="py-1.5" />}
            </tr>
          </thead>
          <tbody>
            {[...setup.roles]
              .sort((a, b) => (!a.scope === !b.scope ? a.userEmail.localeCompare(b.userEmail) : a.scope ? 1 : -1))
              .map((r) => (
                <tr key={r.id} className="border-b border-line/60 last:border-0">
                  <PersonCells stored={r.userEmail} />
                  <td className="py-1.5 pr-4">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${r.scope ? 'bg-[#fff0b3] text-[#16181d]' : 'bg-ink text-white'}`}
                      title={r.scope ? `${SCOPE_LEVEL_LABEL[r.scope.level]}: ${r.scope.values.join(', ')}` : 'Everything: cycles, Volume & Price, roles and every plan'}
                    >
                      {r.scope ? scopeLabel(r.scope) : 'All'}
                    </span>
                    {r.scope && <span className="ml-1.5 text-[11px] text-muted">{SCOPE_LEVEL_LABEL[r.scope.level].toLowerCase()}</span>}
                  </td>
                  <td className="py-1.5 pr-4 text-gray-600 max-w-[28rem] truncate" title={r.scope?.companies.join(', ')}>
                    {r.scope ? `${r.scope.companies.length} compan${r.scope.companies.length === 1 ? 'y' : 'ies'}${r.scope.profitCenters?.length ? `, ${r.scope.profitCenters.length} profit centers` : ''}` : 'Whole business'}
                  </td>
                  <td className="py-1.5 pr-4 text-gray-600 whitespace-nowrap">
                    {day(r.addedAt)} · <PersonName upn={r.addedBy} />
                  </td>
                  {setup.isFullLead && (
                    <td className="py-1.5 text-right">
                      {/* The app's owners always lead everything: their row can't be removed. */}
                      {setup.isOwner(r.userEmail) ? (
                        <span className="text-[11px] text-muted" title={`App owner (${APP_OWNER_GROUP}): always a lead of everything`}>
                          owner
                        </span>
                      ) : (
                        <button type="button" aria-label={`Remove lead ${r.userEmail}`} className="text-muted hover:text-neg px-1" onClick={() => remove(r)}>
                          ✕
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
          </tbody>
        </table>
      )}
      {setup.isFullLead && (
        <div className="grid gap-2">
          <span className="inline-flex flex-wrap items-center gap-1">
            <PersonInput value={add} onChange={setAdd} placeholder="Add a lead (name or email)" ariaLabel="Add a planning lead" known={known} />
            <Btn small disabled={busy || !/^\S+@\S+$/.test(email) || setup.roles.some((r) => r.userEmail === email)} onClick={() => void addLead(email, scope).then(() => setAdd(''))}>
              Add lead
            </Btn>
          </span>
          {email && <ScopePicker value={scope} onChange={setScope} />}
          {note && <p className="text-[11.5px] text-gray-700">{note}</p>}
          {granted && <LetThemKnow grant={granted} from={user} onDismiss={() => setGranted(undefined)} />}
        </div>
      )}
    </section>
  );
}

const AS_LABEL: Record<string, string> = { owner: 'Owner (enters inputs)', backup: 'Backup', reviewer: 'Reviewer' };

/**
 * Assign someone profit centers of a master plan: owner (enters inputs and submits) or reviewer (accepts or returns).
 * Stores their sign-in name (UPN), records it in the master's history, and gives them a path (Sales / Operations for
 * owners, Approver for reviewers) if they have none. Masters offered are those the signed-in lead leads.
 */
function AssignPcs({ busy, run, onDone }: { busy: boolean; run: (label: string, fn: () => Promise<unknown>) => Promise<void>; onDone: () => void }) {
  const { store, user } = usePlanList();
  const setup = usePlanningSetup();
  const wf = useWorkflow();
  const masters = wf.masters.filter((m) => setup.canLead(m));
  const [who, setWho] = useState('');
  const [masterId, setMasterId] = useState(masters.length === 1 ? masters[0].id : '');
  const [as, setAs] = useState<'owner' | 'reviewer'>('owner');
  const [units, setUnits] = useState<string[]>();
  const [picked, setPicked] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [note, setNote] = useState<string>();
  const [granted, setGranted] = useState<Grant>();
  const email = who.trim().toLowerCase();

  useEffect(() => {
    setUnits(undefined);
    setPicked([]);
    if (!masterId) return;
    let live = true;
    store.getPlan(masterId).then(
      (b) => live && setUnits(assignableUnits(b)),
      () => live && setUnits([])
    );
    return () => {
      live = false;
    };
  }, [store, masterId]);

  if (!masters.length) return <p className="text-muted">No master plans in this cycle that you lead yet. Make one on Submitted Budgets &amp; Plans first.</p>;
  const shown = (units ?? []).filter((u) => !q || u.toLowerCase().includes(q.toLowerCase()));
  const masterName = masters.find((m) => m.id === masterId)?.name ?? '';
  const ready = /^\S+@\S+$/.test(email) && !!masterId && picked.length > 0;

  const save = () =>
    run('Assigning…', async () => {
      const at = new Date().toISOString();
      const r = await resolvePerson(email);
      const upn = r.upn;
      const said = `${upn} will ${as === 'reviewer' ? 'review' : 'enter inputs for'} ${picked.length} profit center${picked.length === 1 ? '' : 's'} of “${masterName}”.`;
      await store.saveAssignment({ id: newId(), planId: masterId, userEmail: upn, units: picked, role: as, assignedBy: user, assignedAt: at });
      await store.addAudit(masterId, { action: 'roster', detail: said.slice(0, 1000), actor: user, at });
      // Their path through the steps, if they don't have one yet.
      if (!setup.workflowRoles.some((x) => x.userEmail === upn) && !setup.roles.some((x) => x.userEmail === upn))
        await store.saveRole({ id: newId(), userEmail: upn, role: as === 'reviewer' ? 'approver' : 'sales', addedBy: user, addedAt: at });
      await setup.reload();
      wf.refresh();
      const extra = resolveNote(email, r);
      setNote(extra ? `${said} ${extra}` : said);
      setGranted({ kind: as, person: upn, master: masterName, units: [...picked], due: wf.cycle?.submitDue });
      setWho('');
      setPicked([]);
      setQ('');
      onDone();
    });

  return (
    <div className="grid gap-2 rounded-lg border border-line bg-soft/40 p-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-0.5">
          <span className="font-semibold">Person</span>
          <PersonInput value={who} onChange={setWho} placeholder="Name or email" ariaLabel="Person to assign" known={setup.workflowRoles.map((r) => r.userEmail)} />
        </label>
        <label className="grid gap-0.5">
          <span className="font-semibold">Master plan</span>
          <select value={masterId} onChange={(e) => setMasterId(e.target.value)} className={`${inputCls} max-w-[260px]`}>
            <option value="">Pick a master…</option>
            {masters.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-0.5">
          <span className="font-semibold">As</span>
          <select value={as} onChange={(e) => setAs(e.target.value as 'owner' | 'reviewer')} className={inputCls}>
            <option value="owner">Owner (enters inputs, submits)</option>
            <option value="reviewer">Reviewer (accepts or returns)</option>
          </select>
        </label>
      </div>
      {masterId && (
        <div className="grid gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">Profit centers</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className={`${inputCls} w-48`} />
            <button type="button" className="underline text-[11.5px]" onClick={() => setPicked([...new Set([...picked, ...shown])])}>
              all shown
            </button>
            {picked.length > 0 && (
              <button type="button" className="underline text-[11.5px]" onClick={() => setPicked([])}>
                clear {picked.length}
              </button>
            )}
          </span>
          {units === undefined ? (
            <Busy label="Reading the master’s profit centers…" />
          ) : (
            <div className="max-h-44 overflow-y-auto rounded border border-line bg-white px-2 py-1 grid gap-0.5 sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((u) => (
                <label key={u} className="flex items-center gap-1.5 text-[11.5px]">
                  <input type="checkbox" checked={picked.includes(u)} onChange={(e) => setPicked((l) => (e.target.checked ? [...l, u] : l.filter((x) => x !== u)))} />
                  {u}
                </label>
              ))}
            </div>
          )}
        </div>
      )}
      <span className="flex flex-wrap items-center gap-2">
        <Btn small tone="primary" disabled={busy || !ready} onClick={() => void save()}>
          Assign {picked.length || ''} profit center{picked.length === 1 ? '' : 's'}
        </Btn>
        {note && <span className="text-[11.5px] text-gray-700">{note}</span>}
      </span>
      {granted && <LetThemKnow grant={granted} from={user} onDismiss={() => setGranted(undefined)} />}
    </div>
  );
}

/**
 * After someone is made a lead or assigned profit centers: draft a note to them (what they were given, a link to the
 * app) in Outlook or Teams, and an access request to the access team with everything they need set up.
 */
function LetThemKnow({ grant, from, onDismiss }: { grant: Grant; from: string; onDismiss: () => void }) {
  const notice = grantNotice(grant, from);
  const access = accessRequest(grant, from);
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded border border-brand bg-brand-soft/40 px-2.5 py-1.5 text-[12px]">
      <span className="font-semibold">Let {grant.person} know:</span>
      <a href={mailtoOfDraft(notice)} className="underline hover:text-ink">
        Email them
      </a>
      <a href={teamsOfDraft(notice)} target="_blank" rel="noreferrer" className="underline hover:text-ink">
        Teams chat
      </a>
      <span aria-hidden className="text-muted">
        ·
      </span>
      <a href={mailtoOfDraft(access)} className="underline hover:text-ink" title={`An email to ${access.to} listing the app, model and security setup they need.`}>
        Request their access setup
      </a>
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="ml-auto px-1 text-muted hover:text-ink">
        ✕
      </button>
    </div>
  );
}

/**
 * Profit center assignments: who enters inputs for, or reviews, which units of which master plan in the open cycle.
 * Leads add them here ("+ Assign profit centers"); each master's roster has due dates, bulk assignment and roster files.
 */
function PcAssignments({ busy, run }: { busy: boolean; run: (label: string, fn: () => Promise<unknown>) => Promise<void> }) {
  const { store } = usePlanList();
  const setup = usePlanningSetup();
  const wf = useWorkflow();
  const list = wf.loaded?.assignments ?? [];
  const masterName = new Map(wf.masters.map((m) => [m.id, m.name]));
  const canEdit = (planId: string) => {
    const m = wf.masters.find((x) => x.id === planId);
    return !!m && setup.canLead(m);
  };
  const [adding, setAdding] = useState(false);
  preloadPeople(list.map((a) => a.userEmail));
  const rows = [...list].sort(
    (a, b) => (masterName.get(a.planId) ?? '').localeCompare(masterName.get(b.planId) ?? '') || (a.role ?? 'owner').localeCompare(b.role ?? 'owner') || a.userEmail.localeCompare(b.userEmail)
  );
  return (
    <section id="pc-assignments" data-tour="pc-assignments" className="scroll-mt-4 rounded-lg border border-line bg-white p-3 grid gap-2 text-[12px]">
      <div>
        <h2 className="text-[14px] font-semibold text-ink">Profit center assignments</h2>
        <p className="text-[11.5px] text-muted">
          Who enters inputs for, or reviews, which profit centers of each master plan in the open cycle. Due dates, bulk assignment and roster files are on each master’s roster.
        </p>
      </div>
      {wf.cycle && setup.isLead && (
        <div>
          <button type="button" aria-expanded={adding} onClick={() => setAdding((v) => !v)} className="text-[12px] font-semibold text-ink underline decoration-dotted underline-offset-2">
            {adding ? '− Close' : '+ Assign profit centers'}
          </button>
          {adding && (
            <div className="mt-2">
              <AssignPcs busy={busy} run={run} onDone={() => undefined} />
            </div>
          )}
        </div>
      )}
      {!wf.cycle ? (
        <p className="text-muted">Open a planning cycle first.</p>
      ) : !wf.loaded ? (
        <Busy label="Loading…" />
      ) : !rows.length ? (
        <p className="text-muted">Nobody is assigned profit centers in this cycle yet.</p>
      ) : (
        <table className="w-full">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-[0.08em] text-muted border-b border-line">
              <th className="py-1.5 pr-3 font-semibold">Name</th>
              <th className="py-1.5 pr-3 font-semibold">Email</th>
              <th className="py-1.5 pr-3 font-semibold">UPN</th>
              <th className="py-1.5 pr-3 font-semibold">Master plan</th>
              <th className="py-1.5 pr-3 font-semibold">As</th>
              <th className="py-1.5 pr-3 font-semibold">Profit centers</th>
              <th className="py-1.5 pr-3 font-semibold">Due</th>
              <th className="py-1.5" />
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id} className="border-b border-line/60 align-top">
                <PersonCells stored={a.userEmail} cellCls="py-1 pr-3" />
                <td className="py-1 pr-3">{masterName.get(a.planId) ?? '—'}</td>
                <td className="py-1 pr-3 whitespace-nowrap">{AS_LABEL[a.role ?? 'owner']}</td>
                <td className="py-1 pr-3 max-w-[22rem]" title={a.units.join(', ')}>
                  <span className="font-semibold">{a.units.length}</span> <span className="text-gray-600 truncate">{a.units.slice(0, 3).join(', ')}{a.units.length > 3 ? ', …' : ''}</span>
                </td>
                <td className="py-1 pr-3 whitespace-nowrap text-gray-600">{a.dueDate ? day(a.dueDate) : wf.cycle?.submitDue ? `${day(wf.cycle.submitDue)} (cycle)` : '—'}</td>
                <td className="py-1 text-right">
                  {canEdit(a.planId) && (
                    <button
                      type="button"
                      aria-label={`Remove ${a.userEmail} from ${masterName.get(a.planId) ?? 'this master'}`}
                      className="text-muted hover:text-neg px-1"
                      disabled={busy}
                      onClick={() =>
                        confirm(`Take ${a.userEmail} off these ${a.units.length} profit center(s) of “${masterName.get(a.planId) ?? 'this master'}”?`) &&
                        void run('Removing…', () => store.deleteAssignment(a.id)).then(() => wf.refresh())
                      }
                    >
                      ✕
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** The suggested cycle name from what it covers, its year and type: "SEG FY2028 Budget", "FY2028 Budget" (everything). */
const cycleName = (c: Pick<PlanCycleRec, 'kind' | 'fiscalYear' | 'scope' | 'content'>) =>
  `${c.scope ? `${scopeLabel(c.scope)} ` : ''}FY${c.fiscalYear} ${c.content === 'expense' ? 'Expense ' : ''}${c.kind === 'budget' ? 'Budget' : 'Plan'}`;

type CoverLevel = 'all' | ScopeLevel;
const COVER_LEVELS: { value: CoverLevel; label: string }[] = [
  { value: 'all', label: 'Whole business' },
  { value: 'segment', label: 'Segment' },
  { value: 'group', label: 'Company group' },
  { value: 'company', label: 'Company' },
  { value: 'pc', label: 'Profit centers' },
];

function CycleForm({
  value,
  onSave,
  onCancel,
  onChange,
  saving = false,
}: {
  value: PlanCycleRec;
  /** A save is under way: the button shows it and can't be pressed again. */
  saving?: boolean;
  onSave: (c: PlanCycleRec) => void;
  onCancel: () => void;
  /** Every edit, so a draft survives the form moving (dialog → page). */
  onChange?: (c: PlanCycleRec) => void;
}) {
  const setup = usePlanningSetup();
  const [c, setC] = useState(value);
  const [cover, setCover] = useState<CoverLevel>(value.scope?.level ?? 'all');
  // What the person may cover follows their access in the financials model: the whole business only at Summit Ridge level, a
  // segment only where they see all of it; companies, groups and profit centers are already limited to theirs.
  const access = useRlsAccess();
  const blocked = (l: CoverLevel): string | undefined => {
    if (!access.known || access.full) return undefined;
    if (l === 'all') return 'Needs access to the whole business in the ECC Financials Model.';
    if (l === 'segment' && !access.segments.size) return 'Needs access to a whole segment in the ECC Financials Model.';
    return undefined;
  };
  useEffect(() => {
    // A new cycle defaults to the whole business; someone without it starts at the widest level they have.
    if (blocked(cover) && !c.scope) setCover(access.segments.size ? 'segment' : 'company');
  }, [access.known, access.full]); // eslint-disable-line react-hooks/exhaustive-deps
  // Deadlines and note stay folded away unless the cycle already has some (or someone opens them).
  const [extras, setExtras] = useState(DATES.some((d) => !!value[d.key]) || !!value.note);
  const set = (patch: Partial<PlanCycleRec>) =>
    setC((x) => {
      const next = { ...x, ...patch };
      // The name follows coverage, type and year until someone types their own.
      if (!('name' in patch) && x.name === cycleName(x)) next.name = cycleName(next);
      onChange?.(next);
      return next;
    });
  // Two open cycles of the same year and type can't cover the same part of the business (blocked); a name already in
  // use is only a warning.
  const clash = setup.cycles.find(
    (o) => o.id !== c.id && o.status === 'open' && c.status === 'open' && o.fiscalYear === c.fiscalYear && o.kind === c.kind && o.content === c.content && scopesOverlap(o.scope, c.scope)
  );
  const sameName = setup.cycles.find((o) => o.id !== c.id && o.name.trim().toLowerCase() === c.name.trim().toLowerCase());
  const needsScope = cover !== 'all' && !c.scope;
  const dated = DATES.filter((d) => !!c[d.key]).length;
  return (
    <div className="rounded-md border border-brand bg-brand-soft/40 p-3 grid gap-3 text-[12px]">
      {/* 1. What it covers */}
      <fieldset className="grid gap-1.5" data-guide-title="Covers" data-guide-text="The whole business, or one segment, company group, company or profit centers. Overlapping open cycles are blocked.">
        <legend className="font-semibold">1. Covers</legend>
        <span role="radiogroup" aria-label="Covers" className="inline-flex flex-wrap rounded-lg border border-line bg-white p-0.5">
          {COVER_LEVELS.map((l) => (
            <button
              key={l.value}
              type="button"
              role="radio"
              aria-checked={cover === l.value}
              disabled={!!blocked(l.value)}
              title={blocked(l.value)}
              onClick={() => {
                if (l.value === cover) return;
                setCover(l.value);
                set({ scope: undefined });
              }}
              className={`rounded-md px-3 py-1 text-[12px] disabled:opacity-40 disabled:cursor-not-allowed ${cover === l.value ? 'bg-ink text-white font-semibold' : 'text-gray-700 hover:bg-soft'}`}
            >
              {l.label}
            </button>
          ))}
        </span>
        {cover !== 'all' && (
          <ScopePicker
            key={cover}
            level={cover}
            summary="Covers"
            value={c.scope}
            onChange={(s) => set({ scope: s })}
            // A whole segment only where they see all of it.
            segmentsAllowed={cover === 'segment' && access.known && !access.full ? access.segments : undefined}
          />
        )}
        <span className="text-[10.5px] text-muted">Only master plans inside what the cycle covers can join it.</span>
      </fieldset>

      {/* 2. Type and year, 3. the name they make */}
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-0.5">
          <span className="font-semibold">2. Type</span>
          <select value={c.kind} onChange={(e) => set({ kind: e.target.value as PlanCycleRec['kind'] })} className={inputCls}>
            <option value="budget">Budget</option>
            <option value="forecast">Plan</option>
          </select>
        </label>
        {/* What it plans: Expenses only (corporate cost centers) skips Volume & Price, OpEx files and depreciation, and its
            masters start from actual history. */}
        <span className="grid gap-0.5">
          <span className="font-semibold">Plans</span>
          <span role="radiogroup" aria-label="Plans" className="inline-flex rounded-lg border border-line bg-white p-0.5">
            {(
              [
                [undefined, 'Full P&L', 'Revenue through net income, with the inputs (Volume & Price, OpEx files, depreciation).'],
                ['expense', 'Expenses only', 'For corporate cost centers: skips the inputs; masters start from actual history.'],
              ] as const
            ).map(([v, label, tip]) => (
              <button
                key={label}
                type="button"
                role="radio"
                aria-checked={c.content === v}
                title={tip}
                onClick={() => c.content !== v && set({ content: v })}
                className={`rounded-md px-3 py-1 text-[12px] ${c.content === v ? 'bg-ink text-white font-semibold' : 'text-gray-700 hover:bg-soft'}`}
              >
                {label}
              </button>
            ))}
          </span>
        </span>
        <label className="grid gap-0.5">
          <span className="font-semibold">Fiscal year</span>
          <input type="number" value={c.fiscalYear} onChange={(e) => set({ fiscalYear: Number(e.target.value) })} className={`${inputCls} w-24`} />
        </label>
        <label className="grid gap-0.5">
          <span className="font-semibold">
            3. Name <span className="font-normal text-muted">(made from your choices; click to change)</span>
          </span>
          <input value={c.name} onChange={(e) => set({ name: e.target.value })} className={`${inputCls} w-80`} />
        </label>
      </div>

      {clash && (
        <p className="rounded border border-[#F0B5B5] bg-[#FCEDED] px-2.5 py-1.5 text-[#9B2C2C]">
          “{clash.name}” is already an open FY{clash.fiscalYear} {clash.content === 'expense' ? 'Expense ' : ''}{clash.kind === 'budget' ? 'Budget' : 'Plan'} cycle covering {clash.scope ? scopeLabel(clash.scope) : 'the whole business'},
          which overlaps this one. Cover a different part of the business, or close that cycle first.
        </p>
      )}
      {sameName && !clash && (
        <p className="rounded border border-[#F0D58C] bg-[#FFF8DB] px-2.5 py-1.5 text-[#7A5600]">
          A cycle named “{sameName.name}” already exists. You can still save, but a different name will be easier to tell apart.
        </p>
      )}
      {needsScope && <p className="text-[#8A5A00]">Pick the {COVER_LEVELS.find((l) => l.value === cover)?.label.toLowerCase()} it covers, or choose Whole business.</p>}

      {/* Optional, out of the way: deadlines and a note. */}
      <div>
        <button type="button" aria-expanded={extras} onClick={() => setExtras((v) => !v)} className="text-[11.5px] text-muted underline decoration-dotted underline-offset-2 hover:text-ink">
          {extras ? '− Hide deadlines & note' : `+ Deadlines & note (optional${dated ? `, ${dated} set` : ''})`}
        </button>
        {extras && (
          <div className="mt-2 grid gap-2 rounded-md border border-line bg-white/70 p-2.5">
            <p className="text-[11px] text-muted">Each date becomes its step’s due date, so people see what’s due and overdue. Add them any time with Edit on the cycle.</p>
            <div className="flex flex-wrap gap-3">
              {DATES.map((d) => (
                <label key={d.key} className="grid gap-0.5 content-start w-[200px]" title={d.help}>
                  <span className="inline-flex items-center gap-1 font-semibold">
                    {d.label}
                    <span aria-hidden className="grid place-items-center w-3.5 h-3.5 rounded-full border border-gray-400 text-[9px] font-bold text-gray-500 cursor-help">
                      i
                    </span>
                  </span>
                  <input type="date" value={c[d.key]?.slice(0, 10) ?? ''} onChange={(e) => set({ [d.key]: e.target.value || undefined })} className={inputCls} />
                  <span className="text-[10.5px] leading-snug text-muted">{d.help}</span>
                </label>
              ))}
            </div>
            <label className="grid gap-0.5">
              <span className="font-semibold">Note</span>
              <span className="text-[10.5px] text-muted">Shown on the cycle: assumptions, scope, what changed since the Budget, who to ask.</span>
              <textarea value={c.note ?? ''} onChange={(e) => set({ note: e.target.value || undefined })} rows={2} className={inputCls} />
            </label>
          </div>
        )}
      </div>

      <span className="flex gap-2">
        <Btn small tone="primary" disabled={saving || !c.name.trim() || !c.fiscalYear || !!clash || needsScope} onClick={() => onSave({ ...c, name: c.name.trim() })}>
          {saving ? 'Saving…' : 'Save cycle'}
        </Btn>
        {saving && <Busy label="Saving the cycle… (can take up to 30 seconds while the database wakes)" />}
        <Btn small disabled={saving} onClick={onCancel}>
          Cancel
        </Btn>
      </span>
    </div>
  );
}

function CycleCard({
  cycle,
  masters,
  lead,
  onEdit,
  onStatus,
  onDelete,
}: {
  cycle: PlanCycleRec;
  masters: PlanRecord[];
  lead: boolean;
  onEdit: () => void;
  onStatus: (s: PlanCycleRec['status']) => void;
  onDelete: () => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  return (
    <article className="rounded-md border border-line p-3 grid gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-[13.5px] font-semibold text-ink">
            {cycle.name}{' '}
            <span className="font-normal text-muted">
              · {KIND_LABEL[cycle.kind]} FY{cycle.fiscalYear} · {cycle.status === 'open' ? 'open' : 'closed — masters locked'}
            </span>
          </h3>
          <p className="text-[11.5px] text-gray-700" title={cycle.scope?.companies.join(', ')}>
            Covers:{' '}
            <b>
              {cycle.scope
                ? `${SCOPE_LEVEL_LABEL[cycle.scope.level]} ${cycle.scope.values.join(', ')} (${cycle.scope.companies.length} compan${cycle.scope.companies.length === 1 ? 'y' : 'ies'}${cycle.scope.profitCenters?.length ? `, ${cycle.scope.profitCenters.length} profit centers` : ''})`
                : 'the whole business'}
            </b>
          </p>
          {/* The basis each master was built on (the lead's choice in the builder), not free text. */}
          {masters.map((m) => (
            <p key={m.id} className="text-[11.5px] text-gray-700">
              {masters.length > 1 ? `${m.name}: ` : ''}starts from {basisText(m)}
            </p>
          ))}
          {cycle.note && <p className="text-[11.5px] text-gray-700">{cycle.note}</p>}
        </div>
        {lead && (
          <span className="inline-flex gap-1.5">
            <Btn small onClick={onEdit}>
              Edit
            </Btn>
            <Btn
              small
              onClick={() => {
                if (cycle.status === 'open' && !confirm(`Close “${cycle.name}”? Its master plans are locked: no edits, submissions, applies or rebuilds until the cycle is reopened.`)) return;
                onStatus(cycle.status === 'open' ? 'closed' : 'open');
              }}
            >
              {cycle.status === 'open' ? 'Close' : 'Reopen'}
            </Btn>
            <Btn small tone="danger" onClick={onDelete}>
              Delete
            </Btn>
          </span>
        )}
      </div>
      <ol className="flex flex-wrap gap-2 text-[11.5px]">
        {DATES.map((d) => {
          const v = cycle[d.key];
          const past = !!v && v.slice(0, 10) < today;
          return (
            <li key={d.key} className={`rounded border px-2 py-1 ${past ? 'border-line bg-soft text-muted' : 'border-line bg-white'}`} title={d.help}>
              <span className="block text-[10.5px] uppercase tracking-wide text-muted">{d.label}</span>
              <b className="tabular-nums">{day(v)}</b>
            </li>
          );
        })}
      </ol>
      {!masters.length ? <p className="text-[11.5px] text-muted">No master plans in this cycle yet.</p> : <MasterBoards masters={masters} cycle={cycle} />}
    </article>
  );
}

/** One master's status in a cycle, with its units that need attention. */
/**
 * Every master's board from one bulk read (assignments, contributions, unit lists and sign-off state for all of them
 * in a few requests) — it used to be ~8 requests per master, including the whole plan just for its unit list.
 */
function MasterBoards({ masters, cycle }: { masters: PlanRecord[]; cycle: PlanCycleRec }) {
  const { store } = usePlanList();
  const [state, setState] = useState<{ key: string; data?: Map<string, { list: UnitStatus[]; sign?: SignState }>; error?: string }>();
  const key = masters.map((m) => `${m.id}@${m.updatedAt}`).join(',');
  useEffect(() => {
    let live = true;
    store.getProgress(masters.map((m) => m.id), { nodes: [], data: [SIGN_DATA, 'units'] }).then(
      (p) => {
        if (!live) return;
        const data = new Map(
          masters.map((m) => {
            const d = p.data.get(m.id);
            const units = assignableUnits({ units: d?.get('units') as Parameters<typeof assignableUnits>[0]['units'] });
            const list = unitStatuses(units, p.assignments.filter((a) => a.planId === m.id), p.contributions.filter((c) => c.planId === m.id), cycle);
            return [m.id, { list, sign: d?.get(SIGN_DATA) as SignState | undefined }] as const;
          })
        );
        setState({ key, data });
      },
      (e) => live && setState({ key, error: e instanceof Error ? e.message : String(e) })
    );
    return () => {
      live = false;
    };
  }, [store, key, cycle]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = state?.key === key ? state : undefined;
  return (
    <>
      {masters.map((m) => (
        <MasterBoard key={m.id} plan={m} list={cur?.data?.get(m.id)?.list} sign={cur?.data?.get(m.id)?.sign} error={cur?.error} />
      ))}
    </>
  );
}

function MasterBoard({ plan, list, sign, error }: { plan: PlanRecord; list?: UnitStatus[]; sign?: SignState; error?: string }) {
  const [open, setOpen] = useState(false);
  const attention = (list ?? []).filter((s) => s.overdue || s.state === 'unassigned' || s.state === 'submitted' || s.state === 'returned');
  return (
    <div className="rounded border border-line/80 bg-[#FBFBF9] p-2.5 grid gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[12.5px] font-semibold text-ink">
          {plan.name}{' '}
          <span className="font-normal text-muted">
            · {plan.scopeLabel} · by {ORG_LEVEL[plan.settings.groupBy!].label.toLowerCase()} · {STATUS_LABEL[plan.status].toLowerCase()}
          </span>
        </p>
        <span className="inline-flex gap-2 text-[11px]">
          <Link to={`/planning/submitted?open=${encodeURIComponent(plan.id)}`} className="underline text-gray-700 hover:text-ink">
            Roster &amp; submissions
          </Link>
          <Link to={`/planning/builder?plan=${encodeURIComponent(plan.id)}`} className="underline text-gray-700 hover:text-ink">
            Open
          </Link>
        </span>
      </div>
      {error && <p className="text-neg text-[11.5px]">{error}</p>}
      {!list ? !error && <Busy label="Loading…" /> : <StatusSummary list={list} />}
      {list && (
        <p className="text-[11.5px] text-gray-700">
          Sign-off:{' '}
          {fullySigned(sign) ? (
            <span className="font-semibold text-[#2F5E3E]">every level signed off{plan.status === 'approved' ? ' and approved' : ' — ready to approve'}</span>
          ) : Object.keys(sign?.locked ?? {}).length ? (
            (['company', 'group', 'segment'] as SignLevel[])
              .map((l) => [l, Object.keys(sign!.locked).filter((k) => k.startsWith(`${l}:`)).length] as const)
              .filter(([, n]) => n)
              .map(([l, n]) => `${n} ${SIGN_LEVEL_LABEL[l].toLowerCase()}${n === 1 ? '' : 's'}`)
              .join(', ') + ' signed off'
          ) : (
            <span className="text-muted">nothing signed off yet</span>
          )}
        </p>
      )}
      {attention.length > 0 && (
        <div>
          <button type="button" className="text-[11px] underline text-gray-700" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? 'Hide' : 'Show'} the {attention.length} unit
            {attention.length === 1 ? '' : 's'} needing attention
          </button>
          {open && (
            <ul className="mt-1 grid gap-0.5 text-[11.5px]">
              {attention.slice(0, 200).map((s) => (
                <li key={s.unit} className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-ink">{s.unit}</span>
                  <StateChip s={s} />
                  <span className="text-muted">{s.owners.join(', ') || 'no owner'}</span>
                  <span className="text-muted">due {day(s.due)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
