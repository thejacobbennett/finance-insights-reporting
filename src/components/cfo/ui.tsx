import { createContext, Fragment, useContext, useRef, type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';

import { MetricLabel } from '@/components/help/MetricInfo';
import { LoadingIndicator } from '@/components/LoadingIndicator';
import { AutoIcon } from '@/components/modern/icons';
import { LegendToggles, ScopeChip } from '@/components/ScopeBar';
import { Visual } from '@/components/visual/Visual';
import { useReport } from '@/hooks/ReportContext';
import { STICKY_CONTEXT, useStickyContext } from '@/hooks/useStickyContext';
import { useTheme } from '@/hooks/useTheme';
import { useMobileLayout } from '@/hooks/useMobileLayout';
import type { DaxState } from '@/hooks/useDax';
import { roundsToZero, STATUS_LABEL, type Comparison, type Status } from '@/lib/finance';
import { TIME_OPTIONS } from '@/services/financials/dashboards';

export const GOOD = '#1F7A4D';

/** True while the page's queries load: every card and tile shows a spinner in its top-left corner. */
const BusyContext = createContext(false);

export function Busy({ value, children }: { value: boolean; children: ReactNode }) {
  return <BusyContext.Provider value={value}>{children}</BusyContext.Provider>;
}

/** Spinner for a visual's top-left corner. */
function Spin({ on }: { on: boolean }) {
  return on ? <LoadingIndicator label="" /> : null;
}

/** Segmented control in the header tabs' style. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  labels,
  titles,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  /** Text shown for an option (defaults to the option itself). */
  labels?: Partial<Record<T, string>>;
  /** Hover text per option. */
  titles?: Partial<Record<T, string>>;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-0.5 rounded-md bg-soft border border-line p-0.5">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          aria-pressed={o === value}
          title={titles?.[o]}
          onClick={() => onChange(o)}
          className={`px-3 py-1 text-xs font-semibold rounded border-b-2 whitespace-nowrap transition-colors ${
            o === value ? 'bg-white text-ink shadow-sm border-brand' : 'text-gray-600 border-transparent hover:text-ink hover:bg-white/70'
          }`}
        >
          {labels?.[o] ?? o}
        </button>
      ))}
    </div>
  );
}

/**
 * Page header card: title, window text, scope chips from the model's header
 * measures, Time Displayed, the legend toggles, and optional page tabs.
 */
export function PageHeader({
  title,
  subtitle,
  header,
  loading,
  time = true,
  legend = true,
  tabs,
  chips: extra = [],
}: {
  title: string;
  subtitle?: string;
  header: DaxState;
  loading?: boolean;
  /** Show the Time Displayed buttons (shared with the dashboards). */
  time?: boolean;
  /** Show the period 013 / closed-period toggles (pages whose figures read them). */
  legend?: boolean;
  tabs?: ReactNode;
  /** More scope chips after the model's, e.g. "Segment: SEG". */
  chips?: string[];
}) {
  const { time: t, setTime } = useReport();
  const mobile = useMobileLayout();
  const h = header.rows?.[0];
  const chips = [...[h?.company, h?.pc, h?.period].filter((x) => x !== null && x !== undefined && x !== '').map(String), ...extra];
  const ref = useRef<HTMLElement>(null);
  useStickyContext(ref);
  if (mobile) return (
    <section ref={ref} className="report-context bg-white rounded-[6px] border border-line px-2 py-1.5">
      <h2 className="text-[14px] font-bold text-ink flex flex-wrap items-center gap-1"><Spin on={!!loading} />{title}</h2>
      <details className="text-xs">
        <summary className="cursor-pointer py-1.5 text-gray-600 font-medium">Scope &amp; report options{time ? ` · ${t}` : ""}</summary>
        {subtitle && <p className="text-xs text-muted pb-1">{subtitle}</p>}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] pb-2">{chips.map(c => <ScopeChip key={c} text={c}/>)}</div>
        {tabs}
        {time && <Segmented label="Time Displayed" options={TIME_OPTIONS} value={t} onChange={setTime} />}
        {legend && <LegendToggles />}
      </details>
    </section>
  );
  return (
    <section ref={ref} className={`${STICKY_CONTEXT} bg-white rounded-lg border border-line px-4 pt-3 pb-2.5 flex flex-wrap items-start gap-x-6 gap-y-2`}>
      <div className="min-w-[min(100%,340px)] flex-1 space-y-1.5">
        <h2 className="text-[16px] font-bold text-ink flex flex-wrap items-center gap-x-2">
          <Spin on={!!loading} />
          {title}
          {subtitle && <span className="text-xs font-normal text-muted">{subtitle}</span>}
        </h2>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {chips.map((c) => (
            <ScopeChip key={c} text={c} />
          ))}
        </div>
      </div>
      {(tabs || time) && (
        <div className="flex flex-col items-end gap-1.5 self-center">
          {tabs}
          {time && <Segmented label="Time Displayed" options={TIME_OPTIONS} value={t} onChange={setTime} />}
        </div>
      )}
      {legend && <LegendToggles />}
    </section>
  );
}

