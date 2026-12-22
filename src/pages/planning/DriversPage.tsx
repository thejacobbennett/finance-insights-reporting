import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { DRIVERS_HELP } from '@/components/help/planningDefinitions';
import { Btn, Busy, inputCls, Notice, PlanningShell } from '@/components/planning/ui';
import { usePlanList } from '@/hooks/PlanningContext';
import { useDax } from '@/hooks/useDax';
import { usePlanningSetup } from '@/hooks/usePlanningSetup';
import { useWorkflow } from '@/hooks/useWorkflow';
import { companyMapQuery, glMapQuery, profitCenterMapQuery, toMaps } from '@/services/planning/detail';
import { loadPrior } from '@/services/planning/driverData';
import {
  marry,
  mustFix,
  parsePrice,
  parseProducts,
  parseVolume,
  PRODUCT_COLUMNS,
  revenueBridge,
  toCsv,
  UOMS,
  type DriverSetRec,
  type DriverUploadRec,
  type Married,
  type MarryResult,
  type Parsed,
  type PriceRow,
  type PriorYear,
  type ProductDef,
  type Severity,
  type VolumeRow,
} from '@/services/planning/drivers';
import { newId } from '@/services/planning/model';
import { DRIVERS_SKIP_DATA, type DriversSkip } from '@/services/planning/workflow';

type Tab = 'review' | 'uploads' | 'products';
const TABS: { value: Tab; label: string }[] = [
  { value: 'review', label: 'Review & publish' },
  { value: 'uploads', label: 'Uploads' },
  { value: 'products', label: 'Product map' },
];
/**
 * Blank templates (header row only), built in the browser like Download. A link to a hosted file doesn't work in the
 * deployed app: its static files are protected, so the browser saved an error page instead of the CSV.
 */
