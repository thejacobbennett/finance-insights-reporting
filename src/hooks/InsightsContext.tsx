import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

/**
 * What the current page is showing, as text for the Insights request: the
 * filter context plus the figures on screen. Pages publish it; the Insights
 * panel sends it with every request so answers match what the user sees.
 */
interface InsightsState {
  context: string;
  setContext: (text: string) => void;
}

const InsightsContext = createContext<InsightsState | null>(null);

export function InsightsProvider({ children }: { children: ReactNode }) {
  const [context, setContext] = useState('');
  const value = useMemo(() => ({ context, setContext }), [context]);
  return <InsightsContext.Provider value={value}>{children}</InsightsContext.Provider>;
}

export function useInsights(): InsightsState {
  const ctx = useContext(InsightsContext);
  if (!ctx) throw new Error('useInsights must be used within InsightsProvider');
  return ctx;
}

/** Publishes the page's context while it is mounted (empty strings are ignored). */
export function usePublishInsights(text: string) {
  const { setContext } = useInsights();
  useEffect(() => {
    if (text) setContext(text);
  }, [text, setContext]);
}

/** A markdown table for the context block. */
export function mdTable(head: string[], rows: (string | number)[][]): string {
  return [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
}
