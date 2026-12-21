import { useState } from 'react';
import { Link } from 'react-router-dom';

import { PLANNING_HELP } from '@/components/help/planningDefinitions';
import { GettingStarted, useGettingStarted } from '@/components/planning/GettingStarted';
import { PersonInput } from '@/components/planning/PersonInput';
import { RecentActivity } from '@/components/planning/RecentActivity';
import { TeamProgress } from '@/components/planning/TeamProgress';
import { Busy, inputCls, Notice, PlanningShell } from '@/components/planning/ui';
import { useFirstName, useGreeting } from '@/hooks/useFirstName';
import { usePlanning } from '@/hooks/PlanningContext';
import { usePlanningSetup } from '@/hooks/usePlanningSetup';
import { useDax } from '@/hooks/useDax';
import { profitCenterMapQuery } from '@/services/planning/detail';
import { setViewAs } from '@/services/planning/viewAs';
import { setActiveCycle, setRoleOverride, useWorkflow } from '@/hooks/useWorkflow';
import { isOwner } from '@/services/planning/master';
import { KIND_LABEL } from '@/services/planning/model';
import { latestByUnit } from '@/services/planning/validation';
import {
  BUILDER_NAME,
  continueStep,
  dueOf,
  gatesFor,
  isMine,
  nextAction,
  REVISION,
  requirements,
  RESPONSIBLE_LABEL,
  ROLE_LABEL,
  SETTINGS,
  settingsVisible,
  stepState,
  stepStatus,
  visibleSteps,
  type Requirement,
  type WorkflowRole,
  type WorkflowStep,
} from '@/services/planning/workflow';



/**
 * Scroll to a section on this page so its top sits just below the pinned progress bar (its height is measured at
 * the time, so it holds however the bar wraps).
 */
function jumpBelow(bar: Element | null, id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  target.style.scrollMarginTop = `${(bar instanceof HTMLElement ? bar.offsetHeight : 0) + 16}px`;
  target.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** Each section's logo: a thin line icon (24 × 24 path data, drawn in the current colour). */
const ICON: Record<string, string> = {
  setup: 'M4 6h9 M17 6h3 M4 12h3 M11 12h9 M4 18h11 M19 18h1 M15 4v4 M9 10v4 M17 16v4',
  inputs: 'M12 3v12 M7 10l5 5 5-5 M5 21h14',
  'volume-price': 'M3 17l6-6 4 4 8-8 M15 7h6v6',
  opex: 'M12 3v18 M16.5 7H10a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6H7',
  depreciation: 'M3 7l6 6 4-4 8 8 M15 17h6v-6',
  masters: 'M12 3 3 8l9 5 9-5-9-5z M3 13l9 5 9-5 M3 18l9 5 9-5',
  'my-pcs': 'M3 21h18 M5 21V9l7-5 7 5v12 M10 21v-5h4v5',
  review: 'M21 12a9 9 0 1 1-9-9 M21 4l-9 9-3-3',
  rollups: 'M4 4v16h16 M8 16v-4 M12 16V8 M16 16v-6',
  'sap-export': 'M12 15V3 M7 8l5-5 5 5 M5 21h14',
};

/**
 * One tile per company in the open cycle (as the prototype's dashboard): its assigned profit centers and how many
 * have been submitted (or accepted). Profit centers map to companies through the model's profit center hierarchy.
 */
function CompanyTiles() {
  const wf = useWorkflow();
  const pcq = useDax(profitCenterMapQuery());
  if (!wf.cycle || !wf.loaded || !wf.masters.length) return null;
  const companyOf = new Map<string, string>();
  for (const r of pcq.rows ?? []) {
    const l2 = String(r.ProfitCenterL2 ?? '').trim();
    if (!l2) continue;
    companyOf.set(String(r.ProfitCenter ?? ''), l2);
    companyOf.set(String(r.RPRCTR ?? ''), l2);
  }
  const tiles = new Map<string, { total: number; submitted: number }>();
  for (const m of wf.masters) {
    const latest = latestByUnit(wf.loaded.contributions.filter((c) => c.planId === m.id));
    const units = new Set(wf.loaded.assignments.filter((a) => a.planId === m.id && a.role !== 'reviewer').flatMap((a) => a.units));
    for (const u of units) {
      // A unit is a profit center (name or code), or a company when the master is broken out by company.
      const co = companyOf.get(u) ?? companyOf.get(u.split(/\s+/)[0]) ?? (/\(\w+\)\s*$/.test(u) ? u : 'Other');
      const t = tiles.get(co) ?? { total: 0, submitted: 0 };
      t.total++;
      if (['submitted', 'applied'].includes(latest.get(`${m.id}|${u}`)?.status ?? '')) t.submitted++;
      tiles.set(co, t);
    }
  }
  if (!tiles.size) return null;
  return (
    <section aria-label="Companies" data-tour="companies" className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(190px,1fr))]">
      {[...tiles]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([co, t]) => {
          const p = t.total ? Math.round((t.submitted / t.total) * 100) : 0;
          return (
            <div key={co} className="rounded-xl border border-line bg-white px-4 py-3">
              <div className="flex items-start gap-2">
                <p className="flex-1 min-w-0 text-[13px] font-bold text-ink leading-snug">{co}</p>
                <span className="rounded-full bg-soft px-2 py-0.5 text-[11px] font-semibold text-gray-700">{p}%</span>
              </div>
              <div className="mt-2 h-1.5 rounded-full bg-soft overflow-hidden">
                <div className="h-full rounded-full bg-[#F2B705]" style={{ width: `${p}%` }} />
              </div>
              <p className="mt-1.5 text-[11.5px] text-gray-600">
                {t.submitted} / {t.total} PCs submitted
              </p>
            </div>
          );
        })}
    </section>
  );
}

