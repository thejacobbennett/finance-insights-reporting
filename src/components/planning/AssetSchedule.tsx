import { Fragment, useMemo, useState } from 'react';

import { FilterBar, FilterField, filterSelectCls } from '@/components/planning/BudgetChrome';
import type { DepreciationAsset } from '@/services/planning/depreciation';

const amt = (v: number) => v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sumOf = (list: DepreciationAsset[]) => list.reduce((t, a) => t.map((x, i) => x + a.values[i]), Array.from({ length: 12 }, () => 0));
const total = (list: DepreciationAsset[], k: 'acquisition' | 'accumulated') => list.reduce((t, a) => t + (a[k] ?? 0), 0);

/** The fiscal year's months as SAP labels them: 07/2026 … 06/2027 for FY2027 (July starts the year). */
const monthLabels = (fy: number) => Array.from({ length: 12 }, (_, i) => (i < 6 ? `${String(i + 7).padStart(2, '0')}/${fy - 1}` : `${String(i - 5).padStart(2, '0')}/${fy}`));

type SortKey = 'companyCode' | 'costCenter' | 'assetClass' | 'asset';
const SORTS: { key: SortKey; label: string }[] = [
  { key: 'companyCode', label: 'Company' },
  { key: 'costCenter', label: 'Cost Center' },
  { key: 'assetClass', label: 'Asset Class' },
  { key: 'asset', label: 'Object' },
];

/**
 * The depreciation schedule asset by asset, laid out like SAP's export and the prototype: Company and Cost Center
 * filters, a record count and search, sortable columns (Company, Cost Center, Asset Class, Object), Acquisition and
 * Accumulated Depr. as exported, then each month (MM/YYYY), with a subtotal row per asset class and per cost center.
 * Monthly amounts in the app's sign (expense negative).
 */
