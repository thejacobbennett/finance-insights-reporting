import { useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';

import { Notice } from '@/components/planning/ui';
import { usePlanList } from '@/hooks/PlanningContext';
import { usePlanningSetup } from '@/hooks/usePlanningSetup';
import { useWorkflow } from '@/hooks/useWorkflow';
import { DRIVERS_SKIP_DATA, INPUT_METHODS_DATA, type DriversSkip, type InputKind, type InputMethod, type InputMethods } from '@/services/planning/workflow';

/** The dropdown's wording for each input. */
const LABELS: Record<InputKind, Record<InputMethod, string>> = {
  'volume-price': {
    skip: 'Skip inputs: derive revenue from the historical basis',
    upload: 'Upload completed product-level template files',
    screen: 'Enter or edit product values on screen',
  },
  opex: {
    skip: 'Skip inputs: derive operating expenses from the historical basis',
    upload: 'Upload a completed OpEx template file',
    screen: 'Enter or edit OpEx values on screen',
  },
  depreciation: {
    skip: 'Skip inputs: derive D&A from the historical basis',
    upload: 'Upload a completed depreciation file (SAP export)',
    screen: 'Enter or edit depreciation values on screen',
  },
};

const SKIPPED: Record<InputKind, string> = {
  'volume-price': 'The masters take revenue (and cost of sales) from the historical GL basis instead of volume × price. The product map isn’t needed.',
  opex: 'The masters keep operating expenses from the historical basis. Nothing is loaded or applied here.',
  depreciation: 'The masters keep D&A from the historical basis. Nothing is loaded or applied here.',
};

/**
 * The input's method for the active cycle: the saved pick, else a sensible default from what's already loaded
 * (`fallback`), else undefined (not picked yet). `set` saves it with the cycle (leads only).
 */
export function useInputMethod(kind: InputKind, fallback?: InputMethod) {
  const { store, user } = usePlanList();
  const setup = usePlanningSetup();
  const wf = useWorkflow();
  const [local, setLocal] = useState<InputMethod>();
  const saved = wf.facts?.inputMethods?.[kind] ?? (kind === 'volume-price' && wf.facts?.driversSkipped ? 'skip' : undefined);
  const method = local ?? saved ?? fallback;
  const canEdit = setup.isLead && wf.cycle?.status !== 'closed';
  const set = async (m: InputMethod) => {
    const cycle = wf.cycle;
    if (!cycle) return;
    setLocal(m);
    const at = new Date().toISOString();
    const cur = (await store.getCycleData<InputMethods>(cycle.id, INPUT_METHODS_DATA).catch(() => undefined)) ?? {};
    await store.saveCycleData(cycle.id, INPUT_METHODS_DATA, { ...cur, [kind]: m, by: user, at } satisfies InputMethods);
    // Volume & Price's skip is what the rest of the workflow reads (revenue from the basis, no driver set needed).
    if (kind === 'volume-price' && (m === 'skip') !== !!wf.facts?.driversSkipped)
      await store.saveCycleData(cycle.id, DRIVERS_SKIP_DATA, { skipped: m === 'skip', by: user, at } satisfies DriversSkip);
    wf.refresh();
  };
  return { method, set, canEdit, loading: !wf.facts };
}

/** The dropdown at the top of an input page. */
export function InputMethodPicker({ kind, value, onChange, disabled }: { kind: InputKind; value?: InputMethod; onChange: (m: InputMethod) => void; disabled?: boolean }) {
  return (
    <section className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white px-4 py-3 text-[12.5px]">
      <label htmlFor={`input-method-${kind}`} className="font-semibold text-ink">
        How will you provide this input?
      </label>
      <select
        id={`input-method-${kind}`}
        value={value ?? ''}
        disabled={disabled}
        onChange={(e) => e.target.value && onChange(e.target.value as InputMethod)}
        className="h-9 min-w-[22rem] rounded-lg border border-line bg-white px-2.5 text-[12.5px] text-ink disabled:opacity-60"
      >
        {!value && <option value="">Choose…</option>}
        {(['skip', 'upload', 'screen'] as const).map((m) => (
          <option key={m} value={m}>
            {LABELS[kind][m]}
          </option>
        ))}
      </select>
      {disabled && <span className="text-muted">A planning lead picks this.</span>}
    </section>
  );
}

/**
 * The dropdown plus what's under it. `here`: which method this page (or part of a page) shows; when the pick is the
 * other method and `routes` names where it lives, it goes there. Skipped: a notice and nothing else. Not picked yet:
 * just the dropdown. `onPick` replaces navigation when both methods are on the same page.
 */
export function InputMethodGate({
  kind,
  here,
  routes,
  fallback,
  children,
}: {
  kind: InputKind;
  here?: InputMethod;
  routes?: Partial<Record<InputMethod, string>>;
  fallback?: InputMethod;
  children: ReactNode | ((m: InputMethod) => ReactNode);
}) {
  const { method, set, canEdit, loading } = useInputMethod(kind, fallback);
  const { pathname, search } = useLocation();
  const target = method && here && method !== here ? routes?.[method] : undefined;
  if (target && target !== pathname + search && target !== pathname) return <Navigate to={target} replace />;
  return (
    <>
      <InputMethodPicker kind={kind} value={method} disabled={!canEdit || loading} onChange={(m) => void set(m)} />
      {method === 'skip' ? (
        <Notice title="Skipped for this cycle">{SKIPPED[kind]} Pick another option above to provide it after all.</Notice>
      ) : !method ? (
        <p className="text-[12.5px] text-muted px-1">Pick how you’ll provide it to see what’s needed.</p>
      ) : typeof children === 'function' ? (
        children(method)
      ) : (
        children
      )}
    </>
  );
}
