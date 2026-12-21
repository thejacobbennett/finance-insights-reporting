import { useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { local } from '@/hooks/useWorkflow';
import {
  dueOf,
  isMine,
  type DueKey,
  requirements,
  RESPONSIBLE_LABEL,
  stepState,
  type Requirement,
  type WorkflowFacts,
  type WorkflowRole,
  type WorkflowStep,
} from '@/services/planning/workflow';

const HIDE_KEY = 'budget-builder.guide-hidden';

const PILL: Record<string, { text: string; cls: string }> = {
  done: { text: 'Done', cls: 'bg-[#E6F2EA] text-[#1F7A4D] border-[#B5D8C2]' },
  'your-move': { text: 'Your move', cls: 'bg-[#FFF4D6] text-[#8A5A00] border-[#F0D58C]' },
  waiting: { text: 'Waiting on others', cls: 'bg-[#E8F0FA] text-[#1F4E8A] border-[#B9CDE8]' },
  optional: { text: 'Optional check', cls: 'bg-gray-50 text-gray-600 border-gray-200' },
};

/**
 * The TurboTax-style guide on a step: what's needed to move on, whose move each item is (several people work in the
 * same cycle, so a step can be finished for you and still open for the team), a button to do each one, and Continue.
 * Nothing is locked: "Skip ahead" is always there.
 */
export function StepGuide({
  step,
  index,
  total,
  prev,
  next,
  facts,
  role,
  cycle,
}: {
  step: WorkflowStep;
  index: number;
  total: number;
  prev?: WorkflowStep;
  next?: WorkflowStep;
  facts: WorkflowFacts;
  role: WorkflowRole;
  cycle?: Partial<Record<DueKey, string>>;
}) {
  const navigate = useNavigate();
  const { hash, pathname, search } = useLocation();
  const hidden = local.get(HIDE_KEY) === '1';
  const mine = role === 'contributor';
  const reqs = requirements(step.id, facts, mine);
  const { state, next: todo } = stepState(reqs, role);
  const waitingOn = reqs.filter((r) => r.required && !r.done && !isMine(r, role));

  // Item buttons can point at a part of a page ("#cycle-masters"): scroll to it once it's rendered.
  useEffect(() => {
    if (!hash) return;
    const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
    return () => clearTimeout(t);
  }, [hash, pathname]);

  const go = (to: string) => navigate(to);
  const cont = next ? next.route : '/planning';
  const contLabel = next ? `${next.number}. ${next.label}` : 'Home';

  if (hidden)
    return (
      <p className="text-[11.5px] text-muted">
        <span className={`inline-block rounded-full border px-2 py-px mr-1.5 font-semibold ${PILL[state].cls}`}>{PILL[state].text}</span>
        {todo && !todo.done ? <>Next: {todo.label}. </> : null}
        <button type="button" onClick={() => local.set(HIDE_KEY, undefined)} className="underline">
          Show the step guide
        </button>
      </p>
    );

  return (
    <div className="rounded-md border border-line bg-soft/40 px-3 py-2.5 grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-muted">
          {step.group === 'Inputs' ? 'Inputs guide · ' : ''}Step {index + 1} of {total}
        </span>
        <span className="text-[13px] font-bold text-ink">{step.label}</span>
        <span className={`rounded-full border px-2 py-px text-[10.5px] font-semibold ${PILL[state].cls}`}>{PILL[state].text}</span>
        <DueChip step={step} cycle={cycle} done={state === 'done'} />
        <button type="button" onClick={() => local.set(HIDE_KEY, '1')} className="ml-auto text-[11px] text-muted underline">
          Hide guide
        </button>
      </div>
      <p className="text-[12px] text-gray-700">{step.desc}</p>
      <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-gray-500">What’s needed to move on</p>
      <ul className="grid gap-1.5">
        {(() => {
          // The item for this page is highlighted yellow; any item before it still to do is red, as it's needed first.
          const at = reqs.findIndex((r) => !!r.action && isHere(r.action.to, pathname, search));
          return reqs.map((r, i) => (
            <Item key={r.id} r={r} role={role} onGo={go} here={i === at} blocking={at > 0 && i < at && !r.done && r.required} />
          ));
        })()}
      </ul>
      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-line/70">
        {state === 'done' && <p className="text-[12px] text-[#1F7A4D] font-semibold">✓ This step is complete.</p>}
        {state === 'waiting' && (
          <p className="text-[12px] text-[#1F4E8A]">
            Your part is done. The rest is with {[...new Set(waitingOn.map((r) => RESPONSIBLE_LABEL[r.who]))].join(' and ')} — you can move on, and this step will update as they finish.
          </p>
        )}
        {state === 'your-move' && todo && (
          <p className="text-[12px] text-[#8A5A00]">
            Next for you: <b>{todo.label}</b>.
          </p>
        )}
        {state === 'optional' && <p className="text-[12px] text-gray-600">Nothing here is required to move on.</p>}
        <span className="ml-auto inline-flex items-center gap-2">
          {prev && (
            <button type="button" onClick={() => go(prev.route)} className="h-8 px-3 rounded-md border border-gray-300 bg-white text-gray-700 text-xs font-semibold hover:bg-soft">
              ‹ Back
            </button>
          )}
          {state === 'your-move' && todo?.action && (
            <button type="button" onClick={() => go(todo.action!.to)} className="h-8 px-3 rounded-md border border-ink bg-ink text-white text-xs font-semibold">
              {todo.action.label}
            </button>
          )}
          <button
            type="button"
            onClick={() => go(cont)}
            title={state === 'your-move' ? 'Nothing is locked: you can come back to finish this step.' : undefined}
            className={
              state === 'your-move'
                ? 'h-8 px-3 rounded-md border border-gray-300 bg-white text-gray-700 text-xs font-semibold hover:bg-soft'
                : 'h-8 px-3 rounded-md border border-[#1F7A4D] bg-[#1F7A4D] text-white text-xs font-semibold'
            }
          >
            {state === 'your-move' ? `Skip ahead to ${contLabel} ›` : `Continue to ${contLabel} ›`}
          </button>
        </span>
      </div>
    </div>
  );
}

/** "Due 2026-12-01 · in 5 days" / "Overdue by 3 days" for a step with a cycle deadline (nothing once the step is done). */
export function DueChip({ step, cycle, done }: { step: WorkflowStep; cycle?: Partial<Record<DueKey, string>>; done: boolean }) {
  const d = dueOf(step, cycle);
  if (!d) return null;
  if (done) return <span className="text-[10.5px] text-muted">Due {d.date}</span>;
  const when = d.overdue ? `overdue by ${-d.days} day${d.days === -1 ? '' : 's'}` : d.days === 0 ? 'due today' : `in ${d.days} day${d.days === 1 ? '' : 's'}`;
  return (
    <span className={`rounded-full border px-2 py-px text-[10.5px] font-semibold ${d.overdue ? 'border-red-300 bg-red-50 text-neg' : d.days <= 3 ? 'border-[#F0D58C] bg-[#FFF4D6] text-[#8A5A00]' : 'border-line bg-white text-gray-600'}`}>
      Due {d.date} · {when}
    </span>
  );
}

/** Whether an item's link is the page open now (its path, and every query value it names: ?tab=products). */
function isHere(to: string, pathname: string, search: string) {
  const [path, rest = ''] = to.split('#')[0].split('?');
  if (path !== pathname) return false;
  const have = new URLSearchParams(search);
  return [...new URLSearchParams(rest)].every(([k, v]) => have.get(k) === v);
}

function Item({ r, role, onGo, here, blocking }: { r: Requirement; role: WorkflowRole; onGo: (to: string) => void; here?: boolean; blocking?: boolean }) {
  const yours = isMine(r, role);
  return (
    <li
      aria-current={here ? 'page' : undefined}
      // The item for the page you're on: yellow. An earlier item still to do: red (it's needed before this one).
      className={`flex flex-wrap items-start gap-2 text-[12px] ${
        here ? '-mx-1.5 rounded-md bg-[#FFF8DB] px-1.5 py-1 ring-1 ring-[#E0B400]' : blocking ? '-mx-1.5 rounded-md bg-red-50 px-1.5 py-1 ring-1 ring-red-300' : ''
      }`}
    >
      <span
        aria-label={r.done ? 'Done' : 'Not done'}
        className={`mt-px grid place-items-center w-[18px] h-[18px] shrink-0 rounded-full border text-[11px] font-bold ${
          r.done ? 'bg-[#1F7A4D] border-[#1F7A4D] text-white' : r.required ? 'bg-white border-gray-400 text-transparent' : 'bg-white border-dashed border-gray-300 text-transparent'
        }`}
      >
        ✓
      </span>
      <span className="min-w-0 flex-1">
        <span className={r.done ? 'text-gray-500' : 'text-ink font-semibold'}>{r.label}</span>
        {!r.required && <span className="ml-1.5 text-[10.5px] text-muted">(recommended)</span>}
        {!r.done && (
          <span className={`ml-1.5 rounded px-1.5 py-px text-[10px] font-semibold ${yours ? 'bg-brand/40 text-ink' : 'bg-gray-100 text-gray-600'}`}>
            {yours ? 'Your task' : `For ${RESPONSIBLE_LABEL[r.who]}`}
          </span>
        )}
        {blocking && <span className="ml-1.5 rounded bg-red-100 px-1.5 py-px text-[10px] font-semibold text-red-800">Needed before this one</span>}
        {r.detail && <span className="block text-[11.5px] text-gray-600">{r.detail}</span>}
      </span>
      {!r.done && r.action && (
        <span className="shrink-0 inline-flex items-center gap-1.5">
          {r.required && <span className="text-[10px] font-semibold text-gray-500">Required to proceed</span>}
          {r.action.to.startsWith('/') ? (
            <Link
              to={r.action.to}
              onClick={(e) => {
                e.preventDefault();
                onGo(r.action!.to);
              }}
              className="h-6 px-2 rounded border border-gray-300 bg-white text-[11px] font-semibold inline-flex items-center hover:bg-soft"
            >
              {r.action.label} ›
            </Link>
          ) : null}
        </span>
      )}
    </li>
  );
}
