import { useEffect, useRef, useState } from 'react';

import { LoadingIndicator } from '@/components/LoadingIndicator';
import { useAuth } from '@/hooks/AuthContext';
import { useInsights } from '@/hooks/InsightsContext';
import { askInsights, insightsConfigured, InsightsSetupError, resetInsightsSignIn, warmInsights } from '@/services/insights/agent';

import { Markdown } from './Markdown';

/** One-click requests; each is sent with the page's REPORT CONTEXT block. */
export const INSIGHT_ACTIONS = [
  {
    key: 'summary',
    label: 'Executive summary',
    prompt:
      'Write an executive summary of this report for senior leadership: the headline result, what drove it, how it compares with prior periods (and plan where shown), and the two or three things leadership should act on.',
  },
  {
    key: 'trends',
    label: 'Exceptional trends',
    prompt:
      'Look deeper than the figures shown: query the model for the same scope to find exceptional trends — unusual swings by profit center, GL account or month, margin compression, one-off items, and anything that breaks the prior pattern. Rank them by financial impact and say whether each looks structural or timing.',
  },
  {
    key: 'variance',
    label: 'Explain the variance',
    prompt:
      'Explain the main variances in this report (period over period, and versus plan if shown). Quantify the biggest drivers, split favourable from unfavourable, and name the profit centers and accounts responsible.',
  },
  {
    key: 'risks',
    label: 'Risks & questions',
    prompt:
      'Identify the main financial risks and watch items in this scope, and draft five sharp questions leadership should ask the business owners, each tied to a specific number.',
  },
] as const;

interface Entry {
  id: number;
  title: string;
  question: string;
  answer?: string;
  error?: string;
  setup?: boolean;
  started: number;
  seconds?: number;
}

export function buildPrompt(context: string, task: string): string {
  return context
    ? `REPORT CONTEXT (what the user is looking at in the Summit Ridge Financial Insights app)\n${context}\nEND REPORT CONTEXT\n\nTASK: ${task}`
    : `TASK: ${task}`;
}

/** Copilot-style sparkle used on the header button and the panel title. */
export function Sparkle({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path d="M12 2l1.8 5.6L19.5 9.5l-5.7 1.9L12 17l-1.8-5.6L4.5 9.5l5.7-1.9z" fill="#FFCD00" stroke="#B59525" strokeWidth="0.8" strokeLinejoin="round" />
      <path d="M19 14l.8 2.3 2.2.7-2.2.8L19 20l-.8-2.2-2.2-.8 2.2-.7z" fill="#53565A" />
    </svg>
  );
}

/**
 * Right-hand drawer: runs Insights requests through the Fabric data agent
 * (Copilot over the semantic model) scoped to the page's filters and figures.
 */
