import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';

import { GuideButton, hasGuide } from '@/components/planning/PageGuide';
import { usePlanningSetup } from '@/hooks/usePlanningSetup';
import { useWorkflow } from '@/hooks/useWorkflow';
import { SCOPE_LEVEL_LABEL, scopeLabel } from '@/services/planning/leadScope';
import { stepStatus, visibleSteps } from '@/services/planning/workflow';

/** The Budget Builder's header badge: the active cycle (the SAP upload is its own step, 6, at the end). */
export function BudgetActions() {
  const wf = useWorkflow();
  const setup = usePlanningSetup();
  const { pathname } = useLocation();
  const c = wf.cycle;
  // The cycle and how far along it is, on every page: the name shows at once; the % once the progress is read.
  const steps = visibleSteps(wf.role, wf.facts?.expenseOnly);
  const doneN = wf.facts ? steps.filter((s) => ['submitted', 'approved'].includes(stepStatus(s.id, wf.facts!, wf.role === 'contributor'))).length : undefined;
  const progress =
    doneN === undefined ? '' : doneN === steps.length ? ' · complete' : ` · ${Math.round((doneN / Math.max(1, steps.length)) * 100)}% of the way there`;
  return (
    <>
      {c && (
        // Its own line above the buttons (the header's tool row wraps), right-aligned.
        <span className="hidden md:block basis-full text-right text-[12px] text-gray-600 truncate pr-2" title={`${c.name}${progress}`}>
          <Link to="/planning/cycles" className="hover:underline">
            {c.name}
          </Link>
          {c.status !== 'open' && ' · Locked'}
          {progress}
        </span>
      )}
      {/* What the signed-in lead owns, on every page. */}
      {setup.isLead && (
        <span
          title={
            setup.myLeadScope
              ? `You lead ${SCOPE_LEVEL_LABEL[setup.myLeadScope.level].toLowerCase()}: ${setup.myLeadScope.values.join(', ')}${setup.myLeadScope.companies.length ? `\nCompanies: ${setup.myLeadScope.companies.join(', ')}` : ''}`
              : 'You lead the whole budget: cycles, Volume & Price, roles and every plan.'
          }
          className="h-8 max-w-[22rem] px-3 rounded-full border-2 border-[#ffcd00] bg-[#fff0b3] text-[#16181d] night:bg-[rgba(255,205,0,0.16)] night:text-[#fff3c2] text-[12.5px] font-bold inline-flex items-center gap-1.5"
        >
          <span aria-hidden>★</span>
          <span className="truncate">You lead: {setup.myLeadScope ? scopeLabel(setup.myLeadScope) : 'all of the business'}</span>
        </span>
      )}
      {/* This page's guide (coach marks over the page). */}
      {hasGuide(pathname) && <GuideButton />}
    </>
  );
}

/**
 * Each input's two ways in, as a toggle at the top of the page: Upload a file, or Enter on screen (history from the
 * ECC Financials Model beside it). `upload` / `screen`: where each lives (the same page for both is fine).
 */
export function InputModeToggle({ current, upload, screen, onPick }: { current: 'upload' | 'screen'; upload?: string; screen?: string; onPick?: (m: 'upload' | 'screen') => void }) {
  const opt = (m: 'upload' | 'screen', label: string, to?: string) => {
    const cls = `px-3 py-1 rounded-md text-[12px] font-semibold ${current === m ? 'bg-ink text-white' : 'text-gray-700 hover:bg-soft'}`;
    return onPick ? (
      <button key={m} type="button" role="radio" aria-checked={current === m} onClick={() => onPick(m)} className={cls}>
        {label}
      </button>
    ) : (
      <Link key={m} to={to ?? '#'} role="radio" aria-checked={current === m} className={cls}>
        {label}
      </Link>
    );
  };
  return (
    <span role="radiogroup" aria-label="Input method" className="inline-flex w-fit rounded-lg border border-line bg-white p-0.5">
      {opt('upload', 'Upload a file', upload)}
      {opt('screen', 'Enter on screen', screen)}
    </span>
  );
}

/** A prototype-style filter bar: labelled selects in a row and a yellow Filter / Apply button. */
export function FilterBar({ children, onApply, applyLabel = 'Filter' }: { children: ReactNode; onApply?: () => void; applyLabel?: string }) {
  return (
    <section className="bg-white rounded-xl border border-line px-4 py-3 flex flex-wrap items-end gap-3">
      {children}
      {onApply && (
        <button type="button" onClick={onApply} className="h-9 px-4 rounded-lg bg-[#F2B705] text-[#1A1A1A] text-[12.5px] font-semibold hover:brightness-95">
          {applyLabel}
        </button>
      )}
    </section>
  );
}

/** One labelled field of a {@link FilterBar}. */
export function FilterField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-[12px] text-gray-600">
      {label}
      {children}
    </label>
  );
}

export const filterSelectCls = 'h-9 min-w-[12rem] rounded-lg border border-line bg-white px-2.5 text-[12.5px] text-ink';
