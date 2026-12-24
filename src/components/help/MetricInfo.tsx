import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { findMetric, type MetricDef } from '@/lib/glossary';

import { InfoTip } from './InfoTip';

/**
 * Small "?" beside a metric name: hover, focus or tap shows the metric's
 * standard definition and formula from the glossary. Renders nothing when the
 * label isn't a known metric. The icon is left out of Excel exports.
 */
export function MetricInfo({ metric, className = '' }: { metric: string | MetricDef; className?: string }) {
  const def = typeof metric === 'string' ? findMetric(metric) : metric;
  if (!def) return null;
  return (
    <InfoTip label={`What is ${def.term}?`} title={def.term} className={className}>
      <p>{def.definition}</p>
      {def.formula && <p className="mt-1.5 rounded bg-soft border border-line px-1.5 py-1 font-mono text-[10.5px] text-ink">{def.formula}</p>}
      {/^(revenue|gross (profit|margin)( %| percentage)?)$/i.test(def.term) && <p className="mt-2"><Link className="underline text-ink" to="/docs/analytical-defensibility" onClick={e => e.stopPropagation()}>Independent calculation &amp; sensitivity example</Link></p>}
      {def.note && <p className="mt-1.5 text-[10.5px] text-muted">{def.note}</p>}
    </InfoTip>
  );
}

/** A label followed by its metric "?" when the glossary knows it. `metric` looks up a different name (e.g. "Gross margin %" for a % row). */
export function MetricLabel({ children, metric, className = '' }: { children: ReactNode; metric?: string; className?: string }) {
  const key = metric ?? (typeof children === 'string' ? children : '');
  return (
    <span className={`inline-flex items-center gap-1 ${className}`}>
      <span className="min-w-0">{children}</span>
      {key && <MetricInfo metric={key} />}
    </span>
  );
}