/** The steps after Inputs, grouped into the stages Home shows (each step keeps its own page). */
const STAGES: { id: string; title: string; desc: string; icon: string; steps: string[] }[] = [
  {
    id: 'build',
    title: 'Build the plans',
    desc: 'Leads build each area’s master plan from the inputs and hand out its profit centers; owners plan and submit theirs.',
    icon: 'masters',
    steps: ['masters', 'my-pcs'],
  },
  {
    id: 'signoff',
    title: 'Review & sign off',
    desc: 'Approvers accept or return each submitted profit center, then the masters roll up and are signed off.',
    icon: 'review',
    steps: ['review', 'rollups'],
  },
  { id: 'finalize', title: 'Finalize', desc: 'Export the approved budget in accounting’s SAP upload layout.', icon: 'sap-export', steps: ['sap-export'] },
];

/** A section's logo: a thin line icon in a circle — green when done (with a ✓), dark when it's your move. */
function StepIcon({ icon, done, yours, started, small }: { icon: string; done?: boolean; yours?: boolean; started?: boolean; small?: boolean }) {
  const size = small ? 'w-7 h-7' : 'w-10 h-10';
  const tone = done
    ? 'border-[#1F7A4D] text-[#1F7A4D]'
    : yours
      ? 'border-ink bg-ink text-white'
      : started
        ? 'border-brand text-ink'
        : 'border-line text-muted';
  return (
    <span aria-hidden className={`relative grid place-items-center rounded-full border-[1.5px] bg-white ${size} ${tone} ${yours && !done ? '!bg-ink' : ''}`}>
      <svg viewBox="0 0 24 24" className={small ? 'w-4 h-4' : 'w-5 h-5'} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <path d={icon} />
      </svg>
      {done && <span className="absolute -right-1 -bottom-1 grid place-items-center w-3.5 h-3.5 rounded-full bg-[#1F7A4D] text-white text-[8.5px] font-bold">✓</span>}
    </span>
  );
}

