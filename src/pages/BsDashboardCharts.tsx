import type { Dispatch, SetStateAction } from 'react';

import { HBarChart } from '@/components/charts/HBarChart';
import { TrendLine } from '@/components/charts/TrendLine';
import { ChartCard, SegmentedButtons } from '@/components/ChartCard';
import { useReport } from '@/hooks/ReportContext';
import { useDax } from '@/hooks/useDax';
import { axisLabel, formatKind } from '@/lib/format';
import { filtersFor, valueKindFor, type CrossFilter } from '@/services/financials/crossFilter';
import { bsBarQuery, bsTrendQuery, VIEW_BY_OPTIONS, viewByLabel, viewByTitle } from '@/services/financials/dashboards';

interface Props {
  cross: CrossFilter;
  setCross: Dispatch<SetStateAction<CrossFilter>>;
}

/**
 * Right-hand column of the Balance Sheet Dashboard page. A bar filters the
 * trend and matrix; a matrix row switches both charts from Working Capital to
 * that row (e.g. "Current Ratio by Profit Center"). The trend is hover-only.
 */
export function BsDashboardCharts({ cross, setCross }: Props) {
  const { filters, viewBy, setViewBy } = useReport();
  const bar = useDax(bsBarQuery(filtersFor('bar', filters, cross, viewBy, 'bs'), viewBy));
  const trend = useDax(bsTrendQuery(filtersFor('trend', filters, cross, viewBy, 'bs')));
  const fmt = (v: number) => formatKind(valueKindFor('bs', cross), v);
  const axisFmt = (v: number) => axisLabel(valueKindFor('bs', cross), v);

  const bars = (bar.rows ?? [])
    .filter((r) => typeof r.v === 'number')
    .map((r) => ({ label: viewByLabel(viewBy, r), value: r.v as number }))
    .sort((a, b) => b.value - a.value);
  const trendRows = (trend.rows ?? []).filter((r) => r.cur !== null);

  return (
    <>
      <div className="flex">
        <SegmentedButtons label="View By" options={VIEW_BY_OPTIONS} value={viewBy} onChange={setViewBy} />
      </div>
      <ChartCard title={viewByTitle(bar.rows?.[0]?.title, viewBy) ?? `Working Capital by ${viewBy}`} state={bar}>
        <HBarChart
          bars={bars}
          format={fmt}
          selected={cross.category}
          onSelect={(category) => setCross((c) => ({ ...c, category }))}
        />
      </ChartCard>
      <ChartCard title={String(trendRows[0]?.title ?? 'Working Capital Balance - 12 Mth Trend')} state={trend}>
        <TrendLine
          fit
          format={fmt}
          axisFormat={axisFmt}
          labels={trendRows.map((r) => String(r.YearPeriod))}
          series={[{ name: 'Curr R12', color: '#637587', values: trendRows.map((r) => r.cur as number | null) }]}
        />
      </ChartCard>
    </>
  );
}
