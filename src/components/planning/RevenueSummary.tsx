import { Fragment, useMemo } from 'react';

import { useDax } from '@/hooks/useDax';
import { shiftPeriod } from '@/components/planning/VolumeSummary';
import { divisionOf } from '@/services/planning/regions';

const PC = 'DIM_SAP_HIERARCHY_PCDEMO';
const FP = 'DATE_FISCALPERIOD';
const lit = (s: string) => `"${s.replace(/"/g, '""')}"`;
/** Revenue from the P&L: the income statement's Revenues accounts (1REVENUES), actuals in closed periods, sign flipped. */
const REVENUE = `DEFINE MEASURE FACT_SAP_PCA01[_r] = -CALCULATE(SUM(FACT_SAP_PCA01[ACTUAL]), KEEPFILTERS(FACT_SAP_PCA01[Closed Flag] = "1"), KEEPFILTERS(DIM_SAP_HIERARCHY_1INCSTMT[AccountL2Key] = "1REVENUES"))`;

/** Revenue by profit center and fiscal year. */
export const revenueByYearQuery = (pcs: string[], years: number[]) =>
  `${REVENUE}\nEVALUATE SUMMARIZECOLUMNS(${PC}[RPRCTR], ${FP}[FiscalYear], TREATAS({${pcs.map(lit).join(', ')}}, ${PC}[RPRCTR]), TREATAS({${years.join(', ')}}, ${FP}[FiscalYear]), "v", [_r])`;
/** Revenue by profit center over the trailing 12 closed months. */
export const revenueTtmQuery = (pcs: string[], lastClosed: number) => {
  const p = `${FP}[FiscalYearPeriod]`;
  return `${REVENUE}\nEVALUATE SUMMARIZECOLUMNS(${PC}[RPRCTR], TREATAS({${pcs.map(lit).join(', ')}}, ${PC}[RPRCTR]), FILTER(ALL(${p}), VALUE(${p}) > ${shiftPeriod(lastClosed, -12)} && VALUE(${p}) <= ${lastClosed}), "v", [_r])`;
};

const fmt = (v: number | undefined) => (v === undefined ? '–' : Math.round(v).toLocaleString());

/**
 * Up front on Sales Projections: each plant's revenue from the P&L (the ECC Financials Model's income statement
 * Revenues) for the four prior fiscal years, the trailing 12 months and the 3-year average, beside this year's projected
 * revenue (volume × price from the grid). Grouped by division (the profit center roll-up: Emulsion, Asphalt, Polymer)
 * with a subtotal each and a total. A projection 15%+ off the 3-year average is flagged.
 */
