import { useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';

import type { PageHelp } from '@/components/help/SourceDefinitions';
import { LoadingIndicator } from '@/components/LoadingIndicator';
import { ReportLayout } from '@/components/ReportLayout';
import { BudgetActions } from '@/components/planning/BudgetChrome';
import { NextStepCallout } from '@/components/planning/NextStepCallout';
import { PageGuide } from '@/components/planning/PageGuide';
import { appVariant } from '@/profile';
import { signInForViewAs } from '@/services/financials/impersonate';
import { setViewAs } from '@/services/planning/viewAs';
import { WorkflowBar } from '@/components/planning/WorkflowBar';
import { WorkflowNav } from '@/components/planning/WorkflowNav';
import { usePlanning } from '@/hooks/PlanningContext';
import { usePlanningSetup } from '@/hooks/usePlanningSetup';
import { useWorkflow } from '@/hooks/useWorkflow';
import { mayOpen } from '@/services/planning/workflow';
import { STICKY_CONTEXT, useStickyContext } from '@/hooks/useStickyContext';
import { keyText } from '@/services/planning/calendar';
import { KIND_LABEL, STATUS_LABEL, type PlanKind, type PlanRecord, type PlanStatus } from '@/services/planning/model';

/**
 * Page frame for Planning and Scenario Analysis: the report header and tabs,
 * a sticky context bar, and a scrolling column. Planning pages don't need the
 * report's company selection — each plan carries its own scope.
 */
export function PlanningShell({
  title,
  help,
  context,
  side,
  heading,
  bare,
  children,
}: {
  title: string;
  /** A friendlier header than the page title (Home's greeting). */
  heading?: { title: ReactNode; subtitle?: ReactNode };
  /** Leave out the workflow bar (Home has its own overview). */
  bare?: boolean;
  help: PageHelp;
  /** Sticky bar content (plan picker, status, save). */
  context?: ReactNode;
  /** Optional left column (e.g. the report filters for a new plan's scope). */
  side?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useStickyContext(ref);
  // Route guard: a profit center owner reaches only their pages (ownerMayOpen); anything else goes Home. Decided only
  // once their role is known (leads and, with a cycle, its assignments loaded), so a lead is never bounced on load.
  const wf = useWorkflow();
  const setup = usePlanningSetup();
  const { pathname } = useLocation();
  const roleKnown = setup.loaded && (!wf.cycle || !!wf.loaded);
  if (appVariant === 'planning' && roleKnown && !mayOpen(wf.role, pathname)) return <Navigate to="/planning" replace />;
  return (
    <ReportLayout
      title={title}
      help={help}
      requireSelection={false}
      exportable={false}
      heading={heading}
      // Not above a custom heading (Home's greeting).
      eyebrow={appVariant === 'planning' && !heading ? 'Summit Ridge Budget' : undefined}
      actions={appVariant === 'planning' ? <BudgetActions /> : undefined}
    >
      {/* The Budget Builder's steps run down the left (no tab row across the top). */}
      <WorkflowNav />
      {side}
      {/* [&>*]:shrink-0: cards keep their height and the column scrolls, instead of squashing them to fit. */}
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden flex flex-col gap-3 pr-1 [&>*]:shrink-0">
        <ViewAsBanner />
        <StoreBanner />
        {!bare && <WorkflowBar />}
        {!bare && <NextStepCallout />}
        {context && (
          <div ref={ref} className={`${STICKY_CONTEXT} bg-white rounded-lg border border-line px-3 py-2 flex flex-wrap items-center gap-2 text-[12px]`}>
            {context}
          </div>
        )}
        {children}
        {appVariant === 'planning' && <PageGuide />}
      </main>
    </ReportLayout>
  );
}

/** While previewing the app as someone else: who, that it's read-only, and Stop. */
function ViewAsBanner() {
  const { viewAs, realUser } = usePlanning();
  if (!viewAs) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl px-4 py-2.5 text-[13px]" style={{ background: '#5B2D8E', color: '#FFFFFF' }}>
      <span aria-hidden className="text-[16px]">
        👁
      </span>
      <span className="min-w-0 flex-1">
        Viewing the Budget Builder as <b>{viewAs}</b>: their lead scope, role, assignments and to-do list, and the model’s figures under their row-level
        security. Read-only.
      </span>
      {!import.meta.env.DEV && (
        <button
          type="button"
          title="If figures don't load, sign in to Power BI once so the app can query the model as them."
          onClick={() => void signInForViewAs(realUser).then(() => window.location.reload(), () => undefined)}
          className="h-8 px-3 rounded-lg font-semibold"
          style={{ background: 'rgba(255,255,255,0.18)', color: '#FFFFFF', border: '1px solid rgba(255,255,255,0.5)' }}
        >
          Load their data
        </button>
      )}
      <button type="button" onClick={() => setViewAs(undefined)} className="h-8 px-4 rounded-lg font-semibold" style={{ background: '#FFFFFF', color: '#5B2D8E' }}>
        Stop viewing as
      </button>
    </div>
  );
}

/** Says where plans are saved when that isn't the Fabric database (the local dev server). */
function StoreBanner() {
  const { store } = usePlanning();
  if (store.kind === 'fabric') return null;
  return (
    <p role="note" className="rounded-md border border-[#E0B400] bg-[#FFF8DB] px-3 py-1.5 text-[11.5px] text-gray-700">
      <b>Local preview storage.</b> On the development server plans are saved in this browser only. The deployed app saves them to the
      app&apos;s Fabric SQL database.
    </p>
  );
}

type Tone = 'primary' | 'secondary' | 'danger' | 'ghost';

export function Btn({ tone = 'secondary', small, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; small?: boolean }) {
  const tones: Record<Tone, string> = {
    primary: 'bg-ink text-white border border-ink hover:bg-black disabled:bg-gray-400 disabled:border-gray-400',
    secondary: 'bg-white text-gray-800 border border-gray-300 hover:bg-soft hover:text-ink disabled:text-gray-400',
    danger: 'bg-white text-neg border border-red-300 hover:bg-red-50 disabled:text-gray-400',
    ghost: 'bg-transparent text-gray-700 border border-transparent hover:bg-soft disabled:text-gray-400',
  };
  return (
    <button
      type="button"
      {...rest}
      className={`${small ? 'h-7 px-2 text-[11px]' : 'h-8 px-3 text-xs'} rounded-md font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:cursor-not-allowed ${tones[tone]} ${className}`}
    />
  );
}

const STATUS_TONE: Record<PlanStatus, string> = {
  draft: 'bg-gray-100 text-gray-700 border-gray-300',
  submitted: 'bg-[#E8F0FA] text-[#1F4E8A] border-[#B9CDE8]',
  approved: 'bg-[#E6F2EA] text-[#1F7A4D] border-[#B5D8C2]',
  archived: 'bg-gray-50 text-gray-400 border-gray-200',
};
const KIND_TONE: Record<PlanKind, string> = {
  budget: 'bg-ink text-white border-ink',
  forecast: 'bg-[#3A506B] text-white border-[#3A506B]',
  scenario: 'bg-brand text-ink border-[#E0B400]',
};

export function StatusBadge({ status }: { status: PlanStatus }) {
  return <span className={`inline-flex items-center rounded border px-1.5 py-px text-[10.5px] font-semibold ${STATUS_TONE[status]}`}>{STATUS_LABEL[status]}</span>;
}

export function KindBadge({ kind }: { kind: PlanKind }) {
  return <span className={`inline-flex items-center rounded border px-1.5 py-px text-[10px] font-bold uppercase tracking-wide ${KIND_TONE[kind]}`}>{KIND_LABEL[kind]}</span>;
}

/** Select of saved plans of the given kinds. */
export function PlanPicker({
  kinds,
  value,
  onChange,
  label = 'Plan',
  exclude,
}: {
  kinds: PlanKind[];
  value: string | undefined;
  onChange: (id: string | undefined) => void;
  label?: string;
  exclude?: string;
}) {
  const { plans, loading } = usePlanning();
  const list = (plans ?? []).filter((p) => kinds.includes(p.kind) && p.id !== exclude);
  return (
    <label className="inline-flex items-center gap-1.5 text-[11.5px] text-gray-600">
      {label}
      <select
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || undefined)}
        className="max-w-[340px] border border-gray-300 rounded px-1.5 py-1 text-[12px] bg-[#FFF8DB] text-gray-900 font-semibold"
      >
        <option value="">{loading && !plans ? 'Loading…' : list.length ? '— choose —' : 'none saved yet'}</option>
        {list.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} · FY{p.fiscalYear} · v{p.version} · {STATUS_LABEL[p.status]}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Label + control row for forms. */
export function Field({ label, hint, children, wide }: { label: string; hint?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`flex flex-col gap-1 text-[11.5px] ${wide ? 'col-span-full' : ''}`}>
      <span className="font-semibold text-gray-700">{label}</span>
      {children}
      {hint && <span className="text-[10.5px] text-gray-500 leading-snug">{hint}</span>}
    </label>
  );
}

