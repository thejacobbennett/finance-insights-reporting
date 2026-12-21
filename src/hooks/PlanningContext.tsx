import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { useAuth } from '@/hooks/AuthContext';
import type { PlanRecord } from '@/services/planning/model';
import { getPlanStore, type PlanStore } from '@/services/planning/store';
import { notifyingStore } from '@/services/planning/storeEvents';
import { readOnlyStore, useViewAs } from '@/services/planning/viewAs';

interface PlanningState {
  store: PlanStore;
  /** Every plan, forecast and scenario, newest first (undefined while loading). */
  plans: PlanRecord[] | undefined;
  loading: boolean;
  error: string | undefined;
  refresh: () => Promise<void>;
  /** Who the app plans as: the signed-in person, or the person being previewed with View as. */
  user: string;
  /** The signed-in person, always (for View as itself). */
  realUser: string;
  /** The person being previewed (the store is read-only meanwhile). */
  viewAs: string | undefined;
  /** Plan open in Planning, scenario open in Scenario Analysis (kept across pages). */
  planId: string | undefined;
  setPlanId: (id: string | undefined) => void;
  scenarioId: string | undefined;
  setScenarioId: (id: string | undefined) => void;
}

const PlanningContext = createContext<PlanningState | null>(null);

const KEY = 'ecc-insights.planning.open';

function readOpen(): { plan?: string; scenario?: string } {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as { plan?: string; scenario?: string };
  } catch {
    return {};
  }
}

export function PlanningProvider({ children }: { children: ReactNode }) {
  // Writes notify the guided workflow (services/planning/storeEvents.ts), so step status follows each action.
  const base = useMemo(() => notifyingStore(getPlanStore()), []);
  const { user: authUser } = useAuth();
  const realUser = authUser?.email || authUser?.name || 'unknown user';
  // View as: plan as someone else, read-only.
  const viewAs = useViewAs();
  const user = viewAs ?? realUser;
  const store = useMemo(() => (viewAs ? readOnlyStore(base, viewAs) : base), [base, viewAs]);
  const [plans, setPlans] = useState<PlanRecord[] | undefined>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [open, setOpen] = useState(readOpen);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(undefined);
    try {
      setPlans(await store.listPlans());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [store]);

  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(open));
    } catch {
      /* session storage unavailable: the choice just isn't kept */
    }
  }, [open]);

  const value = useMemo<PlanningState>(
    () => ({
      store,
      plans,
      loading,
      error,
      refresh,
      user,
      realUser,
      viewAs,
      planId: open.plan,
      setPlanId: (plan) => setOpen((o) => ({ ...o, plan })),
      scenarioId: open.scenario,
      setScenarioId: (scenario) => setOpen((o) => ({ ...o, scenario })),
    }),
    [store, plans, loading, error, refresh, user, realUser, viewAs, open]
  );
  return <PlanningContext.Provider value={value}>{children}</PlanningContext.Provider>;
}

export function usePlanning(): PlanningState {
  const ctx = useContext(PlanningContext);
  if (!ctx) throw new Error('usePlanning must be used within PlanningProvider');
  return ctx;
}

/** Loads the plan list on first use. */
export function usePlanList() {
  const p = usePlanning();
  const { plans, loading, refresh } = p;
  useEffect(() => {
    if (!plans && !loading) void refresh();
  }, [plans, loading, refresh]);
  return p;
}
