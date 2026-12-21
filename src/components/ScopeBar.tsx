import { useEffect, useSyncExternalStore } from 'react';

import { useReport } from '@/hooks/ReportContext';
import { hasFeature } from '@/profile';
import { TOGGLES } from '@/services/financials/model';

/** "Company: DEMO ASPHALT & EMULSIONS (165)" as a chip with the value in bold. */
export function ScopeChip({ text }: { text: string }) {
  const i = text.indexOf(':');
  return (
    <span className="inline-block max-w-full rounded bg-soft border border-line px-2 py-0.5 text-muted leading-snug whitespace-normal break-words" title={text}>
      {i > 0 ? (
        <>
          {text.slice(0, i + 1)} <b className="font-semibold text-ink">{text.slice(i + 1).trim()}</b>
        </>
      ) : (
        <b className="font-semibold text-ink">{text}</b>
      )}
    </span>
  );
}

/** How many LegendToggles are on screen: while one is, it carries "Eliminate intercompany" and the filter panel doesn't. */
let legendCount = 0;
const legendListeners = new Set<() => void>();
const setLegendCount = (n: number) => {
  legendCount = n;
  legendListeners.forEach((l) => l());
};
export const useLegendShown = () =>
  useSyncExternalStore(
    (l) => {
      legendListeners.add(l);
      return () => legendListeners.delete(l);
    },
    () => legendCount > 0
  );

/**
 * The legend toggles (period 013, closed periods) as checkboxes, in the report's wording, and "Eliminate
 * intercompany" where the model has it.
 */
export function LegendToggles() {
  const { filters, setFilters } = useReport();
  useEffect(() => {
    setLegendCount(legendCount + 1);
    return () => setLegendCount(legendCount - 1);
  }, []);
  return (
    // Left out of PDF exports (the As Of chip already says how periods are shown).
    <div data-pdf-hide className="flex flex-col gap-1.5 text-[11.5px] text-gray-700 pt-0.5">
      <Check label={TOGGLES.include013} checked={filters.include013} onChange={(include013) => setFilters({ include013 })} />
      <Check label={TOGGLES.closedOnly} checked={filters.closedOnly} onChange={(closedOnly) => setFilters({ closedOnly })} />
      {hasFeature('intercompany') && <IntercompanyToggle />}
    </div>
  );
}

/** "Eliminate intercompany": leaves out ledger lines with another group company (Filters.excludeIntercompany). */
export function IntercompanyToggle() {
  const { filters, setFilters } = useReport();
  return (
    <span title="Leaves out ledger lines with another group company (trading partner set), as consolidation eliminations would. Budget and plan are unaffected.">
      <Check label="Eliminate intercompany" checked={!!filters.excludeIntercompany} onChange={(excludeIntercompany) => setFilters({ excludeIntercompany })} />
    </span>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 cursor-pointer select-none">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="w-3.5 h-3.5 accent-ink cursor-pointer" />
      {label}
    </label>
  );
}
