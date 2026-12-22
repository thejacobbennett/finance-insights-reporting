/**
 * Stands in for engine.ts outside the static build (vite.app.ts aliases it), so live builds carry no DuckDB files.
 * Never called there: runDax only reaches the engine when VITE_STATIC_DATA is "true".
 */
import type { DaxRow } from '@/services/financials/runDax';

import type { StaticRequest } from './requests';

export function runStatic(request: StaticRequest): Promise<DaxRow[]> {
  return Promise.reject(new Error(`The static engine is only in the static build (asked for ${request.kind}).`));
}
