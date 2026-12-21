import { useEffect, useMemo, useRef, useState } from 'react';

import { PLANNING_HELP } from '@/components/help/planningDefinitions';
import { Btn, Busy, inputCls, Notice, PlanningShell } from '@/components/planning/ui';
import { usePlanList } from '@/hooks/PlanningContext';
import { useDax } from '@/hooks/useDax';
import { useWorkflow } from '@/hooks/useWorkflow';
import { EXPENSE_L3 } from '@/services/analysis/model';
import type { DetailRow } from '@/services/planning/detail';
import { glMapQuery, profitCenterMapQuery } from '@/services/planning/detail';
import { normGl } from '@/services/planning/drivers';
import { defaultOrgMap, ORG_MAP_DATA, ORG_MAP_ID, orgMapCsv, parseOrgMap, rollup, ROLLUP_LEVELS, type OrgMap, type RollupLevel } from '@/services/planning/regions';

const fmt = (v: number) => Math.round(v).toLocaleString();

/**
 * Regions: the profit center → plant / division / sales region / operations region table, and the cycle's masters
 * rolled up by it. The table starts from assumed defaults (regions.ts) and is edited as CSV.
 */
export function RegionsPage() {
  const { store, user } = usePlanList();
  const wf = useWorkflow();
  const pcQ = useDax(profitCenterMapQuery());
  const glQ = useDax(glMapQuery());
  const [map, setMap] = useState<OrgMap | null>();
  const [detail, setDetail] = useState<DetailRow[]>();
  const [level, setLevel] = useState<RollupLevel>('division');
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    store.getCycleData<OrgMap>(ORG_MAP_ID, ORG_MAP_DATA).then(
      (m) => live && setMap(m ?? null),
      (e) => live && setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) })
    );
    return () => {
      live = false;
    };
  }, [store]);

  const masterKey = wf.masters.map((m) => `${m.id}@${m.updatedAt}`).join(',');
  useEffect(() => {
    let live = true;
    setDetail(undefined);
    Promise.all(wf.masters.map((m) => store.getDetail(m.id))).then(
      (all) => live && setDetail(all.flat()),
      () => live && setDetail([])
    );
    return () => {
      live = false;
    };
  }, [store, masterKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // The saved table plus defaults for any profit center the model has that it doesn't.
  const rows = useMemo(() => (pcQ.rows && map !== undefined ? defaultOrgMap(pcQ.rows, map?.rows ?? []) : undefined), [pcQ.rows, map]);
  const lineOf = useMemo(() => {
    const by = new Map((glQ.rows ?? []).map((r) => [normGl(String(r.RACCT ?? '')), r]));
    return (gl: string) => {
      const r = by.get(normGl(gl));
      const l2 = String(r?.AccountL2Key ?? '');
      return l2 === '1REVENUES' ? 'rev' : l2 === '1COSTS' ? 'cogs' : String(r?.AccountL3Key ?? '') === EXPENSE_L3.opex ? 'opex' : 'other';
    };
  }, [glQ.rows]) as (gl: string) => 'rev' | 'cogs' | 'opex' | 'other';
  const table = useMemo(() => (rows && detail ? rollup(detail, rows, level, lineOf) : undefined), [rows, detail, level, lineOf]);
  const unmappedRegions = rows?.filter((r) => r.division !== 'Marketing' && r.division !== 'Admin & Ops Support' && (!r.salesRegion || !r.opsRegion)).length ?? 0;

  const download = () => {
    if (!rows) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([orgMapCsv(rows)], { type: 'text/csv' }));
    a.download = 'profit_center_mapping.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const upload = async (f: File) => {
    if (!rows) return;
    const r = parseOrgMap(await f.text(), rows);
    if (r.errors.length) return setMsg({ ok: false, text: r.errors.slice(0, 8).join(' ') });
    setBusy(true);
    try {
      const next: OrgMap = { updatedBy: user, updatedAt: new Date().toISOString(), rows: r.rows };
      await store.saveCycleData(ORG_MAP_ID, ORG_MAP_DATA, next);
      setMap(next);
      setMsg({ ok: true, text: `Saved: ${r.changed} profit center(s) changed.` });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <PlanningShell title="Regions" help={PLANNING_HELP}>
      <section className="bg-white rounded-lg border border-line px-4 py-3 text-[12px] space-y-2">
        <p className="text-gray-600">
          Which plant, division, sales region and operations region each profit center rolls up to. It starts from assumptions: division from the code
          (P01 Emulsion, P06 Asphalt, P07 Polymer, P033 Marketing, P165 Admin &amp; Ops Support) and plant from the shared code body (P01002, P06002 and
          P07002 are one plant). Regions start blank: download the table, fill in <b>sales_region</b>, <b>ops_region</b> and <b>ops_manager</b>, and upload
          it back.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Btn small tone="secondary" disabled={!rows} onClick={download}>
            Download table (CSV)
          </Btn>
          <input
            ref={input}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void upload(f);
            }}
          />
          <Btn small tone="primary" disabled={!rows || busy} onClick={() => input.current?.click()}>
            Upload edited table…
          </Btn>
          {busy && <Busy label="Saving…" />}
          <span className="text-muted">
            {rows ? `${rows.length} profit centers` : 'Reading the profit centers…'}
            {map ? ` · last saved by ${map.updatedBy} on ${new Date(map.updatedAt).toLocaleDateString()}` : ' · using the assumed defaults'}
          </span>
        </div>
        {msg && <p className={msg.ok ? 'text-green-800' : 'text-red-700'}>{msg.text}</p>}
        {unmappedRegions > 0 && <p className="text-amber-700">{unmappedRegions} plant profit center(s) have no sales or operations region yet.</p>}
      </section>

      {pcQ.error && (
        <Notice title="Couldn’t read the profit centers" tone="error">
          {pcQ.error.message}
        </Notice>
      )}

      <section className="bg-white rounded-lg border border-line px-4 py-3 text-[12px] overflow-x-auto">
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <p className="font-semibold text-ink">{wf.cycle ? `${wf.cycle.name}: masters rolled up` : 'Roll-up'}</p>
          <label className="inline-flex items-center gap-1.5">
            by
            <select className={inputCls} value={level} onChange={(e) => setLevel(e.target.value as RollupLevel)}>
              {ROLLUP_LEVELS.map((l) => (
                <option key={l.key} value={l.key}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
          <span className="text-muted">Full year, from each master’s profit center / GL detail as last saved.</span>
        </div>
        {!wf.masters.length ? (
          <p>No master plans in this cycle yet.</p>
        ) : !table ? (
          <Busy label="Reading the masters’ detail…" />
        ) : (
          <table className="w-full tabular-nums">
            <thead>
              <tr className="text-gray-500 border-b border-line">
                <th className="text-left pr-3">{ROLLUP_LEVELS.find((l) => l.key === level)!.label}</th>
                <th className="text-right px-2">Profit centers</th>
                <th className="text-right px-2">Revenue</th>
                <th className="text-right px-2">Gross margin</th>
                <th className="text-right px-2">GM %</th>
                <th className="text-right px-2">OpEx</th>
                <th className="text-right pl-2">Net income</th>
              </tr>
            </thead>
            <tbody>
              {table.map((r) => (
                <tr key={r.key} className="border-b border-line/60">
                  <td className="pr-3 font-semibold text-ink">{r.key}</td>
                  <td className="text-right px-2">{r.pcs}</td>
                  <td className="text-right px-2">{fmt(r.revenue)}</td>
                  <td className="text-right px-2">{fmt(r.grossMargin)}</td>
                  <td className="text-right px-2">{Math.abs(r.revenue) >= 1 ? `${((r.grossMargin / r.revenue) * 100).toFixed(1)}%` : '—'}</td>
                  <td className="text-right px-2">{fmt(r.opex)}</td>
                  <td className="text-right pl-2 font-semibold">{fmt(r.netIncome)}</td>
                </tr>
              ))}
              <tr className="font-bold">
                <td className="pr-3">Total</td>
                <td className="text-right px-2">{table.reduce((a, r) => a + r.pcs, 0)}</td>
                <td className="text-right px-2">{fmt(table.reduce((a, r) => a + r.revenue, 0))}</td>
                <td className="text-right px-2">{fmt(table.reduce((a, r) => a + r.grossMargin, 0))}</td>
                <td />
                <td className="text-right px-2">{fmt(table.reduce((a, r) => a + r.opex, 0))}</td>
                <td className="text-right pl-2">{fmt(table.reduce((a, r) => a + r.netIncome, 0))}</td>
              </tr>
            </tbody>
          </table>
        )}
      </section>
    </PlanningShell>
  );
}
