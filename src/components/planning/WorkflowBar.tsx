import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';

import { StepGuide } from '@/components/planning/StepGuide';
import { rememberStep, useWorkflow } from '@/hooks/useWorkflow';
import { keyText } from '@/services/planning/calendar';
import { gatesFor, pageNeeds, stepById, stepFor, STEPS, visibleSteps } from '@/services/planning/workflow';

/**
 * Above a Planning step: the step guide (what's needed, whose move, Back / Continue) and the step's soft gates —
 * warnings from the dependency map that never block. The steps themselves are navigated from WorkflowNav on the left.
 */
export function WorkflowBar() {
  const { pathname, search } = useLocation();
  const step = stepFor(pathname);
  const wf = useWorkflow();
  const cycleId = wf.cycle?.id;
  useEffect(() => {
    if (step && cycleId) rememberStep(cycleId, step.id);
  }, [step, cycleId]);

  // What this page relies on that isn't done yet (earlier steps, or the parts of an input it builds on).
  const missing = wf.facts && wf.role !== 'viewer' ? pageNeeds(pathname, search, wf.facts, wf.role === 'contributor').filter((n) => !n.met) : [];
  // On a step's page the guide itself marks what's needed first (red items); the list is for pages without a guide.
  const required = step ? [] : missing.filter((n) => !n.optional);
  const optional = missing.filter((n) => n.optional);
  const needsNote = missing.length > 0 && (
    <div role="note" className="rounded-md border border-[#E0B400] bg-[#FFF8DB] px-2.5 py-1.5 text-[11.5px] text-gray-800">
      {required.length > 0 && (
        <>
          <b>Before you can finish this:</b>
          <ul className="mt-0.5 grid gap-0.5">
            {required.map((n) => (
              <li key={n.label}>
                <Link to={n.to} className="font-semibold underline">
                  {n.label}
                </Link>{' '}
                isn’t done yet — {n.why}
              </li>
            ))}
          </ul>
          <span className="text-muted">You can look around and start; finish it once those are in.</span>
        </>
      )}
      {/* Inputs a master can do without: it starts from the historical basis until they're applied. */}
      {optional.length > 0 && (
        <p className={required.length ? 'mt-1' : ''}>
          <b>Optional:</b>{' '}
          {optional.map((n, i) => (
            <span key={n.label}>
              {i ? ', ' : ''}
              <Link to={n.to} className="underline">
                {n.label}
              </Link>
            </span>
          ))}{' '}
          {optional.length === 1 ? 'isn’t' : 'aren’t'} in yet. You can build masters now from the historical basis (revenue, OpEx and depreciation from
          actuals) and apply the inputs later — the masters update when they are.
        </p>
      )}
    </div>
  );

  // A page that isn't a step itself (Sales projections, OpEx Submissions, Budget Lines): just what it needs.
  if (!step)
    return needsNote ? (
      <section aria-label="Budget workflow" className="bg-white rounded-lg border border-line px-3 py-2 text-[12px]">
        {needsNote}
      </section>
    ) : null;
  // A viewer only looks: no step checklist (sign-off and approval are the leads' tasks).
  if (wf.role === 'viewer')
    return (
      <section aria-label="Budget workflow" className="bg-white rounded-lg border border-line px-3 py-2 text-[12px] text-gray-700">
        Read-only view: the roll-ups as the budget stands. Planning leads sign them off and approve them.
      </section>
    );
  const own = visibleSteps(wf.role, wf.facts?.expenseOnly);
  // A step outside the person's path still gets its guide (nothing is locked); Back / Continue follow their path.
  const shown = own.includes(step) ? own : STEPS.filter((s) => s === step || own.includes(s));
  const i = shown.indexOf(step);
  const prev = i > 0 ? shown[i - 1] : undefined;
  const next = i < shown.length - 1 ? shown[i + 1] : undefined;
  const gates = wf.facts ? gatesFor(step, wf.facts) : [];

  return (
    <section aria-label="Budget workflow" className="bg-white rounded-lg border border-line px-3 py-2 text-[12px] grid gap-2">
      {(step.id === 'my-pcs' || step.id === 'volume-price') && wf.lastClosed && !wf.facts?.historyStale && (
        <p className="text-[11.5px] text-gray-600">History current as of {keyText(wf.lastClosed)}.</p>
      )}
      {step.stub && <p className="text-[11.5px] text-muted">This step is a placeholder: its screen isn’t built yet. {step.desc}</p>}
      {needsNote}
      {wf.facts && <StepGuide step={step} index={i} total={shown.length} prev={prev} next={next} facts={wf.facts} role={wf.role} cycle={wf.cycle} />}
      {!wf.facts && !wf.error && wf.cycle && <p className="text-[11.5px] text-muted">Reading the cycle’s progress…</p>}
      {!wf.cycle && (
        <p className="text-[11.5px] text-[#8A5A00]">
          No planning cycle yet: the budget team opens one in <Link to="/planning/cycles" className="underline">Settings › Planning Cycles</Link>, and this guide then tracks it.
        </p>
      )}
      {gates.map((g) => (
        <p key={g.id} role="note" className="rounded-md border border-[#E0B400] bg-[#FFF8DB] px-2.5 py-1 text-[11.5px] text-gray-800">
          <b>Heads up:</b> {g.message}
          {g.id === 'history-stale' && wf.lastClosed && <> History current as of {keyText(wf.lastClosed)}.</>}{' '}
          {g.fix && g.fix !== 'settings' && g.fix !== step.id && (
            <Link to={stepById(g.fix).route} className="underline">
              Go to {stepById(g.fix).label}
            </Link>
          )}
          <span className="text-muted"> You can carry on regardless.</span>
        </p>
      ))}
      {wf.error && (
        <p className="text-[11px] text-neg">
          {/timed out|timeout/i.test(wf.error) ? 'The app’s data service didn’t answer in time (it can be slow to wake up).' : `The workflow status couldn’t be loaded: ${wf.error}`}{' '}
          <button type="button" onClick={wf.refresh} className="underline font-semibold">
            Retry
          </button>
        </p>
      )}
    </section>
  );
}
