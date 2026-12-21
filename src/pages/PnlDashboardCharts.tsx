import type { Dispatch, SetStateAction } from 'react';

import { HBarChart } from '@/components/charts/HBarChart';
import { TrendLine } from '@/components/charts/TrendLine';
import { Waterfall } from '@/components/charts/Waterfall';
import { ChartCard, SegmentedButtons } from '@/components/ChartCard';
import { useReport } from '@/hooks/ReportContext';
import { useDax } from '@/hooks/useDax';
import { axisLabel, formatKind } from '@/lib/format';
import { ACCOUNT_SLICES, accountFor, filtersFor, valueKindFor, type CrossFilter } from '@/services/financials/crossFilter';
import {
  pnlBarQuery,
  pnlTrendQuery,
  pnlWaterfallQuery,
  TIME_OPTIONS,
  VIEW_BY_OPTIONS,
  viewByLabel,
  viewByTitle,
  waterfallSteps,
} from '@/services/financials/dashboards';

interface Props {
  cross: CrossFilter;
  setCross: Dispatch<SetStateAction<CrossFilter>>;
}

/**
 * Right-hand column of the P&L Dashboard page. A bar filters the trend,
 * waterfall and matrix; a waterfall step or a matrix row sets the account the
 * bar and trend show. The trend itself is hover-only.
 */
export function PnlDashboardCharts({ cross, setCross }: Props) {
  const { filters, time, setTime, viewBy, setViewBy } = useReport();
  const forVisual = (v: 'bar' | 'trend' | 'waterfall') => filtersFor(v, filters, cross, viewBy, 'pnl');
  const account = accountFor(cross);
  const fmt = (v: number) => formatKind(valueKindFor('pnl', cross), v);
  const axisFmt = (v: number) => axisLabel(valueKindFor('pnl', cross), v);

  const bar = useDax(pnlBarQuery(forVisual('bar'), time, viewBy, account));
  const waterfall = useDax(pnlWaterfallQuery(forVisual('waterfall'), time));
  const trend = useDax(pnlTrendQuery(forVisual('trend'), time, account));

  const bars = (bar.rows ?? [])
    .filter((r) => typeof r.v === 'number')
    .map((r) => ({ label: viewByLabel(viewBy, r), value: r.v as number }))
    .sort((a, b) => b.value - a.value);

  // Account steps with running subtotals (Gross Profit, EBITDA, Operating Income, …) as total bars.
  const steps = waterfallSteps(
    Object.fromEntries((waterfall.rows ?? []).map((r) => [String(r.AccountTypeName), Number(r.v ?? 0)])),
    Number(waterfall.rows?.find((r) => r.AccountTypeName === 'Expenses')?.da ?? 0)
  );

  const trendRows = (trend.rows ?? []).filter((r) => r.cur !== null);
  const set = (key: keyof CrossFilter) => (value: string | undefined) => setCross((c) => ({ ...c, [key]: value }));
  const subject = cross.row?.[cross.row.length - 1] ?? account ?? '';
  // A waterfall slice (e.g. "Expenses excl. D&A") isn't a model account, so the model's titles would say "Expenses".
  const slice = !cross.row && cross.account && ACCOUNT_SLICES[cross.account] ? cross.account : undefined;

  return (
    <>
      <div className="flex flex-wrap gap-3">
        <SegmentedButtons label="Time Displayed" options={TIME_OPTIONS} value={time} onChange={setTime} />
        <SegmentedButtons label="View By" options={VIEW_BY_OPTIONS} value={viewBy} onChange={setViewBy} />
      </div>
      <ChartCard title={slice ? `${time} ${slice} by ${viewBy}` : viewByTitle(bar.rows?.[0]?.title, viewBy) ?? `${time} ${subject} by ${viewBy}`} state={bar}>
        <HBarChart bars={bars} format={fmt} selected={cross.category} onSelect={set('category')} />
      </ChartCard>
      <ChartCard title={`${time} P&L Waterfall`} state={waterfall}>
        <Waterfall steps={steps} selected={cross.account} onSelect={set('account')} />
      </ChartCard>
      <ChartCard title={slice ? `${slice} 12 Month Trend` : String(trendRows[0]?.title ?? `${subject} 12 Month Trend`)} state={trend}>
        <TrendLine
          format={fmt}
          axisFormat={axisFmt}
          labels={trendRows.map((r) => String(r.YearPeriod))}
          series={[
            { name: 'Current Yr', color: '#3A506B', values: trendRows.map((r) => r.cur as number | null) },
            { name: 'Prior Yr', color: '#B3B2AC', values: trendRows.map((r) => r.ly as number | null) },
            { name: 'Plan', color: '#C25C5C', dashed: true, values: trendRows.map((r) => r.pln as number | null) },
          ]}
        />
      </ChartCard>
    </>
  );
}
