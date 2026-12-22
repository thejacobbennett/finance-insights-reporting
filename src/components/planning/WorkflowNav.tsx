import { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';

import { STATUS_DOT } from '@/components/planning/statusDot';
import { useWorkflow } from '@/hooks/useWorkflow';
import { appVariant } from '@/profile';
import { KIND_LABEL } from '@/services/planning/model';
import {
  BUILDER_NAME,
  GROUPS,
  groupStatus,
  HOME_ROUTE,
  requirements,
  SETTINGS,
  settingsVisible,
  STEP_STATUS_LABEL,
  STEPS,
  stepState,
  stepStatus,
  stepTree,
  visibleSteps,
  type WorkflowStep,
} from '@/services/planning/workflow';

const item = (active: boolean) =>
  // Selected: Summit Ridge BI Studio's main-nav style (gold-soft fill, gold underline inside the item, so nothing clips).
  `flex items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] leading-tight ${
    active
      ? 'bg-[#fff0b3] text-[#16181d] font-semibold shadow-[inset_0_-2px_0_#ffcd00] night:bg-[rgba(255,205,0,0.16)] night:text-[#fff3c2]'
      : 'text-gray-700 hover:bg-soft hover:text-ink'
  }`;

/**
 * Each input step's parts, listed under it in the nav: where each piece is done. `needs`: what it depends on (shown
 * as a hint, and the link is dimmed until those are in).
 */
interface SubPage {
  label: string;
  to: string;
  needs?: { text: string; met: (f: NonNullable<ReturnType<typeof useWorkflow>['facts']>) => boolean };
}
const ON_SCREEN: Partial<Record<WorkflowStep['id'], SubPage[]>> = {
  // Kept short: the Inputs guide at the top of each page walks through the rest (uploads, sales projections, …).
  'volume-price': [
    { label: 'Product map', to: '/planning/drivers?tab=products' },
    { label: 'Volume', to: '/planning/volume-projection' },
    { label: 'Price', to: '/planning/price-projection' },
    { label: 'Review & publish', to: '/planning/drivers?tab=review' },
  ],
  opex: [
    { label: 'Upload', to: '/planning/opex' },
    { label: 'On screen', to: '/planning/opex-lines' },
  ],
  // Each profit center's full P&L, built from the master (leads).
  masters: [{ label: 'Budget lines (by profit center)', to: '/planning/budget-lines' }],
};

/** A sub-page is the open one when its path matches and every query value it names matches (e.g. ?tab=products). */
function subActive(to: string, pathname: string, search: string): boolean {
  const [path, rest = ''] = to.split('#')[0].split('?');
  if (path !== pathname) return false;
  const want = new URLSearchParams(rest);
  const have = new URLSearchParams(search);
  return [...want].every(([k, v]) => have.get(k) === v);
}

/** One step's row: its number coloured by status, label, status, and a dot when it's the signed-in person's move. */
function StepLink({ step: s }: { step: WorkflowStep }) {
  const wf = useWorkflow();
  const mine = wf.role === 'contributor';
  const st = wf.facts ? stepStatus(s.id, wf.facts, mine) : 'not-started';
  const guide = wf.facts ? stepState(requirements(s.id, wf.facts, mine), wf.role).state : undefined;
  const { pathname, search } = useLocation();
  const subs = ON_SCREEN[s.id] ?? [];
  return (
    <li>
      <NavLink
        to={s.route}
        title={`${STEP_STATUS_LABEL[st]}${guide === 'your-move' ? ' · your move' : guide === 'waiting' ? ' · waiting on others' : ''}${s.stub ? ' (placeholder)' : ''}\n${s.desc}`}
        className={({ isActive }) => item(isActive)}
      >
        <span className={`grid place-items-center min-w-[26px] h-[22px] px-1 rounded-full border text-[10.5px] font-bold ${STATUS_DOT[st]}`}>{s.number}</span>
        {/* Wraps rather than cutting the label off; the status is the number's colour and the tooltip. */}
        <span className="min-w-0 flex-1 break-words">{s.label}</span>
        {guide === 'your-move' && <span aria-label="Your move" title="Your move" className="w-2 h-2 rounded-full bg-[#E0B400] shrink-0" />}
      </NavLink>
      {/* The step's parts, always listed (the nav stays open so every page is one click away). */}
      {subs.length > 0 && (
        <ul className="ml-[30px] mt-0.5 border-l border-line pl-1.5 grid gap-px" aria-label={`${s.label} parts`}>
          {subs.map((o) => {
            const active = subActive(o.to, pathname, search);
            const waiting = o.needs && wf.facts ? !o.needs.met(wf.facts) : false;
            return (
              <li key={o.to}>
                <NavLink
                  to={o.to}
                  end
                  title={o.needs ? `${o.needs.text}${waiting ? ' — not all in yet' : ''}` : undefined}
                  className={`block rounded-md px-2 py-0.5 text-[11.5px] leading-snug ${
                    active ? 'bg-soft font-semibold text-ink' : waiting ? 'text-gray-400 hover:bg-soft hover:text-gray-600' : 'text-gray-600 hover:bg-soft hover:text-ink'
                  }`}
                >
                  {o.label}
                  {/* Depends on the parts above it: said on its own line, so nothing is cut off. */}
                  {o.needs && (
                    <span aria-label="Depends on the product map, volume and price" className="block text-[10px] font-normal text-muted">
                      after the product map, volume &amp; price
                    </span>
                  )}
                </NavLink>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

/**
 * The Budget Builder's navigation, down the left of every Planning page: Home, the numbered steps of the signed-in
 * person's path (with each step's status, and a dot where it's their move), Settings for the budget team, and the
 * Guide. Every step stays clickable. Order, labels and who sees what come from services/planning/workflow.ts.
 */
export function WorkflowNav({ embedded = false }: { embedded?: boolean }) {
  const { pathname } = useLocation();
  const wf = useWorkflow();
  // Groups the person opened or closed (else open only while one of their pages is).
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  // The Budget Builder app shows this in the sidebar itself (embedded); the combined app shows it beside the page.
  if (!embedded && appVariant === 'planning') return null;
  const mine = wf.role === 'contributor';
  const own = visibleSteps(wf.role, wf.facts?.expenseOnly);
  // A step outside the person's path stays listed while it's open (nothing is locked).
  const steps = STEPS.filter((s) => own.includes(s) || s.route === pathname);

  return (
    <nav
      aria-label={`${BUILDER_NAME} steps`}
      className={`${embedded ? 'min-h-0 -mx-1 px-1' : 'shrink-0 w-[214px] pr-1'} overflow-y-auto flex flex-col gap-0.5 text-[12.5px]`}
    >
      <NavLink to={HOME_ROUTE} end className={({ isActive }) => item(isActive)}>
        {({ isActive }) => (
          <>
            {/* A drawn house (the ⌂ glyph rendered small and uneven): outlined, gold on ink while Home is open. */}
            <span
              aria-hidden
              className={`grid place-items-center w-[26px] h-[22px] rounded-full border ${isActive ? 'border-ink bg-ink text-[#F2B705]' : 'border-line text-gray-700'}`}
            >
              <svg viewBox="0 0 16 16" className="w-[13px] h-[13px]" fill={isActive ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
                <path d="M2.5 7.2 8 2.5l5.5 4.7" fill="none" />
                <path d="M4 6.2V13h3v-3.2h2V13h3V6.2" />
              </svg>
            </span>
            <span className={isActive ? 'font-semibold' : undefined}>Home</span>
          </>
        )}
      </NavLink>
      {wf.cycle && (
        <p className="px-2 pt-1 pb-0.5 text-[11px] text-muted leading-snug">
          {wf.cycle.name} · {KIND_LABEL[wf.cycle.kind]} FY{wf.cycle.fiscalYear}
        </p>
      )}
      <ol className="flex flex-col gap-0.5 mt-1" aria-label="Steps" data-tour="steps">
        {stepTree(steps).map((n) => {
          if (n.kind === 'step') return <StepLink key={n.step.id} step={n.step} />;
          // A group (1. Inputs): one collapsible row saying what's inside; open while one of its pages is, or when clicked.
          const g = GROUPS[n.name];
          const statuses = n.steps.map((s) => (wf.facts ? stepStatus(s.id, wf.facts, mine) : 'not-started'));
          const st = groupStatus(statuses);
          const doneN = statuses.filter((x) => x === 'submitted' || x === 'approved').length;
          const here = n.steps.some((s) => s.route === pathname || ON_SCREEN[s.id]?.some((o) => o.to === pathname));
          // Open by default so every step is one click away; clicking the group row still collapses it.
          const open = openGroups[n.name] ?? true;
          return (
            <li key={n.name} className="mt-0.5">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpenGroups((o) => ({ ...o, [n.name]: !open }))}
                title={`${g?.note ?? 'In any order'} · ${STEP_STATUS_LABEL[st]}`}
                className={`w-full text-left ${item(here && !open)}`}
              >
                <span className={`grid place-items-center min-w-[26px] h-[22px] px-1 rounded-full border text-[10.5px] font-bold ${STATUS_DOT[st]}`}>{g?.number ?? '•'}</span>
                <span className="min-w-0 flex-1 font-semibold text-ink">
                  {n.name} <span className="font-normal text-muted text-[10.5px]">{doneN}/{n.steps.length}</span>
                  {!open && <span className="block whitespace-normal text-[10.5px] leading-snug font-normal text-muted">{n.steps.map((s) => s.label).join(' · ')}</span>}
                </span>
                <span aria-hidden className={`text-muted transition-transform ${open ? 'rotate-90' : ''}`}>
                  ›
                </span>
              </button>
              {open && (
                <ol className="ml-[21px] pl-2 border-l-2 border-line flex flex-col gap-0.5" aria-label={`${n.name}: in any order`}>
                  {n.steps.map((s) => (
                    <StepLink key={s.id} step={s} />
                  ))}
                </ol>
              )}
            </li>
          );
        })}
      </ol>
      {settingsVisible(wf.role) && (
        <>
          <p className="px-2 pt-3 pb-0.5 text-[9.5px] font-bold uppercase tracking-[0.12em] text-gray-400">Settings</p>
          {SETTINGS.map((s) => (
            <NavLink key={s.route} to={s.route} title={s.desc} className={({ isActive }) => item(isActive)}>
              <span aria-hidden className="grid place-items-center w-[26px] h-[22px] text-gray-400">
                ⚙
              </span>
              {s.label}
            </NavLink>
          ))}
        </>
      )}
    </nav>
  );
}
