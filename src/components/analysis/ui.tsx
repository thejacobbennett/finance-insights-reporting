import { Fragment, type ReactNode } from 'react';

import { MetricInfo } from '@/components/help/MetricInfo';
import { LoadingIndicator } from '@/components/LoadingIndicator';
import { Visual } from '@/components/visual/Visual';
import type { DaxState } from '@/hooks/useDax';
import type { Panel, QuestionColumn } from '@/services/analysis/narrative';

/**
 * Numbered report section in the app's style: dark title bar with the Summit Ridge
 * yellow rule (as on the slicers), the question it answers, and controls.
 */
export function Section({
  index,
  title,
  question,
  controls,
  loading,
  children,
}: {
  index: number;
  title: string;
  question?: string;
  controls?: ReactNode;
  loading?: boolean;
  children: ReactNode;
}) {
  return (
    <Visual
      title={title}
      className="bg-white rounded-lg border border-line"
      bodyClassName="p-3"
      header={(actions) => (
        <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 border-b-2 border-[#FFCD00]">
          {loading && <LoadingIndicator label="" />}
          <span className="text-[11px] font-bold tabular-nums bg-[#53565A] text-white rounded px-1.5 py-0.5">{String(index).padStart(2, '0')}</span>
          <h2 id={`sec-${index}-${title}`} className="text-sm font-semibold">
            {title}
            {question && <span className="ml-2 text-xs font-normal italic text-gray-500">— {question}</span>}
          </h2>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {controls}
            {actions}
          </div>
        </header>
      )}
    >
      {children}
    </Visual>
  );
}

/** Loading / error / content for one query-backed visual. */
export function Loaded({ state, children, height = 'h-24' }: { state: DaxState | DaxState[]; children: ReactNode; height?: string }) {
  const states = Array.isArray(state) ? state : [state];
  const failed = states.find((s) => s.error);
  if (failed)
    return (
      <p className="text-xs text-red-700">
        {failed.error!.message}{' '}
        <button type="button" onClick={failed.retry} className="underline font-semibold">
          Retry
        </button>
      </p>
    );
  if (states.some((s) => s.loading && !s.rows)) return <div className={`${height} grid place-items-center`}><LoadingIndicator /></div>;
  return <>{children}</>;
}

/** Compact button group, the report's toggles in the app's grey/yellow style. */
export function Toggle<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly { value: T; label: string }[];
  value: NoInfer<T>;
  onChange: (v: NoInfer<T>) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded border border-gray-300 overflow-hidden text-[11px]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={`px-2.5 py-1 border-l first:border-l-0 border-gray-300 ${
            o.value === value ? 'bg-[#53565A] text-white' : 'bg-white text-gray-700 hover:bg-gray-50'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Select<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly { value: T; label: string }[];
  value: NoInfer<T>;
  onChange: (v: NoInfer<T>) => void;
  label: string;
}) {
  return (
    <label className="inline-flex items-center gap-1.5 text-[11px] text-gray-600">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value as T)} className="border border-gray-300 rounded px-1.5 py-0.5 text-[11px] bg-[#FFF8DB] text-gray-900 font-semibold">
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** KPI card in the dashboards' style: small-caps label with the yellow bar, bold value, detail line under a rule. */
export function Kpi({ label, value, sub, subTone, title, children }: {
  label: string;
  value: string;
  sub?: string;
  subTone?: string;
  /** Ignored: every card carries the Summit Ridge-yellow bar, as on the dashboards. */
  accent?: string;
  title?: string;
  children?: ReactNode;
}) {
  return (
    <div className="bg-white rounded-lg border border-line px-3.5 py-2.5 min-w-0" title={title}>
      <p className="flex items-center gap-1 border-l-[3px] border-brand pl-2 text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted leading-4">
        <span className="truncate">{label}</span>
        <MetricInfo metric={label} />
      </p>
      <div className="mt-1 flex items-end justify-between gap-2">
        <p className="text-[24px] leading-tight font-bold text-ink tabular-nums">{value}</p>
        {children}
      </div>
      {sub && <p className={`mt-1 pt-1 border-t border-line text-[10.5px] leading-snug ${subTone ?? 'text-muted'}`}>{sub}</p>}
    </div>
  );
}

export function KpiRow({ children, count }: { children: ReactNode; count: number }) {
  return (
    <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(${count > 4 ? 170 : 200}px, 1fr))` }}>
      {children}
    </div>
  );
}

/** Renders **emphasis** in narrative text. */
export function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : <Fragment key={i}>{part}</Fragment>))}
    </>
  );
}

export function Panels({ panels, empty = 'Nothing exceptional in this scope.' }: { panels: Panel[]; empty?: string }) {
  if (!panels.length) return <p className="text-xs text-gray-500">{empty}</p>;
  return (
    <div className="grid gap-2 md:grid-cols-2">
      {panels.map((p) => (
        <div key={p.title} className={`rounded border px-3 py-2 text-xs leading-relaxed ${p.flag ? 'bg-[#FFF8DB] border-[#E0B400]' : 'bg-gray-50 border-gray-200'}`}>
          <h3 className="font-semibold text-[12.5px] mb-0.5">{p.title}</h3>
          <p className="text-gray-700">
            <Rich text={p.body} />
          </p>
        </div>
      ))}
    </div>
  );
}

export function Questions({ columns }: { columns: QuestionColumn[] }) {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(260px, 1fr))` }}>
      {columns.map((c) => (
        <div key={c.title} className="rounded border border-gray-200 px-3 py-2">
          <h3 className="text-xs font-semibold border-b border-[#FFCD00] pb-1 mb-1.5">{c.title}</h3>
          <ol className="list-decimal pl-4 space-y-1.5 text-xs text-gray-700 leading-relaxed">
            {c.questions.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  );
}

/** Breadcrumb for a local drill path: "All › Division › Rollup". */
export function Crumbs({ root, path, onJump }: { root: string; path: string[]; onJump: (depth: number) => void }) {
  if (!path.length) return null;
  return (
    <nav aria-label="Drill path" className="flex flex-wrap items-center gap-1 text-[11px] mb-2">
      <span className="text-gray-500">Drilled to</span>
      {[root, ...path].map((p, i) => (
        <Fragment key={`${i}-${p}`}>
          {i > 0 && <span className="text-gray-400">›</span>}
          {i < path.length ? (
            <button type="button" onClick={() => onJump(i)} className="underline decoration-dotted text-gray-700 hover:text-gray-900">
              {p}
            </button>
          ) : (
            <span className="font-semibold">{p}</span>
          )}
        </Fragment>
      ))}
    </nav>
  );
}

export const th = 'px-2.5 py-2 text-right font-bold whitespace-nowrap';
export const td = 'px-2.5 py-[5px] text-right whitespace-nowrap tabular-nums';

/** Table header row in the matrix's grey. */
export function Head({ cells, first }: { cells: ReactNode[]; first: ReactNode }) {
  return (
    <thead className="bg-ink text-white">
      <tr>
        <th className="px-3 py-2 text-left font-bold">{first}</th>
        {cells.map((c, i) => (
          <th key={i} className={th}>
            {c}
          </th>
        ))}
      </tr>
    </thead>
  );
}