const TEMPLATE_HEADERS = {
  'product-map-template.csv': ['product_code', 'product_name', 'product_line', 'revenue_gl', 'cogs_gl', 'base_uom', 'gal_per_uom', 'active'],
  'volume-template.csv': ['fiscal_year', 'version_name', 'company_code', 'profit_center', 'product_code', 'uom', ...Array.from({ length: 12 }, (_, i) => `p${String(i + 1).padStart(2, '0')}`), 'customer_segment', 'comment'],
  'price-template.csv': ['fiscal_year', 'deck_name', 'company_code', 'profit_center', 'product_code', 'uom', 'price_type', 'currency', ...Array.from({ length: 12 }, (_, i) => `p${String(i + 1).padStart(2, '0')}`)],
} as const;
const downloadTemplate = (name: keyof typeof TEMPLATE_HEADERS) => download(name, [[...TEMPLATE_HEADERS[name]]]);
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
const sum = (s: readonly (number | null)[]) => s.reduce<number>((a, b) => a + (b ?? 0), 0);
const m$ = (v: number) => `${v < 0 ? '−' : ''}$${Math.abs(v) >= 1e6 ? `${(Math.abs(v) / 1e6).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}M` : Math.round(Math.abs(v)).toLocaleString('en-US')}`;
const pct = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1)}%`;

function download(name: string, rows: unknown[][]) {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Planning › Volume & Price: the standard volume and price files are uploaded and checked here, married up
 * (volume × price, by company, profit center and product), reviewed against last year, and published as a driver
 * set the Budget Builder offers as "Revenue from drivers". Planning leads keep the product map and publish.
 */
export function DriversPage() {
  const { store, user } = usePlanList();
  const setup = usePlanningSetup();
  // ?tab=uploads|products|review (the step guide's buttons open the tab they're about).
  const [params] = useSearchParams();
  const asked = params.get('tab') as Tab | null;
  const [tab, setTab] = useState<Tab>(asked && TABS.some((t) => t.value === asked) ? asked : 'review');
  useEffect(() => {
    if (asked && TABS.some((t) => t.value === asked)) setTab(asked);
  }, [asked]);
  const [products, setProducts] = useState<ProductDef[]>();
  const [uploads, setUploads] = useState<DriverUploadRec[]>();
  const [sets, setSets] = useState<DriverSetRec[]>();
  const [error, setError] = useState<string>();
  const [reload, setReload] = useState(0);
  const again = () => setReload((n) => n + 1);

  useEffect(() => {
    let live = true;
    Promise.all([store.listProducts(), store.listUploads(), store.listDriverSets()]).then(
      ([p, u, s]) => live && (setProducts(p), setUploads(u), setSets(s)),
      (e) => live && setError(e instanceof Error ? e.message : String(e))
    );
    return () => {
      live = false;
    };
  }, [store, reload]);

  // The model's company, profit center and GL lists: to check codes and name GLs.
  const co = useDax(companyMapQuery());
  const pc = useDax(profitCenterMapQuery());
  const gl = useDax(glMapQuery());
  const maps = useMemo(() => (co.rows && pc.rows && gl.rows ? toMaps(co.rows, pc.rows, gl.rows) : undefined), [co.rows, pc.rows, gl.rows]);

  // No tab ribbon: the left nav's parts (Product map, Volume / Price projection, Review & publish) and the step guide's
  // buttons open each part (?tab=…); the page title says which one is open.
  const part = TABS.find((t) => t.value === tab)?.label;
  return (
    <PlanningShell title={part ? `Volume & Price · ${part}` : 'Volume & Price'} help={DRIVERS_HELP}>
      {error && (
        <Notice title="Couldn't load the drivers" tone="error">
          {error}
        </Notice>
      )}
      {setup.isFullLead && <SkipDrivers />}
      {!products || !uploads || !sets ? (
        !error && <Busy label="Loading…" />
      ) : tab === 'products' ? (
        <ProductsTab products={products} maps={maps} lead={setup.isFullLead} onChange={again} />
      ) : tab === 'uploads' ? (
        <UploadsTab products={products} uploads={uploads} sets={sets} lead={setup.isFullLead} onChange={again} />
      ) : (
        <ReviewTab products={products} uploads={uploads} sets={sets} maps={maps} lead={setup.isFullLead} user={user} onChange={again} />
      )}
    </PlanningShell>
  );
}

/**
 * For planning leads: skip Volume & Price for this cycle — the masters take revenue from the historical GL basis
 * instead (as they do until a set is published). Saved with the cycle; the step counts as done; it can be undone.
 */
function SkipDrivers() {
  const { store, user } = usePlanList();
  const wf = useWorkflow();
  const [busy, setBusy] = useState(false);
  const cycle = wf.cycle;
  if (!cycle) return null;
  const skipped = !!wf.facts?.driversSkipped;
  const set = async (skip: boolean) => {
    setBusy(true);
    try {
      const v: DriversSkip = { skipped: skip, by: user, at: new Date().toISOString() };
      await store.saveCycleData(cycle.id, DRIVERS_SKIP_DATA, v);
      wf.refresh();
    } finally {
      setBusy(false);
    }
  };
  return skipped ? (
    <Notice title="Volume & Price is skipped for this cycle">
      The masters take revenue from the historical GL basis (actuals) instead of volume × price.{' '}
      <button type="button" disabled={busy} className="underline font-semibold" onClick={() => void set(false)}>
        Use volume &amp; price after all
      </button>
    </Notice>
  ) : (
    <section className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-dashed border-[#F2B705] bg-[#FFF8E6] px-4 py-3 text-[12.5px]">
      <span aria-hidden className="text-[20px]">
        ⤼
      </span>
      <div className="min-w-[16rem] flex-1">
        <p className="font-semibold text-ink">Volume &amp; Price is optional</p>
        <p className="text-gray-700">
          The steps below are only needed if you plan revenue as volume × price. Not doing that this cycle? Skip them — the masters take revenue
          from historical GL actuals instead, and you can switch back any time.
        </p>
      </div>
      <button
        type="button"
        disabled={busy}
        className="h-9 rounded-lg bg-ink px-4 font-semibold text-white disabled:opacity-40"
        onClick={() => confirm('Skip volume & price for this cycle? The masters will take revenue from the historical GL basis. You can undo this.') && void set(true)}
      >
        Skip Volume &amp; Price → use historical GL revenue
      </button>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Product map
// ---------------------------------------------------------------------------

function ProductsTab({ products, maps, lead, onChange }: { products: ProductDef[]; maps?: ReturnType<typeof toMaps>; lead: boolean; onChange: () => void }) {
  const { store, user } = usePlanList();
  const [draft, setDraft] = useState<ProductDef[]>(products);
  const [msg, setMsg] = useState<string[]>();
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => setDraft(products), [products]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(products);
  const set = (i: number, patch: Partial<ProductDef>) => setDraft((d) => d.map((p, j) => (j === i ? { ...p, ...patch, updatedBy: user, updatedAt: new Date().toISOString() } : p)));
  const glName = (code?: string) => (code ? maps?.gl.get(code)?.description : undefined);
  const dupes = new Set(draft.map((p) => p.productCode.toUpperCase()).filter((c, i, a) => a.indexOf(c) !== i));

  const save = async (list: ProductDef[]) => {
    setBusy(true);
    try {
      await store.saveProducts(list);
      for (const p of products) if (!list.some((x) => x.id === p.id)) await store.deleteProduct(p.id);
      onChange();
    } catch (e) {
      setMsg([e instanceof Error ? e.message : String(e)]);
    } finally {
      setBusy(false);
    }
  };

  const importFile = async (f: File) => {
    const r = parseProducts(await f.text(), user, draft, newId);
    setMsg([`${r.rows.length} product${r.rows.length === 1 ? '' : 's'} read from ${f.name}.`, ...r.errors.map((e) => `Line ${e.line}: ${e.message}`)]);
    if (!r.errors.length) setDraft((d) => [...d.filter((p) => !r.rows.some((x) => x.productCode === p.productCode.toUpperCase())), ...r.rows]);
  };

  return (
    <section className="rounded-lg border border-line bg-white p-3 grid gap-2 text-[12px]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="max-w-[760px]">
          <h2 className="text-[14px] font-semibold text-ink">Product map</h2>
          <p className="text-muted">
            The products volume and price files use, and where they land: each product’s revenue GL (and cost-of-sales GL, used by a cost deck), its unit of measure, and gallons
            per unit (compares the file’s volume with last year’s sales volume). GLs are SAP account IDs (RACCT); the name beside each comes from the model.
          </p>
        </div>
        <span className="inline-flex flex-wrap gap-1.5">
          <button type="button" onClick={() => downloadTemplate('product-map-template.csv')} className="text-[11.5px] underline self-center text-gray-700" title="A blank CSV with the product map's columns">
            Template
          </button>
          <Btn
            small
            onClick={() =>
              download('product-map.csv', [
                PRODUCT_COLUMNS,
                ...draft.map((p) => [p.productCode, p.productName, p.productLine ?? '', p.revenueGl, p.cogsGl ?? '', p.baseUom, p.galPerUom ?? '', p.active ? 'yes' : 'no']),
              ])
            }
          >
            Download
          </Btn>
          {lead && (
            <>
              <input
                ref={file}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => (e.target.files?.[0] && void importFile(e.target.files[0]), (e.target.value = ''))}
              />
              <Btn small onClick={() => file.current?.click()}>
                Import CSV
              </Btn>
              <Btn
                small
                onClick={() =>
                  setDraft((d) => [
                    ...d,
                    { id: newId(), productCode: '', productName: '', revenueGl: '', baseUom: 'TON', active: true, updatedBy: user, updatedAt: new Date().toISOString() },
                  ])
                }
              >
                Add product
              </Btn>
              <Btn
                small
                tone="primary"
                disabled={!dirty || busy || dupes.size > 0 || draft.some((p) => !p.productCode.trim() || !p.revenueGl.trim())}
                onClick={() => void save(draft)}
              >
                {busy ? 'Saving…' : 'Save product map'}
              </Btn>
            </>
          )}
        </span>
      </div>
      {msg && (
        <div className="rounded border border-line bg-soft px-2.5 py-1.5">
          {msg.map((m, i) => (
            <p key={i} className={i ? 'text-[#9B2C2C]' : ''}>
              {m}
            </p>
          ))}
        </div>
      )}
      {dupes.size > 0 && <p className="text-neg">Product codes must be unique: {[...dupes].join(', ')}.</p>}
      <div className="overflow-x-auto rounded border border-line">
        <table className="w-full" data-pin="off">
          <thead className="bg-soft text-left text-[10.5px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-2 py-1">Code</th>
              <th className="px-2 py-1">Name</th>
              <th className="px-2 py-1">Product line</th>
              <th className="px-2 py-1">Revenue GL</th>
              <th className="px-2 py-1">Cost of sales GL</th>
              <th className="px-2 py-1">Unit</th>
              <th className="px-2 py-1">Gal / unit</th>
              <th className="px-2 py-1">Active</th>
              {lead && <th className="px-2 py-1" />}
            </tr>
          </thead>
          <tbody>
            {draft.map((p, i) => {
              const cell = (k: keyof ProductDef, w: string, upper = false) =>
                lead ? (
                  <input
                    value={String(p[k] ?? '')}
                    onChange={(e) => set(i, { [k]: upper ? e.target.value.toUpperCase() : e.target.value })}
                    className={`${inputCls} ${w}`}
                    aria-label={`${p.productCode || 'New product'} ${k}`}
                  />
                ) : (
                  String(p[k] ?? '')
                );
              const glCell = (k: 'revenueGl' | 'cogsGl') => (
                <>
                  {cell(k, 'w-28')}
                  <span className={`block text-[10.5px] ${p[k] && maps && !glName(p[k]) ? 'text-neg' : 'text-muted'}`}>
                    {p[k] ? (glName(p[k]) ?? (maps ? 'not in the model' : '')) : ''}
                  </span>
                </>
              );
              return (
                <tr key={p.id} className="border-t border-line/70 align-top">
                  <td className="px-2 py-1 font-semibold">{cell('productCode', 'w-24', true)}</td>
                  <td className="px-2 py-1">{cell('productName', 'w-56')}</td>
                  <td className="px-2 py-1">{cell('productLine', 'w-44')}</td>
                  <td className="px-2 py-1">{glCell('revenueGl')}</td>
                  <td className="px-2 py-1">{glCell('cogsGl')}</td>
                  <td className="px-2 py-1">
                    {lead ? (
                      <select
                        value={p.baseUom}
                        onChange={(e) => set(i, { baseUom: e.target.value, galPerUom: e.target.value === 'GAL' ? 1 : p.galPerUom })}
                        className={inputCls}
                        aria-label={`${p.productCode} unit`}
                      >
                        {UOMS.map((u) => (
                          <option key={u}>{u}</option>
                        ))}
                      </select>
                    ) : (
                      p.baseUom
                    )}
                  </td>
                  <td className="px-2 py-1">
                    {lead ? (
                      <input
                        type="number"
                        value={p.galPerUom ?? ''}
                        onChange={(e) => set(i, { galPerUom: e.target.value ? Number(e.target.value) : undefined })}
                        className={`${inputCls} w-20`}
                        aria-label={`${p.productCode} gallons per unit`}
                      />
                    ) : (
                      (p.galPerUom ?? '—')
                    )}
                  </td>
                  <td className="px-2 py-1">
                    <input type="checkbox" checked={p.active} disabled={!lead} onChange={(e) => set(i, { active: e.target.checked })} aria-label={`${p.productCode} active`} />
                  </td>
                  {lead && (
                    <td className="px-2 py-1">
                      <button type="button" className="text-[11px] underline text-gray-600 hover:text-neg" onClick={() => setDraft((d) => d.filter((_, j) => j !== i))}>
                        Remove
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
            {!draft.length && (
              <tr>
                <td colSpan={9} className="px-2 py-3 text-center text-muted">
                  No products yet. {lead ? 'Import the template or add products.' : 'A planning lead sets them up.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Uploads
// ---------------------------------------------------------------------------

function UploadsTab({
  products,
  uploads,
  sets,
  lead,
  onChange,
}: {
  products: ProductDef[];
  uploads: DriverUploadRec[];
  sets: DriverSetRec[];
  lead: boolean;
  onChange: () => void;
}) {
  const { store, user } = usePlanList();
  // The open planning cycle's year, fixed while there is one (else next fiscal year, editable).
  const cycleFy = useWorkflow().cycle?.fiscalYear;
  const nextFy = new Date().getMonth() >= 6 ? new Date().getFullYear() + 2 : new Date().getFullYear() + 1;
  const [fy, setFy] = useState(cycleFy ?? nextFy);
  useEffect(() => {
    if (!cycleFy || fy === cycleFy) return;
    setFy(cycleFy);
    setParsed(undefined);
  }, [cycleFy]); // eslint-disable-line react-hooks/exhaustive-deps
  // ?kind=volume|price (the left nav's Volume projection / Price projection) picks the file type.
  const [params] = useSearchParams();
  const askedKind = params.get('kind') === 'price' ? 'price' : params.get('kind') === 'volume' ? 'volume' : undefined;
  const [kind, setKind] = useState<'volume' | 'price'>(askedKind ?? 'volume');
  useEffect(() => {
    if (askedKind) setKind(askedKind);
  }, [askedKind]);
  const [parsed, setParsed] = useState<{ file: string; result: Parsed<VolumeRow> | Parsed<PriceRow> }>();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const file = useRef<HTMLInputElement>(null);
  const used = new Set(sets.flatMap((s) => [s.volumeUploadId, s.priceUploadId]));

  const read = async (f: File) => {
    const text = await f.text();
    setParsed({ file: f.name, result: kind === 'volume' ? parseVolume(text, fy, products) : parsePrice(text, fy, products) });
  };
  const save = async () => {
    if (!parsed) return;
    const r = parsed.result;
    setBusy('Saving…');
    setError(undefined);
    try {
      const companies = [...new Set((r.rows as { companyCode: string }[]).map((x) => x.companyCode))].sort().join(', ');
      await store.saveUpload(
        {
          id: newId(),
          kind,
          fiscalYear: fy,
          versionName: r.version,
          fileName: parsed.file,
          rowCount: r.rows.length,
          status: 'current',
          companies,
          uploadedBy: user,
          uploadedAt: new Date().toISOString(),
        },
        r.rows as VolumeRow[] | PriceRow[],
        setBusy
      );
      setParsed(undefined);
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <section className="grid gap-3 text-[12px]">
      <div className="rounded-lg border border-line bg-white p-3 grid gap-2">
        <h2 className="text-[14px] font-semibold text-ink">Upload a file</h2>
        <p className="text-muted max-w-[820px]">
          CSV, one header row, months across as fiscal periods p01–p12 (P01 = July). One version per file: uploading the same version name again replaces it (the earlier upload is
          kept as “replaced”, and driver sets already published from it keep it). Templates:{' '}
          <button type="button" className="underline" onClick={() => downloadTemplate('volume-template.csv')}>
            volume
          </button>
          ,{' '}
          <button type="button" className="underline" onClick={() => downloadTemplate('price-template.csv')}>
            price deck
          </button>
          .
        </p>
        {!products.length && <p className="text-neg">The product map is empty: a planning lead sets it up first (Product map tab).</p>}
        <div className="flex flex-wrap items-center gap-2">
          <span role="group" aria-label="File" className="inline-flex rounded border border-gray-300 overflow-hidden">
            {(['volume', 'price'] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() => (setKind(k), setParsed(undefined))}
                className={`px-2.5 py-1 text-[11.5px] ${kind === k ? 'bg-ink text-white font-semibold' : 'bg-white text-gray-700 hover:bg-soft'}`}
              >
                {k === 'volume' ? 'Volume projection' : 'Price deck'}
              </button>
            ))}
          </span>
          <label>
            for FY{' '}
            <input
              type="number"
              value={fy}
              disabled={!!cycleFy}
              title={cycleFy ? 'Set by the planning cycle' : undefined}
              onChange={(e) => (setFy(Number(e.target.value)), setParsed(undefined))}
              className={`${inputCls} w-20`}
              aria-label="Fiscal year"
            />
          </label>
          <input ref={file} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => (e.target.files?.[0] && void read(e.target.files[0]), (e.target.value = ''))} />
          <Btn small tone="primary" disabled={!products.length} onClick={() => file.current?.click()}>
            Choose file…
          </Btn>
          {busy && <Busy label={busy} />}
        </div>
        {error && <p className="text-neg">{error}</p>}
        {parsed && (
          <div className={`rounded border px-3 py-2 grid gap-1 ${parsed.result.errors.length ? 'border-[#D88C8C] bg-[#FBF1F1]' : 'border-[#A8C686] bg-[#F1F7EC]'}`}>
            <p className="font-semibold text-ink">
              {parsed.file}: {parsed.result.rows.length.toLocaleString()} rows · {kind === 'volume' ? 'version' : 'deck'} “{parsed.result.version || '—'}” · FY{fy}
            </p>
            {parsed.result.errors.length ? (
              <>
                <p className="text-[#9B2C2C]">
                  {parsed.result.errors.length} problem
                  {parsed.result.errors.length === 1 ? '' : 's'} to fix in the file before it can be saved:
                </p>
                <ul className="list-disc pl-5 max-h-56 overflow-y-auto">
                  {parsed.result.errors.slice(0, 200).map((e, i) => (
                    <li key={i}>
                      {e.line ? `Line ${e.line}: ` : ''}
                      {e.message}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-[#2F5E3E]">
                No problems found.{' '}
                {kind === 'volume'
                  ? `${new Set((parsed.result.rows as VolumeRow[]).map((r) => r.profitCenter)).size} profit centers, ${new Set((parsed.result.rows as VolumeRow[]).map((r) => r.productCode)).size} products.`
                  : `${(parsed.result.rows as PriceRow[]).filter((r) => r.priceType === 'SELL').length} sell and ${(parsed.result.rows as PriceRow[]).filter((r) => r.priceType === 'COST').length} cost rows.`}
              </p>
            )}
            {parsed.result.warnings.length > 0 && (
              <details>
                <summary className="cursor-pointer">{parsed.result.warnings.length} note(s)</summary>
                <ul className="list-disc pl-5">
                  {parsed.result.warnings.slice(0, 100).map((e, i) => (
                    <li key={i}>
                      Line {e.line}: {e.message}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <span className="flex gap-2">
              <Btn small tone="primary" disabled={!!parsed.result.errors.length || !parsed.result.rows.length || !!busy} onClick={() => void save()}>
                Save this {kind === 'volume' ? 'volume file' : 'price deck'}
              </Btn>
              <Btn small onClick={() => setParsed(undefined)}>
                Cancel
              </Btn>
            </span>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-line bg-white p-3 grid gap-2">
        <h2 className="text-[14px] font-semibold text-ink">Uploaded files</h2>
        <div className="overflow-x-auto">
          <table className="w-full" data-pin="off">
            <thead className="bg-soft text-left text-[10.5px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-2 py-1">File</th>
                <th className="px-2 py-1">FY</th>
                <th className="px-2 py-1">Version</th>
                <th className="px-2 py-1 text-right">Rows</th>
                <th className="px-2 py-1">Companies</th>
                <th className="px-2 py-1">Uploaded</th>
                <th className="px-2 py-1">Status</th>
                <th className="px-2 py-1" />
              </tr>
            </thead>
            <tbody>
              {uploads.map((u) => (
                <tr key={u.id} className={`border-t border-line/70 ${u.status === 'replaced' ? 'text-muted' : ''}`}>
                  <td className="px-2 py-1">
                    <b className="text-ink">{u.kind === 'volume' ? 'Volume' : 'Price deck'}</b> · {u.fileName}
                  </td>
                  <td className="px-2 py-1">FY{u.fiscalYear}</td>
                  <td className="px-2 py-1">{u.versionName}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{u.rowCount.toLocaleString()}</td>
                  <td className="px-2 py-1">{u.companies}</td>
                  <td className="px-2 py-1 whitespace-nowrap">
                    {when(u.uploadedAt)} · {u.uploadedBy}
                  </td>
                  <td className="px-2 py-1">{u.status === 'current' ? (used.has(u.id) ? 'in a driver set' : 'current') : 'replaced'}</td>
                  <td className="px-2 py-1 text-right">
                    {(lead || u.uploadedBy === user) && !used.has(u.id) && (
                      <button
                        type="button"
                        className="text-[11px] underline text-gray-600 hover:text-neg"
                        onClick={() => confirm(`Delete ${u.fileName} (${u.versionName}) and its rows?`) && void store.deleteUpload(u.id).then(onChange)}
                      >
                        Delete
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!uploads.length && (
                <tr>
                  <td colSpan={8} className="px-2 py-3 text-center text-muted">
                    Nothing uploaded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Review & publish
// ---------------------------------------------------------------------------

type GroupBy = 'product' | 'pc' | 'company';
type Measure = 'revenue' | 'volume' | 'price' | 'cost';
const Q = [
  [0, 3],
  [3, 6],
  [6, 9],
  [9, 12],
] as const;

function ReviewTab({
  products,
  uploads,
  sets,
  maps,
  lead,
  user,
  onChange,
}: {
  products: ProductDef[];
  uploads: DriverUploadRec[];
  sets: DriverSetRec[];
  maps?: ReturnType<typeof toMaps>;
  lead: boolean;
  user: string;
  onChange: () => void;
}) {
  const { store } = usePlanList();
  const current = uploads.filter((u) => u.status === 'current');
  // The open planning cycle's year (fixed while there is one), else the latest year with uploads.
  const cycleFy = useWorkflow().cycle?.fiscalYear;
  const years = cycleFy ? [cycleFy] : [...new Set(current.map((u) => u.fiscalYear))].sort((a, b) => b - a);
  const [fy, setFy] = useState<number | undefined>(years[0]);
  useEffect(() => {
    if (cycleFy && fy !== cycleFy) setFy(cycleFy);
  }, [cycleFy]); // eslint-disable-line react-hooks/exhaustive-deps
  const vols = current.filter((u) => u.kind === 'volume' && u.fiscalYear === fy);
  const decks = current.filter((u) => u.kind === 'price' && u.fiscalYear === fy);
  const [volId, setVolId] = useState('');
  const [priceId, setPriceId] = useState('');
  useEffect(() => {
    if (!vols.some((u) => u.id === volId)) setVolId(vols[0]?.id ?? '');
    if (!decks.some((u) => u.id === priceId)) setPriceId(decks[0]?.id ?? '');
  }, [fy, uploads]); // eslint-disable-line react-hooks/exhaustive-deps

  const [rows, setRows] = useState<{ key: string; volume: VolumeRow[]; prices: PriceRow[] }>();
  const [prior, setPrior] = useState<PriorYear>();
  const [loading, setLoading] = useState<string>();
  const [error, setError] = useState<string>();
  const key = `${volId}|${priceId}`;
  useEffect(() => {
    if (!volId || !priceId) return;
    let live = true;
    setLoading('Reading the volume and price rows…');
    setError(undefined);
    Promise.all([store.getVolumeRows(volId), store.getPriceRows(priceId)]).then(
      ([volume, prices]) => live && (setRows({ key, volume, prices }), setLoading(undefined)),
      (e) => live && (setError(e instanceof Error ? e.message : String(e)), setLoading(undefined))
    );
    return () => {
      live = false;
    };
  }, [store, volId, priceId, key]);

  const known = useMemo(() => (maps ? { pcs: new Set(maps.pc.keys()), companies: new Set(maps.company.keys()) } : undefined), [maps]);
  const base = useMemo(() => (rows?.key === key ? marry(rows.volume, rows.prices, products, { known }) : undefined), [rows, key, products, known]);
  useEffect(() => {
    if (!base || !fy) return;
    let live = true;
    setPrior(undefined);
    loadPrior(base, fy).then(
      (p) => live && setPrior(p),
      () => live && setPrior({ year: fy - 1, byPc: new Map() })
    );
    return () => {
      live = false;
    };
  }, [base, fy]);
  // With last year in, the reasonableness checks join the list.
  const result: MarryResult | undefined = useMemo(
    () => (base && prior && rows ? marry(rows.volume, rows.prices, products, { known, prior }) : base),
    [base, prior, rows, products, known]
  );

  if (!years.length)
    return (
      <Notice title="Nothing to review yet">Upload a volume projection and a price deck for the same fiscal year on the Uploads tab, then come back here to marry them up.</Notice>
    );
  return (
    <section className="grid gap-3 text-[12px]">
      <div className="rounded-lg border border-line bg-white p-3 flex flex-wrap items-center gap-3">
        <label>
          FY{' '}
          <select value={fy} onChange={(e) => setFy(Number(e.target.value))} className={inputCls} aria-label="Fiscal year">
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </label>
        <label>
          Volume{' '}
          <select value={volId} onChange={(e) => setVolId(e.target.value)} className={`${inputCls} max-w-[260px]`} aria-label="Volume file">
            {!vols.length && <option value="">No volume file for FY{fy}</option>}
            {vols.map((u) => (
              <option key={u.id} value={u.id}>
                {u.versionName} · {u.rowCount} rows · {when(u.uploadedAt)}
              </option>
            ))}
          </select>
        </label>
        <span aria-hidden>×</span>
        <label>
          Price{' '}
          <select value={priceId} onChange={(e) => setPriceId(e.target.value)} className={`${inputCls} max-w-[260px]`} aria-label="Price deck">
            {!decks.length && <option value="">No price deck for FY{fy}</option>}
            {decks.map((u) => (
              <option key={u.id} value={u.id}>
                {u.versionName} · {u.rowCount} rows · {when(u.uploadedAt)}
              </option>
            ))}
          </select>
        </label>
        {(loading || (base && !prior)) && <Busy label={loading ?? `Reading FY${(fy ?? 0) - 1} from the model…`} />}
      </div>
      {error && (
        <Notice title="Couldn't read the rows" tone="error">
          {error}
        </Notice>
      )}
      {result && fy && (
        <Review
          result={result}
          prior={prior}
          fy={fy}
          vol={uploads.find((u) => u.id === volId)!}
          deck={uploads.find((u) => u.id === priceId)!}
          lead={lead}
          user={user}
          onChange={onChange}
        />
      )}
      <PublishedSets sets={sets} uploads={uploads} lead={lead} onChange={onChange} />
    </section>
  );
}

function Review({
  result,
  prior,
  fy,
  vol,
  deck,
  lead,
  user,
  onChange,
}: {
  result: MarryResult;
  prior?: PriorYear;
  fy: number;
  vol: DriverUploadRec;
  deck: DriverUploadRec;
  lead: boolean;
  user: string;
  onChange: () => void;
}) {
  const { store } = usePlanList();
  const [groupBy, setGroupBy] = useState<GroupBy>('product');
  const [measure, setMeasure] = useState<Measure>('revenue');
  const [months, setMonths] = useState(false);
  const [sev, setSev] = useState<Severity | 'all'>('all');
  const [name, setName] = useState(`${vol.versionName} × ${deck.versionName}`);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string>();
  useEffect(() => setName(`${vol.versionName} × ${deck.versionName}`), [vol.versionName, deck.versionName]);

  const must = mustFix(result);
  const bridge = prior ? revenueBridge(result.rows, prior) : undefined;
  const cost = result.cost;
  const gm = cost !== null && result.revenue ? (result.revenue - cost) / result.revenue : null;

  // Rows grouped for the grid. Volume is in each product's own unit when grouped by product, else in gallons.
  const groups = useMemo(() => {
    const keyOf = (m: Married) => (groupBy === 'product' ? m.productCode : groupBy === 'pc' ? m.profitCenter : m.companyCode);
    const out = new Map<string, Married[]>();
    for (const m of result.rows) out.set(keyOf(m), [...(out.get(keyOf(m)) ?? []), m]);
    return [...out.entries()].map(([k, ms]) => ({ key: k, rows: ms, revenue: sum(ms.flatMap((m) => m.revenue)) })).sort((a, b) => b.revenue - a.revenue);
  }, [result, groupBy]);
  const cols = months ? Array.from({ length: 12 }, (_, i) => [i, i + 1] as const) : Q;
  const colLabel = (i: number) => (months ? `P${String(i + 1).padStart(2, '0')}` : `Q${i + 1}`);
  const span = (s: readonly number[], c: readonly [number, number]) => sum(s.slice(c[0], c[1]));
  const vol$ = (ms: Married[], c: readonly [number, number]) =>
    groupBy === 'product' ? sum(ms.map((m) => span(m.volume, c))) : sum(ms.map((m) => span(m.volume, c) * (m.galPerUom ?? 0)));
  const value = (ms: Married[], c: readonly [number, number]) => {
    const rev = sum(ms.map((m) => span(m.revenue, c)));
    if (measure === 'revenue') return rev;
    if (measure === 'cost') return sum(ms.map((m) => (m.cogs ? span(m.cogs, c) : 0)));
    const v = vol$(ms, c);
    if (measure === 'volume') return v;
    return v ? rev / v : null;
  };
  const unitOf = (ms: Married[]) => (groupBy === 'product' ? ms[0].uom : 'gal');
  const fmt = (v: number | null, ms: Married[]) =>
    v === null
      ? '—'
      : measure === 'volume'
        ? Math.round(v).toLocaleString('en-US')
        : measure === 'price'
          ? `$${v.toFixed(unitOf(ms) === 'GAL' || unitOf(ms) === 'gal' ? 3 : 2)}`
          : m$(v);
  const missing = (ms: Married[], c: readonly [number, number]) => ms.some((m) => m.volume.slice(c[0], c[1]).some((q, i) => q > 0 && m.price[c[0] + i] === null));
  const label = (k: string) => (groupBy === 'product' ? `${k} · ${result.rows.find((r) => r.productCode === k)?.productName ?? ''}` : k);
  const shownExc = result.exceptions.filter((e) => sev === 'all' || e.severity === sev);

  const publish = async () => {
    setBusy(true);
    try {
      await store.saveDriverSet({
        id: newId(),
        name: name.trim(),
        fiscalYear: fy,
        volumeUploadId: vol.id,
        priceUploadId: deck.id,
        revenue: result.revenue,
        cost: cost ?? undefined,
        rowCount: result.rows.length,
        status: 'published',
        note: note.trim() || undefined,
        publishedBy: user,
        publishedAt: new Date().toISOString(),
      });
      setDone(`Published “${name.trim()}”. The Budget Builder now offers it under Revenue from drivers for FY${fy}.`);
      onChange();
    } finally {
      setBusy(false);
    }
  };

  const tile = (k: string, v: string, s?: string, tone = '') => (
    <div className="rounded border border-line bg-white px-3 py-2 min-w-[150px]">
      <p className="text-[10.5px] uppercase tracking-wide text-muted">{k}</p>
      <p className={`text-[18px] font-semibold tabular-nums ${tone}`}>{v}</p>
      {s && <p className="text-[11px] text-muted">{s}</p>}
    </div>
  );
  const SEV: Record<Severity, [string, string]> = {
    must: ['Must fix', 'bg-[#F6E2E2] text-[#9B2C2C]'],
    check: ['Check', 'bg-[#FBEFC9] text-[#7A5600]'],
    info: ['Info', 'bg-soft text-gray-700'],
  };

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {tile('Driver revenue', m$(result.revenue), 'volume × sell price')}
        {bridge &&
          bridge.pyRevenue > 0 &&
          tile(`vs FY${fy - 1}`, pct((bridge.bridged - bridge.pyRevenue) / bridge.pyRevenue), `${m$(bridge.pyRevenue)} on the same GLs, same profit centers`)}
        {gm !== null && tile('Gross margin (cost deck)', `${(gm * 100).toFixed(1)}%`, `cost of sales ${m$(cost!)}`)}
        {tile('Rows', `${result.rows.length.toLocaleString()}`, 'company × profit center × product')}
        {tile('Must fix', String(must), must ? 'blocks publishing' : 'ready to publish', must ? 'text-[#9B2C2C]' : 'text-[#2F5E3E]')}
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="rounded-lg border border-line bg-white p-3 grid gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span role="group" aria-label="Show" className="inline-flex rounded border border-gray-300 overflow-hidden">
              {(['revenue', 'volume', 'price', 'cost'] as Measure[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={measure === m}
                  onClick={() => setMeasure(m)}
                  disabled={m === 'cost' && cost === null}
                  className={`px-2 py-0.5 text-[11px] disabled:opacity-40 ${measure === m ? 'bg-ink text-white font-semibold' : 'bg-white text-gray-700 hover:bg-soft'}`}
                >
                  {{ revenue: 'Revenue', volume: 'Volume', price: 'Price', cost: 'Cost of sales' }[m]}
                </button>
              ))}
            </span>
            <label>
              by{' '}
              <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)} className={inputCls} aria-label="Group by">
                <option value="product">product</option>
                <option value="pc">profit center</option>
                <option value="company">company</option>
              </select>
            </label>
            <label className="inline-flex items-center gap-1">
              <input type="checkbox" checked={months} onChange={(e) => setMonths(e.target.checked)} /> months
            </label>
          </div>
          <div className="max-h-[480px] overflow-auto rounded border border-line">
            <table className="w-full tabular-nums" data-pin="off">
              <thead className="sticky top-0 bg-soft text-[10.5px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-2 py-1 text-left">{{ product: 'Product', pc: 'Profit center', company: 'Company' }[groupBy]}</th>
                  {measure !== 'revenue' && measure !== 'cost' && <th className="px-2 py-1 text-left">Unit</th>}
                  {cols.map((_, i) => (
                    <th key={i} className="px-2 py-1 text-right">
                      {colLabel(i)}
                    </th>
                  ))}
                  <th className="px-2 py-1 text-right">FY</th>
                </tr>
              </thead>
              <tbody>
                {groups.slice(0, 400).map((g) => (
                  <tr key={g.key} className="border-t border-line/70">
                    <td className="px-2 py-1 text-left font-semibold text-ink whitespace-nowrap">{label(g.key)}</td>
                    {measure !== 'revenue' && measure !== 'cost' && <td className="px-2 py-1 text-muted">{measure === 'price' ? `per ${unitOf(g.rows)}` : unitOf(g.rows)}</td>}
                    {cols.map((c, i) => (
                      <td
                        key={i}
                        className={`px-2 py-1 text-right ${missing(g.rows, c) ? 'bg-[#F6E2E2] text-[#9B2C2C]' : ''}`}
                        title={missing(g.rows, c) ? 'Volume with no price in this period' : undefined}
                      >
                        {fmt(value(g.rows, c), g.rows)}
                      </td>
                    ))}
                    <td className="px-2 py-1 text-right font-semibold">{fmt(value(g.rows, [0, 12]), g.rows)}</td>
                  </tr>
                ))}
              </tbody>
              {(measure === 'revenue' || measure === 'cost') && (
                <tfoot className="bg-soft font-semibold">
                  <tr>
                    <td className="px-2 py-1">Total</td>
                    {cols.map((c, i) => (
                      <td key={i} className="px-2 py-1 text-right">
                        {m$(value(result.rows, c) ?? 0)}
                      </td>
                    ))}
                    <td className="px-2 py-1 text-right">{m$(value(result.rows, [0, 12]) ?? 0)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <p className="text-[11px] text-muted">
            {measure === 'volume' && groupBy !== 'product' ? 'Volume in gallons (each product’s gallons per unit from the product map). ' : ''}
            {measure === 'price' ? 'Price = revenue ÷ volume, so a group’s price is volume-weighted. ' : ''}
            Red cells have volume with no price.
          </p>
        </div>

        <div className="grid gap-3 content-start min-w-0">
          <div className="rounded-lg border border-line bg-white p-3 grid gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[13px] font-semibold text-ink">Exceptions</h3>
              <span className="inline-flex items-center gap-1.5">
                <select value={sev} onChange={(e) => setSev(e.target.value as Severity | 'all')} className={inputCls} aria-label="Show exceptions">
                  <option value="all">All ({result.exceptions.length})</option>
                  <option value="must">Must fix ({result.exceptions.filter((e) => e.severity === 'must').length})</option>
                  <option value="check">Check ({result.exceptions.filter((e) => e.severity === 'check').length})</option>
                  <option value="info">Info ({result.exceptions.filter((e) => e.severity === 'info').length})</option>
                </select>
                <Btn
                  small
                  onClick={() => download(`exceptions-FY${fy}.csv`, [['severity', 'message', 'row'], ...result.exceptions.map((e) => [e.severity, e.message, e.key ?? ''])])}
                >
                  Download
                </Btn>
              </span>
            </div>
            {!prior && <p className="text-[11px] text-muted">Checks against FY{fy - 1} appear once last year is read.</p>}
            <ul className="grid gap-1 max-h-[300px] overflow-y-auto">
              {shownExc.slice(0, 300).map((e, i) => (
                <li key={i} className="flex items-start gap-2 border-b border-line/60 pb-1">
                  <span className={`rounded-full px-2 py-px text-[10px] font-semibold whitespace-nowrap ${SEV[e.severity][1]}`}>{SEV[e.severity][0]}</span>
                  <span>{e.message}</span>
                </li>
              ))}
              {!shownExc.length && <li className="text-muted">None.</li>}
            </ul>
          </div>
          {bridge && bridge.pyRevenue > 0 && <Bridge b={bridge} fy={fy} />}
        </div>
      </div>

      <div className="rounded-lg border border-line bg-white p-3 grid gap-2">
        <h3 className="text-[13px] font-semibold text-ink">Publish as a basis option</h3>
        <p className="text-muted max-w-[820px]">
          Publishing freezes this pair as a driver set. In the Budget Builder, a FY{fy} budget or plan can then take its revenue from it (volume × price by company, profit center
          and revenue GL) on top of any basis, with cost of sales from the basis, a gross margin %, or the cost deck.
        </p>
        {done ? (
          <p className="text-[#2F5E3E] font-semibold">{done}</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} className={`${inputCls} w-72`} aria-label="Driver set name" />
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className={`${inputCls} w-72`} aria-label="Note" />
            <Btn
              small
              tone="primary"
              disabled={!lead || must > 0 || busy || !name.trim()}
              onClick={() => void publish()}
              title={!lead ? 'Planning leads publish driver sets' : must ? 'Clear the must-fix exceptions first (fix the file and upload it again, or fix the product map)' : ''}
            >
              {busy ? 'Publishing…' : 'Publish'}
            </Btn>
            {must > 0 && (
              <span className="text-[#9B2C2C]">
                {must} must-fix item{must === 1 ? '' : 's'} first.
              </span>
            )}
            {!lead && <span className="text-muted">Planning leads publish.</span>}
          </div>
        )}
      </div>
    </>
  );
}

/** Last year's revenue → volume → price & mix → driver revenue, drawn to scale. */
function Bridge({ b, fy }: { b: ReturnType<typeof revenueBridge>; fy: number }) {
  const bars: [string, number, number, 'total' | 'step'][] = [
    [`FY${fy - 1} revenue`, 0, b.pyRevenue, 'total'],
    ['Volume', b.pyRevenue, b.pyRevenue + b.volume, 'step'],
    ['Price & mix', b.pyRevenue + b.volume, b.bridged, 'step'],
    [`FY${fy} drivers`, 0, b.bridged, 'total'],
  ];
  const W = 420;
  const L = 96;
  const R = 70;
  const bh = 22;
  const gap = 10;
  const max = Math.max(...bars.map((x) => Math.max(x[1], x[2]))) * 1.02 || 1;
  const x = (v: number) => L + (v / max) * (W - L - R);
  return (
    <div className="rounded-lg border border-line bg-white p-3 grid gap-1">
      <h3 className="text-[13px] font-semibold text-ink">Revenue bridge from FY{fy - 1}</h3>
      <svg viewBox={`0 0 ${W} ${bars.length * (bh + gap)}`} className="w-full" role="img" aria-label="Revenue bridge">
        {bars.map(([label, a, z, kind], i) => {
          const y = i * (bh + gap);
          const lo = Math.min(a, z);
          const hi = Math.max(a, z);
          const fill = kind === 'total' ? '#617487' : z >= a ? '#6DA06F' : '#C25C5C';
          return (
            <g key={label}>
              <text x={L - 6} y={y + bh / 2 + 4} textAnchor="end" fontSize="10.5" fill="#555">
                {label}
              </text>
              <rect x={x(lo)} y={y} width={Math.max(1.5, x(hi) - x(lo))} height={bh} rx={2} fill={fill} />
              <text x={x(hi) + 4} y={y + bh / 2 + 4} fontSize="10.5" fill="#222">
                {kind === 'total' ? m$(z) : `${z >= a ? '+' : '−'}${m$(Math.abs(z - a)).replace('−', '')}`}
              </text>
            </g>
          );
        })}
      </svg>
      <p className="text-[11px] text-muted">
        By profit center: volume = change in gallons at last year’s revenue per gallon; price &amp; mix = the rest. The model has sales volume by profit center, not by product.
        {b.outside > 0.5 ? ` ${m$(b.outside)} of driver revenue is at profit centers with no FY${fy - 1} sales (or products without gallons per unit) and isn’t bridged.` : ''}
      </p>
    </div>
  );
}

function PublishedSets({ sets, uploads, lead, onChange }: { sets: DriverSetRec[]; uploads: DriverUploadRec[]; lead: boolean; onChange: () => void }) {
  const { store } = usePlanList();
  if (!sets.length) return null;
  const up = (id: string) => uploads.find((u) => u.id === id);
  return (
    <div className="rounded-lg border border-line bg-white p-3 grid gap-2">
      <h3 className="text-[13px] font-semibold text-ink">Published driver sets</h3>
      <table className="w-full" data-pin="off">
        <thead className="bg-soft text-left text-[10.5px] uppercase tracking-wide text-muted">
          <tr>
            <th className="px-2 py-1">Name</th>
            <th className="px-2 py-1">FY</th>
            <th className="px-2 py-1">Volume × price</th>
            <th className="px-2 py-1 text-right">Revenue</th>
            <th className="px-2 py-1 text-right">Cost of sales</th>
            <th className="px-2 py-1">Published</th>
            <th className="px-2 py-1" />
          </tr>
        </thead>
        <tbody>
          {sets.map((s) => (
            <tr key={s.id} className={`border-t border-line/70 ${s.status === 'withdrawn' ? 'text-muted line-through' : ''}`}>
              <td className="px-2 py-1 font-semibold">
                {s.name}
                {s.note && <span className="block font-normal text-muted">{s.note}</span>}
              </td>
              <td className="px-2 py-1">FY{s.fiscalYear}</td>
              <td className="px-2 py-1">
                {up(s.volumeUploadId)?.versionName ?? '?'} × {up(s.priceUploadId)?.versionName ?? '?'}
              </td>
              <td className="px-2 py-1 text-right tabular-nums">{m$(s.revenue)}</td>
              <td className="px-2 py-1 text-right tabular-nums">{s.cost === undefined ? '—' : m$(s.cost)}</td>
              <td className="px-2 py-1 whitespace-nowrap">
                {when(s.publishedAt)} · {s.publishedBy}
              </td>
              <td className="px-2 py-1 text-right">
                {lead && s.status === 'published' && (
                  <button
                    type="button"
                    className="text-[11px] underline text-gray-600 hover:text-neg"
                    title="No longer offered in the Budget Builder; plans already built on it keep their numbers"
                    onClick={() =>
                      confirm(`Withdraw “${s.name}”? Plans already built on it keep their numbers.`) && void store.saveDriverSet({ ...s, status: 'withdrawn' }).then(onChange)
                    }
                  >
                    Withdraw
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
