import type { ReactNode } from 'react';

import { LoadingIndicator } from '@/components/LoadingIndicator';
import { Visual } from '@/components/visual/Visual';
import type { DaxState } from '@/hooks/useDax';

/** White dashboard tile with a title and loading/error handling for its query. */
export function ChartCard({ title, state, children }: { title: string; state: DaxState; children: ReactNode }) {
  return (
    <Visual
      title={title}
      className="bg-white rounded-lg border border-line px-3.5 py-2.5"
      header={(actions) => (
        <h2 className="text-[13px] font-bold text-ink mb-1 flex items-center gap-2">
          {state.loading && <LoadingIndicator label="" />}
          {title}
          {actions}
        </h2>
      )}
    >
      {state.error ? (
        <p className="text-xs text-red-700">
          {state.error.message}{' '}
          <button type="button" onClick={state.retry} className="underline font-semibold">
            Retry
          </button>
        </p>
      ) : state.loading && !state.rows ? (
        <div className="h-24" />
      ) : (
        children
      )}
    </Visual>
  );
}

interface SegmentedProps<T extends string> {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  vertical?: boolean;
}

/** Button slicer, like the report's "Time Displayed" and "View By": a segmented control in the header's style. */
export function SegmentedButtons<T extends string>({ label, options, value, onChange, vertical }: SegmentedProps<T>) {
  return (
    <fieldset className={`bg-white rounded-lg border border-line px-3 py-2 ${vertical ? 'shrink-0' : 'flex-1 min-w-[260px]'}`}>
      <legend className="float-left w-full mb-1 border-l-[3px] border-brand pl-2 text-[10.5px] font-bold uppercase tracking-[0.08em] text-ink leading-4">
        {label}
      </legend>
      <div className={`clear-left grid gap-0.5 rounded-md bg-soft border border-line p-0.5 ${vertical ? 'grid-cols-1' : 'grid-cols-2'}`}>
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={o === value}
            onClick={() => onChange(o)}
            className={`px-2 py-1 rounded text-[11px] font-semibold whitespace-nowrap border-b-2 transition-colors ${
              o === value
                ? 'bg-white text-ink shadow-sm border-brand'
                : 'text-gray-600 border-transparent hover:text-ink hover:bg-white/70'
            }`}
          >
            {o}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
