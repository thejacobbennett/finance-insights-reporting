import { useCallback, useEffect, useMemo, useState } from 'react';

import { usePlanning } from '@/hooks/PlanningContext';
import { usePlanningSetup } from '@/hooks/usePlanningSetup';
import { budgetFrozen, cycleLocked } from '@/services/planning/workflow';
import { MAX_OLDER, usePlanningHistory, type PlanningHistory } from '@/hooks/usePlanningHistory';
import { publishResults, storeNewPlan, type DetailStatus } from '@/services/planning/actions';
import { isUnitRow, splitUnit } from '@/services/planning/org';
import { describe, ordered, type Assumption, type PlanOutput, type PlanSettings } from '@/services/planning/engine';
import { isMaster, isOwner } from '@/services/planning/master';
import { touchesLocked } from '@/services/planning/signoff';
import { calculate, isReadOnly, newId, type PlanBundle } from '@/services/planning/model';
import type { History } from '@/services/planning/history';
import type { Tree } from '@/services/planning/structure';

type Op = { kind: 'add'; a: Assumption } | { kind: 'remove'; a: Assumption; saved: boolean };

export type NewAssumption = Omit<Assumption, 'id' | 'seq' | 'createdBy' | 'createdAt'> & { seq?: number };

export interface PlanWorkspace {
  bundle: PlanBundle | undefined;
  loadError: string | undefined;
  history: PlanningHistory;
  tree: Tree | undefined;
  out: PlanOutput | undefined;
  /** Saved and unsaved assumptions in force, in replay order. */
  active: Assumption[];
  /** Unsaved assumptions (added this session). */
  pending: Assumption[];
  /** Saved assumptions marked for removal. */
  removed: Assumption[];
  dirty: number;
  /** Not saved yet (Budget Builder draft): Save creates the plan. */
  isDraft: boolean;
  readOnly: boolean;
  saving: boolean;
  /** What the save is doing now (the detail write takes a while). */
  saveStep: string | undefined;
  saveError: string | undefined;
  /** The company × profit center × GL detail written by the last save. */
  detailStatus: DetailStatus | undefined;
  add: (a: NewAssumption) => void;
  remove: (id: string) => void;
  /** Replaces an assumption with an edited copy in the same position (the original stays in the audit trail). */
  replace: (id: string, patch: Partial<NewAssumption>) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** Discards every unsaved change. */
  reset: () => void;
  save: () => Promise<void>;
  reload: () => Promise<void>;
  label: (node: string) => string;
}

/**
 * One plan open for editing: its stored inputs, the model history, unsaved
 * changes with undo / redo, and the plan recalculated on every change.
 */
