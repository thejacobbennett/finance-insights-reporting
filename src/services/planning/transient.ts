/** Worth trying again: a timeout, a dropped connection or a server-side error (not a permission or data error). */
export const isTransient = (msg: string) => /timed out|timeout|network|failed to fetch|\b(429|5\d\d)\b/i.test(msg);

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Runs `fn`, trying again on a transient error (the serverless database waking up, a dropped connection) with a
 * growing wait: 1.5 s, 3 s, 6 s, 12 s — about 20 s in all, the usual wake-up time. Other errors are thrown at once.
 * `onRetryError` may turn an error on a retry into a result (e.g. a create whose first try did land).
 */
export async function withRetry<T>(fn: () => Promise<T>, o: { tries?: number; onRetryError?: (e: unknown) => { value: T } | undefined } = {}): Promise<T> {
  const tries = o.tries ?? 5;
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i > 0) {
        const r = o.onRetryError?.(e);
        if (r) return r.value;
      }
      if (i >= tries - 1 || !isTransient(messageOf(e))) throw e;
      await sleep(1500 * 2 ** i);
    }
  }
}
