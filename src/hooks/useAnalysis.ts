import { useMemo } from 'react';

import { useReport } from '@/hooks/ReportContext';
import { useDax, type DaxState } from '@/hooks/useDax';
import { plOf, toBase, type Base, type Pl } from '@/services/analysis/calc';
import { asOfQuery, linesQuery, type Scope } from '@/services/analysis/dax';
import { yearWindow, type DrillStep, type YearWindow } from '@/services/analysis/model';

export interface AnalysisScope {
  scope: Scope;
  /** Undefined until the As Of period has resolved. */
  window: YearWindow | undefined;
  asOf: DaxState;
}

/** The slicer scope and the five-year window every analysis query shares. */
export function useAnalysisScope(): AnalysisScope {
  const { filters, yearBasis } = useReport();
  const asOf = useDax(asOfQuery(filters.period));
  const key = asOf.rows?.[0]?.key;
  const window = useMemo(() => (key ? yearWindow(String(key), yearBasis) : undefined), [key, yearBasis]);
  const { companies, companyScope, profitCenters, profitCenterScope, excludeIntercompany } = filters;
  const scope = useMemo(
    () => ({ companies, companyScope, profitCenters, profitCenterScope, excludeIntercompany }),
    [companies, companyScope, profitCenters, profitCenterScope, excludeIntercompany]
  );
  return { scope, window, asOf };
}

export interface ScopePl {
  state: DaxState;
  base: Base | undefined;
  pl: Pl | undefined;
}

/** The fourteen P&L lines for the scope (optionally drilled to a unit). */
export function useScopePl({ scope, window }: AnalysisScope, withAllocations = true, drill?: DrillStep[]): ScopePl {
  const state = useDax(window ? linesQuery(scope, window, drill) : null);
  const base = useMemo(() => (state.rows && window ? toBase(state.rows, window.years) : undefined), [state.rows, window]);
  const pl = useMemo(() => (base ? plOf(base, withAllocations) : undefined), [base, withAllocations]);
  return { state, base, pl };
}