/** White card with a bold title, optional note and a link to the detail page. */
export function Card({
  title,
  note,
  link,
  links,
  loading,
  className = '',
  children,
}: {
  title?: ReactNode;
  note?: ReactNode;
  link?: { to: string; label: string };
  /** Several detail links (e.g. Balance Sheet and Cash Flow). */
  links?: { to: string; label: string }[];
  /** This visual's own query is loading (the page-wide Busy state also shows the spinner). */
  loading?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const busy = useContext(BusyContext) || !!loading;
  const all = [...(link ? [link] : []), ...(links ?? [])];
  return (
    <Visual
      title={typeof title === 'string' ? title : 'Visual'}
      className={`bg-white rounded-lg border border-line px-4 py-3 min-w-0 ${className}`}
      header={(actions) => (
        <header className="flex flex-wrap items-center gap-x-2 border-b border-line pb-2 mb-2">
          <Spin on={busy} />
          {typeof title === 'string' && <AutoIcon title={title} size="sm" />}
          {title && <h3 data-card-title className="text-[13px] font-bold text-ink"><MetricLabel>{title}</MetricLabel></h3>}
          {note && <span className="text-[10.5px] text-muted">{note}</span>}
          {all.length > 0 && (
            <span className="ml-auto flex gap-3">
              {all.map((l) => (
                <NavLink key={l.to} to={l.to} className="text-[11px] text-muted hover:text-ink hover:underline">
                  {l.label} ›
                </NavLink>
              ))}
            </span>
          )}
          {actions}
        </header>
      )}
    >
      {children}
    </Visual>
  );
}

export function TileLabel({ children }: { children: ReactNode }) {
  const busy = useContext(BusyContext);
  return (
    <p data-tile-label className="flex items-center gap-1.5 border-l-[3px] border-brand pl-2 text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted leading-4">
      <Spin on={busy} />
      <MetricLabel className="min-w-0">{children}</MetricLabel>
    </p>
  );
}

/** ▲/▼ with the change, green when favourable and red when not; "±0" when it rounds away. */
export function Delta({ v, good, text }: { v: number | null | undefined; good: boolean; text: string }) {
  const { ui } = useTheme();
  if (v === null || v === undefined) return <span className="text-muted">—</span>;
  if (Math.abs(v) < 1e-9 || roundsToZero(text.replace(/ \(.*$/, ''))) return <span className="font-semibold text-muted">±0</span>;
  // Modern: a plain arrow (↑ / ↓) in the favourable / unfavourable colour.
  const arrow = ui === 'modern' ? (v > 0 ? '↑' : '↓') : v > 0 ? '▲' : '▼';
  return (
    <span data-delta={good ? 'good' : 'bad'} className={`font-semibold tabular-nums whitespace-nowrap ${good ? 'text-[#1F7A4D]' : 'text-neg'}`}>
      {arrow} {text}
    </span>
  );
}

/**
 * Modern KPI card: the title's icon tile on the left; the label, a large value, then one line per
 * comparison — the change first, then what it is measured against ("↑ +$7.2M (+8.2%)  vs Bgt $87.8M").
 */
export function ModernKpi({
  title,
  value,
  negative,
  lines,
  compact,
}: {
  title: string;
  value: ReactNode;
  negative?: boolean;
  lines: { key: string; delta: ReactNode; against: ReactNode }[];
  compact?: boolean;
}) {
  const busy = useContext(BusyContext);
  // Sized by its own width: a narrow tile puts the icon beside the label and the value underneath; a wide
  // one stands the icon beside both (container queries, so the same tile works in 4-up and 6-up rows).
  return (
    <div data-modern-kpi className="@container bg-white rounded-lg border border-line px-4 py-3.5 min-w-0">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 @min-[240px]:items-start">
        <span className="col-start-1 row-start-1 @min-[240px]:row-span-2">
          <AutoIcon title={title} size="md" />
        </span>
        <p className="col-start-2 row-start-1 flex items-center gap-1.5 text-[13px] font-medium text-gray-600 leading-5 min-w-0">
          <Spin on={busy} />
          <MetricLabel className="min-w-0">{title}</MetricLabel>
        </p>
        <p
          data-modern-value
          className={`col-start-1 col-span-2 row-start-2 @min-[240px]:col-start-2 @min-[240px]:col-span-1 leading-tight font-bold tabular-nums tracking-[-0.02em] truncate ${
            compact ? 'text-[20px] @min-[240px]:text-[24px]' : 'text-[22px] @min-[240px]:text-[28px]'
          } ${negative ? 'text-neg' : 'text-ink'}`}
        >
          {value}
        </p>
      </div>
      {lines.length > 0 && (
        <div className="mt-2.5 space-y-1">
          {lines.map((l) => (
            <p key={l.key} className="flex flex-wrap items-baseline gap-x-2 text-[11.5px] leading-snug">
              {l.delta}
              <span className="text-muted whitespace-nowrap">{l.against}</span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

/** KPI tile: label, value, and one line per comparison (vs Bgt, vs PY, vs opening…). */
export function MiniKpi({ title, value, negative, comparisons, compact }: { title: string; value: string; negative?: boolean; comparisons: Comparison[]; compact?: boolean }) {
  const { ui } = useTheme();
  if (ui === 'modern')
    return (
      <ModernKpi
        title={title}
        value={value}
        negative={negative}
        compact={compact}
        lines={comparisons.map((c) => ({ key: c.label, delta: <Delta v={c.v} good={c.good} text={c.text} />, against: c.label }))}
      />
    );
  return (
    <div className="bg-white rounded-lg border border-line px-3.5 py-2.5 min-w-0">
      <TileLabel>{title}</TileLabel>
      <p data-kpi-value={compact ? 'compact' : ''} className={`mt-1 ${compact ? 'text-[19px]' : 'text-[23px]'} leading-tight font-bold tabular-nums ${negative ? 'text-neg' : 'text-ink'}`}>{value}</p>
      {comparisons.length > 0 && (
      <div data-kpi-compare className="mt-1 pt-1 border-t border-line space-y-px">
        {comparisons.map((c) => (
          <p key={c.label} className="flex flex-wrap items-baseline justify-between gap-x-2 text-[10.5px] leading-snug text-muted">
            <span className="whitespace-nowrap">{c.label}</span>
            <Delta v={c.v} good={c.good} text={c.text} />
          </p>
        ))}
      </div>
      )}
    </div>
  );
}

const STATUS_STYLE: Record<Status, string> = {
  'on-track': 'bg-[#E6F2EA] text-[#1F7A4D] border-[#B9DCC5]',
  watch: 'bg-brand-soft text-[#8A6A00] border-[#EBD27A]',
  attention: 'bg-[#FBE9E7] text-neg border-[#F1C1BB]',
};
const STATUS_DOT: Record<Status, string> = { 'on-track': '#1F7A4D', watch: '#E0B400', attention: '#B42318' };

export function StatusBadge({ status }: { status?: Status }) {
  if (!status) return <span className="text-[10.5px] text-muted">—</span>;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-px text-[10.5px] font-semibold ${STATUS_STYLE[status]}`}>
      <span aria-hidden className="w-1.5 h-1.5 rounded-full" style={{ background: STATUS_DOT[status] }} />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function StatusLegend({ basis }: { basis: string }) {
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10.5px] text-muted">
      <StatusBadge status="on-track" /> {basis} ≥ 0%
      <StatusBadge status="watch" /> −5% to 0%
      <StatusBadge status="attention" /> below −5%
    </p>
  );
}

/** Rule-based commentary: one paragraph per line, **bold** emphasis. */
const rich = (l: string) => l.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <b key={i} className="text-ink">{part}</b> : <Fragment key={i}>{part}</Fragment>));

/**
 * Generated commentary; **text** is bold. `scope` leads with what the insights
 * cover (the Time Displayed window and its comparison), so a reader knows
 * which months the figures describe.
 */
export function Commentary({ lines, scope }: { lines: string[]; scope?: string }) {
  return (
    <div className="space-y-1.5 text-[12px] leading-relaxed text-gray-700">
      {scope && (
        <p className="rounded border-l-[3px] border-brand bg-soft px-2 py-1 text-[11px] leading-snug text-gray-600">
          <span className="font-semibold text-ink">Covers: </span>
          {rich(scope)}
        </p>
      )}
      {lines.map((l) => (
        <p key={l}>{rich(l)}</p>
      ))}
    </div>
  );
}

/** Loading / error / content for a set of queries. */
export function Guard({ states, children }: { states: DaxState[]; children: ReactNode }) {
  const failed = states.find((s) => s.error);
  if (failed)
    return (
      <p className="text-xs text-red-700 bg-white rounded-lg border border-line p-4">
        {failed.error!.message}{' '}
        <button type="button" onClick={failed.retry} className="underline font-semibold">
          Retry
        </button>
      </p>
    );
  if (states.some((s) => s.loading && !s.rows))
    return (
      <div className="h-64 grid place-items-center">
        <LoadingIndicator />
      </div>
    );
  return <>{children}</>;
}
