import { useCallback, useEffect, useMemo, useState } from 'react';

import { usePlanning } from '@/hooks/PlanningContext';
import { useDax } from '@/hooks/useDax';
import { isTransient } from '@/services/planning/transient';
import { appOwnersQuery, isAppOwner, ownersOf } from '@/services/planning/appOwners';
import { planInScope } from '@/services/planning/leadScope';
import type { PlanCycleRec, PlanRecord, PlanRoleRec } from '@/services/planning/model';

let cache: { roles: PlanRoleRec[]; cycles: PlanCycleRec[] } | undefined;
const listeners = new Set<() => void>();

/**
 * Planning leads and cycles, loaded once and shared by every Planning page (a change anywhere reloads them
 * everywhere). `isLead`: the signed-in person is a planning lead. `noLeads`: nobody has a lead row yet (only the app's owners may name the first).
 */
export function usePlanningSetup() {
  const { store, user } = usePlanning();
  const [state, setState] = useState(cache);
  const [error, setError] = useState<string>();

  const reload = useCallback(async () => {
    // The app's database pauses when idle and can take longer than a request's 30 seconds to wake: a timeout or
    // server error is tried again (up to 3 more times, a little later each time) before it's shown.
    for (let attempt = 0; ; attempt++) {
      try {
        const [roles, cycles] = await Promise.all([store.listRoles(), store.listCycles()]);
        cache = { roles, cycles };
        setError(undefined);
        listeners.forEach((l) => l());
        return;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (attempt < 3 && isTransient(msg)) {
          await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
          continue;
        }
        setError(msg);
        return;
      }
    }
  }, [store]);

  useEffect(() => {
    const l = () => setState(cache);
    listeners.add(l);
    if (!cache) void reload();
    return () => void listeners.delete(l);
  }, [reload]);

  const me = user.trim().toLowerCase();
  const all = state?.roles ?? [];
  // `roles`: the planning leads (what this hook has always returned); `workflowRoles`: everyone's Sales / Operations / Approver role.
  const roles = all.filter((r) => r.role === 'lead');
  const workflowRoles = all.filter((r) => r.role !== 'lead');
  const myRole = (all.find((r) => r.userEmail === me && r.role === 'lead') ?? all.find((r) => r.userEmail === me))?.role;
  const myLead = roles.find((r) => r.userEmail === me);
  const noLeads = !!state && roles.length === 0;
  // The app's owners (the Central BI team, Entra group pbi_admin) always lead everything, with or without a row.
  const ownersQ = useDax(appOwnersQuery(), 'people');
  const owners = useMemo(() => ownersOf(ownersQ.rows), [ownersQ.rows]);
  const owner = isAppOwner(me, owners);
  return {
    loaded: !!state,
    error,
    roles,
    workflowRoles,
    myRole,
    cycles: state?.cycles ?? [],
    /** One of the app's owners (pbi_admin): always a lead of everything, can't be removed. */
    isAppOwner: owner,
    /** Whether someone is one of the app's owners (their lead row can't be removed). */
    isOwner: (upn: string) => isAppOwner(upn, owners),
    /** A lead of anything (scoped or not): sees every step. */
    isLead: owner || !!myLead,
    /**
     * A lead of everything: runs cycles, publishes Volume & Price, manages leads and roles. With no leads, only the
     * app's owners are (everyone else is a profit center owner until a lead is named).
     */
    isFullLead: owner || (!!myLead && !myLead.scope),
    /** May lead this plan: make it a master, manage it, approve and sign it off. */
    canLead: (plan: Pick<PlanRecord, 'scope'>) => owner || (!!myLead && planInScope(myLead.scope, plan)),
    myLeadScope: myLead?.scope,
    noLeads,
    reload,
  };
}
