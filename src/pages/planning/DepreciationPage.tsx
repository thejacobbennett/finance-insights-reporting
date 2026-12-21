import { useEffect, useMemo, useRef, useState } from 'react';

import { PLANNING_HELP } from '@/components/help/planningDefinitions';
import { ApplyToMasters } from '@/components/planning/ApplyLoad';
import { AssetSchedule } from '@/components/planning/AssetSchedule';
import { InputMethodGate, useInputMethod } from '@/components/planning/InputMethod';
import { Btn, Busy, inputCls, Notice, PlanningShell } from '@/components/planning/ui';
import { usePlanList } from '@/hooks/PlanningContext';
import { useDax } from '@/hooks/useDax';
import { useWorkflow } from '@/hooks/useWorkflow';
import {
  DEPRECIATION_DATA,
  defaultProfitCenter,
  depreciationActualsQuery,
  type DepreciationAsset,
  depreciationDetail,
  depreciationFromActuals,
  depreciationYearsQuery,
  parseDepreciation,
  parseOverrides,
  type DepreciationImport,
  type DepreciationLoad,
  type DepreciationSpread,
  type PeriodLabels,
} from '@/services/planning/depreciation';
import { profitCenterMapQuery, type DetailRow } from '@/services/planning/detail';
import { runDax } from '@/services/financials/runDax';
import { keyText } from '@/services/planning/calendar';

const MONTHS = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
const money = (v: number) => Math.round(v).toLocaleString();

/** Adds profit center rows month by month (the same company and profit center add up). */
function mergeRows(a: DetailRow[], b: DetailRow[]): DetailRow[] {
  const out = a.map((r) => ({ ...r, values: [...r.values] }));
  for (const r of b) {
    const t = out.find((x) => x.companyCode === r.companyCode && x.profitCenter === r.profitCenter);
    if (t) t.values = t.values.map((v, i) => v + r.values[i]);
    else out.push({ ...r, values: [...r.values] });
  }
  return out;
}

/**
 * One asset typed on screen: company, cost center (→ profit center P0 + cost center), asset class, object, and its
 * annual depreciation, spread evenly over the year (entered positive, kept as expense: negative).
 */
function AddAsset({ busy, onAdd }: { busy: boolean; onAdd: (a: DepreciationAsset) => void }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ companyCode: '165', costCenter: '', assetClass: '', asset: '', annual: '' });
  const annual = Number(f.annual.replace(/[,\s$]/g, ''));
  const ok = !!f.costCenter.trim() && !!f.asset.trim() && Number.isFinite(annual) && annual !== 0;
  const add = () => {
    const each = -Math.round((Math.abs(annual) / 12) * 100) / 100;
    const values = Array.from({ length: 12 }, () => each);
    values[11] = Math.round((-Math.abs(annual) - each * 11) * 100) / 100;
    const cc = f.costCenter.trim().replace(/^0+(?=\d)/, '');
    onAdd({ companyCode: f.companyCode.trim(), costCenter: cc, assetClass: f.assetClass.trim(), asset: f.asset.trim(), profitCenter: defaultProfitCenter(cc), values });
    setF({ ...f, asset: '', annual: '' });
  };
  if (!open)
    return (
      <p className="text-[12px]">
        <button type="button" className="underline text-gray-700 hover:text-ink" onClick={() => setOpen(true)}>
          + Add an asset on screen
        </button>{' '}
        <span className="text-muted">(one not in the SAP file, or no file at all)</span>
      </p>
    );
  const field = (k: keyof typeof f, label: string, w = 'w-28') => (
    <label className="grid gap-0.5">
      <span className="font-semibold">{label}</span>
      <input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className={`${inputCls} ${w}`} />
    </label>
  );
  return (
    <section className="bg-white rounded-lg border border-line px-4 py-3 text-[12px] flex flex-wrap items-end gap-3">
      {field('companyCode', 'Company', 'w-20')}
      {field('costCenter', 'Cost center')}
      {field('assetClass', 'Asset class')}
      {field('asset', 'Object (asset)', 'w-36')}
      {field('annual', 'Annual depreciation $')}
      <Btn small tone="primary" disabled={!ok || busy} onClick={add} title="Spread evenly Jul–Jun and saved to the cycle's depreciation">
        Add asset
      </Btn>
      <Btn small onClick={() => setOpen(false)}>
        Close
      </Btn>
    </section>
  );
}

