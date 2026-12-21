import { useMemo } from 'react';

import { useDax } from '@/hooks/useDax';

const PC = 'DIM_SAP_HIERARCHY_PCDEMO';
const FP = 'DATE_FISCALPERIOD';
const lit = (s: string) => `"${s.replace(/"/g, '""')}"`;

/** A fiscal period key (2027003) moved by n months. */
export function shiftPeriod(key: number, n: number): number {
  const y = Math.floor(key / 1000);
  const idx = y * 12 + ((key % 1000) - 1) + n;
  return Math.floor(idx / 12) * 1000 + (idx % 12) + 1;
}

/** Volume by profit center and fiscal year, from the model's sales orders (tons or gallons). */
export const volumeYearsQuery = (pcs: string[], years: number[], unit: 'TON' | 'GAL') =>
  `EVALUATE SUMMARIZECOLUMNS(${PC}[RPRCTR], ${FP}[FiscalYear], TREATAS({${pcs.map(lit).join(', ')}}, ${PC}[RPRCTR]), TREATAS({${years.join(', ')}}, ${FP}[FiscalYear]), "v", SUM(FACT_SALES_ORDER_SUMMARY[${unit === 'TON' ? 'Total QTY Short Ton' : 'Total QTY Gallons'}]))`;

/** Volume by profit center over the trailing 12 closed months. */
export const volumeTtmQuery = (pcs: string[], lastClosed: number, unit: 'TON' | 'GAL') => {
  const p = `${FP}[FiscalYearPeriod]`;
  return `EVALUATE SUMMARIZECOLUMNS(${PC}[RPRCTR], TREATAS({${pcs.map(lit).join(', ')}}, ${PC}[RPRCTR]), FILTER(ALL(${p}), VALUE(${p}) > ${shiftPeriod(lastClosed, -12)} && VALUE(${p}) <= ${lastClosed}), "v", SUM(FACT_SALES_ORDER_SUMMARY[${
    unit === 'TON' ? 'Total QTY Short Ton' : 'Total QTY Gallons'
  }]))`;
};

/** Volume and sales (no freight) by profit center over the trailing 12 closed months: average selling price = s ÷ q. */
export const priceTtmQuery = (pcs: string[], lastClosed: number, unit: 'TON' | 'GAL') => {
  const p = `${FP}[FiscalYearPeriod]`;
  return `EVALUATE SUMMARIZECOLUMNS(${PC}[RPRCTR], TREATAS({${pcs.map(lit).join(', ')}}, ${PC}[RPRCTR]), FILTER(ALL(${p}), VALUE(${p}) > ${shiftPeriod(lastClosed, -12)} && VALUE(${p}) <= ${lastClosed}), "q", SUM(FACT_SALES_ORDER_SUMMARY[${
    unit === 'TON' ? 'Total QTY Short Ton' : 'Total QTY Gallons'
  }]), "s", SUM(FACT_SALES_ORDER_SUMMARY[Total Sales No Freight Amt]))`;
};

/** Volume and sales (no freight) by profit center and fiscal year: average selling price = s ÷ q. */
export const priceYearsQuery = (pcs: string[], years: number[], unit: 'TON' | 'GAL') =>
  `EVALUATE SUMMARIZECOLUMNS(${PC}[RPRCTR], ${FP}[FiscalYear], TREATAS({${pcs.map(lit).join(', ')}}, ${PC}[RPRCTR]), TREATAS({${years.join(', ')}}, ${FP}[FiscalYear]), "q", SUM(FACT_SALES_ORDER_SUMMARY[${
    unit === 'TON' ? 'Total QTY Short Ton' : 'Total QTY Gallons'
  }]), "s", SUM(FACT_SALES_ORDER_SUMMARY[Total Sales No Freight Amt]))`;

/** Each plant's trailing-12-month average selling price per ton / gallon (plants with no volume left out). */
export function priceByPc(rows: Record<string, unknown>[] | undefined): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows ?? []) {
    const q = Number(r.q) || 0;
    const s = Number(r.s) || 0;
    if (q > 0 && s > 0) m.set(String(r.RPRCTR), Math.round((s / q) * 100) / 100);
  }
  return m;
}

const fmt = (v: number | undefined) => (v === undefined ? '–' : Math.round(v).toLocaleString());

/**
 * The summary up front (as the projection forms' Summary tab): each plant's volume for the four prior fiscal years,
 * the trailing 12 months and a 3-year average — read from the model's sales orders — beside this year's projection
 * from the grid below, so the projection can be judged against history before it's submitted.
 */
