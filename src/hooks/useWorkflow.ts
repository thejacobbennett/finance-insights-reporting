import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { isTransient } from '@/services/planning/transient';
import { DRIVERS_SKIP_DATA, INPUT_METHODS_DATA, type DriversSkip, type InputMethods } from '@/services/planning/workflow';
export { isTransient };
const MAX_RETRIES = 3;

import { usePlanList } from '@/hooks/PlanningContext';
import { useDax } from '@/hooks/useDax';
import { usePlanningSetup } from '@/hooks/usePlanningSetup';
import { groupMembersQuery, membersOf, VIEWER_GROUP } from '@/services/planning/appOwners';
import { lastClosedQuery } from '@/services/planning/dax';
import { isMaster } from '@/services/planning/master';
import type { Assignment, Contribution, PlanCycleRec, PlanRecord } from '@/services/planning/model';
import { fullySigned, SIGN_DATA, type SignState } from '@/services/planning/signoff';
import type { PlanStore } from '@/services/planning/store';
import { onStoreWrite } from '@/services/planning/storeEvents';
import { ackCurrent, latestByUnit, missingSubmissions, resolveRole, VALIDATION_ACK, type ValidationAck } from '@/services/planning/validation';
import { historyIsStale, type StepId, type WorkflowFacts, type WorkflowRole } from '@/services/planning/workflow';

/** Browser-kept workflow choices: the active cycle, a "View as" role, the last step per cycle, SAP export per cycle. */
const KEY = {
  cycle: 'budget-builder.cycle',
  role: 'budget-builder.role',
  last: (cycle: string) => `budget-builder.last-step.${cycle}`,
  exported: (cycle: string) => `budget-builder.sap-export.${cycle}`,
};
export const local = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k) ?? undefined;
    } catch {
      return undefined;
    }
  },
  set: (k: string, v: string | undefined) => {
    try {
      if (v === undefined) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch {
      /* storage unavailable: the choice just isn't kept */
    }
    listeners.forEach((l) => l());
  },
};
const listeners = new Set<() => void>();

/** Remembers the step (only when it changes: every visit would otherwise wake every guide). */
export const rememberStep = (cycleId: string, step: StepId) => {
  if (local.get(KEY.last(cycleId)) !== step) local.set(KEY.last(cycleId), step);
};
export const markExported = (cycleId: string) => local.set(KEY.exported(cycleId), new Date().toISOString());
export const setActiveCycle = (id: string | undefined) => local.set(KEY.cycle, id);
export const setRoleOverride = (r: WorkflowRole | undefined) => local.set(KEY.role, r);

/** The active cycle: the one chosen on Home, else the open cycle changed most recently, else the newest. */
export function activeCycle(cycles: PlanCycleRec[]): PlanCycleRec | undefined {
  const picked = local.get(KEY.cycle);
  const open = cycles.filter((c) => c.status === 'open').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return cycles.find((c) => c.id === picked) ?? open[0] ?? cycles[0];
}

export const cycleMasters = (plans: PlanRecord[] | undefined, cycle: PlanCycleRec | undefined) =>
  (plans ?? []).filter((p) => cycle && isMaster(p) && p.settings.master?.cycleId === cycle.id && p.status !== 'archived');

interface Loaded {
  assignments: Assignment[];
  contributions: Contribution[];
  results: Map<string, { da: number; opex: number; signed: boolean; validated: boolean }>;
  driverUploads: number;
  volumeUploads: number;
  priceUploads: number;
  /** Active products in the product map (Volume & Price files are checked against it). */
  products: number;
  driversSkipped: boolean;
  inputMethods?: InputMethods;
  driverSetAt?: string;
  driverSetId?: string;
}

/** Loads by cycle and masters, kept 30 s: assignments and submissions change without touching the master's updatedAt. */
const cache = new Map<string, { at: number; p: Promise<Loaded> }>();
// How long a read status is reused across pages before it's read again (saves re-read it at once regardless).
const TTL = 5 * 60_000;
let lastPlans: unknown;

/** Drops the cached cycle status so every guide re-reads it: call after an action that changes it (submit, publish, assign, approve). */
export function invalidateWorkflow() {
  cache.clear();
  listeners.forEach((l) => l());
}

/**
 * Teammates work in the same cycle, so the status is re-read now and then — but every read wakes the app's database
 * (it pauses when idle, and costs compute while awake). So: only while someone is actually using the page (a click or
 * key in the last 15 minutes, tab in view), every 10 minutes; and once on coming back to the tab after 5+ minutes.
 * The person's own saves re-read it at once (onStoreWrite below).
 */