export const inputCls = 'border border-gray-300 rounded px-2 py-1 text-[12px] bg-white focus:outline-none focus:ring-2 focus:ring-brand/60';

/** One-line plan facts for context bars. */
export function PlanFacts({ plan }: { plan: PlanRecord }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-gray-600">
      <KindBadge kind={plan.kind} />
      <StatusBadge status={plan.status} />
      <span>
        FY{plan.fiscalYear} · v{plan.version}
      </span>
      <span className="truncate max-w-[360px]" title={plan.scopeLabel}>
        {plan.scopeLabel}
      </span>
      {plan.actualsThrough > 0 && <span className="rounded bg-gray-100 px-1.5">Actuals through {keyText(plan.fiscalYear * 1000 + plan.actualsThrough)}</span>}
    </span>
  );
}

export function Busy({ label = 'Working…' }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-gray-500">
      <LoadingIndicator label="" /> {label}
    </span>
  );
}

/** A plain message card (empty states, errors). */
export function Notice({ title, children, tone = 'info' }: { title: string; children?: ReactNode; tone?: 'info' | 'error' }) {
  return (
    <section className={`rounded-lg border px-4 py-3 text-[12.5px] ${tone === 'error' ? 'border-red-300 bg-red-50 text-red-800' : 'border-line bg-white text-gray-700'}`}>
      <h2 className="font-semibold text-[13px] text-ink">{title}</h2>
      {children && <div className="mt-1 leading-relaxed">{children}</div>}
    </section>
  );
}