export function usePlanWorkspace(
  planId: string | undefined,
  opts: {
    draft?: PlanBundle;
    onCreated?: (id: string) => void;
    /** Applied to a draft when it is first saved (e.g. its name). */
    draftPatch?: Partial<PlanBundle['plan']>;
    /** Plan settings chosen on the page (e.g. the detail spread): saved with the plan; a change counts as unsaved. */
    settingsPatch?: Partial<PlanSettings>;
    /**
     * Replaces Save (a master plan's contributor: the changes become a submission, not a save). Gets the unsaved
     * changes and the history; the workspace then starts again from `draft`.
     */
    submit?: (x: { pending: Assumption[]; removed: Assumption[]; extra: Assumption[]; history: History; progress: (msg: string) => void }) => Promise<void>;
    /**
     * Assumptions the page derives from its own inputs (a contributor's driver volume): calculated after every other
     * one and handed to `submit`, but not part of the undo history.
     */
    extra?: NewAssumption[];
    /** Units of a master locked by a sign-off: saving a change to one (or to the totals) is refused. */
    locked?: Set<string>;
  } = {}
): PlanWorkspace {
  const { draft, onCreated, draftPatch, settingsPatch, submit, extra, locked } = opts;
  const { store, user, refresh } = usePlanning();
  const { cycles } = usePlanningSetup();
  const [bundle, setBundle] = useState<PlanBundle>();
  const [loadError, setLoadError] = useState<string>();
  const [ops, setOps] = useState<Op[]>([]);
  const [redoOps, setRedoOps] = useState<Op[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  const [saveStep, setSaveStep] = useState<string>();
  const [detailStatus, setDetailStatus] = useState<DetailStatus>();

  const load = useCallback(async () => {
    if (!planId) {
      // An unsaved draft (Budget Builder) is edited in memory; Save creates it.
      setBundle(draft);
      setOps([]);
      setRedoOps([]);
      return;
    }
    setLoadError(undefined);
    try {
      setBundle(await store.getPlan(planId));
      setOps([]);
      setRedoOps([]);
    } catch (e) {
      setBundle(undefined);
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, [planId, store, draft]);

  useEffect(() => {
    void load();
  }, [load]);

  const plan = bundle?.plan;
  const history = usePlanningHistory(plan ? plan.scope : null, plan?.fiscalYear, plan?.statement ?? 'pnl', plan?.granularity ?? 'line', plan?.settings.groupBy, MAX_OLDER);

  // Replay the op log over the saved assumptions.
  const { pending, removed, active } = useMemo(() => {
    const pend: Assumption[] = [];
    const gone = new Map<string, Assumption>();
    for (const op of ops) {
      if (op.kind === 'add') pend.push(op.a);
      else if (op.saved) gone.set(op.a.id, op.a);
      else {
        const i = pend.findIndex((x) => x.id === op.a.id);
        if (i >= 0) pend.splice(i, 1);
      }
    }
    const saved = (bundle?.assumptions ?? []).filter((a) => !a.removedAt && !gone.has(a.id));
    return { pending: pend, removed: [...gone.values()], active: ordered([...saved, ...pend]) };
  }, [ops, bundle]);

  // Derived assumptions go last, in their own order.
  const extras = useMemo<Assumption[]>(() => {
    const top = Math.max(0, ...active.map((a) => a.seq));
    return (extra ?? []).map((a, i) => ({ ...a, id: `extra-${i}`, seq: top + 1 + i, createdBy: user, createdAt: new Date().toISOString() }));
  }, [extra, active, user]);
  const inForceAll = useMemo(() => (extras.length ? [...active, ...extras] : active), [active, extras]);

  const calc = useMemo(
    () => (bundle && history.history && (!bundle.units || history.byUnit) ? calculate(bundle, history.history, inForceAll, history.byUnit) : undefined),
    [bundle, history.history, history.byUnit, inForceAll]
  );

  const push = (op: Op) => {
    setOps((o) => [...o, op]);
    setRedoOps([]);
  };
  const nextSeq = () => Math.max(0, ...(bundle?.assumptions ?? []).map((a) => a.seq), ...pending.map((a) => a.seq)) + 1;
  const make = (a: NewAssumption): Assumption => ({ ...a, id: newId(), seq: a.seq ?? nextSeq(), createdBy: user, createdAt: new Date().toISOString() });
  const find = (id: string) => active.find((a) => a.id === id);
  const isSaved = (id: string) => !!bundle?.assumptions.some((a) => a.id === id);

  const add = (a: NewAssumption) => push({ kind: 'add', a: make(a) });
  const remove = (id: string) => {
    const a = find(id);
    if (a) push({ kind: 'remove', a, saved: isSaved(id) });
  };
  const replace = (id: string, patch: Partial<NewAssumption>) => {
    const a = find(id);
    if (!a) return;
    const copy = make({ ...a, ...patch, seq: a.seq });
    setOps((o) => [...o, { kind: 'remove', a, saved: isSaved(id) }, { kind: 'add', a: copy }]);
    setRedoOps([]);
  };
  const undo = () => {
    if (!ops.length) return;
    // A replace is two ops (remove + add) recorded together; undo them together.
    const last = ops[ops.length - 1];
    const prev = ops[ops.length - 2];
    const pair = last.kind === 'add' && prev?.kind === 'remove' && prev.a.seq === last.a.seq && prev.a.node === last.a.node;
    const n = pair ? 2 : 1;
    setRedoOps((r) => [...r, ...ops.slice(-n).reverse()]);
    setOps((o) => o.slice(0, -n));
  };
  const redo = () => {
    if (!redoOps.length) return;
    const last = redoOps[redoOps.length - 1];
    const prev = redoOps[redoOps.length - 2];
    const pair = last.kind === 'remove' && prev?.kind === 'add' && prev.a.seq === last.a.seq && prev.a.node === last.a.node;
    const n = pair ? 2 : 1;
    setOps((o) => [...o, ...redoOps.slice(-n).reverse()]);
    setRedoOps((r) => r.slice(0, -n));
  };
  const reset = () => {
    setOps([]);
    setRedoOps([]);
  };

  // Broken-out plans: "Revenues · CR Granite Paving Operations".
  const labelOf = useCallback(
    (node: string) => {
      const n = calc?.tree.nodes.get(node);
      if (!n) return node;
      const { unit } = splitUnit(node);
      return unit !== null && !isUnitRow(node) ? `${n.label} · ${unit}` : n.label;
    },
    [calc]
  );

  const settings = { ...plan?.settings, ...settingsPatch };
  const settingsChanged = !!plan && !!settingsPatch && Object.entries(settingsPatch).some(([k, v]) => (plan.settings as Record<string, unknown>)[k] !== v);

  const save = async () => {
    if (!bundle || !history.history) return;
    setSaving(true);
    setSaveError(undefined);
    setDetailStatus(undefined);
    setSaveStep('Saving…');
    try {
      if (submit) {
        await submit({ pending, removed, extra: extras.map((a) => ({ ...a, id: newId() })), history: history.history, progress: setSaveStep });
        setOps([]);
        setRedoOps([]);
        return;
      }
      const at = new Date().toISOString();
      if (!planId) {
        // First save of a draft: create the plan with its baseline and every assumption so far.
        const plan = { ...bundle.plan, ...draftPatch, settings, createdAt: at, updatedAt: at, createdBy: user, updatedBy: user };
        await storeNewPlan(store, plan, bundle.leaves, bundle.baseline, active, bundle.units);
        await store.addAudit(plan.id, { action: 'created', detail: `Budget Builder · baseline ${plan.baselineMethod}${active.length ? ` · ${active.length} assumption(s)` : ''}`, actor: user, at });
        const { detail } = await publishResults(store, { ...bundle, plan }, history.history, user, active, history.byUnit, setSaveStep);
        setDetailStatus(detail);
        void refresh();
        onCreated?.(plan.id);
        return;
      }
      const savedRemovals = removed.filter((a) => isSaved(a.id));
      const hit = touchesLocked([...pending, ...savedRemovals].map((a) => a.node), locked ?? new Set());
      if (hit.length)
        throw new Error(
          `Signed off, so it can't change: ${hit.slice(0, 5).join(', ')}${hit.length > 5 ? ` and ${hit.length - 5} more` : ''}. Return the sign-off (Submitted Budgets & Plans › Sign-off) first.`
        );
      if (savedRemovals.length) await store.removeAssumptions(savedRemovals.map((a) => a.id), user, at);
      if (pending.length) await store.addAssumptions(bundle.plan.id, pending);
      if (settingsChanged) await store.updatePlan(bundle.plan.id, { settings });
      // A master may have taken contributions since it was opened: publish from its stored assumptions, not this page's copy.
      let inForce = active;
      if (isMaster(bundle.plan)) {
        const fresh = await store.getPlan(bundle.plan.id);
        const gone = new Set(savedRemovals.map((a) => a.id));
        inForce = ordered(fresh.assumptions.filter((a) => !a.removedAt && !gone.has(a.id)));
      }
      const { detail: written } = await publishResults(store, { ...bundle, plan: { ...bundle.plan, settings } }, history.history, user, inForce, history.byUnit, setSaveStep);
      setDetailStatus(written);
      const detail = [
        pending.length && `Added: ${pending.map((a) => describe(a, labelOf)).join('; ')}`,
        savedRemovals.length && `Removed: ${savedRemovals.map((a) => describe(a, labelOf)).join('; ')}`,
      ]
        .filter(Boolean)
        .join(' | ');
      await store.addAudit(bundle.plan.id, { action: 'saved', detail: [detail || 'Recalculated', settingsChanged && 'Settings changed'].filter(Boolean).join(' | '), actor: user, at });
      await load();
      void refresh();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
      setSaveStep(undefined);
    }
  };

  return {
    bundle,
    loadError,
    history,
    tree: calc?.tree,
    out: calc?.out,
    active,
    pending,
    removed,
    dirty: !planId && bundle ? Math.max(1, pending.length) : (ops.length ? pending.length + removed.length : 0) + (settingsChanged ? 1 : 0),
    isDraft: !planId && !!bundle,
    // A master plan is edited by its owners only (contributors submit through My Profit Centers).
    // A budget is frozen while a revision (plan) cycle of its year is open: the original budget stays read-only.
    readOnly: plan ? isReadOnly(plan) || budgetFrozen(plan, cycles) || cycleLocked(plan, cycles) || (!!planId && isMaster(plan) && !isOwner(plan, user)) : true,
    saving,
    saveStep,
    saveError,
    detailStatus,
    add,
    remove,
    replace,
    undo,
    redo,
    canUndo: ops.length > 0,
    canRedo: redoOps.length > 0,
    reset,
    save,
    reload: load,
    label: labelOf,
  };
}
