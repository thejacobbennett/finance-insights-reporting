/**
 * Write notifications from the plan store: the guided workflow re-reads the cycle's status after any write (a submit,
 * an upload, an assignment, a sign-off, an approval…), so each person's guide moves on without a manual refresh.
 */
import type { PlanStore } from './store';

const listeners = new Set<() => void>();
export const onStoreWrite = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));

/** Reads are list…/get…; everything else on the store writes. */
const isRead = (name: string) => /^(list|get)/.test(name);

/** The store with every write followed by a notification (after it succeeds). */
export function notifyingStore(store: PlanStore): PlanStore {
  return new Proxy(store, {
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver);
      if (typeof v !== 'function' || typeof prop !== 'string' || isRead(prop)) return v;
      return (...args: unknown[]) => {
        const r = (v as (...a: unknown[]) => unknown).apply(target, args);
        if (r instanceof Promise)
          return r.then((x) => {
            listeners.forEach((l) => l());
            return x;
          });
        listeners.forEach((l) => l());
        return r;
      };
    },
  });
}
