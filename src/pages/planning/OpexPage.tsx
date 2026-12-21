import { InputMethodGate } from '@/components/planning/InputMethod';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { PLANNING_HELP } from '@/components/help/planningDefinitions';
import { ApplyToMasters } from '@/components/planning/ApplyLoad';
import { Btn, Busy, inputCls, Notice, PlanningShell } from '@/components/planning/ui';
import { usePlanList } from '@/hooks/PlanningContext';
import { useWorkflow } from '@/hooks/useWorkflow';
import { runDax } from '@/services/financials/runDax';
import {
  DEFAULT_ESCALATOR,
  MONTHS,
  OPEX_DATA,
  OPEX_TEMPLATE_DATA,
  buildOpexTemplate,
  opexTemplateCsv,
  parseOpex,
  type OpexLoad,
  type OpexTemplate,
} from '@/services/planning/opex';

const fmt = (v: number) => Math.round(v).toLocaleString();

function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

/**
 * 1b OpEx: generate the pre-filled template (trailing 12 months by month × (1 + escalator)) for every profit center
 * × operating expense GL in the cycle's masters, take it back with overrides, and apply it to the masters.
 */
export function OpexPage() {
  const { store, user } = usePlanList();
  const wf = useWorkflow();
  const cycle = wf.cycle;
  const [template, setTemplate] = useState<OpexTemplate | null>();
  const [saved, setSaved] = useState<OpexLoad | null>();
  const [esc, setEsc] = useState(String(DEFAULT_ESCALATOR * 100));
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [file, setFile] = useState<{ name: string; text: string }>();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!cycle) return;
    let live = true;
    setTemplate(undefined);
    setSaved(undefined);
    Promise.all([store.getCycleData<OpexTemplate>(cycle.id, OPEX_TEMPLATE_DATA), store.getCycleData<OpexLoad>(cycle.id, OPEX_DATA)]).then(
      ([t, l]) => live && (setTemplate(t ?? null), setSaved(l ?? null)),
      (e) => live && setError(e instanceof Error ? e.message : String(e))
    );
    return () => {
      live = false;
    };
  }, [store, cycle]);

  const parsed = useMemo(() => (file && template ? parseOpex(file.text, template) : undefined), [file, template]);
  const shown = parsed && !parsed.errors.length ? parsed.rows : saved?.rows;
  const byPc = useMemo(() => {
    const m = new Map<string, { name: string; values: number[] }>();
    for (const r of shown ?? []) {
      const t = m.get(r.profitCenter) ?? { name: r.profitCenterName, values: Array.from({ length: 12 }, () => 0) };
      r.values.forEach((v, i) => (t.values[i] -= v));
      m.set(r.profitCenter, t);
    }
    return [...m].sort(([a], [b]) => a.localeCompare(b));
  }, [shown]);

  if (!cycle)
    return (
      <PlanningShell title="OpEx Files" help={PLANNING_HELP}>
        <Notice title="No open planning cycle">OpEx is loaded for a planning cycle. Open one in Planning Cycles first.</Notice>
      </PlanningShell>
    );

  const generate = async () => {
    const e = Number(esc) / 100;
    if (!Number.isFinite(e) || e < -0.5 || e > 1) return setError('The escalator should be a percentage between -50 and 100.');
    if (!wf.lastClosed) return setError('The model’s last closed period isn’t known yet; try again in a moment.');
    if (!wf.masters.length) return setError('Build the cycle’s master plans first: the template covers their profit centers.');
    setBusy('Reading the trailing 12 months of operating expenses…');
    setError(undefined);
    try {
      const t = await buildOpexTemplate({ scopes: wf.masters.map((m) => m.scope), lastClosed: wf.lastClosed, fiscalYear: cycle.fiscalYear, escalator: e, user, run: runDax });
      await store.saveCycleData(cycle.id, OPEX_TEMPLATE_DATA, t);
      setTemplate(t);
      download(`OpEx_FY${cycle.fiscalYear}_template.csv`, opexTemplateCsv(t));
    } catch (x) {
      setError(x instanceof Error ? x.message : String(x));
    } finally {
      setBusy(undefined);
    }
  };

  const save = async () => {
    if (!parsed || parsed.errors.length || !file || !template) return;
    setBusy('Saving…');
    try {
      // A file replaces the numbers; who submitted which profit center on screen is kept.
      const load: OpexLoad = {
        fileName: file.name,
        loadedBy: user,
        loadedAt: new Date().toISOString(),
        fiscalYear: cycle.fiscalYear,
        rows: parsed.rows,
        overrides: parsed.overrides,
        templateAt: template.generatedAt,
        ...(saved?.submissions ? { submissions: saved.submissions } : {}),
      };
      await store.saveCycleData(cycle.id, OPEX_DATA, load);
      setSaved(load);
      setFile(undefined);
    } catch (x) {
      setError(x instanceof Error ? x.message : String(x));
    } finally {
      setBusy(undefined);
    }
  };

  const closed = cycle.status === 'closed';
  const total = byPc.reduce((a, [, r]) => a + r.values.reduce((b, v) => b + v, 0), 0);

  return (
    <PlanningShell title="OpEx Files" help={PLANNING_HELP}>
      <InputMethodGate kind="opex" here="upload" routes={{ screen: '/planning/opex-lines' }} fallback={saved ? (saved.fileName.startsWith('On-screen') ? 'screen' : 'upload') : undefined}>
      {error && (
        <Notice title="Something went wrong" tone="error">
          {error}
        </Notice>
      )}
      <section id="opex-template" className="scroll-mt-4 bg-white rounded-lg border border-line px-4 py-3 text-[12px] space-y-2">
        <p className="text-gray-600">
          One template for every profit center × operating expense GL in {cycle.name}’s masters, Jul–Jun. Each month is pre-filled with the same month of the
          trailing 12 months × (1 + escalator), so last year’s seasonality carries over. Change a month (say why in <b>override_reason</b>) or a row’s{' '}
          <b>escalator_pct</b>; months left on the pre-fill follow the row’s escalator. Costs are positive in the file.
        </p>
        <div className="flex flex-wrap gap-3 items-end">
          <label className="flex flex-col gap-1">
            Escalator %
            <input className={`${inputCls} w-20`} value={esc} onChange={(e) => setEsc(e.target.value)} aria-label="Escalator percent" />
          </label>
          <Btn small tone="primary" disabled={!!busy || closed} onClick={() => void generate()}>
            {template ? 'Regenerate template' : 'Generate template'}
          </Btn>
          {template && (
            <Btn small tone="secondary" onClick={() => download(`OpEx_FY${cycle.fiscalYear}_template.csv`, opexTemplateCsv(template))}>
              Download it again
            </Btn>
          )}
          <input ref={input} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void f.text().then((text) => setFile({ name: f.name, text })); }} />
          <Btn small tone="primary" disabled={!template || !!busy || closed} onClick={() => input.current?.click()}>
            Upload filled template…
          </Btn>
          {busy && <Busy label={busy} />}
          {template && (
            <Link to="/planning/opex-lines" className="h-8 px-3 rounded-lg border border-line inline-flex items-center font-semibold text-ink hover:bg-soft">
              Or enter on screen (OpEx on screen) →
            </Link>
          )}
        </div>
        {template === undefined || saved === undefined ? (
          <Busy label="Reading…" />
        ) : (
          <p>
            {template ? `Template: ${template.rows.length.toLocaleString()} rows, ${+(template.escalator * 100).toFixed(2)}% escalator, made ${new Date(template.generatedAt).toLocaleString()} by ${template.generatedBy}. ` : 'No template yet. '}
            {saved ? `Loaded: ${saved.fileName} by ${saved.loadedBy} on ${new Date(saved.loadedAt).toLocaleString()} (${saved.overrides} overridden rows).` : 'Nothing loaded yet.'}
            {saved && template && saved.templateAt !== template.generatedAt && ' The template was regenerated after this load.'}
          </p>
        )}
      </section>

      {parsed && file && (
        <section className="bg-white rounded-lg border border-line px-4 py-3 text-[12px] space-y-1">
          <p className="font-semibold text-ink">{file.name}</p>
          {parsed.errors.slice(0, 30).map((m) => (
            <p key={m} className="text-red-700">
              {m}
            </p>
          ))}
          {parsed.errors.length > 30 && <p className="text-red-700">…and {parsed.errors.length - 30} more.</p>}
          {parsed.warnings.map((m) => (
            <p key={m} className="text-amber-700">
              {m}
            </p>
          ))}
          {!parsed.errors.length && (
            <div className="flex gap-2 items-center">
              <span>
                {parsed.rows.length.toLocaleString()} rows, {parsed.overrides} overridden; FY total {fmt(total)}.
              </span>
              <Btn small tone="primary" disabled={!!busy} onClick={() => void save()}>
                {saved ? 'Replace the current load' : 'Load'}
              </Btn>
              <Btn small tone="secondary" onClick={() => setFile(undefined)}>
                Cancel
              </Btn>
            </div>
          )}
        </section>
      )}

      {saved && !(parsed && !parsed.errors.length) && (
        <ApplyToMasters kind="opex" load={saved} cycle={cycle}>
          Sets each master’s operating expense rows to the load for its profit centers, in open months, and recalculates. Units with nothing loaded keep
          their basis. Approved masters are read-only.
        </ApplyToMasters>
      )}

      {byPc.length > 0 && (
        <section id="opex-loaded" className="scroll-mt-4 bg-white rounded-lg border border-line px-4 py-3 text-[12px] overflow-x-auto">
          <p className="mb-2 font-semibold text-ink">{parsed && !parsed.errors.length ? 'Preview' : 'Loaded'} — operating expenses by profit center (cost positive)</p>
          <table className="w-full tabular-nums">
            <thead>
              <tr className="text-gray-500 border-b border-line">
                <th className="text-left pr-3">Profit center</th>
                {MONTHS.map((m) => (
                  <th key={m} className="text-right px-1">
                    {m}
                  </th>
                ))}
                <th className="text-right pl-2">FY</th>
              </tr>
            </thead>
            <tbody>
              {byPc.map(([pc, r]) => (
                <tr key={pc} className="border-b border-line/60">
                  <td className="pr-3 whitespace-nowrap">
                    {pc} <span className="text-gray-500">{r.name}</span>
                  </td>
                  {r.values.map((v, i) => (
                    <td key={i} className="text-right px-1">
                      {fmt(v)}
                    </td>
                  ))}
                  <td className="text-right pl-2 font-semibold">{fmt(r.values.reduce((a, b) => a + b, 0))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      </InputMethodGate>
    </PlanningShell>
  );
}
