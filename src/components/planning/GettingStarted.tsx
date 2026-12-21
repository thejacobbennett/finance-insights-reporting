import { useState } from 'react';
import { Link } from 'react-router-dom';

import { usePlanningSetup } from '@/hooks/usePlanningSetup';
import { useWorkflow } from '@/hooks/useWorkflow';

export interface SetupItem {
  done: boolean;
  /** Short, for the collapsed checklist and the progress bar ("Cycle created"). */
  short: string;
  label: string;
  detail: string;
  to: string;
  cta: string;
}

/**
 * Getting started, for the budget team: what has to exist before a cycle can run — planning leads, an open cycle and
 * its deadlines. (The product map is part of Volume & Price, the only step that uses it.) Shared by the card and the
 * progress bar's "Initial setup" step. `items` is undefined until known, or for people who aren't on the budget team.
 */
export function useGettingStarted(): { items?: SetupItem[]; done: number; total: number } {
  const setup = usePlanningSetup();
  const wf = useWorkflow();

  if (wf.role !== 'admin' || !setup.loaded) return { done: 0, total: 0 };
  const open = setup.cycles.filter((c) => c.status === 'open');
  const dated = open.some((c) => c.driverDue || c.submitDue || c.approveDue);
  const items: SetupItem[] = [
    {
      done: setup.roles.length > 0,
      short: 'Planning lead named',
      label: 'Name the planning leads',
      detail: 'Leads run cycles, publish Volume & Price, build masters and approve plans.',
      to: '/planning/cycles',
      cta: 'Planning leads',
    },
    { done: open.length > 0, short: 'Cycle created', label: 'Open a planning cycle (budget, or a plan revision)', detail: 'Its year and type decide what every step works on.', to: '/planning/cycles', cta: 'Open a cycle' },
    {
      done: open.length > 0 && dated,
      short: 'Deadlines set',
      label: 'Set the cycle’s deadlines',
      detail: 'Volume & price, submissions, sign-off and approval dates drive the due dates on every step.',
      to: '/planning/cycles',
      cta: 'Set deadlines',
    },
  ];
  return { items, done: items.filter((i) => i.done).length, total: items.length };
}

/**
 * The Initial setup card: collapsed to a small stacked checklist ("✓ Planning lead named", "✓ Cycle created", …);
 * "Show the 4 steps" breaks it out into each step with its button. Stays on Home once done (all checked).
 */
export function GettingStarted({ current = false }: { current?: boolean }) {
  const { items, done, total } = useGettingStarted();
  // Opens by itself while it's the current stage; anyone can open or close it.
  const [toggled, setOpen] = useState<boolean>();
  const open = toggled ?? current;
  if (!items) return null;
  const all = done === total;

  return (
    <section
      id="getting-started"
      aria-label="Initial setup"
      data-tour="getting-started"
      className={`rounded-lg border-2 bg-white px-4 py-3 text-[12px] grid gap-2 ${all ? 'border-[#9AD3B0]' : 'border-brand'}`}
    >
      <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
        <div className="min-w-0">
          <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-muted">
            Initial setup · {done} of {total} done
          </p>
          <p className="text-[14px] font-bold text-ink">{all ? 'Setup complete — required settings are in place' : 'Required settings and configuration before getting started'}</p>
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-1 text-[11.5px] text-gray-600 underline decoration-dotted underline-offset-2 hover:text-ink">
            {open ? '− Hide the steps' : `+ Show the ${total} steps`}
          </button>
        </div>
        {/* Collapsed: a small stacked checklist. */}
        {!open && (
          <ul aria-label="Setup checklist" className="ml-auto grid gap-0.5 text-[12px]">
            {items.map((i) => (
              <li key={i.short} className="flex items-center gap-1.5">
                <span
                  aria-hidden
                  className={`grid place-items-center w-4 h-4 shrink-0 rounded-full border text-[9.5px] font-bold ${i.done ? 'bg-[#1F7A4D] border-[#1F7A4D] text-white' : 'bg-white border-gray-400 text-transparent'}`}
                >
                  ✓
                </span>
                {i.done ? (
                  <span className="text-gray-600">{i.short}</span>
                ) : (
                  <Link to={i.to} className="font-semibold text-ink underline decoration-dotted underline-offset-2 hover:decoration-solid">
                    {i.short}
                  </Link>
                )}
                <span className="sr-only">{i.done ? 'done' : 'to do'}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {open && (
        <ol className="grid gap-1.5">
          {items.map((i, k) => (
            <li key={i.label} className="flex flex-wrap items-center gap-3 py-1">
              <span className={`grid place-items-center w-[20px] h-[20px] shrink-0 rounded-full border text-[11px] font-bold ${i.done ? 'bg-[#1F7A4D] border-[#1F7A4D] text-white' : 'bg-white border-gray-400 text-gray-600'}`}>
                {i.done ? '✓' : k + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className={i.done ? 'text-gray-500' : 'font-semibold text-ink'}>{i.label}</span>
                <span className="block text-[11.5px] text-gray-600">{i.detail}</span>
              </span>
              {/* Done items keep their button (to review or change it), in a quieter green. */}
              <Link
                to={i.to}
                title={i.done ? 'Done — open it to review or change' : undefined}
                className={`h-11 min-w-[11rem] justify-center px-5 rounded-xl text-[14px] font-bold inline-flex items-center gap-2 shadow-md transition-transform hover:-translate-y-px ${
                  i.done
                    ? 'border-2 border-[#9AD3B0] bg-[#E6F6EC] text-[#1F6B43] hover:bg-[#D5EFDF] night:border-[#2F6B47] night:bg-[#12301F] night:text-[#9AD3B0]'
                    : 'bg-[#F2B705] text-[#1A1A1A] hover:brightness-95'
                }`}
              >
                {i.done && <span aria-hidden>✓</span>}
                {i.done ? `Review: ${i.cta}` : i.cta} <span aria-hidden>›</span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
