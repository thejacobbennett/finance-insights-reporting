import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { PLANNING_HELP } from '@/components/help/planningDefinitions';
import { FilterBar, FilterField, filterSelectCls, InputModeToggle } from '@/components/planning/BudgetChrome';
import { InputMethodGate, useInputMethod } from '@/components/planning/InputMethod';
import { Busy, Notice, PlanningShell } from '@/components/planning/ui';
import { usePlanList } from '@/hooks/PlanningContext';
import { useDax } from '@/hooks/useDax';
import { usePlanningSetup } from '@/hooks/usePlanningSetup';
import { useWorkflow } from '@/hooks/useWorkflow';
import {
  applyOpexEdits,
  buildOpexTemplate,
  MONTHS,
  OPEX_DATA,
  OPEX_TEMPLATE_DATA,
  opexKey,
  systemAmounts,
  type OpexEdit,
  type OpexLoad,
  type OpexTemplate,
  type OpexTemplateRow,
} from '@/services/planning/opex';
import { divisionOf, ORG_MAP_DATA, ORG_MAP_ID, plantOf, type OrgMap } from '@/services/planning/regions';
import { runDax } from '@/services/financials/runDax';
import type { PlanScope } from '@/services/planning/model';

/** A GL's group in the income statement hierarchy (level 4, e.g. DEMO1OPERSAL Salaries). */
type GlGroup = { code: string; name: string };