const POLL_MS = 10 * 60_000;
const ACTIVE_MS = 15 * 60_000;
const STALE_ON_RETURN_MS = 5 * 60_000;
let polling = false;
let lastInput = Date.now();
let lastPoll = Date.now();
/** Set by the poll: the first mounted guide also reloads the plan list (a teammate may have approved a master). */
let reloadPlans = false;
function poll() {
  lastPoll = Date.now();
  reloadPlans = true;
  invalidateWorkflow();
}
function startPolling() {
  if (polling || typeof window === 'undefined') return;
  polling = true;
  const touch = () => (lastInput = Date.now());
  window.addEventListener('pointerdown', touch, { passive: true });
  window.addEventListener('keydown', touch, { passive: true });
  setInterval(() => {
    if (document.visibilityState === 'visible' && listeners.size && Date.now() - lastInput < ACTIVE_MS) poll();
  }, POLL_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && listeners.size && Date.now() - lastPoll > STALE_ON_RETURN_MS) poll();
  });
}

// Any store write re-reads the status, once a burst of writes (a publish writes many rows) has settled.
let writeTimer: ReturnType<typeof setTimeout> | undefined;
onStoreWrite(() => {
  clearTimeout(writeTimer);
  writeTimer = setTimeout(invalidateWorkflow, 800);
});

async function load(store: PlanStore, cycle: PlanCycleRec, masters: PlanRecord[]): Promise<Loaded> {
  const sum = (s?: number[]) => (s ?? []).reduce((a, b) => a + b, 0);
  // Every master's progress in a few bulk requests (was ~5 requests per master).
  const [bulk, uploads, sets, products, skip, methods] = await Promise.all([
    masters.length
      ? store.getProgress(
          masters.map((m) => m.id),
          { nodes: ['da', 'opex'], data: [SIGN_DATA, VALIDATION_ACK] }
        )
      : Promise.resolve(undefined),
    store.listUploads(),
    store.listDriverSets(),
    store.listProducts().catch(() => [] as { active: boolean }[]),
    store.getCycleData<DriversSkip>(cycle.id, DRIVERS_SKIP_DATA).catch(() => undefined),
    store.getCycleData<InputMethods>(cycle.id, INPUT_METHODS_DATA).catch(() => undefined),
  ]);
  const per = masters.map((m) => {
    const r = bulk?.results.get(m.id);
    const d = bulk?.data.get(m.id);
    return {
      id: m.id,
      a: (bulk?.assignments ?? []).filter((x) => x.planId === m.id),
      c: (bulk?.contributions ?? []).filter((x) => x.planId === m.id),
      da: sum(r?.get('da')),
      opex: sum(r?.get('opex')),
      signed: fullySigned(d?.get(SIGN_DATA) as SignState | undefined),
      validated: ackCurrent(d?.get(VALIDATION_ACK) as ValidationAck | undefined, m.updatedAt),
    };
  });
  const published = sets.filter((s) => s.fiscalYear === cycle.fiscalYear && s.status === 'published').sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
  const current = uploads.filter((u) => u.fiscalYear === cycle.fiscalYear && u.status === 'current');
  return {
    assignments: per.flatMap((p) => p.a),
    contributions: per.flatMap((p) => p.c),
    results: new Map(per.map((p) => [p.id, { da: p.da, opex: p.opex, signed: p.signed, validated: p.validated }])),
    driverUploads: current.length,
    volumeUploads: current.filter((u) => u.kind === 'volume').length,
    priceUploads: current.filter((u) => u.kind === 'price').length,
    products: products.filter((x) => x.active).length,
    driverSetAt: published[published.length - 1]?.publishedAt,
    driverSetId: published[published.length - 1]?.id,
    driversSkipped: !!skip?.skipped,
    inputMethods: methods ?? undefined,
  };
}


/**
 * The guided workflow's state for the active cycle: the signed-in person's role, the facts the step statuses and gates
 * are computed from, and the remembered step. Loads once per cycle and set of masters, shared across pages.
 */