export function InsightsPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { context } = useInsights();
  const { user } = useAuth();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [ask, setAsk] = useState('');
  const [showContext, setShowContext] = useState(false);
  const [now, setNow] = useState(Date.now());
  const nextId = useRef(1);
  const aborts = useRef(new Map<number, AbortController>());
  const running = entries.some((e) => e.answer === undefined && e.error === undefined);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);

  useEffect(() => {
    if (!open) return;
    warmInsights();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const run = (title: string, task: string) => {
    const id = nextId.current++;
    const question = buildPrompt(context, task);
    const ctrl = new AbortController();
    aborts.current.set(id, ctrl);
    const started = Date.now();
    setEntries((es) => [{ id, title, question, started }, ...es]);
    const finish = (patch: Partial<Entry>) =>
      setEntries((es) => es.map((e) => (e.id === id ? { ...e, ...patch, seconds: Math.round((Date.now() - started) / 1000) } : e)));
    askInsights(question, { signal: ctrl.signal, loginHint: user?.email }).then(
      (answer) => finish({ answer: answer || '_The agent returned no text._' }),
      (e: Error) => finish({ error: ctrl.signal.aborted ? 'Cancelled.' : e.message, setup: e instanceof InsightsSetupError })
    );
  };

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Insights">
      <button type="button" aria-label="Close Insights" className="absolute inset-0 bg-black/20 cursor-default" onClick={onClose} />
      <aside className="relative w-[480px] max-w-full h-full bg-white shadow-2xl flex flex-col border-l-4 border-[#FFCD00]">
        <header className="flex items-center gap-2 px-4 py-3 bg-[#53565A] text-white">
          <Sparkle className="w-5 h-5" />
          <h2 className="text-sm font-semibold">Insights</h2>
          <span className="text-[11px] text-white/70">Fabric Copilot · ECC Financials Agent</span>
          <button type="button" onClick={onClose} className="ml-auto text-white/80 hover:text-white text-lg leading-none" aria-label="Close">
            ✕
          </button>
        </header>

        <div className="px-4 py-3 border-b border-gray-200 space-y-2">
          <p className="text-[11px] text-gray-600">
            Scoped to the current page, filters and figures. Answers run as you, so the model's security applies.
            {!insightsConfigured && <span className="block text-red-700 mt-1">Not configured for this deployment: set VITE_INSIGHTS_CLIENT_ID.</span>}
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {INSIGHT_ACTIONS.map((a) => (
              <button
                key={a.key}
                type="button"
                onClick={() => run(a.label, a.prompt)}
                className="px-2.5 py-1.5 text-xs font-semibold rounded border border-gray-300 bg-[#EDEDED] hover:bg-[#FFF3C4] hover:border-[#E0B400] text-left"
              >
                {a.label}
              </button>
            ))}
          </div>
          <form
            className="flex gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!ask.trim()) return;
              run(ask.trim(), ask.trim());
              setAsk('');
            }}
          >
            <input
              value={ask}
              onChange={(e) => setAsk(e.target.value)}
              placeholder="Ask about what's on screen…"
              aria-label="Ask a question"
              className="flex-1 border border-gray-300 rounded px-2 py-1 text-xs"
            />
            <button type="submit" className="px-3 py-1 text-xs font-semibold rounded bg-[#53565A] text-white disabled:opacity-40" disabled={!ask.trim()}>
              Ask
            </button>
          </form>
          <div className="flex flex-wrap gap-x-4">
            <button type="button" onClick={() => setShowContext((s) => !s)} className="text-[11px] underline decoration-dotted text-gray-600">
              {showContext ? 'Hide' : 'Show'} the context sent with each request
            </button>
            {!import.meta.env.DEV && (
              <button
                type="button"
                title="Forget the Insights sign-in; the next request opens the Microsoft sign-in popup again"
                onClick={() => void resetInsightsSignIn()}
                className="text-[11px] underline decoration-dotted text-gray-600"
              >
                Sign in again
              </button>
            )}
          </div>
          {showContext && (
            <pre className="max-h-48 overflow-auto bg-gray-50 border border-gray-200 rounded p-2 text-[10px] whitespace-pre-wrap">{context || '(this page has not published any context yet)'}</pre>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {!entries.length && <p className="text-xs text-gray-500">Pick an action or ask a question. Deeper analyses can take a minute while Copilot queries the model.</p>}
          {entries.map((e) => (
            <article key={e.id} className="rounded border border-gray-200">
              <header className="flex items-center gap-2 px-3 py-1.5 bg-gray-50 border-b border-gray-200">
                <h3 className="text-xs font-semibold truncate">{e.title}</h3>
                <span className="ml-auto text-[10px] text-gray-500 tabular-nums">
                  {e.seconds !== undefined ? `${e.seconds}s` : `${Math.round((now - e.started) / 1000)}s`}
                </span>
                {e.answer !== undefined && (
                  <button type="button" className="text-[10px] underline text-gray-600" onClick={() => void navigator.clipboard?.writeText(e.answer!)}>
                    Copy
                  </button>
                )}
                {e.answer === undefined && e.error === undefined && (
                  <button type="button" className="text-[10px] underline text-gray-600" onClick={() => aborts.current.get(e.id)?.abort()}>
                    Cancel
                  </button>
                )}
              </header>
              <div className="px-3 py-2">
                {e.answer !== undefined ? (
                  <Markdown text={e.answer} />
                ) : e.error !== undefined ? (
                  <p className={`text-xs ${e.setup ? 'text-gray-700' : 'text-red-700'}`}>{e.error}</p>
                ) : (
                  <LoadingIndicator label="Copilot is analysing…" />
                )}
              </div>
            </article>
          ))}
        </div>
      </aside>
    </div>
  );
}