export function AssetSchedule({ assets, title, fiscalYear }: { assets: DepreciationAsset[]; title: string; fiscalYear: number }) {
  const companies = useMemo(() => [...new Set(assets.map((a) => a.companyCode))].sort(), [assets]);
  const centers = useMemo(() => [...new Set(assets.map((a) => a.costCenter))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), [assets]);
  const [company, setCompany] = useState('');
  const [center, setCenter] = useState('');
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState({ company: '', center: '' });
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'costCenter', dir: 1 });
  const months = monthLabels(fiscalYear);
  const hasAcq = assets.some((a) => a.acquisition !== undefined);
  const hasAcc = assets.some((a) => a.accumulated !== undefined);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets.filter(
      (a) =>
        (!applied.company || a.companyCode === applied.company) &&
        (!applied.center || a.costCenter === applied.center) &&
        (!q || `${a.costCenter} ${a.assetClass} ${a.asset} ${a.profitCenter}`.toLowerCase().includes(q))
    );
  }, [assets, applied, search]);

  // Sorted by the chosen column; subtotals follow each cost center's and asset class's rows.
  const groups = useMemo(() => {
    const cmp = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true }) * sort.dir;
    const sorted = [...rows].sort((a, b) => cmp(a[sort.key], b[sort.key]) || a.costCenter.localeCompare(b.costCenter, undefined, { numeric: true }) || a.assetClass.localeCompare(b.assetClass) || a.asset.localeCompare(b.asset));
    const m = new Map<string, Map<string, DepreciationAsset[]>>();
    for (const a of sorted) {
      const cc = m.get(a.costCenter) ?? new Map<string, DepreciationAsset[]>();
      cc.set(a.assetClass, [...(cc.get(a.assetClass) ?? []), a]);
      m.set(a.costCenter, cc);
    }
    return [...m];
  }, [rows, sort]);
  const shownGroups = groups.slice(0, 60);

  const cells = (list: DepreciationAsset[], v: number[]) => (
    <>
      {hasAcq && <td className="px-2 py-1.5 text-right">{amt(total(list, 'acquisition'))}</td>}
      {hasAcc && <td className="px-2 py-1.5 text-right">{amt(total(list, 'accumulated'))}</td>}
      {v.map((x, i) => (
        <td key={i} className={`px-2 py-1.5 text-right ${x < 0 ? '' : 'text-gray-500'}`}>
          {amt(x)}
        </td>
      ))}
      <td className="px-2 py-1.5 text-right font-semibold">{amt(v.reduce((a, b) => a + b, 0))}</td>
    </>
  );
  const sortBy = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 }));

  return (
    <>
      <FilterBar onApply={() => setApplied({ company, center })}>
        <FilterField label="Company">
          <select className={filterSelectCls} value={company} onChange={(e) => setCompany(e.target.value)}>
            <option value="">All companies</option>
            {companies.map((c) => (
              <option key={c} value={c}>
                {c || '(blank)'}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Cost Center">
          <select className={filterSelectCls} value={center} onChange={(e) => setCenter(e.target.value)}>
            <option value="">All cost centers</option>
            {centers.map((c) => (
              <option key={c} value={c}>
                {c} → P0{c}
              </option>
            ))}
          </select>
        </FilterField>
      </FilterBar>

      <section id="dep-schedule" className="scroll-mt-4 bg-white rounded-xl border border-line text-[12px]">
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-line">
          <p className="font-semibold text-ink">{title}</p>
          <span className="text-muted">
            {rows.length.toLocaleString()} records · FY{fiscalYear}
          </span>
          <label className="ml-auto inline-flex items-center gap-2 text-gray-600">
            Search
            <input value={search} onChange={(e) => setSearch(e.target.value)} className="h-8 w-48 rounded-lg border border-line px-2 text-ink" />
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full tabular-nums whitespace-nowrap">
            <thead>
              <tr className="text-left text-gray-600 border-b border-line bg-soft/60">
                {SORTS.map((s) => (
                  <th key={s.key} className="px-3 py-2" aria-sort={sort.key === s.key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                    <button type="button" onClick={() => sortBy(s.key)} className="inline-flex items-center gap-1 font-semibold hover:text-ink">
                      {s.label}
                      <span aria-hidden className={sort.key === s.key ? 'text-ink' : 'text-gray-300'}>
                        {sort.key === s.key && sort.dir === -1 ? '▼' : '▲'}
                      </span>
                    </button>
                  </th>
                ))}
                {hasAcq && <th className="px-2 py-2 text-right">Acquisition</th>}
                {hasAcc && <th className="px-2 py-2 text-right">Accumulated Depr.</th>}
                {months.map((m) => (
                  <th key={m} className="px-2 py-2 text-right">
                    {m}
                  </th>
                ))}
                <th className="px-2 py-2 text-right">FY</th>
              </tr>
            </thead>
            <tbody>
              {shownGroups.map(([cc, classes]) => (
                <Fragment key={cc}>
                  {[...classes].map(([cls, list]) => (
                    <Fragment key={cls}>
                      {list.map((a) => (
                        <tr key={`${a.companyCode}-${a.asset}`} className="border-b border-line/50">
                          <td className="px-3 py-1.5">
                            <span className="rounded bg-soft px-1.5 py-0.5 text-[11px]">{a.companyCode || '—'}</span>
                          </td>
                          <td className="px-3 py-1.5 font-mono">{a.costCenter}</td>
                          <td className="px-3 py-1.5 font-mono">{a.assetClass}</td>
                          <td className="px-3 py-1.5 font-mono">{a.asset}</td>
                          {cells([a], a.values)}
                        </tr>
                      ))}
                      <tr className="border-b border-line/50 font-semibold bg-soft/40">
                        <td className="px-3 py-1.5">
                          <span className="rounded bg-soft px-1.5 py-0.5 text-[11px]">{list[0]?.companyCode || '—'}</span>
                        </td>
                        <td className="px-3 py-1.5 font-mono">{cc}</td>
                        <td className="px-3 py-1.5 font-mono">{cls}</td>
                        <td className="px-3 py-1.5" />
                        {cells(list, sumOf(list))}
                      </tr>
                    </Fragment>
                  ))}
                  <tr className="border-b-2 border-line font-bold">
                    <td className="px-3 py-1.5" />
                    <td className="px-3 py-1.5 font-mono">{cc}</td>
                    <td className="px-3 py-1.5" colSpan={2}>
                      Cost center total → P0{cc}
                    </td>
                    {cells([...classes.values()].flat(), sumOf([...classes.values()].flat()))}
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {groups.length > shownGroups.length && (
          <p className="px-4 py-2 text-muted">
            Showing the first {shownGroups.length} of {groups.length} cost centers — filter or search to narrow it down.
          </p>
        )}
      </section>
    </>
  );
}
