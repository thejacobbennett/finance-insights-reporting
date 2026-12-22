import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { PLANNING_HELP } from '@/components/help/planningDefinitions';
import { FilterBar, FilterField, filterSelectCls } from '@/components/planning/BudgetChrome';
import { Busy, Notice, PlanningShell } from '@/components/planning/ui';
import { usePlanList } from '@/hooks/PlanningContext';
import { useDax } from '@/hooks/useDax';
import { RevenueSummary } from '@/components/planning/RevenueSummary';
import { priceByPc, priceTtmQuery } from '@/components/planning/VolumeSummary';
import { useWorkflow } from '@/hooks/useWorkflow';
import { profitCenterMapQuery } from '@/services/planning/detail';
import type { DriverUploadRec, PriceRow, ProductDef, VolumeRow } from '@/services/planning/drivers';
import { newId } from '@/services/planning/model';
import { salesGrid, salesKey, salesUploads, type SalesRow } from '@/services/planning/salesEntry';

const MONTHS = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
/** A product's tab: its product line in the product map (any business's lines, not a fixed list). */
const lineOf = (p: Pick<ProductDef, 'productLine'>) => p.productLine?.trim() || 'Other products';
const inCls = 'w-[76px] h-8 rounded-md border border-line bg-white px-1.5 text-right tabular-nums text-[12px] focus:border-ink focus:outline-none';
const fmt = (v: number) => Math.round(v).toLocaleString();

interface Base {
  volume?: DriverUploadRec;
  price?: DriverUploadRec;
  volumeRows: VolumeRow[];
  priceRows: PriceRow[];
}

/**
 * Sales Projections (as in the prototype): volume and sell price per plant × product × month on product tabs, with
 * revenue worked out. Starts from the year's current volume file and price deck and saves back to them, so Volume &
 * Price review and publishing carry on as before.
 */
/**
 * `focus`: Sales projections shows volume, price and revenue together; Volume projection and Price projection (the
 * left nav's on-screen entry for each) show only that measure. All three save to the same volume file and price deck.
 */
