import type { SemanticModelQueryResult } from '@microsoft/rayfin-connector-fabric-semanticmodel';

import { salesTranslator, translator } from '@/profile';
import { createTranslator } from '@/profile/translate';
import { executeAs, NeedsSignIn } from '@/services/financials/impersonate';
import { getViewAs } from '@/services/planning/viewAs';
import { getRayfinClient } from '@/services/rayfinClient';
import { requestFor } from '@/services/staticEngine/requests';
import { STATIC_DATA, staticExecute } from '@/services/staticData';

/** One result row keyed by bare column name: `Table[Col]` → `Col`, `[m0]` → `m0`. */
export type DaxRow = Record<string, unknown>;

/**
 * The semantic model a query runs against (a connector in rayfin.yml): the Financials model, or the sales model
 * behind the Sales section. Each goes through its own translation (the profile, or the profile's `sales` mapping).
 */
export type DaxModel = 'financials' | 'sales' | 'people';

/** The people directory model (names / UPNs / emails) is queried as written: no profile mapping. */
const identity = createTranslator({ tables: {}, columns: {}, literals: {}, rewrites: [], shimMeasures: {}, missing: [] });
const translatorOf = (model: DaxModel) => (model === 'people' ? identity : model === 'sales' ? salesTranslator : translator);

export class DaxError extends Error {
  constructor(
    message: string,
    readonly category: string
  ) {
    super(message);
  }
}

/**
 * Local dev: Rayfin connectors are cloud-only, so `vite serve` routes DAX
 * through the dev proxy in dev/daxDevProxy.ts (developer's az identity).
 * Deployed: the model's connector, delegated as the signed-in user so the
 * model's row-level security applies.
 */
async function execute(query: string, model: DaxModel): Promise<SemanticModelQueryResult> {
  if (STATIC_DATA) return staticExecute(query, model);
  // View as: run under the previewed person's row-level security (the people directory has none: same for everyone).
  const as = getViewAs();
  if (as && model !== 'people') return executeAs(query, model, as);
  if (import.meta.env.DEV) {
    const res = await fetch('/__dev/dax', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, model }),
    });
    return (await res.json()) as SemanticModelQueryResult;
  }
  return getRayfinClient().connectors[model].executeQuery({ query });
}

/**
 * The row key a result column comes back under (its canonical name, see src/profile): a field-parameter reference
 * read from the model, such as `DIM_ProfitCenterHier[ProfitCenterFull]`, is keyed "ProfitCenter" in results.
 */
export const resultKey = (ref: string, model: DaxModel = 'financials') => translatorOf(model).resultNames(ref)[0]?.name ?? ref.replace(/^.*\[|\]$/g, '');

/**
 * Result columns → row keys under their canonical names (see src/profile). A
 * column standing in for several canonical columns is copied under each.
 */
function toRows(columns: { name: string }[], rows: unknown[][], model: DaxModel): DaxRow[] {
  const translator = translatorOf(model);
  const names = columns.map((c) => translator.resultNames(c.name));
  return rows.map((row) => {
    const out: DaxRow = {};
    names.forEach((ns, i) => {
      for (const n of ns) out[n.name] = translator.resultValue(row[i] ?? null, n.value);
    });
    return out;
  });
}

// The deployed connector runs each query through a backing function that can
// answer a burst of first-load queries with a bare HTTP 500 (cold start /
// concurrency). The SDK only retries 401s, so bound concurrency and retry
// transient failures here.
const MAX_IN_FLIGHT = 4;
const RETRY_DELAYS_MS = [800, 2000, 5000];
let inFlight = 0;
const waiting: (() => void)[] = [];

async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (inFlight >= MAX_IN_FLIGHT) await new Promise<void>((go) => waiting.push(go));
  inFlight++;
  try {
    return await fn();
  } finally {
    inFlight--;
    waiting.shift()?.();
  }
}

/** Server/network hiccups worth retrying; DAX and permission errors are not. */
function isTransient(e: unknown): boolean {
  if (e instanceof NeedsSignIn) return false;
  if (e instanceof DaxError) return e.category === 'network' || /\b(429|5\d\d)\b/.test(e.message);
  const status = (e as { status?: unknown })?.status;
  return typeof status === 'number' ? status === 429 || status >= 500 : true; // no status: network fault
}

async function executeWithRetry(query: string, model: DaxModel): Promise<DaxRow[]> {
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await withSlot(() => execute(translatorOf(model).query(query), model));
      if (result?.status !== 'success') {
        // A failed reply normally carries `error`; anything else (e.g. the backend not knowing the connector) is
        // reported as it came, so the cause isn't lost.
        const err = (result as { error?: { message?: string; category?: string } } | undefined)?.error;
        if (err?.message) throw new DaxError(err.message, err.category ?? 'unknown');
        throw new DaxError(`Unexpected reply from the "${model}" connector: ${JSON.stringify(result)?.slice(0, 400) ?? String(result)}`, 'unknown');
      }
      return toRows(result.table.columns, result.table.rows, model);
    } catch (e) {
      if (attempt >= RETRY_DELAYS_MS.length || !isTransient(e)) throw e;
      await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt]));
    }
  }
}

const cache = new Map<string, Promise<DaxRow[]>>();

/**
 * Runs a DAX query (against the Financials model unless `model` says
 * otherwise) and returns object rows. Identical queries share one request;
 * failures are not cached, so asking again retries.
 */
export function runDax(query: string, model: DaxModel = 'financials'): Promise<DaxRow[]> {
  // Results are per person while viewing as someone (row-level security).
  const as = model === 'people' ? undefined : getViewAs();
  const base = model === 'financials' ? query : `${model}\u0000${query}`;
  const key = as ? `${as}\u0001${base}` : base;
  const hit = cache.get(key);
  if (hit) return hit;
  // Static build: a tagged query is answered by the in-browser engine (any filter combination); others replay fixtures.
  // The env test is written out (not STATIC_DATA) so Vite folds it to a constant and live builds drop the engine chunk.
  const request = import.meta.env.VITE_STATIC_DATA === 'true' && model === 'financials' ? requestFor(query) : undefined;
  const pending =
    import.meta.env.VITE_STATIC_DATA === 'true' && request
      ? import('@/services/staticEngine/engine').then((e) => e.runStatic(request))
      : executeWithRetry(query, model);
  cache.set(key, pending);
  pending.catch(() => cache.delete(key));
  return pending;
}

/** Drops cached results, e.g. after the model refreshes. */
export function clearDaxCache(): void {
  cache.clear();
}
