import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';

import { useWorkflow } from '@/hooks/useWorkflow';
import { requirements, stepAt, stepState, stepStatus, visibleSteps, type StepId } from '@/services/planning/workflow';

/** What finishing each step means, in the past tense, for "Now that you've …". */
const DONE: Record<StepId, string> = {
  'volume-price': 'published this year’s Volume & Price',
  opex: 'loaded operating expenses',
  depreciation: 'loaded depreciation',
  masters: 'built and assigned the master plans',
  'my-pcs': 'submitted your profit centers',
  review: 'reviewed and approved the submissions',
  rollups: 'signed off the roll-ups',
  'sap-export': 'exported the budget for SAP',
};

/** What to do next, as an invitation. */
const NEXT: Record<StepId, string> = {
  'volume-price': 'publish Volume & Price',
  opex: 'load the OpEx files',
  depreciation: 'load depreciation',
  masters: 'build the master plans and hand out profit centers',
  'my-pcs': 'plan and submit your profit centers',
  review: 'review and approve what’s come in',
  rollups: 'roll the masters up and sign them off',
  'sap-export': 'export the final budget for SAP',
};

/** A celebratory banner: what's done, and the next thing to do with a big button. */
export function Callout({
  title,
  body,
  to,
  cta,
  onClick,
  actions,
  tone = 'done',
}: {
  title: ReactNode;
  body?: ReactNode;
  to?: string;
  cta?: string;
  /** An in-page action instead of a route (react-router's Link doesn't scroll to a `#hash`). */
  onClick?: () => void;
  /** Several next steps, stacked (instead of the single `cta`). */
  actions?: { label: string; to?: string; onClick?: () => void }[];
  tone?: 'done' | 'start';
}) {
  const btnCls = 'h-10 px-5 rounded-xl bg-ink text-white text-[13.5px] font-semibold inline-flex items-center gap-2 shadow hover:opacity-90';
  const stacked = 'h-9 px-4 rounded-xl bg-ink text-white text-[13px] font-semibold inline-flex items-center justify-between gap-2 shadow hover:opacity-90';
  return (
    <section
      aria-label="Next step"
      // Translucent tints over the card's own surface (bg-white follows the theme), so the text keeps its contrast in
      // light and dark mode alike.
      // shrink-0: the page's column is a fixed-height flex column, which would otherwise squash the banner.
      className={`relative shrink-0 overflow-hidden rounded-2xl border-2 bg-white px-5 py-4 shadow-sm ${tone === 'done' ? 'border-[#1F9D55]/50' : 'border-[#F2B705]/60'}`}
    >
      <div
        aria-hidden
        className={`pointer-events-none absolute inset-0 bg-gradient-to-r ${
          tone === 'done' ? 'from-[#1F9D55]/[0.16] via-transparent to-[#F2B705]/[0.14]' : 'from-[#F2B705]/[0.18] via-transparent to-[#3B82F6]/[0.12]'
        }`}
      />
      <div className="relative flex flex-wrap items-center gap-4">
        <span
          aria-hidden
          className={`grid place-items-center w-11 h-11 shrink-0 rounded-full text-white text-[20px] font-bold shadow animate-[pulse_2.4s_ease-in-out_3] ${tone === 'done' ? 'bg-[#1F9D55]' : 'bg-[#F2B705] text-[#1A1A1A]'}`}
        >
          {tone === 'done' ? '✓' : '★'}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[17px] font-bold leading-snug text-ink">{title}</p>
          {body && <p className="mt-0.5 text-[13px] text-gray-700">{body}</p>}
        </div>
        {actions?.length ? (
          <div className="grid gap-2">
            {actions.map((a) =>
              a.onClick || !a.to ? (
                <button key={a.label} type="button" onClick={a.onClick} className={stacked}>
                  {a.label} <span aria-hidden>→</span>
                </button>
              ) : (
                <Link key={a.label} to={a.to} className={stacked}>
                  {a.label} <span aria-hidden>→</span>
                </Link>
              )
            )}
          </div>
        ) : cta && onClick ? (
          <button type="button" onClick={onClick} className={btnCls}>
            {cta} <span aria-hidden>→</span>
          </button>
        ) : (
          to &&
          cta && (
            <Link to={to} className={btnCls}>
              {cta} <span aria-hidden>→</span>
            </Link>
          )
        )}
      </div>
    </section>
  );
}

/**
 * On a step's page, once everything that step needs is done: "Now that you've …, … next" and a button to the next
 * unfinished step on the person's path (TurboTax-style). Nothing while the step still has work.
 */
export function NextStepCallout() {
  const { pathname } = useLocation();
  const wf = useWorkflow();
  const step = stepAt(pathname);
  if (!step || !wf.facts || wf.role === 'viewer') return null;
  const mine = wf.role === 'contributor';
  const here = stepState(requirements(step.id, wf.facts, mine), wf.role);
  if (here.state !== 'done') return null;
  const steps = visibleSteps(wf.role, wf.facts?.expenseOnly);
  const after = steps.slice(steps.findIndex((s) => s.id === step.id) + 1);
  const next = after.find((s) => {
    const st = stepStatus(s.id, wf.facts!, mine);
    return st !== 'approved' && st !== 'submitted';
  });
  if (!next)
    return <Callout title={`Now that you’ve ${DONE[step.id]}, this budget is complete. 🎉`} body="Every step on your path is done." to="/planning" cta="Back to home" />;
  return (
    <Callout
      title={`Nice work — now that you’ve ${DONE[step.id]}, ${NEXT[next.id]}.`}
      body={`Next: step ${next.number}, ${next.label}.`}
      to={next.route}
      cta={`Go to ${next.label}`}
    />
  );
}
