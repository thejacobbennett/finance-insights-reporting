import type { SemanticModelQueryResult } from '@microsoft/rayfin-connector-fabric-semanticmodel';

import { fixturePath } from './fixtures';

/**
 * The static build (VITE_STATIC_DATA=true): no Fabric sign-in and no semantic model. Every query is answered from
 * the recorded results in public/fixtures (see fixtures.ts), so the app runs from any static host, e.g. GitHub
 * Pages. A query that wasn't recorded (a filter combination nobody clicked while recording) returns no rows.
 */
export const STATIC_DATA = import.meta.env.VITE_STATIC_DATA === 'true';

/** No sign-in: a fixed demo viewer (static build, and recording runs where the project has no local backend). */
export const STATIC_AUTH = STATIC_DATA || import.meta.env.VITE_STATIC_AUTH === 'true';

/**
 * Start with every company selected ("Select all"), so pages show data without a pick. On in the static build, and
 * while recording (VITE_PRESELECT_ALL=true) so the recorded queries are the ones the static build asks.
 */
export const PRESELECT_ALL = STATIC_DATA || import.meta.env.VITE_PRESELECT_ALL === 'true';

const EMPTY = (): SemanticModelQueryResult =>
  ({ status: 'success', table: { columns: [], rows: [] }, requestId: 'static' }) as unknown as SemanticModelQueryResult;

/** Told each time a query has no recorded result (StaticMissNotice shows it). */
const missListeners = new Set<() => void>();
export function onStaticMiss(listener: () => void): () => void {
  missListeners.add(listener);
  return () => missListeners.delete(listener);
}

export async function staticExecute(query: string, model: string): Promise<SemanticModelQueryResult> {
  const res = await fetch(`${import.meta.env.BASE_URL}fixtures/${fixturePath(model, query)}`);
  // A missing file can come back as the site's HTML fallback page (status 200 on some hosts): that's a miss too.
  if (!res.ok || !res.headers.get('content-type')?.includes('json')) {
    missListeners.forEach((l) => l());
    return EMPTY();
  }
  return (await res.json()) as SemanticModelQueryResult;
}