export function VolumeSummary({
  plants,
  division,
  fiscalYear,
  lastClosed,
  unit,
  projection,
  prices,
}: {
  /** [profit center code, name] */
  plants: [string, string][];
  division: string;
  fiscalYear: number;
  lastClosed?: number;
  unit: 'TON' | 'GAL';
  /** This year's projected volume by profit center (from the grid). */
  projection: Map<string, number>;
  /** Trailing-12-month average selling price by profit center (the starting prices). */
  prices?: Map<string, number>;
}) {
  const years = useMemo(() => [4, 3, 2, 1].map((k) => fiscalYear - k), [fiscalYear]);
  const codes = plants.map(([c]) => c);
  const hist = useDax(codes.length ? volumeYearsQuery(codes, years, unit) : null);
  const ttm = useDax(codes.length && lastClosed ? volumeTtmQuery(codes, lastClosed, unit) : null);
  const byYear = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of hist.rows ?? []) m.set(`${String(r.RPRCTR)}|${Number(r.FiscalYear)}`, Number(r.v) || 0);
    return m;
  }, [hist.rows]);
  const ttmBy = useMemo(() => new Map((ttm.rows ?? []).map((r) => [String(r.RPRCTR), Number(r.v) || 0])), [ttm.rows]);

  const rows = plants
    .map(([code, name]) => {
      const h = years.map((y) => byYear.get(`${code}|${y}`));
      const last3 = h.slice(1).filter((v): v is number => v !== undefined);
      return { code, name, h, ttm: ttmBy.get(code), avg3: last3.length ? last3.reduce((a, b) => a + b, 0) / last3.length : undefined, proj: projection.get(code) };
    })
    // Plants with any history or a projection (the rest would be blank rows).
    .filter((r) => r.h.some((v) => v) || r.ttm || r.proj);
  const total = (f: (r: (typeof rows)[number]) => number | undefined) => rows.reduce((a, r) => a + (f(r) ?? 0), 0);
  const unitLabel = unit === 'TON' ? 'tons' : 'gallons';

  return (
    <section aria-label="Volume summary" className="bg-white rounded-xl border border-line text-[12px]">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-line">
        <p className="font-semibold text-ink">
          Summary — volumes <span className="font-normal text-muted">({unitLabel})</span>
        </p>
        <span className="text-muted">History and TTM from sales orders in the model; the projection is what’s entered below.</span>
        {(hist.loading || ttm.loading) && <span className="text-muted">Reading history…</span>}
      </div>
      {!rows.length && !hist.loading ? (
        <p className="px-4 py-3 text-muted">No {division.toLowerCase()} volume history or projections for these plants.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full tabular-nums whitespace-nowrap">
            <thead>
              <tr className="text-left text-gray-600 border-b border-line">
                <th className="px-3 py-2">Plant</th>
                <th className="px-3 py-2">PC</th>
                <th className="px-3 py-2">Division</th>
                {years.map((y) => (
                  <th key={y} className="px-3 py-2 text-right">
                    FY{y}
                  </th>
                ))}
                <th className="px-3 py-2 text-right bg-[#FFF8E6]">TTM</th>
                <th className="px-3 py-2 text-right bg-[#FFF8E6]">3-yr avg</th>
                <th className="px-3 py-2 text-right bg-[#FFF8E6]" title="Sales (no freight) ÷ volume over the trailing 12 months: the starting price">TTM avg price</th>
                <th className="px-3 py-2 text-right bg-[#FFF4D6] font-bold text-ink">FY{fiscalYear} projection</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const off = r.avg3 && r.proj !== undefined ? (r.proj - r.avg3) / r.avg3 : undefined;
                return (
                  <tr key={r.code} className="border-b border-line/60">
                    <td className="px-3 py-1.5 font-semibold text-ink">{r.name.replace(/\s*:\s*P\d+\s*$/i, '')}</td>
                    <td className="px-3 py-1.5 font-mono text-gray-600">{r.code}</td>
                    <td className="px-3 py-1.5 text-gray-600">{division}</td>
                    {r.h.map((v, i) => (
                      <td key={i} className="px-3 py-1.5 text-right">
                        {fmt(v)}
                      </td>
                    ))}
                    <td className="px-3 py-1.5 text-right bg-[#FFFBEF]">{fmt(r.ttm)}</td>
                    <td className="px-3 py-1.5 text-right bg-[#FFFBEF]">{fmt(r.avg3)}</td>
                    <td className="px-3 py-1.5 text-right bg-[#FFFBEF]">{prices?.get(r.code) !== undefined ? `$${prices.get(r.code)!.toFixed(2)}` : '–'}</td>
                    <td className="px-3 py-1.5 text-right font-bold text-ink bg-[#FFF8E6]" title={off !== undefined ? `${off >= 0 ? '+' : ''}${(off * 100).toFixed(1)}% vs the 3-year average` : undefined}>
                      {fmt(r.proj)}
                      {off !== undefined && Math.abs(off) >= 0.15 && <span className={`ml-1.5 text-[10.5px] font-semibold ${off > 0 ? 'text-[#2F5E3E]' : 'text-[#9B2C2C]'}`}>{off > 0 ? '▲' : '▼'}</span>}
                    </td>
                  </tr>
                );
              })}
              <tr className="font-bold text-ink bg-[#EAF1FA]/60">
                <td className="px-3 py-1.5" colSpan={3}>
                  Total
                </td>
                {years.map((_, i) => (
                  <td key={i} className="px-3 py-1.5 text-right">
                    {fmt(total((r) => r.h[i]))}
                  </td>
                ))}
                <td className="px-3 py-1.5 text-right">{fmt(total((r) => r.ttm))}</td>
                <td className="px-3 py-1.5 text-right">{fmt(total((r) => r.avg3))}</td>
                <td />
                <td className="px-3 py-1.5 text-right">{fmt(total((r) => r.proj))}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