const when = (days: number) => (days < 0 ? `${-days} day${days === -1 ? '' : 's'} overdue` : days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`);
const pretty = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/**
 * Budget Builder home, for everyone who opens the app: a greeting, where the budget stands, what needs you (one
 * list across all steps), the key dates, and a simple tracker of the steps. The cycle picker, "View as", refresh
 * and settings sit in the options row at the bottom. Steps and rules come from services/planning/workflow.ts.
 */
export function WorkflowHomePage() {
  const wf = useWorkflow();
  const [showTeam, setShowTeam] = useState(false);
  // Step checklist cards someone opened or closed (else: open for the current step, or one with items for you).
  const [openCards, setOpenCards] = useState<Record<string, boolean>>({});
  const setup = usePlanningSetup();
  const { viewAs } = usePlanning();
  const [viewAsDraft, setViewAsDraft] = useState('');
  // Who the signed-in person may view as. A lead of everything: anyone the Budget Builder knows. A scoped lead or a
  // master's owner: the people assigned on the masters they lead or own (their area), so they see what those people
  // see when handing out work.
  const { user } = usePlanning();
  const myMasters = new Set(wf.masters.filter((m) => setup.canLead(m) || isOwner(m, user)).map((m) => m.id));
  const assigned = (wf.loaded?.assignments ?? []).filter((a) => setup.isFullLead || myMasters.has(a.planId)).map((a) => a.userEmail);
  const people = [
    ...new Set((setup.isFullLead ? [...setup.roles, ...setup.workflowRoles].map((r) => r.userEmail) : []).concat(assigned)),
  ]
    .filter((p) => p !== user.trim().toLowerCase())
    .sort();
  const canViewAs = setup.isFullLead || myMasters.size > 0;
  const allowed = (email: string) => /^\S+@\S+$/.test(email.trim()) && (setup.isFullLead || people.includes(email.trim().toLowerCase()));
  const steps = visibleSteps(wf.role, wf.facts?.expenseOnly);
  const mine = wf.role === 'contributor';
  const lead = settingsVisible(wf.role);
  const first = useFirstName();
  const greeting = useGreeting();

  // Your next action: the first item on your path that's yours to do (a revision goes straight to Volume & Price).
  const action = wf.facts && !wf.facts.isRevision ? nextAction(wf.role, wf.facts) : undefined;
  const next = action?.step ?? (wf.facts ? continueStep(wf.role, wf.facts, wf.lastStep) : undefined);

  const rows = wf.facts
    ? steps.map((s) => {
        const reqs = requirements(s.id, wf.facts!, mine);
        return { s, status: stepStatus(s.id, wf.facts!, mine), reqs, guide: stepState(reqs, wf.role), gates: gatesFor(s, wf.facts!) };
      })
    : [];
  const done = rows.filter((r) => r.status === 'submitted' || r.status === 'approved').length;
  const pct = steps.length ? Math.round((done / steps.length) * 100) : 0;
  // Everything that's yours to do, across the steps, in order.
  const todo: { s: WorkflowStep; r: Requirement }[] = rows.flatMap(({ s, reqs }) => reqs.filter((r) => !r.done && r.required && isMine(r, wf.role)).map((r) => ({ s, r })));
  const warnings = lead ? rows.flatMap(({ s, gates }) => gates.map((g) => ({ s, g }))) : [];
  const dates = wf.cycle
    ? steps
        .map((s) => ({ s, d: dueOf(s, wf.cycle) }))
        .filter((x): x is { s: WorkflowStep; d: NonNullable<ReturnType<typeof dueOf>> } => !!x.d)
        .filter((x, i, all) => all.findIndex((y) => y.d.date === x.d.date) === i)
    : [];

  // The progress bar: Initial setup (the budget team's one-time setup), Inputs (its steps rolled into one), then every other
  // step — shown even before a cycle exists, so the whole journey is always in view.
  const gs = useGettingStarted();
  type Track = { s: WorkflowStep; status: ReturnType<typeof stepStatus> | 'not-started'; guide?: ReturnType<typeof stepState> };
  const trackRows: Track[] = wf.facts ? rows : steps.map((s) => ({ s, status: 'not-started' as const }));
  const isDoneStatus = (st: Track['status']) => st === 'submitted' || st === 'approved';
  const inputRows = trackRows.filter((r) => r.s.group === 'Inputs');
  const otherRows = trackRows.filter((r) => r.s.group !== 'Inputs');
  const inputsDone = inputRows.length > 0 && inputRows.every((r) => isDoneStatus(r.status));
  const inputsYours = inputRows.some((r) => r.guide?.state === 'your-move');
  const inputsStarted = inputRows.some((r) => r.status !== 'not-started');
  const gsDone = !!gs.items && gs.done === gs.total;
  // The current stage, the one box open by itself: Initial setup until a lead and a cycle exist (deadlines can come
  // later), then Inputs until they're done, then the first step that isn't.
  const setupReady = !gs.items || (gs.items[0]?.done && gs.items[1]?.done);
  // Stages after Inputs, with their steps' rows (a role that doesn't see a step simply has fewer in the stage).
  const stages = STAGES.map((g) => ({ ...g, rows: otherRows.filter((r) => g.steps.includes(r.s.id)) })).filter((g) => g.rows.length);
  const stageDone = (g: (typeof stages)[number]) => g.rows.every((r) => isDoneStatus(r.status));
  const current: string | undefined = !setupReady ? 'setup' : inputRows.length && !inputsDone ? 'inputs' : stages.find((g) => !stageDone(g))?.id;
  const chips = (gs.items ? 1 : 0) + (inputRows.length ? 1 : 0) + stages.length;
  const chipsDone = (gsDone ? 1 : 0) + (inputsDone ? 1 : 0) + stages.filter(stageDone).length;
  const pctAll = chips ? Math.round((chipsDone / chips) * 100) : 0;
  const statusText = (st: Track['status'], guide?: Track['guide']) =>
    isDoneStatus(st) ? 'Done' : guide?.state === 'your-move' ? 'Needs you' : st === 'not-started' ? 'Not started' : 'In progress';
  const chipCls = 'group w-full flex flex-col items-center gap-1 rounded-xl px-1.5 py-2 text-center hover:bg-soft';
  const progress = (
    <section aria-label="Progress" data-tour="progress" className="sticky top-0 z-20 rounded-2xl border border-line bg-white px-5 py-3 shadow-sm">
      <div className="flex items-baseline justify-between">
        <h2 className="text-[14px] font-bold text-ink">Progress</h2>
        <span className="text-[12px] text-muted">
          {chipsDone} of {chips} done
        </span>
      </div>
      <div className="mt-1.5 h-1.5 rounded-full bg-soft overflow-hidden">
        <div className="h-full rounded-full bg-brand transition-[width] duration-500" style={{ width: `${pctAll}%` }} />
      </div>
      <ol className="mt-2 grid gap-1 grid-cols-[repeat(auto-fit,minmax(92px,1fr))]">
        {gs.items && (
          <li>
            <button type="button" title="One-time setup: planning leads, a cycle and its deadlines" onClick={(e) => jumpBelow(e.currentTarget.closest('section'), 'getting-started')} className={chipCls}>
              <StepIcon icon={ICON.setup} done={gsDone} started={gs.done > 0} />
              <span className="text-[11.5px] font-semibold text-ink leading-tight group-hover:underline">Initial setup</span>
              <span className="text-[10.5px] text-muted">{gsDone ? 'Done' : `${gs.done} of ${gs.total}`}</span>
            </button>
          </li>
        )}
        {inputRows.length > 0 && (
          <li>
            <button type="button" title={inputRows.map((r) => r.s.label).join(' · ')} onClick={(e) => {
                setOpenCards((o) => ({ ...o, inputs: true }));
                const bar = e.currentTarget.closest('section');
                requestAnimationFrame(() => jumpBelow(bar, 'inputs'));
              }} className={chipCls}>
              <StepIcon icon={ICON.inputs} done={inputsDone} yours={inputsYours} started={inputsStarted} />
              <span className="text-[11.5px] font-semibold text-ink leading-tight group-hover:underline">Inputs</span>
              <span className={`text-[10.5px] ${inputsYours && !inputsDone ? 'text-[#8A5A00] font-semibold' : 'text-muted'}`}>
                {inputsDone ? 'Done' : inputsYours ? 'Needs you' : `${inputRows.filter((r) => isDoneStatus(r.status)).length} of ${inputRows.length}`}
              </span>
            </button>
          </li>
        )}
        {stages.map((g) => {
          const done = stageDone(g);
          const yours = g.rows.some((r) => r.guide?.state === 'your-move');
          const started = g.rows.some((r) => r.status !== 'not-started');
          const doneN = g.rows.filter((r) => isDoneStatus(r.status)).length;
          return (
            <li key={g.id}>
              <button
                type="button"
                title={`${g.desc}\n${g.rows.map((r) => r.s.label).join(' · ')}`}
                onClick={(e) => {
                  setOpenCards((o) => ({ ...o, [g.id]: true }));
                  const bar = e.currentTarget.closest('section');
                  requestAnimationFrame(() => jumpBelow(bar, `stage-${g.id}`));
                }}
                className={`${chipCls} ${current === g.id ? 'bg-soft' : ''}`}
              >
                <StepIcon icon={ICON[g.icon] ?? ICON.inputs} done={done} yours={yours} started={started} />
                <span className="text-[11.5px] font-semibold text-ink leading-tight group-hover:underline">{g.title}</span>
                <span className={`text-[10.5px] ${yours && !done ? 'text-[#8A5A00] font-semibold' : 'text-muted'}`}>
                  {done ? 'Done' : yours ? 'Needs you' : g.rows.length > 1 ? `${doneN} of ${g.rows.length}` : started ? 'In progress' : 'Not started'}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );

  // Inputs, broken out below Initial setup: each input step with its status, due date and a way in.
  // Open by default (it's where most people start); the header still collapses it.
  const inputsOpen = openCards.inputs ?? true;
  const inputsCard = inputRows.length > 0 && (
    <section
      id="inputs"
      aria-label="Inputs"
      data-tour="inputs"
      className={`rounded-lg border-2 bg-white px-4 py-3 text-[12px] grid gap-2 ${inputsDone ? 'border-[#9AD3B0]' : current === 'inputs' ? 'border-brand' : 'border-line'}`}
    >
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-muted">
            Inputs · {inputRows.filter((r) => isDoneStatus(r.status)).length} of {inputRows.length} done
          </p>
          <p className="text-[14px] font-bold text-ink">The basis of the income statement plan: revenue from volume × price, operating expenses and depreciation</p>
        </div>
        <button
          type="button"
          aria-expanded={inputsOpen}
          onClick={() => setOpenCards((o) => ({ ...o, inputs: !inputsOpen }))}
          className="text-[11.5px] text-gray-600 underline decoration-dotted underline-offset-2 hover:text-ink"
        >
          {inputsOpen ? '− Hide the inputs' : `+ Show the ${inputRows.length} inputs`}
        </button>
      </div>
      {inputsOpen && (
      <ul className="grid gap-1.5">
        {inputRows.map(({ s, status, guide }) => {
          const d = wf.cycle ? dueOf(s, wf.cycle) : undefined;
          const isDone = isDoneStatus(status);
          return (
            <li key={s.id} className="flex flex-wrap items-center gap-3 py-1">
              <StepIcon icon={ICON[s.id] ?? ICON.inputs} done={isDone} yours={guide?.state === 'your-move'} started={status !== 'not-started'} small />
              <span className="min-w-0 flex-1">
                <span className={isDone ? 'text-gray-500' : 'font-semibold text-ink'}>{s.label}</span>
                <span className="block text-[11.5px] text-gray-600">
                  {statusText(status, guide)}
                  {d && <span className={d.overdue ? 'text-neg font-semibold' : ''}> · due {when(d.days)}</span>}
                </span>
              </span>
              <Link
                to={s.route}
                className={`h-9 min-w-[9rem] justify-center px-4 rounded-xl text-[13px] font-bold inline-flex items-center gap-1.5 ${
                  isDone ? 'border-2 border-[#9AD3B0] bg-[#E6F6EC] text-[#1F6B43] night:border-[#2F6B47] night:bg-[#12301F] night:text-[#9AD3B0]' : 'bg-[#F2B705] text-[#1A1A1A] hover:brightness-95'
                }`}
              >
                {isDone ? `Review` : 'Open'} <span aria-hidden>›</span>
              </Link>
            </li>
          );
        })}
      </ul>
      )}
    </section>
  );

  // One box per stage after Inputs (Build the plans · Review & sign off · Finalize): a short description, then each of
  // its steps with its checklist — every item, who it's with, and a way in where it's yours. Only the current stage
  // starts open; any can be opened.
  const stepCards = stages.map((g) => {
    const done = stageDone(g);
    const open = openCards[g.id] ?? current === g.id;
    const doneN = g.rows.filter((r) => isDoneStatus(r.status)).length;
    const forYou = wf.facts ? rows.filter((r) => g.steps.includes(r.s.id)).flatMap((r) => r.reqs).filter((r) => !r.done && isMine(r, wf.role)).length : 0;
    return (
      <section
        key={g.id}
        id={`stage-${g.id}`}
        aria-label={g.title}
        data-tour={`stage-${g.id}`}
        className={`rounded-lg border-2 bg-white px-4 py-3 text-[12px] grid gap-2 ${done ? 'border-[#9AD3B0]' : current === g.id ? 'border-brand' : 'border-line'}`}
      >
        <div className="flex flex-wrap items-start gap-3">
          <StepIcon icon={ICON[g.icon] ?? ICON.inputs} done={done} yours={forYou > 0} started={g.rows.some((r) => r.status !== 'not-started')} small />
          <div className="min-w-0 flex-1">
            <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-muted">
              {g.title} · {doneN} of {g.rows.length} done
              {forYou > 0 && <span className="ml-2 rounded-full bg-[#FFF0B3] px-2 py-px text-[10.5px] font-semibold normal-case tracking-normal text-[#7A5600]">{forYou} for you</span>}
            </p>
            <p className="text-[14px] font-bold text-ink">{g.desc}</p>
          </div>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpenCards((o) => ({ ...o, [g.id]: !open }))}
            className="text-[11.5px] text-gray-600 underline decoration-dotted underline-offset-2 hover:text-ink"
          >
            {open ? '− Hide' : '+ Show'} the steps
          </button>
        </div>
        {open && (
          <div className="grid gap-2">
            {g.rows.map(({ s, status, guide }) => {
              const reqs = wf.facts ? (rows.find((r) => r.s.id === s.id)?.reqs ?? []) : [];
              const d = wf.cycle ? dueOf(s, wf.cycle) : undefined;
              return (
                <div key={s.id} id={`step-${s.id}`} className="rounded-md border border-line px-3 py-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <StepIcon icon={ICON[s.id] ?? ICON.inputs} done={isDoneStatus(status)} yours={guide?.state === 'your-move'} started={status !== 'not-started'} small />
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold text-ink">{s.label}</span>
                      <span className="block text-[11.5px] text-gray-600">
                        {statusText(status, guide)}
                        {reqs.length > 0 && ` · ${reqs.filter((r) => r.done).length} of ${reqs.length} done`}
                        {d && <span className={d.overdue ? 'text-neg font-semibold' : ''}> · due {when(d.days)}</span>}
                        {!wf.facts && ' · its checklist starts once a planning cycle is open'}
                      </span>
                    </span>
                    <Link to={s.route} className="text-[12px] font-semibold text-ink underline underline-offset-2">
                      Open page ›
                    </Link>
                  </div>
                  {reqs.length > 0 && (
                    <ul className="mt-1 grid gap-0.5 pl-9">
                      {reqs.map((r) => {
                        const mine = !r.done && isMine(r, wf.role);
                        return (
                          <li key={r.id} className="flex flex-wrap items-center gap-3 py-1">
                            <span
                              aria-hidden
                              className={`grid place-items-center w-[16px] h-[16px] shrink-0 rounded-full border text-[9px] font-bold ${r.done ? 'bg-[#1F7A4D] border-[#1F7A4D] text-white' : 'bg-white border-gray-400 text-transparent'}`}
                            >
                              ✓
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className={r.done ? 'text-gray-500' : 'text-ink'}>{r.label}</span>
                              {!r.required && <span className="ml-1.5 text-[10.5px] text-muted">(recommended)</span>}
                              <span className="block text-[11px] text-gray-600">
                                {r.done ? 'Done' : mine ? 'Needs you' : `With ${RESPONSIBLE_LABEL[r.who]}`}
                                {r.detail ? ` · ${r.detail}` : ''}
                              </span>
                            </span>
                            {mine && (
                              <Link
                                to={r.action?.to ?? s.route}
                                className="h-8 min-w-[7rem] justify-center px-3 rounded-lg bg-[#F2B705] text-[#1A1A1A] text-[12.5px] font-bold inline-flex items-center gap-1.5 hover:brightness-95"
                              >
                                {r.action?.label ?? 'Open'} <span aria-hidden>›</span>
                              </Link>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  });

  // Your to-do list, boxed by the section each item belongs to (in step order).
  const todoGroups = todo.reduce<{ s: WorkflowStep; items: Requirement[] }[]>((acc, { s, r }) => {
    const g = acc.find((x) => x.s.id === s.id);
    if (g) g.items.push(r);
    else acc.push({ s, items: [r] });
    return acc;
  }, []);

  // Not "no budget" while the cycles are still being read (the database can be slow to wake).
  const headline = !setup.loaded
    ? 'Checking where things stand…'
    : !wf.cycle
    ? 'There’s no budget open yet.'
    : !wf.facts
      ? 'Checking where things stand…'
      : done === steps.length
        ? `The FY${wf.cycle.fiscalYear} ${KIND_LABEL[wf.cycle.kind].toLowerCase()} is complete.`
        : `The FY${wf.cycle.fiscalYear} ${KIND_LABEL[wf.cycle.kind].toLowerCase()} is ${pct}% of the way there.`;

  return (
    <PlanningShell
      title={BUILDER_NAME}
      help={PLANNING_HELP}
      bare
      // The cycle and its progress show at the top right of every page (BudgetActions); here only when there's no cycle.
      heading={{ title: `${greeting}${first ? `, ${first}` : ''}`, subtitle: wf.cycle ? '' : headline }}
    >
      {/* Always first, and stays in view while scrolling: the whole journey. */}
      {progress}
      {/* The open companies at a glance: profit centers submitted of those assigned. */}
      <CompanyTiles />

      {/* Two columns: everything in order on the left; key dates and quick navigation down the right, top to bottom. */}
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_240px] items-start">
        <div className="grid gap-3 content-start min-w-0">
          {/* In order: setup, then the inputs, then the cycle's work. */}
          <GettingStarted current={current === 'setup'} />
          {inputsCard}
          {stepCards}
          {!wf.cycles.length && (
            <Notice title="No budget is open yet">
              {lead ? (
                <>
                  Start one in <Link to="/planning/cycles" className="underline">Planning Cycles</Link>; this page then walks everyone through it.
                </>
              ) : (
                'The budget team will open one soon. You’ll see what to do here as soon as they do.'
              )}
            </Notice>
          )}
          {wf.error && (
            <Notice title="We couldn’t load the latest status" tone="error">
              {wf.error}{' '}
              <button type="button" onClick={wf.refresh} className="underline">
                Try again
              </button>
            </Notice>
          )}
          {wf.facts?.isRevision && (
            <Notice title="This is a revision">
              Only the next {REVISION.editableMonths} months can change; the original budget stays as it was.
            </Notice>
          )}
          {wf.cycle && !wf.facts && !wf.error && <Busy label="Checking where things stand…" />}

          {wf.cycle && wf.facts && (
            <>
              {/* Up next: one clear thing to do. */}
              <section aria-label="Up next" data-tour="up-next" className="relative overflow-hidden rounded-2xl border border-line bg-white">
                <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-brand-soft via-transparent to-transparent opacity-80" />
                <div className="relative grid gap-6 px-6 py-5 md:grid-cols-[1fr_auto] md:items-center">
                  <div className="min-w-0">
                    {action ? (
                      <>
                        <p className="text-[12px] font-semibold text-muted">Up next for you</p>
                        <p className="mt-1 text-[22px] font-bold leading-tight tracking-[-0.01em] text-ink">{action.req.label}</p>
                        <p className="mt-1.5 text-[13px] text-gray-600">
                          Part of <b className="text-ink">{action.step.label}</b>
                          {action.req.detail ? ` — ${action.req.detail}` : ''}
                        </p>
                      </>
                    ) : todo.length === 0 && done < steps.length ? (
                      <>
                        <p className="text-[12px] font-semibold text-muted">You’re all caught up</p>
                        <p className="mt-1 text-[22px] font-bold leading-tight text-ink">Nothing needs you right now.</p>
                        <p className="mt-1.5 text-[13px] text-gray-600">The rest of the team is working through their part. This page updates as they finish.</p>
                      </>
                    ) : done === steps.length ? (
                      <>
                        <p className="text-[12px] font-semibold text-muted">All done</p>
                        <p className="mt-1 text-[22px] font-bold leading-tight text-ink">Every step is complete. 🎉</p>
                      </>
                    ) : (
                      <>
                        <p className="text-[12px] font-semibold text-muted">Pick up where you left off</p>
                        <p className="mt-1 text-[22px] font-bold leading-tight text-ink">{next?.label}</p>
                      </>
                    )}
                  </div>
                  {(action || next) && done < steps.length && (
                    <Link
                      to={action ? (action.req.action?.to ?? action.step.route) : next!.route}
                      className="justify-self-start md:justify-self-end h-12 px-7 rounded-xl bg-ink text-white text-[15px] font-bold inline-flex items-center gap-2 shadow-sm hover:opacity-90"
                    >
                      {action?.req.action?.label ?? (action ? 'Get started' : 'Continue')} <span aria-hidden>→</span>
                    </Link>
                  )}
                </div>
              </section>

              {/* One card per master (as the prototype's company cards): profit centers submitted. */}
              {wf.loaded && wf.masters.length > 0 && (
                <section aria-label="Masters" data-tour="masters" className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(220px,1fr))]">
                  {wf.masters.map((m) => {
                    const units = new Set(wf.loaded!.assignments.filter((a) => a.planId === m.id && a.role !== 'reviewer').flatMap((a) => a.units));
                    const latest = latestByUnit(wf.loaded!.contributions.filter((c) => c.planId === m.id));
                    const sub = [...units].filter((u) => ['submitted', 'applied'].includes(latest.get(`${m.id}|${u}`)?.status ?? '')).length;
                    const p = units.size ? Math.round((sub / units.size) * 100) : 0;
                    return (
                      <Link key={m.id} to="/planning/builder" className="rounded-xl border border-line bg-white px-4 py-3 hover:shadow-md transition-shadow">
                        <div className="flex items-start gap-2">
                          <p className="flex-1 min-w-0 text-[13.5px] font-bold text-ink leading-snug">{m.name}</p>
                          <span className="rounded-full bg-soft px-2 py-0.5 text-[11px] font-semibold text-gray-700">{p}%</span>
                        </div>
                        <p className="mt-0.5 text-[11.5px] text-muted">{m.status === 'approved' ? 'Approved' : m.status === 'submitted' ? 'Submitted' : 'In progress'}</p>
                        <div className="mt-2 h-1.5 rounded-full bg-soft overflow-hidden">
                          <div className="h-full rounded-full bg-[#F2B705]" style={{ width: `${p}%` }} />
                        </div>
                        <p className="mt-1.5 text-[11.5px] text-gray-600">
                          {sub} / {units.size} PCs submitted
                        </p>
                      </Link>
                    );
                  })}
                </section>
              )}

              {/* Your to-do list, one box per section. */}
              <section aria-label="Your to-do list" data-tour="todo" className="grid gap-2">
                <h2 className="text-[15px] font-bold text-ink">Your to-do list</h2>
                {todoGroups.length === 0 ? (
                  <p className="rounded-lg border border-line bg-white px-4 py-3 text-[13px] text-gray-600">Nothing on your list. ✓</p>
                ) : (
                  todoGroups.map(({ s, items }) => {
                    const d = dueOf(s, wf.cycle);
                    return (
                      <div key={s.id} className="rounded-lg border-2 border-brand bg-white px-4 py-3 text-[12px] grid gap-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <StepIcon icon={ICON[s.id] ?? ICON.inputs} yours started small />
                          <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-muted">
                            {s.group ? `${s.group} · ` : ''}
                            {s.label} · {items.length} to do
                          </p>
                          {d && <span className={`ml-auto text-[11.5px] ${d.overdue ? 'text-neg font-semibold' : d.days <= 3 ? 'text-[#8A5A00] font-semibold' : 'text-muted'}`}>due {when(d.days)}</span>}
                        </div>
                        <ul className="grid gap-1">
                          {items.map((r) => (
                            <li key={r.id} className="flex flex-wrap items-center gap-3 py-1">
                              <span aria-hidden className="w-4 h-4 rounded-full border-2 border-gray-300 shrink-0" />
                              <p className="min-w-0 flex-1 text-[13.5px] text-ink">{r.label}</p>
                              <Link
                                to={r.action?.to ?? s.route}
                                className="h-9 min-w-[8rem] justify-center px-4 rounded-xl bg-[#F2B705] text-[#1A1A1A] text-[13px] font-bold inline-flex items-center gap-1.5 hover:brightness-95"
                              >
                                {r.action?.label ?? 'Open'} <span aria-hidden>›</span>
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })
                )}
                {warnings.length > 0 && (
                  <details className="rounded-lg bg-[#FFF8E6] border border-[#F0D58C] px-3 py-2 text-[12px]">
                    <summary className="cursor-pointer font-semibold text-[#8A5A00]">
                      {warnings.length} thing{warnings.length === 1 ? '' : 's'} to keep an eye on
                    </summary>
                    <ul className="mt-1.5 grid gap-1 text-gray-700">
                      {warnings.map(({ s, g }) => (
                        <li key={`${s.id}-${g.id}`}>
                          {g.message}{' '}
                          <Link to={s.route} className="underline">
                            {s.label}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </section>

              {/* The team: on demand, so the page stays simple. */}
              <section aria-label="Team" data-tour="team">
                <button type="button" onClick={() => setShowTeam((v) => !v)} aria-expanded={showTeam} className="text-[13px] font-semibold text-ink inline-flex items-center gap-1.5 hover:underline">
                  <span aria-hidden className={`transition-transform ${showTeam ? 'rotate-90' : ''}`}>›</span>
                  {showTeam ? 'Hide' : 'Show'} the team’s progress and recent activity
                </button>
                {showTeam && (
                  <div className="mt-2 grid gap-3 xl:grid-cols-2 items-start">
                    <TeamProgress />
                    <RecentActivity />
                  </div>
                )}
              </section>
            </>
          )}
        </div>

        {/* Right-hand column: key dates, one compact line each (date, step, how far off). */}
        <aside aria-label="Key dates" data-tour="dates" className="self-start rounded-xl border border-line bg-white px-3 py-2.5">
          <h2 className="text-[12.5px] font-bold text-ink">Key dates</h2>
          {dates.length === 0 ? (
            <p className="mt-1 text-[11.5px] text-gray-600">No due dates set.</p>
          ) : (
            <ul className="mt-1 grid gap-0.5 text-[11.5px]">
              {dates.map(({ s, d }) => (
                <li key={s.id} className="flex items-baseline gap-2" title={when(d.days)}>
                  <span className={`w-12 shrink-0 font-semibold tabular-nums ${d.overdue ? 'text-neg' : 'text-ink'}`}>{pretty(d.date)}</span>
                  <span className="min-w-0 flex-1 text-ink truncate">{s.label}</span>
                  <span className={`shrink-0 text-[10.5px] ${d.overdue ? 'text-neg font-semibold' : 'text-muted'}`}>{when(d.days)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-1.5 text-[10.5px] text-muted">
            Set in the cycle’s settings on{' '}
            <Link to="/planning/cycles" className="underline hover:text-ink">
              Planning Cycles
            </Link>
            .
          </p>
        </aside>
      </div>

      {/* Options: the cycle, previewing another role, refresh and settings. */}
      <footer data-tour="options" className="mt-auto pt-2 border-t border-line flex flex-wrap items-center gap-x-5 gap-y-2 text-[11.5px] text-muted">
        <label className="inline-flex items-center gap-1.5">
          Budget
          <select value={wf.cycle?.id ?? ''} onChange={(e) => setActiveCycle(e.target.value || undefined)} className={inputCls}>
            {!wf.cycles.length && <option value="">none yet</option>}
            {wf.cycles.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · FY{c.fiscalYear}
                {c.status === 'closed' ? ' (closed)' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="inline-flex items-center gap-1.5" title="Preview the app as another role (kept in this browser).">
          View as
          <select value={wf.roleOverridden ? wf.role : ''} onChange={(e) => setRoleOverride((e.target.value || undefined) as WorkflowRole | undefined)} className={inputCls}>
            <option value="">Me ({ROLE_LABEL[wf.role]})</option>
            {(Object.keys(ROLE_LABEL) as WorkflowRole[]).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        {canViewAs && !viewAs && (
          <form
            className="inline-flex items-center gap-1.5"
            title={setup.isFullLead ? 'See the Budget Builder exactly as this person would: their leads, role, assignments, to-do list and data access (read-only).' : 'See the Budget Builder as someone assigned in your area would (read-only).'}
            onSubmit={(e) => {
              e.preventDefault();
              if (allowed(viewAsDraft)) setViewAs(viewAsDraft);
            }}
          >
            View as person
            {/* The same people picker as assigning profit centers: name, email or sign-in, with directory suggestions.
                A scoped lead can still only view as people in their area (View stays off for anyone else). */}
            <PersonInput
              value={viewAsDraft}
              onChange={setViewAsDraft}
              placeholder={setup.isFullLead ? 'Name or email' : 'Someone in your area'}
              ariaLabel="View as person"
              known={people}
              className="w-56"
            />
            <button type="submit" disabled={!allowed(viewAsDraft)} className="underline hover:text-ink disabled:opacity-40">
              View
            </button>
          </form>
        )}
        <button type="button" onClick={wf.refresh} className="underline hover:text-ink">
          Refresh
        </button>
        {lead &&
          SETTINGS.map((s) => (
            <Link key={s.route} to={s.route} title={s.desc} className="underline hover:text-ink">
              {s.label}
            </Link>
          ))}
      </footer>
    </PlanningShell>
  );
}
