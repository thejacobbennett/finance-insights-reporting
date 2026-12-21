/**
 * "View as": a planning lead previews the Budget Builder as someone else — their lead scope, workflow role,
 * assignments, to-do list and what each step lets them do — like Power BI's "View as role". The planning identity
 * (PlanningContext's `user`) becomes theirs; the store turns read-only so nothing is saved under their name.
 *
 * Model figures follow their access too: while viewing as someone, runDax sends queries through Power BI's
 * executeQueries with impersonatedUserName (services/financials/impersonate.ts), so the model's row-level security
 * applies as it would for them. That needs write permission on the model.
 *
 * Kept for the browser tab (sessionStorage), so a reload keeps the preview and a new tab starts as yourself.
 */
import { useSyncExternalStore } from 'react';

import { clearDaxCache } from '@/services/financials/runDax';

import type { PlanStore } from './store';

const KEY = 'bb.viewAs';
const listeners = new Set<() => void>();

const read = (): string | undefined => {
  try {
    return sessionStorage.getItem(KEY) || undefined;
  } catch {
    return undefined;
  }
};
let current = read();

/** The person being previewed (for code outside React, e.g. runDax). */
export const getViewAs = () => current;

export function setViewAs(email: string | undefined) {
  current = email?.trim().toLowerCase() || undefined;
  try {
    if (current) sessionStorage.setItem(KEY, current);
    else sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  // Model results are per person (row-level security): start fresh.
  clearDaxCache();
  listeners.forEach((l) => l());
}

export const useViewAs = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current
  );

/** Store methods that change data. */
const WRITES = /^(save|create|update|delete|add|remove|replace)/;

/** The store as a read-only view: reads pass through, writes fail with a clear message. */
export function readOnlyStore(store: PlanStore, who: string): PlanStore {
  return new Proxy(store, {
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver) as unknown;
      if (typeof v !== 'function') return v;
      if (typeof prop === 'string' && WRITES.test(prop))
        return () => Promise.reject(new Error(`You're viewing the app as ${who}. Stop "View as" (purple banner) to make changes.`));
      return (v as (...a: unknown[]) => unknown).bind(target);
    },
  });
}