export function SalesProjectionsPage({ focus = 'both' }: { focus?: 'both' | 'volume' | 'price' } = {}) {
  const pageTitle = focus === 'volume' ? 'Volume Projection' : focus === 'price' ? 'Price Projection' : 'Sales Projections';
  // Sales projections opens on All: every product's revenue $ by month (one measure, so no units); the product tabs
  // are where volume and price are entered.
  const [tab, setTab] = useState<string>(focus === 'both' ? 'all' : '');
  const all = tab === 'all';
  const showVol = !all && focus !== 'price';
  const showPrice = !all && focus !== 'volume';
  const showRev = all || focus === 'both';
  const perMonth = Number(showVol) + Number(showPrice) + Number(showRev);
  const { store, user } = usePlanList();
  const wf = useWorkflow();
  const fy = wf.cycle?.fiscalYear;
  const pcQ = useDax(profitCenterMapQuery());
  const [products, setProducts] = useState<ProductDef[]>();
  const [base, setBase] = useState<Base>();
  const [grid, setGrid] = useState<SalesRow[]>([]);
  const [dirty, setDirty] = useState(false);
  const [company, setCompany] = useState('');
  const [plant, setPlant] = useState('');
  const [applied, setApplied] = useState({ company: '', plant: '' });
  const [adding, setAdding] = useState({ pc: '', product: '' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const [busy, setBusy] = useState<string>();

  useEffect(() => {
    if (!fy) return;
    let live = true;
    (async () => {
      const [prods, uploads] = await Promise.all([store.listProducts(), store.listUploads()]);
      const cur = (kind: 'volume' | 'price') => uploads.find((u) => u.kind === kind && u.fiscalYear === fy && u.status === 'current');
      const volume = cur('volume');
      const price = cur('price');
      const [volumeRows, priceRows] = await Promise.all([volume ? store.getVolumeRows(volume.id) : [], price ? store.getPriceRows(price.id) : []]);
      if (!live) return;
      setProducts(prods.filter((p) => p.active));
      setBase({ volume, price, volumeRows, priceRows });
      const g = salesGrid(volumeRows, priceRows);
      setGrid(g);
      const co = g[0]?.companyCode ?? '165';
      setCompany(co);
      setApplied({ company: co, plant: '' });
    })().catch((e) => live && setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }));
    return () => {
      live = false;
    };
  }, [store, fy]);

  const productBy = useMemo(() => new Map((products ?? []).map((p) => [p.productCode.toUpperCase(), p])), [products]);
  const pcNames = useMemo(() => new Map((pcQ.rows ?? []).map((r) => [String(r.RPRCTR ?? ''), String(r.ProfitCenter ?? '')])), [pcQ.rows]);
  // Tabs: one per product line in the product map (the volume / price pages open on the first).
  const lines = useMemo(() => [...new Set((products ?? []).map(lineOf))].sort(), [products]);
  useEffect(() => {
    if (!all && lines.length && !lines.includes(tab)) setTab(lines[0]);
  }, [lines, tab, all]);
  const tabProducts = (products ?? []).filter((p) => all || lineOf(p) === tab);
  // Plants: the selected company's profit centers (the model's profit center hierarchy names the company), plus any on the grid.
  const pcCompany = useMemo(() => new Map((pcQ.rows ?? []).map((r) => [String(r.RPRCTR ?? ''), String(r.ProfitCenterL2 ?? '')])), [pcQ.rows]);
  const tabPcs = useMemo(() => {
    const onGrid = new Set(grid.filter((g) => g.companyCode === applied.company && tabProducts.some((p) => p.productCode.toUpperCase() === g.productCode)).map((g) => g.profitCenter));
    return [...pcNames].filter(([pc]) => onGrid.has(pc) || (!!applied.company && (pcCompany.get(pc) ?? '').includes(applied.company))).sort(([a], [b]) => a.localeCompare(b));
  }, [pcNames, pcCompany, grid, applied.company, tab, products]); // eslint-disable-line react-hooks/exhaustive-deps
  // The tab's unit: its products' unit of measure when they share one.
  const uoms = [...new Set(tabProducts.map((p) => p.baseUom.toUpperCase()))];
  const unitKey = uoms.length === 1 && (uoms[0] === 'TON' || uoms[0] === 'GAL') ? (uoms[0] as 'TON' | 'GAL') : undefined;
  // Starting prices: each plant's average selling price (sales without freight ÷ volume) over the trailing 12 months.
  const priceQ = useDax(!all && unitKey && tabPcs.length && wf.lastClosed ? priceTtmQuery(tabPcs.map(([c]) => c), wf.lastClosed, unitKey) : null);
  const startPrices = useMemo(() => priceByPc(priceQ.rows), [priceQ.rows]);
  /** Sets every empty month's price on the rows shown to that plant's starting price (typed prices stay). */
  const fillPrices = () => {
    setGrid((list) =>
      list.map((r) => {
        const sp = startPrices.get(r.profitCenter);
        if (sp === undefined || !rows.some((x) => salesKey(x) === salesKey(r))) return r;
        const price = r.price.map((v) => (v === null || v === undefined ? sp : v));
        return { ...r, price };
      })
    );
    setDirty(true);
    setMsg({ ok: true, text: 'Empty prices filled from each plant’s average over the last 12 months — change any of them before you submit.' });
  };
  const companies = useMemo(() => [...new Set([...grid.map((g) => g.companyCode), company].filter(Boolean))].sort(), [grid, company]);
  const rows = grid.filter((g) => {
    const p = productBy.get(g.productCode);
    return p && (all || lineOf(p) === tab) && g.companyCode === applied.company && (!applied.plant || g.profitCenter === applied.plant);
  });

  // Projected revenue (volume × price) by plant on this tab, for the summary (all the company's rows, not just the filtered plant).
  const revenueByPc = useMemo(() => {
    const m = new Map<string, number>();
    for (const g of grid) {
      const p = productBy.get(g.productCode);
      if (!p || (!all && lineOf(p) !== tab) || g.companyCode !== applied.company) continue;
      m.set(g.profitCenter, (m.get(g.profitCenter) ?? 0) + g.volume.reduce((a, v, i) => a + (v || 0) * (g.price[i] ?? 0), 0));
    }
    return m;
  }, [grid, productBy, tab, all, applied.company]);

  const edit = (k: string, f: (r: SalesRow) => SalesRow) => {
    setGrid((list) => list.map((r) => (salesKey(r) === k ? f(r) : r)));
    setDirty(true);
  };
  const addRow = () => {
    const p = productBy.get(adding.product.toUpperCase());
    if (!adding.pc || !p) return;
    const row: SalesRow = { companyCode: applied.company, profitCenter: adding.pc, productCode: p.productCode.toUpperCase(), uom: p.baseUom, volume: Array(12).fill(0), price: Array(12).fill(startPrices.get(adding.pc) ?? null) };
    if (grid.some((g) => salesKey(g) === salesKey(row))) return setMsg({ ok: false, text: 'That plant and product is already on the grid.' });
    setGrid((g) => [...g, row]);
    setDirty(true);
  };

  const submit = async () => {
    if (!fy || !base) return;
    const out = salesUploads(grid, base.volumeRows, base.priceRows);
    const stamp = new Date().toISOString();
    const rec = (kind: 'volume' | 'price', was: DriverUploadRec | undefined, n: number, companies: string): DriverUploadRec => ({
      id: newId(),
      kind,
      fiscalYear: fy,
      versionName: was?.versionName ?? `FY${fy} Sales Projections`,
      fileName: 'On-screen entry (Sales Projections)',
      rowCount: n,
      status: 'current',
      companies,
      uploadedBy: user,
      uploadedAt: stamp,
    });
    setBusy('Saving the projections…');
    try {
      const vc = [...new Set(out.volume.map((r) => r.companyCode))].sort().join(', ');
      const pc = [...new Set(out.prices.map((r) => r.companyCode))].sort().join(', ');
      const v = rec('volume', base.volume, out.volume.length, vc);
      const p = rec('price', base.price, out.prices.length, pc);
      await store.saveUpload(v, out.volume, setBusy);
      await store.saveUpload(p, out.prices, setBusy);
      setBase({ volume: v, price: p, volumeRows: out.volume, priceRows: out.prices });
      setDirty(false);
      setMsg({ ok: true, text: 'Submitted. Review and publish them on Volume & Price so masters pick them up.' });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(undefined);
    }
  };

  if (!fy)
    return (
      <PlanningShell title={pageTitle} help={PLANNING_HELP}>
        <Notice title="No open planning cycle">Sales projections are entered for a planning cycle. Open one in Planning Cycles first.</Notice>
      </PlanningShell>
    );

  const tabInfo = all ? { label: 'All products', uom: '$' } : { label: tab, uom: uoms.length === 1 ? uoms[0].toLowerCase() : 'mixed units' };
  const unit = tabInfo.uom;
  const closed = wf.cycle?.status === 'closed';
  // All (revenue $) comes first, on Sales projections only.
  const tabs: { key: string; label: string }[] = [...(focus === 'both' ? [{ key: 'all', label: 'All' }] : []), ...lines.map((l) => ({ key: l, label: l }))];

  return (
    <PlanningShell title={pageTitle} help={PLANNING_HELP}>
      <nav aria-label="Product" className="flex gap-6 border-b border-line text-[13px]">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`-mb-px pb-2 pt-1 border-b-[3px] ${tab === t.key ? 'border-ink font-bold text-ink' : 'border-transparent text-gray-600 hover:text-ink'}`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <FilterBar onApply={() => setApplied({ company, plant })}>
        <FilterField label="Company">
          <select className={filterSelectCls} value={company} onChange={(e) => setCompany(e.target.value)}>
            {companies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Plant">
          <select className={`${filterSelectCls} min-w-[16rem]`} value={plant} onChange={(e) => setPlant(e.target.value)}>
            <option value="">All plants</option>
            {tabPcs.map(([code, name]) => (
              <option key={code} value={code}>
                {code} — {name}
              </option>
            ))}
          </select>
        </FilterField>
      </FilterBar>

      {/* Up front, on Sales projections only: revenue from the P&L by plant and division beside this year's projection. */}
      {focus === 'both' && products && base && fy && (
        <RevenueSummary plants={tabPcs.filter(([code]) => !applied.plant || code === applied.plant)} fiscalYear={fy} lastClosed={wf.lastClosed} projection={revenueByPc} />
      )}
      {!products || !base ? (
        <Busy label="Reading the volume file and price deck…" />
      ) : !products.length ? (
        <Notice title="No products yet">
          Sales projections are by product. Set up the product map on{' '}
          <Link to="/planning/drivers" className="underline">
            Volume &amp; Price
          </Link>{' '}
          first.
        </Notice>
      ) : (
        <section className="bg-white rounded-xl border border-line text-[12px]">
          <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-line">
            <p className="font-semibold text-ink">
              {tabInfo.label.replace(/ \(.*\)/, '')} {all ? 'Revenue' : focus === 'volume' ? 'Volume' : focus === 'price' ? 'Price' : ''} Projections{' '}
              <span className="font-normal text-muted">{all ? 'Revenue $ — enter volume and price on each product’s tab' : `Units: ${unit}`}</span>
            </p>
            <span className="text-muted">
              Starts from {base.volume ? `“${base.volume.versionName}”` : 'no volume file yet'}
              {base.price ? ` and “${base.price.versionName}”` : ''}.
            </span>
            <span className="ml-auto inline-flex items-center gap-2">
              {dirty && <span className="text-[#8A5A00] font-semibold">Unsaved changes</span>}
              {busy ? (
                <Busy label={busy} />
              ) : (
                <>
                {focus !== 'both' && (
                  <Link to={`/planning/drivers?tab=uploads&kind=${focus}`} className="text-[12px] underline text-gray-700 hover:text-ink">
                    Upload a {focus === 'volume' ? 'volume file' : 'price deck'} instead
                  </Link>
                )}
                {showPrice && <button
                  type="button"
                  disabled={closed || !startPrices.size || !rows.length}
                  onClick={fillPrices}
                  title={startPrices.size ? 'Each plant’s average selling price over the last 12 months, in months with no price yet' : 'Reading last year’s prices…'}
                  className="h-9 px-3 rounded-lg border border-line text-ink font-semibold disabled:opacity-40"
                >
                  Fill empty prices from the last 12 months
                </button>}
                <button type="button" disabled={!dirty || closed} onClick={() => void submit()} className="h-9 px-4 rounded-lg bg-[#F2B705] text-[#1A1A1A] font-semibold disabled:opacity-40">
                  ✈ Submit Projections
                </button>
                </>
              )}
            </span>
          </div>
          {msg && <p className={`px-4 pt-2 ${msg.ok ? 'text-green-800' : 'text-red-700'}`}>{msg.text}</p>}
          <div className="overflow-x-auto">
            <table className="tabular-nums whitespace-nowrap">
              <thead>
                <tr className="text-gray-600">
                  <th rowSpan={2} className="px-3 py-2 text-left sticky left-0 bg-white border-b border-line">
                    Plant
                  </th>
                  <th rowSpan={2} className="px-3 py-2 text-left border-b border-line">
                    Material
                  </th>
                  {MONTHS.map((m) => (
                    <th key={m} colSpan={perMonth} className="px-2 py-1.5 text-center bg-[#FFF4D6] border-l border-line">
                      {m}
                    </th>
                  ))}
                  <th rowSpan={2} className="px-3 py-2 text-right border-b border-line border-l">
                    {focus === 'volume' ? 'FY volume' : focus === 'price' ? 'FY avg price' : 'FY Rev $'}
                  </th>
                </tr>
                <tr className="text-gray-600 border-b border-line">
                  {MONTHS.map((m) => (
                    <Fragment key={m}>
                      {showVol && <th className="px-1 py-1 text-right bg-[#FFF4D6] border-l border-line">Vol</th>}
                      {showPrice && <th className={`px-1 py-1 text-right bg-[#FFF4D6] ${showVol ? '' : 'border-l border-line'}`}>Price/{unit}</th>}
                      {showRev && <th className="px-1 py-1 text-right bg-[#EAF6EE] text-[#1F7A4D]">Rev $</th>}
                    </Fragment>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const k = salesKey(r);
                  const rev = r.volume.map((v, i) => v * (r.price[i] ?? 0));
                  return (
                    <tr key={k} className="border-b border-line/60">
                      <td className="px-3 py-1 sticky left-0 bg-white">
                        <span className="font-mono">{r.profitCenter}</span> <span className="text-gray-500">{pcNames.get(r.profitCenter) ?? ''}</span>
                      </td>
                      <td className="px-3 py-1">
                        {r.productCode} <span className="text-gray-500">{productBy.get(r.productCode)?.productName ?? ''}</span>
                      </td>
                      {MONTHS.map((m, i) => (
                        <Fragment key={m}>
                          {showVol && <td className="px-0.5 py-1 border-l border-line/60">
                            <input
                              aria-label={`${r.profitCenter} ${r.productCode} ${m} volume`}
                              disabled={closed}
                              className={inCls}
                              value={r.volume[i] || ''}
                              onChange={(e) => {
                                const n = Number(e.target.value.replace(/[,\s]/g, '') || 0);
                                if (Number.isFinite(n) && n >= 0) edit(k, (x) => ({ ...x, volume: x.volume.map((v, j) => (j === i ? n : v)) }));
                              }}
                            />
                          </td>}
                          {showPrice && <td className={`px-0.5 py-1 ${showVol ? '' : 'border-l border-line/60'}`}>
                            <input
                              aria-label={`${r.profitCenter} ${r.productCode} ${m} price`}
                              disabled={closed}
                              className={inCls}
                              value={r.price[i] ?? ''}
                              onChange={(e) => {
                                const t = e.target.value.replace(/[,\s$]/g, '');
                                const n = t === '' ? null : Number(t);
                                if (n === null || (Number.isFinite(n) && n >= 0)) edit(k, (x) => ({ ...x, price: x.price.map((v, j) => (j === i ? n : v)) }));
                              }}
                            />
                          </td>}
                          {showRev && <td className="px-2 py-1 text-right bg-[#F4FBF6] text-[#1F7A4D] font-semibold">{rev[i] ? fmt(rev[i]) : ''}</td>}
                        </Fragment>
                      ))}
                      <td className="px-3 py-1 text-right font-bold border-l border-line">
                        {focus === 'volume'
                          ? fmt(r.volume.reduce((a, b) => a + b, 0))
                          : focus === 'price'
                            ? (() => {
                                const ps = r.price.filter((v): v is number => v !== null && v !== undefined);
                                return ps.length ? (ps.reduce((a, b) => a + b, 0) / ps.length).toFixed(2) : '';
                              })()
                            : fmt(rev.reduce((a, b) => a + b, 0))}
                      </td>
                    </tr>
                  );
                })}
                {!rows.length && (
                  <tr>
                    <td colSpan={2 + MONTHS.length * perMonth + 1} className="px-4 py-3 text-muted">
                      No {tabInfo.label.toLowerCase()} rows for this company{applied.plant ? ' and plant' : ''} yet — add one below.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-end gap-2 px-4 py-3 border-t border-line">
            <span className="font-semibold text-ink mr-1">Add a row</span>
            <select className={filterSelectCls} value={adding.pc} onChange={(e) => setAdding((a) => ({ ...a, pc: e.target.value }))} aria-label="Plant to add">
              <option value="">Plant…</option>
              {tabPcs.map(([code, name]) => (
                <option key={code} value={code}>
                  {code} — {name}
                </option>
              ))}
            </select>
            <select className={filterSelectCls} value={adding.product} onChange={(e) => setAdding((a) => ({ ...a, product: e.target.value }))} aria-label="Product to add">
              <option value="">Material…</option>
              {tabProducts.map((p) => (
                <option key={p.id} value={p.productCode}>
                  {p.productCode} — {p.productName}
                </option>
              ))}
            </select>
            <button type="button" disabled={!adding.pc || !adding.product || closed} onClick={addRow} className="h-9 px-3 rounded-lg border border-line font-semibold hover:bg-soft disabled:opacity-40">
              Add
            </button>
          </div>
        </section>
      )}
    </PlanningShell>
  );
}