export function useWorkflow() {
  const { plans, store, user, refresh: refreshPlans } = usePlanList();
  const setup = usePlanningSetup();
  const [tick, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    listeners.add(l);
    startPolling();
    return () => void listeners.delete(l);
  }, []);
  useEffect(() => {
    if (!reloadPlans) return;
    reloadPlans = false;
    void refreshPlans();
  }, [tick, refreshPlans]);
  const last = useDax(lastClosedQuery());
  const lastClosed = last.rows?.[0]?.key ? Number(last.rows[0].key) : undefined;

  const cycle = activeCycle(setup.cycles);
  const masters = useMemo(() => cycleMasters(plans, cycle), [plans, cycle]);
  const cacheKey = cycle ? `${cycle.id}|${masters.map((m) => `${m.id}@${m.updatedAt}`).join(',')}` : '';
  const [loadedFor, setLoaded] = useState<{ cycleId: string; data: Loaded }>();
  // Never the previous cycle's numbers under a newly picked one (within a cycle, the last load shows until the next lands).
  const loaded = cycle && loadedFor?.cycleId === cycle.id ? loadedFor.data : undefined;
  const [error, setError] = useState<string>();
  const [nonce, setNonce] = useState(0);
  // The app's data service can time out while it wakes up (the first request after a quiet spell): a timeout or
  // server error is retried a few times, a little later each time, before it's shown.
  const retries = useRef(0);

  useEffect(() => {
    if (!cycle || !plans) return;
    // A reloaded plan list (after any save, submit or status change) means the status may have moved.
    if (plans !== lastPlans) {
      if (lastPlans !== undefined) cache.clear();
      lastPlans = plans;
    }
    let live = true;
    let hit = cache.get(cacheKey);
    if (!hit || Date.now() - hit.at > TTL) cache.set(cacheKey, (hit = { at: Date.now(), p: load(store, cycle, masters) }));
    const p = hit.p;
    let retry: ReturnType<typeof setTimeout> | undefined;
    p.then(
      (x) => {
        if (!live) return;
        retries.current = 0;
        setLoaded({ cycleId: cycle.id, data: x });
        setError(undefined);
      },
      (e) => {
        // Only drop this attempt: a refresh may already have put a newer one under the same key.
        if (cache.get(cacheKey)?.p === p) cache.delete(cacheKey);
        if (!live) return;
        const msg = e instanceof Error ? e.message : String(e);
        if (isTransient(msg) && retries.current < MAX_RETRIES) {
          retries.current += 1;
          retry = setTimeout(() => setNonce((n) => n + 1), 2000 * retries.current);
          return;
        }
        retries.current = 0;
        setError(msg);
      }
    );
    return () => {
      live = false;
      if (retry) clearTimeout(retry);
    };
  }, [cacheKey, nonce, plans, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = useCallback(() => {
    cache.clear();
    setNonce((n) => n + 1);
  }, []);

  const me = user.trim().toLowerCase();
  const override = local.get(KEY.role) as WorkflowRole | undefined;
  // Members of the Viewers Entra group (from the People model; none until the group exists).
  const viewersQ = useDax(groupMembersQuery(VIEWER_GROUP), 'people');
  const viewers = useMemo(() => membersOf(viewersQ.rows), [viewersQ.rows]);
  const role = resolveRole({
    isLead: setup.isLead,
    noLeads: setup.noLeads,
    ownsMaster: masters.some((m) => m.settings.master?.owners.includes(me)),
    assignments: (loaded?.assignments ?? []).filter((a) => a.userEmail === me),
    override,
    stored: setup.myRole,
    viewer: viewers.has(me),
  });

  const facts = useMemo<WorkflowFacts | undefined>(() => {
    if (!cycle || !loaded) return undefined;
    const planners = loaded.assignments.filter((a) => a.role !== 'reviewer');
    const units = new Set(planners.flatMap((a) => a.units.map((u) => `${a.planId}|${u}`)));
    const mine = new Set(planners.filter((a) => a.userEmail === me).flatMap((a) => a.units.map((u) => `${a.planId}|${u}`)));
    const latest = latestByUnit(loaded.contributions);
    const count = (set: Set<string>, s: Contribution['status']) => [...set].filter((k) => latest.get(k)?.status === s).length;
    // Who the team is waiting on: each person's assigned profit centers with no live submission.
    const waiting = new Map<string, number>();
    for (const x of missingSubmissions(loaded.assignments, loaded.contributions)) for (const p of x.people) waiting.set(p, (waiting.get(p) ?? 0) + 1);
    return {
      isRevision: cycle.kind === 'forecast',
      expenseOnly: cycle.content === 'expense',
      cycleOpen: cycle.status === 'open',
      lastClosed,
      historyStale: historyIsStale(lastClosed, cycle.createdAt),
      driverUploads: loaded.driverUploads,
      volumeUploads: loaded.volumeUploads,
      priceUploads: loaded.priceUploads,
      products: loaded.products,
      driversSkipped: loaded.driversSkipped,
      inputMethods: loaded.inputMethods,
      driverSetAt: loaded.driverSetAt,
      driverSetId: loaded.driverSetId,
      waitingOn: [...waiting].map(([person, units]) => ({ person, units })).sort((a, b) => b.units - a.units),
      masters: masters.map((m) => ({
        id: m.id,
        name: m.name,
        status: m.status,
        createdAt: m.createdAt,
        driverSetId: m.settings.drivers?.setId,
        assignedUnits: new Set(planners.filter((a) => a.planId === m.id).flatMap((a) => a.units)).size,
        ...(loaded.results.get(m.id) ?? { da: 0, opex: 0, signed: false, validated: false }),
      })),
      assigned: units.size,
      mineAssigned: mine.size,
      submitted: count(units, 'submitted'),
      applied: count(units, 'applied'),
      mineSubmitted: count(mine, 'submitted'),
      mineApplied: count(mine, 'applied'),
      exportedAt: local.get(KEY.exported(cycle.id)),
    };
  }, [cycle, loaded, masters, lastClosed, me]);

  return {
    cycle,
    cycles: setup.cycles,
    masters,
    role,
    roleOverridden: !!override,
    facts,
    loaded,
    error,
    refresh,
    lastClosed,
    lastStep: cycle ? (local.get(KEY.last(cycle.id)) as StepId | undefined) : undefined,
  };
}
