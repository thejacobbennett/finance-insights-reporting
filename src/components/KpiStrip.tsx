import { MetricLabel } from '@/components/help/MetricInfo';
import { LoadingIndicator } from '@/components/LoadingIndicator';
import { compactCurrency, percent } from '@/lib/format';
import type { KpiDef } from '@/services/financials/dashboards';
import type { DaxRow } from '@/services/financials/runDax';

interface Props {
  kpis: KpiDef[];
  row: DaxRow | undefined;
  loading: boolean;
}

/** Row of KPI cards with the model's variance labels and colors beneath each value. */
export function KpiStrip({ kpis, row, loading }: Props) {
  // Balance Sheet shows eight cards: smaller values, and labels and variance lines wrap rather than being cut off.
  const dense = kpis.length > 5;
  return (
    <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${kpis.length}, minmax(0, 1fr))` }}>
      {kpis.map((k, i) => (
        <div key={k.title} className="bg-white rounded-lg border border-line px-3.5 py-2.5 min-w-0">
          <p data-kpi-label className="flex items-center justify-between gap-1 border-l-[3px] border-brand pl-2 text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted leading-4">
            <span className="flex items-center gap-1.5">
              {loading && <LoadingIndicator label="" />}
              <MetricLabel>{k.title}</MetricLabel>
            </span>
          </p>
          <p className={`mt-1 ${dense ? 'text-[20px]' : 'text-[24px]'} leading-tight font-bold tabular-nums ${isNegative(row?.[`k${i}`]) ? 'text-neg' : 'text-ink'}`}>
            {!row ? <span className="text-gray-300">—</span> : formatValue(row[`k${i}`], k.kind)}
          </p>
          {row && (
            <div className="mt-1 pt-1 border-t border-line space-y-px">
              {k.lines.map((l, j) => {
                const label = row[`k${i}_l${j}`];
                if (label === null || label === undefined) return null;
                const color = row[`k${i}_c${j}`];
                return (
                  <p key={l.prefix} className="flex flex-wrap items-baseline justify-between gap-x-2 text-[10.5px] leading-snug text-muted">
                    <span className="whitespace-nowrap">{l.prefix}</span>
                    <span className="font-semibold tabular-nums whitespace-nowrap" style={{ color: typeof color === 'string' ? color : '#1c1c1c' }}>
                      {String(label)}
                    </span>
                  </p>
                );
              })}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

const isNegative = (v: unknown) => typeof v === 'number' && v < 0;

function formatValue(v: unknown, kind: KpiDef['kind']): string {
  if (v === null || v === undefined) return '—';
  if (typeof v !== 'number') return String(v);
  return kind === 'percent' ? percent(v) : compactCurrency(v);
}