export function RevenueSummary({
  plants,
  fiscalYear,
  lastClosed,
  projection,
}: {
  plants: [code: string, name: string][];
  fiscalYear: number;
  lastClosed?: number;
  /** This year's projected revenue by profit center (from the grid). */
  projection: Map<string, number>;
}) {
  const years = useMemo(() => [4, 3, 2, 1].map((k) => fiscalYear - k), [fiscalYear]);
  const codes = plants.map(([c]) => c);
  const yq = useDax(codes.length ? revenueByYearQuery(codes, years) : null);
  const tq = useDax(codes.length && lastClosed ? revenueTtmQuery(codes, lastClosed) : null);

  const rows = useMemo(() => {
    const byYear = new Map<string, number>();
    for (const r of yq.rows ?? []) byYear.set(`${r.RPRCTR}|${r.FiscalYear}`, Number(r.v) || 0);
    const ttm = new Map((tq.rows ?? []).map((r) => [String(r.RPRCTR), Number(r.v) || 0]));
    return plants.map(([code, name]) => {
      const hist = years.map((y) => byYear.get(`${code}|${y}`));
      const last3 = hist.slice(1).filter((v): v is number => v !== undefined);
      return { code, name, division: divisionOf(code), hist, ttm: ttm.get(code), avg3: last3.length ? last3.reduce((a, b) => a + b, 0) / last3.length : undefined, proj: projection.get(code) };
    });
  }, [plants, years, yq.rows, tq.rows, projection]);

  // Division groups (with a subtotal each) and the total.
  const groups = useMemo(() => {
    const m = new Map<string, typeof rows>();
    for (const r of rows) m.set(r.division, [...(m.get(r.division) ?? []), r]);
    return [...m].sort(([a], [b]) => a.localeCompare(b));
  }, [rows]);
  const sum = (list: typeof rows) => ({
    hist: years.map((_, i) => list.reduce((t, r) => t + (r.hist[i] ?? 0), 0)),
    ttm: list.reduce((t, r) => t + (r.ttm ?? 0), 0),
    avg3: list.reduce((t, r) => t + (r.avg3 ?? 0), 0),
    proj: list.reduce((t, r) => t + (r.proj ?? 0), 0),
  });
  const flag = (proj?: number, avg?: number) => (proj && avg ? Math.abs(proj / avg - 1) >= 0.15 : false);
  const pct = (proj?: number, avg?: number) => (proj && avg ? `${proj >= avg ? '+' : '−'}${Math.abs((proj / avg - 1) * 100).toFixed(0)}%` : '');

  if (!plants.length) return null;
  const line = (label: React.ReactNode, v: ReturnType<typeof sum>, cls: string) => (
    <tr className={cls}>
      <td className="px-3 py-1.5">{label}</td>
      {v.hist.map((x, i) => (
        <td key={i} className="px-3 py-1.5 text-right">
          {fmt(x)}
        </td>
      ))}
      <td className="px-3 py-1.5 text-right">{fmt(v.ttm)}</td>
      <td className="px-3 py-1.5 text-right">{fmt(v.avg3)}</td>
      <td className={`px-3 py-1.5 text-right bg-[#FFFBEF] ${flag(v.proj, v.avg3) ? 'text-[#8A5A00] font-semibold' : ''}`}>
        {fmt(v.proj)} <span className="text-[10.5px] text-muted">{pct(v.proj, v.avg3)}</span>
      </td>
    </tr>
  );
  return (
    <section className="bg-white rounded-xl border border-line text-[12px]">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-line">
        <p className="font-semibold text-ink">Summary — Revenue</p>
        <span className="text-muted">From the P&amp;L (income statement Revenues, closed months), beside this year’s projection. 15%+ off the 3-year average is flagged.</span>
        {(yq.loading || tq.loading) && <span className="text-muted">Reading revenue…</span>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full tabular-nums whitespace-nowrap">
          <thead>
            <tr className="text-left text-gray-600 border-b border-line bg-soft/60">
              <th className="px-3 py-2">Division / plant</th>
              {years.map((y) => (
                <th key={y} className="px-3 py-2 text-right">
                  FY{y}
                </th>
              ))}
              <th className="px-3 py-2 text-right">TTM</th>
              <th className="px-3 py-2 text-right">3-yr avg</th>
              <th className="px-3 py-2 text-right bg-[#FFF4D6]">FY{fiscalYear} projection</th>
            </tr>
          </thead>
          <tbody>
            {groups.map(([division, list]) => (
              <Fragment key={division}>
                {list.map((r) =>
                  line(
                    <>
                      <span className="font-mono">{r.code}</span> <span className="text-gray-500">{r.name}</span>
                    </>,
                    { hist: r.hist.map((x) => x ?? 0), ttm: r.ttm ?? 0, avg3: r.avg3 ?? 0, proj: r.proj ?? 0 },
                    'border-b border-line/50'
                  )
                )}
                {line(`${division} Division`, sum(list), 'border-b border-line font-semibold bg-soft/40')}
              </Fragment>
            ))}
            {groups.length > 1 && line('Total', sum(rows), 'font-bold border-t-2 border-line')}
          </tbody>
        </table>
      </div>
    </section>
  );
}
