import { useCallback, useEffect, useState } from 'react';

import { runDax, type DaxModel, type DaxRow } from '@/services/financials/runDax';

export interface DaxState {
  rows: DaxRow[] | undefined;
  loading: boolean;
  error: Error | undefined;
  /** Re-runs the query after an error. */
  retry: () => void;
}

/**
 * Runs `query` (skipped while null) against `model` and re-runs whenever it
 * changes. Previous rows stay visible while a new query loads, so panels don't collapse.
 */
export function useDax(query: string | null, model: DaxModel = 'financials'): DaxState {
  const [state, setState] = useState<Omit<DaxState, 'retry'>>({ rows: undefined, loading: !!query, error: undefined });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!query) return;
    let live = true;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    runDax(query, model).then(
      (rows) => live && setState({ rows, loading: false, error: undefined }),
      (error: Error) => live && setState((s) => ({ rows: s.rows, loading: false, error }))
    );
    return () => {
      live = false;
    };
  }, [query, model, attempt]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  return { ...state, retry };
}

/**
 * Several queries as one result: their rows concatenated, loading until all
 * have answered, the first error reported. An empty list (or nulls) skips.
 */
export function useDaxMany(queries: (string | null)[]): DaxState {
  const list = queries.filter((q): q is string => !!q);
  const key = list.join('\u0001');
  const [state, setState] = useState<Omit<DaxState, 'retry'>>({ rows: undefined, loading: list.length > 0, error: undefined });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const qs = key ? key.split('\u0001') : [];
    if (!qs.length) return;
    let live = true;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    Promise.all(qs.map((q) => runDax(q))).then(
      (parts) => live && setState({ rows: parts.flat(), loading: false, error: undefined }),
      (error: Error) => live && setState((s) => ({ rows: s.rows, loading: false, error }))
    );
    return () => {
      live = false;
    };
  }, [key, attempt]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  return { ...state, retry };
}
