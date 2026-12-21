import { useDax } from '@/hooks/useDax';
import { money } from '@/services/planning/format';
import type { PlanScope } from '@/services/planning/model';
import { outliers, t12mRevenueQuery } from '@/services/planning/validation';
import { OUTLIER } from '@/services/planning/workflow';

/**
 * "Before you submit": the profit center's full-year plan revenue against its trailing 12 months' actual revenue,
 * with the same thresholds the approvers' validation summary uses — so an outlier is explained by whoever entered it.
 * A warning only; it never stops the submit.
 */
export function UnitCheck({ unit, scope, unitColumn, lastClosed, planRevenue }: { unit: string; scope: PlanScope; unitColumn: string; lastClosed?: number; planRevenue?: number }) {
  const q = useDax(lastClosed ? t12mRevenueQuery(scope, unitColumn, lastClosed) : null);
  if (planRevenue === undefined || !q.rows) return null;
  const t12m = q.rows.reduce((t, r) => t + (typeof r.a === 'number' ? r.a : 0), 0);
  const [o] = outliers(new Map([[unit, planRevenue]]), new Map([[unit, t12m]]));
  const ratio = Math.abs(t12m) >= OUTLIER.minT12m ? planRevenue / t12m : undefined;
  return (
    <p
      role="note"
      className={`rounded-md border px-2.5 py-1.5 text-[11.5px] ${o ? 'border-[#E0B400] bg-[#FFF8DB] text-gray-800' : 'border-line bg-soft/50 text-gray-600'}`}
    >
      <b>Before you submit:</b> full-year revenue {money(planRevenue)} against {money(t12m)} in the last 12 months
      {ratio !== undefined ? ` (${ratio.toFixed(2)}×)` : ''}.{' '}
      {o
        ? o.kind === 'order-of-magnitude'
          ? 'That’s an order-of-magnitude jump — check the volume and price, and say why in the note if it’s right.'
          : o.kind === 'high'
            ? `That’s more than ${OUTLIER.high}× — approvers will see it flagged; say why in the note if it’s right.`
            : `That’s less than 1/${Math.round(1 / OUTLIER.low)} — approvers will see it flagged; say why in the note if it’s right.`
        : 'Within the usual range.'}
    </p>
  );
}