/** 1c Depreciation: the SAP depreciation projection loaded for the active cycle, by profit center on GL 5209201. */
export function DepreciationPage() {
  const { store, user } = usePlanList();
  const wf = useWorkflow();
  const cycle = wf.cycle;
  const pcRows = useDax(profitCenterMapQuery());
  const pcNames = useMemo(() => new Map((pcRows.rows ?? []).map((r) => [String(r.RPRCTR ?? ''), String(r.ProfitCenter ?? '')])), [pcRows.rows]);

  const [saved, setSaved] = useState<DepreciationLoad | null>();
  const [labels, setLabels] = useState<PeriodLabels>('calendar');
  const [spread, setSpread] = useState<DepreciationSpread>('monthly');
  const [overrides, setOverrides] = useState('');
  const [file, setFile] = useState<{ name: string; text: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!cycle) return;
    let live = true;
    setSaved(undefined);
    store
      .getCycleData<DepreciationLoad>(cycle.id, DEPRECIATION_DATA)
      .then((d) => {
        if (!live) return;
        setSaved(d ?? null);
        if (d) {
          setLabels(d.labels);
          setSpread(d.spread);
          setOverrides(d.overrides);
        }
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [store, cycle]);

  // On-screen changes to the profit center × month schedule (from a file, from actuals, or typed), until saved.
  const [draft, setDraft] = useState<{ rows: DetailRow[]; source: string }>();
  const [reading, setReading] = useState<string>();

  /** Reads a chosen file: an SAP Excel export (first sheet) or a CSV, into the same parser. */
  const readFile = async (f: File) => {
    setError(undefined);
    if (/\.xlsx?$/i.test(f.name)) {
      setReading('Reading the Excel file…');
      try {
        const XLSX = await import('xlsx');
        const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        setFile({ name: f.name, text: XLSX.utils.sheet_to_csv(sheet, { blankrows: false }) });
      } catch (e) {
        setError(`Couldn’t read ${f.name}: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setReading(undefined);
      }
    } else setFile({ name: f.name, text: await f.text() });
  };

  /** Next year's schedule from the model's actual D&A over the trailing 12 closed months (this cycle's companies). */
  const fromActuals = async () => {
    if (!wf.lastClosed) return setError('The model’s last closed period isn’t known yet; try again in a moment.');
    setReading('Reading actual D&A from the model…');
    setError(undefined);
    try {
      const codes = (cycle?.scope?.companies ?? []).map((c) => /\((\w+)\)\s*$/.exec(c)?.[1]).filter((c): c is string => !!c);
      const rows = depreciationFromActuals(await runDax(depreciationActualsQuery(wf.lastClosed, codes)));
      if (!rows.length) setError('The model has no actual D&A in the trailing 12 months for these companies.');
      else setDraft({ rows, source: `Model actuals — trailing 12 months to ${keyText(wf.lastClosed)}` });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setReading(undefined);
    }
  };

  const ov = useMemo(() => parseOverrides(overrides), [overrides]);
  const parsed: DepreciationImport | undefined = useMemo(
    () => (file && cycle ? parseDepreciation(file.text, { fiscalYear: cycle.fiscalYear, labels, spread, pcOverrides: ov.map }) : undefined),
    [file, cycle, labels, spread, ov.map]
  );
  const preview = useMemo(() => (parsed && !parsed.errors.length ? depreciationDetail(parsed.assets, pcNames) : undefined), [parsed, pcNames]);
  const unknownPcs = useMemo(() => (preview && pcNames.size ? [...new Set(preview.map((r) => r.profitCenter).filter((p) => !pcNames.has(p)))] : []), [preview, pcNames]);
  const shown = preview ?? draft?.rows ?? saved?.rows;
  const editable = !preview && cycle?.status !== 'closed';

  /** Changes one month of one profit center (from whatever is on screen). */
  const setCell = (row: number, month: number, value: number) => {
    const base = draft?.rows ?? saved?.rows ?? [];
    const rows = base.map((r, i) => (i === row ? { ...r, values: r.values.map((v, j) => (j === month ? value : v)) } : r));
    setDraft({ rows, source: draft?.source ?? `${saved?.fileName ?? 'Schedule'}` });
  };

  /** Saves the on-screen schedule (from actuals, or edited) as the cycle's depreciation load. */
  const saveDraft = async () => {
    if (!cycle || !draft) return;
    setBusy(true);
    setError(undefined);
    try {
      const edited = !!saved && draft.source === saved.fileName;
      const load: DepreciationLoad = {
        fileName: edited ? `${saved.fileName.replace(/ \(edited on screen\)$/, '')} (edited on screen)` : draft.source,
        loadedBy: user,
        loadedAt: new Date().toISOString(),
        fiscalYear: cycle.fiscalYear,
        labels,
        spread,
        overrides,
        assetCount: edited ? saved.assetCount : 0,
        // An edited file keeps its assets for the schedule; a start from actuals has none (profit center totals only).
        assets: edited ? saved.assets : [],
        rows: draft.rows,
      };
      await store.saveCycleData(cycle.id, DEPRECIATION_DATA, load);
      setSaved(load);
      setDraft(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // For reference beside each profit center: its actual D&A over the trailing 12 closed months (expense negative, as
  // the schedule), from the model.
  const actualQ = useDax(wf.lastClosed && cycle ? depreciationActualsQuery(wf.lastClosed, (cycle.scope?.companies ?? []).map((c) => /\((\w+)\)\s*$/.exec(c)?.[1]).filter((c): c is string => !!c)) : null);
  const ttm = useMemo(() => new Map(depreciationFromActuals(actualQ.rows ?? []).map((r) => [r.profitCenter, r.values.reduce((a, b) => a + b, 0)])), [actualQ.rows]);
  // The three prior fiscal years' actual D&A by profit center (as credits: negative, the schedule's sign).
  const histYears = cycle ? [cycle.fiscalYear - 3, cycle.fiscalYear - 2, cycle.fiscalYear - 1] : [];
  const companyCodes = (cycle?.scope?.companies ?? []).map((c) => /\((\w+)\)\s*$/.exec(c)?.[1]).filter((c): c is string => !!c);
  const yearsQ = useDax(cycle ? depreciationYearsQuery(histYears, companyCodes) : null);
  const byYear = useMemo(() => new Map((yearsQ.rows ?? []).map((r) => [`${r.RPRCTR}|${r.FiscalYear}`, -(Number(r.c) || 0)])), [yearsQ.rows]);

  // Upload (the SAP export, asset by asset) or Enter on screen (by profit center, starting from the model's history).
  // The cycle's pick from the dropdown (skip: nothing below it). Not picked yet: what's loaded says which.
  const { method } = useInputMethod('depreciation', saved === undefined ? undefined : saved?.assets?.length ? 'upload' : saved ? 'screen' : undefined);
  const shownMode = method === 'upload' || method === 'screen' ? method : undefined;
  // On screen with nothing loaded yet: start from the last 12 months' actuals straight away.
  useEffect(() => {
    if (shownMode === 'screen' && saved === null && !draft && !reading && wf.lastClosed) void fromActuals();
  }, [shownMode, saved, wf.lastClosed]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Adds one asset typed on screen to the cycle's load (its profit center rows follow), and saves. */
  const addAsset = async (a: DepreciationAsset) => {
    if (!cycle) return;
    setBusy(true);
    setError(undefined);
    try {
      const assets = [...(saved?.assets ?? []), a];
      const load: DepreciationLoad = {
        fileName: saved ? `${saved.fileName.replace(/ \(edited on screen\)$/, '')} (edited on screen)` : 'Entered on screen',
        loadedBy: user,
        loadedAt: new Date().toISOString(),
        fiscalYear: cycle.fiscalYear,
        labels,
        spread,
        overrides,
        assetCount: assets.length,
        assets,
        // The profit center rows are rebuilt from the assets when there are any; otherwise the new asset joins what's there.
        rows: saved?.assets?.length ? depreciationDetail(assets, pcNames) : mergeRows(saved?.rows ?? [], depreciationDetail([a], pcNames)),
      };
      await store.saveCycleData(cycle.id, DEPRECIATION_DATA, load);
      setSaved(load);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!cycle || !parsed || !preview || !file) return;
    setBusy(true);
    setError(undefined);
    try {
      const load: DepreciationLoad = {
        fileName: file.name,
        loadedBy: user,
        loadedAt: new Date().toISOString(),
        fiscalYear: cycle.fiscalYear,
        labels,
        spread,
        overrides,
        assetCount: parsed.assets.length,
        assets: parsed.assets,
        rows: preview,
      };
      await store.saveCycleData(cycle.id, DEPRECIATION_DATA, load);
      setSaved(load);
      setFile(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!cycle)
    return (
      <PlanningShell title="Depreciation" help={PLANNING_HELP}>
        <Notice title="No open planning cycle">Depreciation is loaded for a planning cycle. Open one in Planning Cycles first.</Notice>
      </PlanningShell>
    );

  const total = shown?.reduce((a, r) => a + r.values.reduce((b, v) => b + v, 0), 0) ?? 0;

  return (
    <PlanningShell title="Depreciation" help={PLANNING_HELP}>
      {error && (
        <Notice title="Something went wrong" tone="error">
          {error}
        </Notice>
      )}
      <InputMethodGate kind="depreciation" fallback={saved === undefined ? undefined : saved?.assets?.length ? 'upload' : saved ? 'screen' : undefined}>
        {null}
      </InputMethodGate>
      {shownMode === 'upload' && (
      <section id="dep-load" className="scroll-mt-4 bg-white rounded-lg border border-line px-4 py-3 text-[12px] space-y-2">
        <p className="text-gray-600">
          Load SAP’s depreciation projection for {cycle.name} (FY{cycle.fiscalYear}) — the Excel export as it comes (.xlsx), or a CSV. Asset rows are kept and
          subtotals skipped. Each cost center goes to profit center P0 + cost center (1002 → P01002), and all of it posts to GL 5209201 Depreciation &amp;
          Amortization. Or <b>start from actuals</b>: last year’s actual D&amp;A by profit center and month from the model. Either way, change any month in the
          table below and save.
        </p>
        {saved === undefined ? (
          <Busy label="Reading the current load…" />
        ) : saved ? (
          <p>
            Loaded: <b>{saved.fileName}</b> by {saved.loadedBy} on {new Date(saved.loadedAt).toLocaleString()} — {saved.assetCount.toLocaleString()} assets,{' '}
            {saved.rows.length} profit centers.
          </p>
        ) : (
          <p>Nothing loaded for this cycle yet.</p>
        )}
        <div className="flex flex-wrap gap-4 items-end">
          <label className="flex flex-col gap-1">
            Month columns (“Depr. 01/2027”) are
            <select className={inputCls} value={labels} onChange={(e) => setLabels(e.target.value as PeriodLabels)}>
              <option value="calendar">Calendar months (01 = January)</option>
              <option value="fiscal">Fiscal periods (01 = July)</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Monthly amounts
            <select className={inputCls} value={spread} onChange={(e) => setSpread(e.target.value as DepreciationSpread)}>
              <option value="monthly">As exported</option>
              <option value="even">Annual ÷ 12</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 grow max-w-xs">
            Profit center overrides (one “cost center = profit center” per line)
            <textarea className={`${inputCls} h-14 font-mono`} value={overrides} onChange={(e) => setOverrides(e.target.value)} placeholder="16501 = P16501" />
          </label>
          <input
            ref={input}
            type="file"
            accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void readFile(f);
            }}
          />
          <Btn small tone="primary" disabled={cycle.status === 'closed' || !!reading} onClick={() => input.current?.click()}>
            Import SAP data (.xlsx or .csv)…
          </Btn>
          <Btn small disabled={cycle.status === 'closed' || !!reading || !wf.lastClosed} onClick={() => void fromActuals()} title="Last year's actual D&A by profit center and month, from the ECC Financials Model">
            Start from actuals
          </Btn>
          {reading && <Busy label={reading} />}
        </div>
        {ov.errors.map((m) => (
          <p key={m} className="text-red-700">
            {m}
          </p>
        ))}
      </section>
      )}
      {shownMode === 'screen' && (
        <p className="text-[12px] text-gray-600">
          Depreciation by profit center, starting from the last 12 months’ actual D&amp;A in the ECC Financials Model (the income statement’s Depreciation &amp;
          Amortization accounts, shown as credits). Change any month, then save. {reading && <Busy label={reading} />}
        </p>
      )}

      {shownMode === 'upload' && parsed && file && (
        <section className="bg-white rounded-lg border border-line px-4 py-3 text-[12px] space-y-1">
          <p className="font-semibold text-ink">{file.name}</p>
          {parsed.errors.map((m) => (
            <p key={m} className="text-red-700">
              {m}
            </p>
          ))}
          {parsed.warnings.map((m) => (
            <p key={m} className="text-amber-700">
              {m}
            </p>
          ))}
          {unknownPcs.length > 0 && (
            <p className="text-amber-700">
              {unknownPcs.length} profit center(s) aren’t in the model: {unknownPcs.slice(0, 10).join(', ')}
              {unknownPcs.length > 10 ? ', …' : ''}. Add overrides for their cost centers, or load anyway.
            </p>
          )}
          {preview && (
            <div className="flex gap-2 items-center">
              <span>
                {parsed.assets.length.toLocaleString()} assets → {preview.length} profit centers, FY total {money(total)}.
              </span>
              {busy ? (
                <Busy label="Saving…" />
              ) : (
                <>
                  <Btn small tone="primary" onClick={() => void save()}>
                    {saved ? 'Replace the current load' : 'Load'}
                  </Btn>
                  <Btn small tone="secondary" onClick={() => setFile(undefined)}>
                    Cancel
                  </Btn>
                </>
              )}
            </div>
          )}
        </section>
      )}

      {shownMode && saved && !preview && (
        <ApplyToMasters kind="depreciation" load={saved} cycle={cycle}>
          Sets each master’s depreciation row to the load for its profit centers, in open months, and recalculates. Units with nothing loaded keep their
          basis D&amp;A. Approved masters are read-only.
        </ApplyToMasters>
      )}
      {shownMode === 'upload' && !preview && cycle.status !== 'closed' && <AddAsset busy={busy} onAdd={(a) => void addAsset(a)} />}
      {shownMode === 'upload' && (preview ? parsed?.assets : saved?.assets)?.length ? (
        <AssetSchedule assets={(preview ? parsed!.assets : saved!.assets)!} title={preview ? 'Preview — depreciation schedule' : 'Depreciation schedule'} fiscalYear={cycle.fiscalYear} />
      ) : null}
      {shownMode && shown && shown.length > 0 && (
        <section id="dep-by-pc" className="scroll-mt-4 bg-white rounded-lg border border-line px-4 py-3 text-[12px] overflow-x-auto">
          <div className="mb-2 flex flex-wrap items-center gap-3">
            <p className="font-semibold text-ink">By profit center — GL 5209201, expense shown negative</p>
            {draft && (
              <>
                <span className="rounded-full bg-[#FFF0B3] px-2 py-0.5 text-[11px] font-semibold text-[#7A5600]">Not saved · {draft.source}</span>
                {busy ? (
                  <Busy label="Saving…" />
                ) : (
                  <>
                    <Btn small tone="primary" onClick={() => void saveDraft()}>
                      {saved ? 'Save as the cycle’s depreciation' : 'Save'}
                    </Btn>
                    <Btn small onClick={() => setDraft(undefined)}>
                      Discard
                    </Btn>
                  </>
                )}
              </>
            )}
            {editable && !draft && <span className="text-[11px] text-muted">Change any month to adjust it, then save.</span>}
          </div>
          <table className="w-full tabular-nums">
            <thead>
              <tr className="text-gray-500 border-b border-line">
                <th className="text-left pr-3">Profit center</th>
                {histYears.map((y) => (
                  <th key={y} className="text-right px-2 bg-[#FFF8E6]" title="Actual D&A for the fiscal year, from the ECC Financials Model (as a credit)">
                    FY{y}
                  </th>
                ))}
                <th className="text-right px-2 bg-[#FFF8E6]" title="Actual D&A over the trailing 12 closed months, from the ECC Financials Model">
                  TTM actual
                </th>
                {MONTHS.map((m) => (
                  <th key={m} className="text-right px-1">
                    {m}
                  </th>
                ))}
                <th className="text-right pl-2">FY</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r, ri) => (
                <tr key={`${r.companyCode}-${r.profitCenter}`} className="border-b border-line/60">
                  <td className="pr-3 whitespace-nowrap">
                    {r.profitCenter} <span className="text-gray-500">{r.profitCenterName}</span>
                  </td>
                  {histYears.map((y) => (
                    <td key={y} className="text-right px-2 bg-[#FFFBEF] text-gray-600">
                      {byYear.has(`${r.profitCenter}|${y}`) ? money(byYear.get(`${r.profitCenter}|${y}`)!) : '–'}
                    </td>
                  ))}
                  <td className="text-right px-2 bg-[#FFFBEF] text-gray-600">{ttm.has(r.profitCenter) ? money(ttm.get(r.profitCenter)!) : '–'}</td>
                  {r.values.map((v, i) => (
                    <td key={i} className="text-right px-0.5">
                      {editable ? (
                        <input
                          aria-label={`${r.profitCenter} ${MONTHS[i]}`}
                          className="w-[78px] h-7 rounded border border-line bg-white px-1 text-right tabular-nums text-[11.5px] focus:border-ink focus:outline-none"
                          value={Math.round(v)}
                          onChange={(e) => {
                            const n = Number(e.target.value.replace(/[,\s$]/g, ''));
                            if (Number.isFinite(n)) setCell(ri, i, n);
                          }}
                        />
                      ) : (
                        money(v)
                      )}
                    </td>
                  ))}
                  <td className="text-right pl-2 font-semibold">{money(r.values.reduce((a, b) => a + b, 0))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </PlanningShell>
  );
}