/** Each GL's parent node: level 4, or level 3 when the GL itself sits at level 4. */
const glGroupsQuery = (gls: string[]) =>
  `EVALUATE SUMMARIZECOLUMNS(DIM_SAP_HIERARCHY_1INCSTMT[RACCT], DIM_SAP_HIERARCHY_1INCSTMT[AccountL3Key], DIM_SAP_HIERARCHY_1INCSTMT[AccountL3], DIM_SAP_HIERARCHY_1INCSTMT[AccountL4Key], DIM_SAP_HIERARCHY_1INCSTMT[AccountL4], TREATAS({${gls
    .map((g) => `"${g.replace(/"/g, '""')}"`)
    .join(', ')}}, DIM_SAP_HIERARCHY_1INCSTMT[RACCT]))`;

const OTHER: GlGroup = { code: '', name: 'Other operating expenses' };
const sumAt = (list: number[][], i: number) => list.reduce((a, v) => a + (v[i] ?? 0), 0);

const fmt = (v: number) => Math.round(v).toLocaleString();
const cellCls = 'w-[84px] h-8 rounded-md border border-line bg-white px-1.5 text-right tabular-nums text-[12px] focus:border-ink focus:outline-none';
const pcKey = (company: string, pc: string) => `${company}|${pc}`;
const ALL = '';
/** The profit-center picker's "whole plant" choice (the forms' F- tab: the plant's A- and P- profit centers together). */
const WHOLE_PLANT = '__plant__';

/** An annual amount spread over Jul–Jun like the trailing 12 months (evenly if they're empty), in whole dollars. */
export function spreadAnnual(annual: number, profile: number[]): number[] {
  const total = profile.reduce((a, b) => a + b, 0);
  const shares = total > 0 ? profile.map((v) => v / total) : profile.map(() => 1 / 12);
  // Whole dollars that add up exactly: round down, then hand the leftover dollars to the largest remainders.
  const exact = shares.map((v) => annual * v);
  const out = exact.map((v) => Math.floor(v));
  let left = Math.round(annual) - out.reduce((a, b) => a + b, 0);
  const order = exact.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0]);
  for (let j = 0; left > 0; j = (j + 1) % 12, left--) out[order[j][1]]++;
  for (let j = 0; left < 0; j = (j + 1) % 12, left++) out[order[11 - j][1]]--;
  return out;
}

export type BudgetLinesMode = 'lines' | 'submissions';

const TITLE: Record<BudgetLinesMode, string> = { lines: 'OpEx on screen (leads)', submissions: 'OpEx Submissions' };

/**
 * On-screen operating expenses for one profit center (as in the prototype): each GL with three fiscal years and the
 * trailing 12 months for reference, then a total and Jul–Jun. Saves into the cycle's OpEx load (the same one the
 * OpEx template upload writes), so it's applied to masters the same way. Cells save when you leave them.
 *
 * - Budget Lines (`lines`): every profit center in the template, with an escalator per GL.
 * - OpEx Submissions (`submissions`): the profit centers you're assigned (leads: all), no escalator, and a Submit
 *   that records who submitted each profit center and when.
 *
 * Several people save into the same load, so each save re-reads it and merges only the rows changed here.
 */
export function BudgetLinesPage({ mode = 'lines' }: { mode?: BudgetLinesMode }) {
  const { store, user } = usePlanList();
  const setup = usePlanningSetup();
  const wf = useWorkflow();
  const cycle = wf.cycle;
  const me = user.trim().toLowerCase();
  const [savedTemplate, setTemplate] = useState<OpexTemplate | null>();
  // No template generated yet: build one live from the model for a company, so the history shows by default
  // (FY history + TTM, months pre-filled from the last 12 × 3%). Saving works the same; other companies' rows are kept.
  const coList = useDax(savedTemplate === null ? 'EVALUATE SUMMARIZECOLUMNS(DIM_COMPANY[CompanyNameWithCode])' : null);
  const historyCompanies = useMemo(
    () => (cycle?.scope?.companies?.length ? cycle.scope.companies : (coList.rows ?? []).map((r) => String(r.CompanyNameWithCode ?? '')).filter(Boolean).sort()),
    [cycle, coList.rows]
  );
  const [historyCompany, setHistoryCompany] = useState('');
  const liveCompany = historyCompany || historyCompanies[0] || '';
  const [liveTemplate, setLiveTemplate] = useState<{ company: string; t: OpexTemplate }>();
  const [liveError, setLiveError] = useState<string>();
  useEffect(() => {
    if (savedTemplate !== null || !cycle || !wf.lastClosed || !liveCompany || liveTemplate?.company === liveCompany) return;
    let live = true;
    setLiveError(undefined);
    buildOpexTemplate({ scopes: [{ companies: [liveCompany], profitCenters: [] } as unknown as PlanScope], lastClosed: wf.lastClosed, fiscalYear: cycle.fiscalYear, escalator: 0.03, user, run: runDax }).then(
      (t) => live && setLiveTemplate({ company: liveCompany, t }),
      (e) => live && setLiveError(e instanceof Error ? e.message : String(e))
    );
    return () => {
      live = false;
    };
  }, [savedTemplate, cycle, wf.lastClosed, liveCompany]); // eslint-disable-line react-hooks/exhaustive-deps
  const template: OpexTemplate | null | undefined =
    savedTemplate === undefined ? undefined : savedTemplate ?? (liveTemplate?.company === liveCompany ? liveTemplate.t : undefined);
  const [load, setLoad] = useState<OpexLoad | null>();
  const [org, setOrg] = useState<OrgMap | null>();
  const [company, setCompany] = useState('');
  const [plant, setPlant] = useState(ALL);
  const [pc, setPc] = useState('');
  const [applied, setApplied] = useState({ company: '', pc: '', plant: ALL });
  // Annual (as the plant OpEx forms: one FY figure per GL, spread by the trailing 12 months) or month by month.
  const { method } = useInputMethod('opex', 'screen');
  const [view, setView] = useState<'annual' | 'monthly'>(mode === 'submissions' ? 'annual' : 'monthly');
  const [edits, setEdits] = useState<Map<string, OpexEdit>>(new Map());
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const [busy, setBusy] = useState<string>();
  const saving = useRef(false);

  useEffect(() => {
    if (!cycle) return;
    let live = true;
    Promise.all([
      store.getCycleData<OpexTemplate>(cycle.id, OPEX_TEMPLATE_DATA),
      store.getCycleData<OpexLoad>(cycle.id, OPEX_DATA),
      store.getCycleData<OrgMap>(ORG_MAP_ID, ORG_MAP_DATA).catch(() => undefined),
    ]).then(
      ([t, l, o]) => {
        if (!live) return;
        setTemplate(t ?? null);
        setLoad(l ?? null);
        setOrg(o ?? null);
      },
      (e) => live && setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) })
    );
    return () => {
      live = false;
    };
  }, [store, cycle]);

  // OpEx Submissions: only the profit centers you plan (owner or backup), unless you're a lead.
  const mineOnly = mode === 'submissions' && !setup.isLead;
  const myUnits = useMemo(
    () => (wf.loaded?.assignments ?? []).filter((a) => a.userEmail === me && a.role !== 'reviewer').flatMap((a) => a.units),
    [wf.loaded, me]
  );
  const allowed = (r: OpexTemplateRow) => !mineOnly || myUnits.some((u) => u === r.pcName || u.includes(r.pc));

  const plantName = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of org?.rows ?? []) m.set(r.profitCenter, r.plantName ? `${r.plant} — ${r.plantName}` : r.plant);
    return (code: string) => m.get(code) ?? plantOf(code);
  }, [org]);

  const rows = useMemo(() => (template?.rows ?? []).filter(allowed), [template, myUnits, mineOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  const companies = useMemo(() => [...new Set(rows.map((r) => r.company))].sort(), [rows]);
  // Budget Lines (as the prototype): a Division filter (Emulsion P01, Asphalt P06, Polymer P07, …) narrows the profit
  // centers, and a GL Type filter shows one GL group.
  const [division, setDivision] = useState(ALL);
  const [glType, setGlType] = useState(ALL);
  const [appliedGlType, setAppliedGlType] = useState(ALL);
  const divisions = useMemo(() => [...new Set(rows.filter((r) => !company || r.company === company).map((r) => divisionOf(r.pc)))].sort(), [rows, company]);
  const inDivision = (pcCode: string) => division === ALL || divisionOf(pcCode) === division;
  const plants = useMemo(
    () => [...new Set(rows.filter((r) => (!company || r.company === company) && inDivision(r.pc)).map((r) => plantName(r.pc)))].sort(),
    [rows, company, plantName, division] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const pcs = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of rows) if ((!company || r.company === company) && inDivision(r.pc) && (plant === ALL || plantName(r.pc) === plant)) m.set(r.pc, r.pcName);
    return [...m].sort(([a], [b]) => a.localeCompare(b));
  }, [rows, company, plant, plantName, division]); // eslint-disable-line react-hooks/exhaustive-deps

  // First profit center once the rows are known — and again when the rows change under the current pick (switching
  // the history company builds a new template, so the old company's profit center isn't in it).
  useEffect(() => {
    if (!rows.length) return;
    if (applied.pc && (applied.pc === WHOLE_PLANT || rows.some((r) => r.company === applied.company && r.pc === applied.pc))) return;
    const first = rows[0];
    setCompany(first.company);
    setPc(first.pc);
    setApplied({ company: first.company, pc: first.pc, plant: ALL });
  }, [rows, applied.pc, applied.company]);

  const current = useMemo(() => new Map((load?.rows ?? []).map((r) => [opexKey(r.companyCode, r.profitCenter, r.glAccount), r])), [load]);
  // The whole plant (the forms' F- tab): every profit center of the plant (A- asphalt and P- polymer) added up by GL,
  // read only — entries are made on each profit center.
  const whole = applied.pc === WHOLE_PLANT;
  const plantParts = useMemo(
    () => (whole ? rows.filter((r) => r.company === applied.company && plantName(r.pc) === applied.plant) : []),
    [rows, applied, whole, plantName]
  );
  const lines = useMemo(() => {
    if (!whole) return rows.filter((r) => r.company === applied.company && r.pc === applied.pc);
    const by = new Map<string, OpexTemplateRow>();
    for (const r of plantParts) {
      const t = by.get(r.gl);
      if (!t) by.set(r.gl, { ...r, pc: WHOLE_PLANT, pcName: applied.plant, profile: [...r.profile], history: r.history ? [...r.history] : undefined });
      else {
        r.profile.forEach((v, i) => (t.profile[i] += v));
        if (r.history) t.history = r.history.map((v, i) => v + (t.history?.[i] ?? 0));
      }
    }
    return [...by.values()];
  }, [rows, applied, whole, plantParts]);

  // GL group header rows: each template GL's parent in the income statement hierarchy, read once per template.
  const [groups, setGroups] = useState<Map<string, GlGroup>>(new Map());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  useEffect(() => {
    const gls = [...new Set((template?.rows ?? []).map((r) => r.gl))];
    if (!gls.length) return;
    let live = true;
    runDax(glGroupsQuery(gls)).then(
      (res) => {
        if (!live) return;
        const m = new Map<string, GlGroup>();
        for (const r of res) {
          const gl = String(r.RACCT ?? '');
          const l4 = String(r.AccountL4Key ?? '');
          const leafAtL4 = !l4 || l4.replace(/^0+/, '') === gl.replace(/^0+/, '');
          const key = leafAtL4 ? String(r.AccountL3Key ?? '') : l4;
          const name = leafAtL4 ? String(r.AccountL3 ?? '') : String(r.AccountL4 ?? '');
          if (gl && key) m.set(gl, { code: `DEMO${key}`, name });
        }
        setGroups(m);
      },
      () => undefined // no groups: the lines show ungrouped
    );
    return () => {
      live = false;
    };
  }, [template]);
  /** The profit center's lines under their group headers, in template order. */
  const grouped = useMemo(() => {
    const out: { group: GlGroup; rows: OpexTemplateRow[] }[] = [];
    const at = new Map<string, number>();
    for (const r of lines) {
      const g = groups.get(r.gl) ?? (groups.size ? OTHER : undefined);
      const k = g?.code ?? '';
      if (appliedGlType !== ALL && k !== appliedGlType) continue;
      if (!at.has(k)) {
        at.set(k, out.length);
        out.push({ group: g ?? { code: '', name: '' }, rows: [] });
      }
      out[at.get(k)!].rows.push(r);
    }
    return out;
  }, [lines, groups, appliedGlType]);
  /** The GL groups (types) the profit center's lines fall in, for the GL Type filter. */
  const glTypes = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of lines) {
      const g = groups.get(r.gl);
      if (g) m.set(g.code, g.name);
    }
    return [...m].sort(([a], [b]) => a.localeCompare(b));
  }, [lines, groups]);
  const submitted = load?.submissions?.[pcKey(applied.company, applied.pc)];

  /** What a row shows: the unsaved edit, else the saved load, else the pre-fill. */
  const rowState = (k: string, profile: number[]): OpexEdit => {
    const e = edits.get(k);
    if (e) return e;
    const saved = load?.edits?.[k];
    const cur = current.get(k);
    const escalator = saved?.escalator ?? template!.escalator;
    return { escalator, months: cur ? cur.values.map((v) => -v || 0) : systemAmounts(profile, escalator), reason: saved?.reason ?? '' };
  };
  const update = (k: string, profile: number[], f: (e: OpexEdit) => OpexEdit) => setEdits((m) => new Map(m).set(k, f(rowState(k, profile))));
  /** A row's months: its own, or for the whole plant the sum of its profit centers' rows for that GL. */
  const monthsOf = (r: OpexTemplateRow): number[] =>
    r.pc !== WHOLE_PLANT
      ? rowState(opexKey(r.company, r.pc, r.gl), r.profile).months
      : plantParts.filter((x) => x.gl === r.gl).reduce((acc, x) => acc.map((v, i) => v + rowState(opexKey(x.company, x.pc, x.gl), x.profile).months[i]), Array(12).fill(0) as number[]);

  /** Saves the changed rows on top of the latest saved load; `submit` also records this profit center as submitted. */
  const save = async (submit = false) => {
    if (!cycle || !template || saving.current) return;
    if (!edits.size && !submit) return;
    saving.current = true;
    setBusy(submit ? 'Submitting…' : 'Saving…');
    try {
      const latest = (await store.getCycleData<OpexLoad>(cycle.id, OPEX_DATA)) ?? null;
      const r = applyOpexEdits(template, latest?.rows, edits, latest?.edits);
      // Errors only come from rows changed here (a changed month with no reason yet): nothing is saved until fixed.
      if (r.errors.length) {
        setMsg({ ok: false, text: r.errors.slice(0, 6).join(' ') });
        return;
      }
      const keep = { ...(latest?.edits ?? {}) };
      for (const [k, e] of edits) keep[k] = { escalator: e.escalator, reason: e.reason };
      const at = new Date().toISOString();
      const next: OpexLoad = {
        fileName: `On-screen entry (${TITLE[mode]})`,
        loadedBy: user,
        loadedAt: at,
        fiscalYear: cycle.fiscalYear,
        rows: r.rows,
        overrides: r.overrides,
        templateAt: template.generatedAt,
        edits: keep,
        submissions: { ...(latest?.submissions ?? {}), ...(submit ? { [pcKey(applied.company, applied.pc)]: { by: user, at } } : {}) },
      };
      await store.saveCycleData(cycle.id, OPEX_DATA, next);
      setLoad(next);
      setEdits(new Map());
      setMsg({
        ok: true,
        text: submit ? `Submitted ${applied.pc}.` : mode === 'submissions' ? 'Saved.' : 'Saved. Apply it to the masters on OpEx Files when you’re ready.',
      });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      saving.current = false;
      setBusy(undefined);
    }
  };
  // Leaving a cell saves (after a moment, so tabbing along a row is one save).
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const saveSoon = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 600);
  };

  const title = TITLE[mode];
  if (!cycle)
    return (
      <PlanningShell title={title} help={PLANNING_HELP}>
        <Notice title="No open planning cycle">Operating expenses are entered for a planning cycle. Open one in Planning Cycles first.</Notice>
      </PlanningShell>
    );

  const years = template?.historyYears ?? [];
  const closed = cycle.status === 'closed';
  const showEscalator = mode === 'lines';

  return (
    <PlanningShell title={title} help={PLANNING_HELP}>
      {/* How OpEx comes in this cycle (lines); profit center owners' submissions page just shows the screen. */}
      {mode === 'submissions' ? (
        <InputModeToggle current="screen" upload="/planning/opex" screen="/planning/opex-submissions" />
      ) : (
        <InputMethodGate kind="opex" here="screen" routes={{ upload: '/planning/opex' }} fallback="screen">
          {null}
        </InputMethodGate>
      )}
      {(mode === 'submissions' || method === 'screen') && (<>
      {savedTemplate === null && (
        <p className="flex flex-wrap items-center gap-2 text-[12px] text-gray-600">
          History from the ECC Financials Model for
          <select value={liveCompany} onChange={(e) => (setHistoryCompany(e.target.value), setLiveTemplate(undefined))} className={`${filterSelectCls} min-w-[16rem]`} aria-label="Company">
            {historyCompanies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          — months start from the last 12 × 3%. (No OpEx template has been generated for the cycle; a lead can on{' '}
          <Link to="/planning/opex" className="underline">
            OpEx Files
          </Link>
          .)
        </p>
      )}
      {liveError && <Notice title="Couldn’t read the history" tone="error">{liveError}</Notice>}
      {template === undefined && !liveError && <Busy label="Reading the operating expenses from the model…" />}
      {template && mineOnly && !rows.length && (
        <Notice title="No profit centers assigned to you">Ask a planning lead to give you your profit centers (Planning Cycles → Profit center assignments).</Notice>
      )}
      {template && rows.length > 0 && (
        <>
          <FilterBar
            onApply={() => {
              setApplied({ company, pc, plant });
              setAppliedGlType(glType);
            }}
          >
            <FilterField label="Company">
              <select
                className={filterSelectCls}
                value={company}
                onChange={(e) => {
                  setCompany(e.target.value);
                  setPlant(ALL);
                }}
              >
                {companies.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </FilterField>
            {mode === 'lines' && (
              <FilterField label="Division">
                <select
                  className={filterSelectCls}
                  value={division}
                  onChange={(e) => {
                    setDivision(e.target.value);
                    setPlant(ALL);
                  }}
                >
                  <option value={ALL}>All Divisions</option>
                  {divisions.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </FilterField>
            )}
            <FilterField label="Plant">
              <select className={filterSelectCls} value={plant} onChange={(e) => setPlant(e.target.value)}>
                <option value={ALL}>All Plants</option>
                {plants.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </FilterField>
            <FilterField label="Profit Center">
              <select className={`${filterSelectCls} min-w-[18rem]`} value={pc} onChange={(e) => setPc(e.target.value)}>
                {plant !== ALL && pcs.length > 1 && <option value={WHOLE_PLANT}>Whole plant (F-) — all its profit centers</option>}
                {pcs.map(([code, name]) => (
                  <option key={code} value={code}>
                    {code} — {name}
                  </option>
                ))}
              </select>
            </FilterField>
            {mode === 'lines' && (
              <FilterField label="GL Type">
                <select className={filterSelectCls} value={glType} onChange={(e) => setGlType(e.target.value)}>
                  <option value={ALL}>All Types</option>
                  {glTypes.map(([code, name]) => (
                    <option key={code} value={code}>
                      {name || code}
                    </option>
                  ))}
                </select>
              </FilterField>
            )}
          </FilterBar>

          <section className="bg-white rounded-xl border border-line text-[12px]">
            <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-line">
              <p className="font-semibold text-ink">
                {mode === 'submissions' ? 'OpEx Budget' : 'Budget Entry'} <span className="font-mono text-muted">{applied.pc}</span>{' '}
                <span className="text-muted">FY{cycle.fiscalYear}</span>
              </p>
              {submitted && (
                <span className="rounded-full bg-[#E1EEDF] px-2 py-0.5 text-[11px] font-semibold text-[#2F5E3E]" data-guide-title="Submitted" data-guide-text="When and by whom. Changes after this need submitting again.">
                  Submitted {new Date(submitted.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} by {submitted.by}
                </span>
              )}
              {whole && <span className="rounded-full bg-soft px-2 py-0.5 text-[11px] font-semibold text-gray-700">Whole plant: {plantParts.length ? [...new Set(plantParts.map((r) => r.pc))].join(' + ') : '—'} · read only</span>}
              <span className="ml-auto inline-flex items-center gap-3">
                <span role="group" aria-label="View" className="inline-flex rounded-lg border border-line p-0.5">
                  {(['annual', 'monthly'] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={view === v}
                      onClick={() => setView(v)}
                      className={`rounded-md px-2.5 py-0.5 text-[11.5px] ${view === v ? 'bg-ink text-white font-semibold' : 'text-gray-700 hover:bg-soft'}`}
                    >
                      {v === 'annual' ? 'Annual' : 'Monthly'}
                    </button>
                  ))}
                </span>
                <span className="italic text-muted">Tab away from a cell to auto-save</span>
                {edits.size > 0 && !busy && <span className="text-[#8A5A00] font-semibold">{edits.size} unsaved row(s)</span>}
                {busy && <Busy label={busy} />}
                {mode === 'submissions' && (
                  <button
                    type="button"
                    disabled={closed || !!busy || !lines.length || whole}
                    onClick={() => void save(true)}
                    className="h-8 px-4 rounded-lg bg-[#F2B705] text-[#1A1A1A] font-semibold disabled:opacity-40"
                    title="Save and mark this profit center's operating expenses as submitted"
                  >
                    ✈ Submit
                  </button>
                )}
              </span>
            </div>
            {msg && <p className={`px-4 pt-2 ${msg.ok ? 'text-green-800' : 'text-red-700'}`}>{msg.text}</p>}
            {!lines.length ? (
              <p className="px-4 py-3 text-muted">No operating expense lines for this profit center in the template.</p>
            ) : (
              <div className="overflow-x-auto" onBlur={saveSoon}>
                <table className="tabular-nums whitespace-nowrap">
                  <thead>
                    <tr className="text-left text-gray-600 border-b border-line">
                      <th className="px-3 py-2 sticky left-0 bg-white">GL Code</th>
                      <th className="px-3 py-2">Description</th>
                      {years.map((y) => (
                        <th key={y} className="px-2 py-2 text-right bg-[#FFF8E6] text-[#B07A00]">
                          FY{y}
                        </th>
                      ))}
                      <th className="px-2 py-2 text-right bg-[#FFF8E6] text-[#B07A00] border-r-2 border-ink">TTM</th>
                      {showEscalator && <th className="px-2 py-2 text-center">Escalator %</th>}
                      {view === 'annual' ? (
                        <th className="px-2 py-2 text-right bg-[#FFF4D6]" title="The year's amount, spread over Jul–Jun like the trailing 12 months">
                          FY{cycle.fiscalYear}
                        </th>
                      ) : (
                        <>
                          <th className="px-2 py-2 text-right bg-[#FFF4D6]">Total</th>
                          {MONTHS.map((m) => (
                            <th key={m} className="px-1 py-2 text-center bg-[#FFF4D6]">
                              {m}
                            </th>
                          ))}
                        </>
                      )}
                      {!whole && <th className="px-2 py-2">Reason (for changes)</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {grouped.flatMap(({ group, rows: gRows }) => {
                      const shut = collapsed.has(group.code);
                      // The group's header: code and name, with its lines' history, TTM, total and months summed.
                      const states = gRows.map(monthsOf);
                      const header = group.name ? (
                        <tr key={`g:${group.code}`} className="border-b border-line bg-soft/70 font-semibold text-ink">
                          <td className="px-3 py-1.5 font-mono sticky left-0 bg-inherit">
                            <button
                              type="button"
                              aria-expanded={!shut}
                              aria-label={`${shut ? 'Show' : 'Hide'} the ${group.name} lines`}
                              className="mr-1.5 inline-block w-3 text-gray-500 hover:text-ink"
                              onClick={() =>
                                setCollapsed((c) => {
                                  const n = new Set(c);
                                  if (n.has(group.code)) n.delete(group.code);
                                  else n.add(group.code);
                                  return n;
                                })
                              }
                            >
                              {shut ? '+' : '−'}
                            </button>
                            {group.code}
                          </td>
                          <td className="px-3 py-1.5">{group.name}</td>
                          {years.map((y, i) => (
                            <td key={y} className="px-2 py-1.5 text-right bg-[#FFFBEF]">
                              {fmt(gRows.reduce((a, r) => a + (r.history?.[i] ?? 0), 0))}
                            </td>
                          ))}
                          <td className="px-2 py-1.5 text-right bg-[#FFFBEF] text-[#B07A00] border-r-2 border-ink">{fmt(gRows.reduce((a, r) => a + r.profile.reduce((x, y) => x + y, 0), 0))}</td>
                          {showEscalator && <td />}
                          <td className="px-2 py-1.5 text-right">{fmt(states.reduce((a, m) => a + m.reduce((x, y) => x + y, 0), 0))}</td>
                          {view === 'monthly' &&
                            MONTHS.map((m, i) => (
                              <td key={m} className="px-1.5 py-1.5 text-right">
                                {fmt(sumAt(states, i))}
                              </td>
                            ))}
                          {!whole && <td />}
                        </tr>
                      ) : null;
                      return [header, ...(shut ? [] : gRows.map((r) => {
                      const k = opexKey(r.company, r.pc, r.gl);
                      // The whole plant shows its profit centers' rows added up, read only.
                      const s = whole ? { escalator: template!.escalator, months: monthsOf(r), reason: '' } : rowState(k, r.profile);
                      const locked = closed || whole;
                      const sys = systemAmounts(r.profile, s.escalator);
                      const overridden = s.months.some((v, i) => Math.abs(v - sys[i]) >= 1);
                      return (
                        <tr key={k} className={`border-b border-line/60 ${edits.has(k) ? 'bg-[#FFFBEF]' : ''}`}>
                          <td className="px-3 py-1 font-mono sticky left-0 bg-inherit">{r.gl.replace(/^0+/, '')}</td>
                          <td className={`py-1 pr-3 ${group.name ? 'pl-7' : 'pl-3'}`}>{r.glName}</td>
                          {years.map((y, i) => (
                            <td key={y} className="px-2 py-1 text-right bg-[#FFFBEF]">
                              {fmt(r.history?.[i] ?? 0)}
                            </td>
                          ))}
                          <td className="px-2 py-1 text-right bg-[#FFFBEF] font-semibold text-[#B07A00] border-r-2 border-ink">{fmt(r.profile.reduce((a, b) => a + b, 0))}</td>
                          {showEscalator && (
                            <td className="px-2 py-1 text-center">
                              <input
                                aria-label={`${r.glName} escalator %`}
                                disabled={locked}
                                className={`${cellCls} w-16 text-center`}
                                value={+(s.escalator * 100).toFixed(2)}
                                onChange={(e) => {
                                  const esc = Number(e.target.value) / 100;
                                  if (!Number.isFinite(esc)) return;
                                  update(k, r.profile, (x) => {
                                    // Months still on the pre-fill follow the new escalator; changed months stay.
                                    const before = systemAmounts(r.profile, x.escalator);
                                    const after = systemAmounts(r.profile, esc);
                                    return { ...x, escalator: esc, months: x.months.map((v, i) => (Math.abs(v - before[i]) < 1 ? after[i] : v)) };
                                  });
                                }}
                              />
                            </td>
                          )}
                          {view === 'annual' ? (
                            // One figure for the year (as the plant OpEx forms); typing it spreads it like the trailing 12 months.
                            <td className="px-0.5 py-1">
                              <input
                                aria-label={`${r.glName} FY${cycle.fiscalYear}`}
                                disabled={locked}
                                className={`${cellCls} w-[110px] font-semibold ${overridden ? 'border-[#F2B705] bg-[#FFF8E6]' : ''}`}
                                value={Math.round(s.months.reduce((a, b) => a + b, 0))}
                                onChange={(e) => {
                                  const n = Number(e.target.value.replace(/[,\s$]/g, ''));
                                  if (!Number.isFinite(n)) return;
                                  update(k, r.profile, (x) => ({ ...x, months: spreadAnnual(n, r.profile) }));
                                }}
                              />
                            </td>
                          ) : (
                            <>
                              <td className="px-2 py-1 text-right font-semibold">{fmt(s.months.reduce((a, b) => a + b, 0))}</td>
                              {s.months.map((v, i) => (
                                <td key={i} className="px-0.5 py-1">
                                  <input
                                    aria-label={`${r.glName} ${MONTHS[i]}`}
                                    disabled={locked}
                                    className={`${cellCls} ${!whole && Math.abs(v - sys[i]) >= 1 ? 'border-[#F2B705] bg-[#FFF8E6]' : ''}`}
                                    value={Math.round(v)}
                                    onChange={(e) => {
                                      const n = Number(e.target.value.replace(/[,\s$]/g, ''));
                                      if (!Number.isFinite(n)) return;
                                      update(k, r.profile, (x) => ({ ...x, months: x.months.map((m, j) => (j === i ? n : m)) }));
                                    }}
                                  />
                                </td>
                              ))}
                            </>
                          )}
                          {!whole && (
                            <td className="px-2 py-1">
                              <input
                                aria-label={`${r.glName} reason`}
                                disabled={closed}
                                placeholder={overridden ? 'Why it changed (required)' : ''}
                                className={`h-8 w-56 rounded-md border px-2 ${overridden && !s.reason.trim() ? 'border-red-300' : 'border-line'}`}
                                value={s.reason}
                                onChange={(e) => update(k, r.profile, (x) => ({ ...x, reason: e.target.value }))}
                              />
                            </td>
                          )}
                        </tr>
                      );
                    }))];
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
      </>)}
    </PlanningShell>
  );
}

/** OpEx Submissions: each person enters and submits the operating expenses of their own profit centers. */
export function OpexSubmissionsPage() {
  return <BudgetLinesPage mode="submissions" />;
}
