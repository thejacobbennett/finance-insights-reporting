import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { Loaded, Section } from '@/components/analysis/ui';
import { InfoTip } from '@/components/help/InfoTip';
import { BUILDER_HELP } from '@/components/help/planningDefinitions';
import { OptionSelect } from '@/components/planning/OptionSelect';
import { TrendPanel, type TrendSeries } from '@/components/planning/TrendPanel';
import { BASIS_COLOR, PLAN_COLOR } from '@/components/charts/TwinSpark';
import { calcSeries, SUBTOTAL_LABELS, type SubtotalKey } from '@/services/planning/subtotals';
import { PlanGrid, PROV_LEGEND, type ColKey, type LeadCol, type MarginEdit, type Selection } from '@/components/planning/PlanGrid';
import { IssuePanel } from '@/components/planning/panels';
import { Btn, Busy, inputCls, Notice, PlanningShell } from '@/components/planning/ui';
import { CycleMasters } from '@/components/planning/CycleMasters';
import { CycleSelect } from '@/components/planning/MasterPanel';
import { usePlanList } from '@/hooks/PlanningContext';
import { usePlanningSetup } from '@/hooks/usePlanningSetup';
import { useWorkflow } from '@/hooks/useWorkflow';
import { useRlsAccess } from '@/hooks/useRlsAccess';
import { scopeLabel, type LeadScope } from '@/services/planning/leadScope';
import { canBeMaster, isMaster, makeMaster } from '@/services/planning/master';
import { useDax } from '@/hooks/useDax';
import { useReport } from '@/hooks/ReportContext';
import { MAX_OLDER, usePlanningHistory } from '@/hooks/usePlanningHistory';
import { profile } from '@/profile';
import { usePlanWorkspace, type NewAssumption } from '@/hooks/usePlanWorkspace';
import { buildUnits, planLeaves, setStatus, sourceOf, unitTotals, type SourcePlan } from '@/services/planning/actions';
import { computeBaseline } from '@/services/planning/baseline';
import {
  basisBaseline,
  basisChanges,
  basisOptions,
  defaultBuild,
  derivedLabel,
  derivedOf,
  HISTORY_YEARS,
  MARGIN_INFO,
  parseSpec,
  pastOptions,
  revenueForMargin,
  seriesExists,
  seriesOf,
  specHelp,
  specFromBaseline,
  specKey,
  specLabel,
  viewOptions,
  type Derived,
  type SeriesSpec,
} from '@/services/planning/builder';
import { periodsText, pp } from '@/services/planning/calendar';
import { companyMapQuery, DETAIL_SPREADS, glMapQuery, profitCenterMapQuery, toMaps, unitOf, type DetailSpread } from '@/services/planning/detail';
import { glLeafOf, loadDriverSet, pairKey, pairsFrom, scopePairsQuery } from '@/services/planning/driverData';
import { COGS_RULES, overlayDrivers, type CogsRule, type DriverSetRec, type MarryResult } from '@/services/planning/drivers';
import type { PlanSettings } from '@/services/planning/engine';
import { ALLOC_METHODS, type AllocMethod } from '@/services/planning/distribute';
import { describe, DRIVERS } from '@/services/planning/engine';
import { clearScenario, peekScenario, toAssumptions } from '@/services/planning/transfer';
import type { Entry } from '@/services/planning/format';
import { amount, money, pct, signedPct, UNIT_LABEL, type Unit } from '@/services/planning/format';
import { pnlHistoryQuery } from '@/services/planning/dax';
import { closedIn, emptyHistory, nodeSeries } from '@/services/planning/history';
import { KIND_LABEL, newId, scopeText, STATUS_LABEL, type PlanBundle, type PlanRecord, type PlanScope } from '@/services/planning/model';
import { buildTree, OPEX_GROUP, PLAN_LINES, type Tree } from '@/services/planning/structure';
import { applyLineBasis, applyLineBasisToUnits, type LineBasis } from '@/services/planning/lineBasis';

/** Statement lines as the Basis-by-line table names them. */
const LINE_NAMES: Record<(typeof PLAN_LINES)[number], string> = {
  rev: 'Revenue',
  cogs: 'Cost of sales',
  opex: 'Operating expenses',
  mkt: 'Marketing',
  ga: 'General & administrative',
  da: 'Depreciation & amortization',
  other: 'Other income / expense',
  int: 'Interest',
  tax: 'Taxes',
};
import { ORG_LEVEL, ORG_LEVELS, splitUnit, type OrgLevel } from '@/services/planning/org';
import type { History } from '@/services/planning/history';
import { lockedUnits, SIGN_DATA, type SignState } from '@/services/planning/signoff';
import { SlicerHeader } from '@/components/slicers/SlicerHeader';

const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
/** Largest break-out the page builds in the browser (units, and unit × account series). */
const MAX_UNITS = 400;
const MAX_UNIT_LEAVES = 20000;
type Split = 'basis' | 'py' | 'equal';
/** Margin rows ("pct:gm", or "unit§pct:gm" when broken out) take margins, not strip adjustments. */
/** In-view series in the trend chart. */
const CHART_COLORS = ['#2E9E44', '#C2185B', '#7B4FC9', '#2B2B2B', '#0F8B8D', '#8C564B'];

const isMarginKey = (k: string) => splitUnit(k).node.startsWith('pct:');
type PlanType = 'budget' | 'forecast';
type Ok<E> = Exclude<E, { error: string }>;

/**
 * Budget Builder: a simplified, statement-first way to build a budget or
 * forecast. Choose the year and the basis, put other series in view beside
 * it, and adjust rows with % / $ entries in the strip under the headers.
 * Saved plans are submitted from here and listed on Submitted Budgets & Plans.
 */
const ALL_PERIODS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export function BuilderPage() {
  const { filters, setFilters } = useReport();
  const { setPlanId: openInWorkspace, store: planStore, user, refresh: refreshPlans, plans: savedPlans } = usePlanList();
  /** When this saved plan was submitted from here (status "submitted"). */
  const [submittedAt, setSubmittedAt] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  // Planning leads can submit a broken-out plan as a master (optionally in a cycle).
  const setup = usePlanningSetup();
  const wf = useWorkflow();
  const [asMaster, setAsMaster] = useState(false);
  const [masterCycle, setMasterCycle] = useState('');
  const probe = usePlanningHistory(null, undefined, 'pnl', 'line');
  const current = probe.lastClosed ? Math.floor(probe.lastClosed / 1000) : undefined;

  // A scenario copied from the Income Statement matrix: open on a Plan for its year, based on the model series it adjusted.
  const [incoming] = useState(() => peekScenario());
  const [type, setType] = useState<PlanType>(incoming ? 'forecast' : 'budget');
  const [fy, setFy] = useState<number | undefined>(incoming?.fy);
  const [basisKey, setBasisKey] = useState<string | undefined>(incoming ? `${incoming.basis}:${incoming.fy}` : undefined);
  // Basis by line: lines that start from a different basis than the plan's (empty = all the same).
  const [lineBasis, setLineBasis] = useState<LineBasis>({});
  const [lineBasisOpen, setLineBasisOpen] = useState(false);
  const [copied, setCopied] = useState<{ added: number; skipped: string[]; from: string[] } | null>(null);
  const [views, setViews] = useState<string[]>([]);
  const [derived, setDerived] = useState<Derived[]>([]);
  const [alloc, setAlloc] = useState<AllocMethod>('baseline');
  // How each saved value is spread to company × profit center × GL rows (stored with the plan; null = the plan's own).
  const [spreadChoice, setSpread] = useState<DetailSpread | null>(null);
  const [unit, setUnit] = useState<Unit>('1');
  const [quarters, setQuarters] = useState(false);
  const [leadLayout, setLeadLayout] = useState<'side' | 'period'>('side');
  const [name, setName] = useState('');
  // ?plan=<id> (Open in Budget Builder on Submitted Budgets & Plans) reopens a saved plan.
  const [params] = useSearchParams();
  const [planId, setPlanId] = useState<string | undefined>(() => params.get('plan') ?? undefined);
  const [sel, setSel] = useState<Selection | null>(null);
  const [stripAsk, setStripAsk] = useState<{ node: string; periods: number[]; col: ColKey; entry: Ok<Entry> } | null>(null);
  const [marginAsk, setMarginAsk] = useState<MarginEdit | null>(null);
  const [showIssues, setShowIssues] = useState(false);
  const asked = useRef(new Map<string, { all: boolean; split: Split }>());
  // Break-out by organisation (Planning view, left panel).
  const [groupBy, setGroupBy] = useState<OrgLevel>();
  const [detail, setDetail] = useState<'account' | 'line'>('account');
  const [metric, setMetric] = useState('pl:niat');
  const [share, setShare] = useState(false);
  /** The trend chart pop-out, and what it shows: "" follows the selected row (net income until one is clicked). */
  const [chartOpen, setChartOpen] = useState(false);
  const [chartPick, setChartPick] = useState('');
  const [spark, setSpark] = useState(true);
  /** Trend views (chart and sparklines) as running year-to-date totals instead of each period's amount. */
  const [cumulative, setCumulative] = useState(false);

  /** What is being built, as the page names it: a "Budget" or a "Plan" (a re-plan / forecast). */
  const noun = type === 'budget' ? 'Budget' : 'Plan';

  const scope: PlanScope = useMemo(
    () => ({ companies: filters.companies, profitCenters: filters.profitCenters, companyScope: filters.companyScope, profitCenterScope: filters.profitCenterScope }),
    [filters.companies, filters.profitCenters, filters.companyScope, filters.profitCenterScope]
  );
  const hasScope = filters.companies.length > 0 || filters.profitCenters.length > 0;

  // Opening choice: the current year's Plan while the model's Plan still equals its Budget, otherwise next
  // year's Budget. Reads the same query as the plan's current-year history, so it's shared, not extra.
  const probeYear = useDax(hasScope && current ? pnlHistoryQuery(scope, current, 'account') : null);
  const suggested = useMemo(
    () => (current && probeYear.rows && !probeYear.loading ? defaultBuild(probeYear.rows, current) : undefined),
    [current, probeYear.rows, probeYear.loading]
  );
  /** Set once the user picks Building or the year themselves (or a scenario chose them); the suggestion then no longer applies. */
  const chosen = useRef(!!incoming);

  /** The saved plan open in the page: its year and basis stay choices even when a new draft couldn't use them. */
  const [opened, setOpened] = useState<{ fy: number; spec?: ReturnType<typeof parseSpec> }>();
  // With a planning cycle open, a new plan is that cycle's: its type and fiscal year, fixed (a saved plan opened here
  // keeps its own). Otherwise, years: a budget is for next year only; a plan for this year or next.
  const cycleSet = wf.cycle && !incoming && !opened ? { type: wf.cycle.kind, fy: wf.cycle.fiscalYear } : undefined;
  const offeredYears = cycleSet ? [cycleSet.fy] : current ? (type === 'budget' ? [current + 1] : [current, current + 1]) : [];
  const years = opened && !offeredYears.includes(opened.fy) ? [...offeredYears, opened.fy].sort() : offeredYears;
  useEffect(() => {
    if (!cycleSet) return;
    chosen.current = true;
    if (type !== cycleSet.type) setType(cycleSet.type);
    if (fy !== cycleSet.fy) setFy(cycleSet.fy);
  }, [cycleSet?.type, cycleSet?.fy]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!current || cycleSet) return;
    if (!chosen.current && hasScope) {
      // Wait for the model's answer rather than load one year and then switch.
      if (!suggested) return;
      if (suggested.type !== type || suggested.fy !== fy) {
        setType(suggested.type);
        setFy(suggested.fy);
      }
      return;
    }
    if (!fy || !years.includes(fy)) setFy(years[0]);
  }, [current, type, suggested, hasScope]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Act + Plan / Budget basis: the last period taken from actuals (default: every closed period). */
  const [cutoff, setCutoff] = useState<number>();
  useEffect(() => setCutoff(undefined), [basisKey]);

  // Until the opening choice is known (or the user has made one), load nothing: the year may still change.
  const decided = chosen.current || (!!suggested && suggested.type === type && suggested.fy === fy);
  // Enough older years for the past-year and average choices (back HISTORY_YEARS from the current year).
  // None from before the model's first fiscal year (older years are fy - 4, fy - 5, …).
  const older = fy && current ? Math.max(0, Math.min(MAX_OLDER, fy - 3 - (current - HISTORY_YEARS), profile.firstFiscalYear ? fy - 3 - profile.firstFiscalYear : MAX_OLDER)) : 0;
  const hist = usePlanningHistory(hasScope && fy && decided ? scope : null, fy, 'pnl', groupBy ? detail : 'account', groupBy, older);
  const h = hist.history;

  // Basis choices: the model series that have data for this scope (once its history is in), then the budgets
  // and plans already saved from here for the same scope (not for a broken-out plan: those need each unit).
  const scopeLabel = scopeText(scope);
  /** For headers: the cycle's own name for a scope that is exactly the cycle's companies (e.g. "SEG", not every company). */
  const cycleScopeName = (s: PlanScope | undefined): string | undefined => {
    const cs = wf.cycle?.scope;
    if (!s || !cs?.companies.length || s.profitCenters.length || s.profitCenterScope?.columns.length) return undefined;
    const want = new Set(cs.companies);
    const have = s.companyScope?.columns.length ? undefined : s.companies;
    return have && have.length === want.size && have.every((c) => want.has(c)) ? cs.values.join(', ') : undefined;
  };
  const savedHere = (savedPlans ?? []).filter((p) => p.kind !== 'scenario' && p.status !== 'archived' && p.scopeLabel === scopeLabel && !p.settings.groupBy);
  const savedById = new Map(savedHere.map((p) => [p.id, p]));
  const modelBases = current && fy ? basisOptions(type, fy, current).filter((b) => !h || seriesExists(h, b)) : [];
  const listed = [...modelBases, ...(groupBy ? [] : savedHere.map((p) => ({ kind: 'saved' as const, year: p.fiscalYear, id: p.id })))];
  const bases = opened?.spec && !listed.some((b) => specKey(b) === specKey(opened.spec!)) ? [...listed, opened.spec] : listed;
  // An expenses-only cycle starts from actual history: the latest full year of actuals, when the model has one.
  const expenseOnly = !!wf.facts?.expenseOnly;
  useEffect(() => {
    if (!bases.length) return;
    if (basisKey && bases.some((b) => specKey(b) === basisKey)) return;
    const actual = expenseOnly ? bases.filter((b) => b.kind === 'act').sort((a, b) => b.year - a.year)[0] : undefined;
    setBasisKey(specKey(actual ?? bases[0]));
  }, [bases.map(specKey).join(), current, expenseOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  /** A series' name and subheading; a saved plan reads as itself. */
  const labelOf = (spec: ReturnType<typeof parseSpec>) => {
    const p = spec.kind === 'saved' ? savedById.get(spec.id ?? '') : undefined;
    if (p) return { label: p.name, sub: `saved ${KIND_LABEL[p.kind].toLowerCase()} · FY${p.fiscalYear} · ${STATUS_LABEL[p.status].toLowerCase()}`, periodSub: 'saved' };
    return specLabel(spec, h);
  };
  const when = (iso: string) => new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const savedHelp = (p: PlanRecord) =>
    `Saved ${KIND_LABEL[p.kind].toLowerCase()} for FY${p.fiscalYear}, ${STATUS_LABEL[p.status].toLowerCase()}${p.netIncome !== undefined ? `, net income ${money(p.netIncome)}` : ''}. Created by ${p.createdBy} on ${when(p.createdAt)}; last updated by ${p.updatedBy} on ${when(p.updatedAt)}. Its calculated values become the starting point.`;

  // A saved budget or plan as the basis: its calculated values, loaded once chosen.
  const savedId = basisKey?.startsWith('saved:') ? basisKey.slice(6) : undefined;
  const [savedSource, setSavedSource] = useState<(SourcePlan & { id: string }) | { id: string; error: string }>();
  useEffect(() => {
    if (!savedId || !h || savedSource?.id === savedId) return;
    let live = true;
    planStore.getPlan(savedId).then(
      (bundle) => live && setSavedSource({ id: savedId, ...sourceOf(bundle, h) }),
      (e) => live && setSavedSource({ id: savedId, error: e instanceof Error ? e.message : String(e) })
    );
    return () => {
      live = false;
    };
  }, [savedId, h]); // eslint-disable-line react-hooks/exhaustive-deps

  // The draft: the basis as a plan, edited in memory until the first Save.
  const byUnit = hist.byUnit;
  const unitsBuilt = useMemo(() => {
    if (!groupBy || !byUnit || !fy || !basisKey) return undefined;
    const { method, params } = basisBaseline(parseSpec(basisKey));
    const u = buildUnits(groupBy, byUnit, method, cutoff !== undefined && method === 'actual-plan' ? { ...params, cutoff } : params, fy);
    return applyLineBasisToUnits(u, byUnit, lineBasis, fy);
  }, [groupBy, byUnit, fy, basisKey, cutoff, lineBasis]);
  const unitLeafCount = unitsBuilt ? Object.values(unitsBuilt.leaves).reduce((t, l) => t + l.length, 0) : 0;
  const tooBig = !!unitsBuilt && (unitsBuilt.units.length > MAX_UNITS || unitLeafCount > MAX_UNIT_LEAVES);

  // Revenue from drivers: a published volume × price set for the year, laid over the basis (needs account detail).
  const [driverSets, setDriverSets] = useState<DriverSetRec[]>([]);
  useEffect(() => {
    let live = true;
    planStore.listDriverSets().then(
      (s) => live && setDriverSets(s.filter((x) => x.status === 'published')),
      () => undefined
    );
    return () => {
      live = false;
    };
  }, [planStore]);
  const setsForYear = driverSets.filter((s) => s.fiscalYear === fy);
  const [driverSetId, setDriverSetId] = useState('');
  const [cogsMethod, setCogsMethod] = useState<CogsRule['method']>('hold');
  const [gmPct, setGmPct] = useState(25);
  useEffect(() => {
    if (driverSetId && !setsForYear.some((s) => s.id === driverSetId)) setDriverSetId('');
  }, [fy, driverSets]); // eslint-disable-line react-hooks/exhaustive-deps
  const driversOff = !!groupBy && detail === 'line';
  const driverSet = driversOff ? undefined : setsForYear.find((s) => s.id === driverSetId);
  const [driverRows, setDriverRows] = useState<{ id: string; result: MarryResult } | { id: string; error: string }>();
  useEffect(() => {
    if (!driverSet || driverRows?.id === driverSet.id) return;
    let live = true;
    loadDriverSet(planStore, driverSet.id).then(
      ({ result }) => live && setDriverRows({ id: driverSet.id, result }),
      (e) => live && setDriverRows({ id: driverSet.id, error: e instanceof Error ? e.message : String(e) })
    );
    return () => {
      live = false;
    };
  }, [driverSet, planStore]); // eslint-disable-line react-hooks/exhaustive-deps
  // Where driver rows land: each GL's plan row; broken out, each profit center's unit; else the scope's company × PC pairs.
  const glQ = useDax(driverSet ? glMapQuery() : null);
  const coQ = useDax(driverSet && groupBy ? companyMapQuery() : null);
  const pcQ = useDax(driverSet && groupBy ? profitCenterMapQuery() : null);
  const pairsQ = useDax(driverSet && !groupBy && current ? scopePairsQuery(scope, [current - 1, current]) : null);
  const cogsRule: CogsRule = cogsMethod === 'gm' ? { method: 'gm', pct: gmPct / 100 } : { method: cogsMethod };
  const overlay = useMemo(() => {
    if (!driverSet || !driverRows || 'error' in driverRows || driverRows.id !== driverSet.id || !glQ.rows || !h) return undefined;
    if (groupBy ? !coQ.rows || !pcQ.rows : !pairsQ.rows) return undefined;
    const maps = toMaps(coQ.rows ?? [], pcQ.rows ?? [], glQ.rows);
    const sortOf = (node: string) => h.leaves.get(node)?.sort ?? h.modelLeaves.get(node)?.sort;
    const pairs = pairsQ.rows ? pairsFrom(pairsQ.rows) : undefined;
    return {
      glLeaf: glLeafOf(maps, groupBy ? detail : 'account', sortOf),
      unitOf: groupBy ? (company: string, pc: string) => unitOf(groupBy, { company, pc, gl: '' }, maps) : undefined,
      inScope: pairs ? (company: string, pc: string) => pairs.has(pairKey(company, pc)) : undefined,
      rows: driverRows.result.rows,
    };
  }, [driverSet, driverRows, glQ.rows, coQ.rows, pcQ.rows, pairsQ.rows, h, groupBy, detail]);
  const driverWaiting = !!driverSet && !overlay && !(driverRows && 'error' in driverRows);

  const built = useMemo<{ bundle: PlanBundle; notes: string[] } | undefined>(() => {
    if (!h || !fy || !basisKey) return undefined;
    if (groupBy && (!unitsBuilt || tooBig)) return undefined;
    // With drivers chosen, wait for them rather than show the basis alone first.
    if (driverWaiting) return undefined;
    const spec = parseSpec(basisKey);
    const base = basisBaseline(spec);
    const method = base.method;
    const params = cutoff !== undefined && method === 'actual-plan' ? { ...base.params, cutoff } : base.params;
    const source = spec.kind === 'saved' ? (savedSource && savedSource.id === spec.id && !('error' in savedSource) ? savedSource : null) : undefined;
    if (source === null) return undefined;
    let leaves = planLeaves(h, 'pnl', source, !!params.model);
    let values = computeBaseline(
      method,
      params,
      h,
      fy,
      leaves.map((l) => l.node),
      source?.values
    ).values;
    // Lines with their own basis, before the inputs (which still win on their lines).
    values = applyLineBasis(values, leaves.map((l) => l.node), lineBasis, h, fy);
    let units = unitsBuilt;
    const actualsThrough = method === 'actual-plan' && params.sourceYear === fy ? (params.cutoff ?? closedIn(h, fy)) : 0;
    let drivers: PlanSettings['drivers'];
    let notes: string[] = [];
    if (overlay && driverSet) {
      const r = overlayDrivers({ ...overlay, leaves, values, units, cogs: cogsRule, actualsThrough });
      ({ leaves, values } = r);
      units = r.units;
      drivers = { setId: driverSet.id, setName: driverSet.name, cogs: cogsRule };
      notes = [`Driver revenue ${money(r.placed)} placed.`, ...r.notes];
    }
    if (units) ({ leaves, baseline: values } = unitTotals(units));
    const stamp = new Date().toISOString();
    const id = newId();
    const bundle: PlanBundle = {
      plan: {
        id,
        name: `FY${fy} ${type === 'budget' ? 'Budget' : 'Plan'}`,
        kind: type,
        status: 'draft',
        fiscalYear: fy,
        startPeriod: 1,
        endPeriod: 12,
        statement: 'pnl',
        granularity: 'account',
        scope,
        scopeLabel: scopeText(scope),
        baselineMethod: method,
        baselineParams: params,
        // A forecast on this year's Actual + Plan locks the closed periods.
        actualsThrough,
        familyId: id,
        version: 1,
        settings: { ...(groupBy ? { groupBy } : {}), ...(drivers ? { drivers } : {}), ...(Object.values(lineBasis).some(Boolean) ? { lineBasis } : {}) },
        locked: false,
        createdBy: '',
        createdAt: stamp,
        updatedBy: '',
        updatedAt: stamp,
      },
      leaves,
      baseline: values,
      assumptions: [],
      audit: [],
      units,
    };
    return { bundle, notes };
  }, [h, fy, basisKey, type, scope, groupBy, unitsBuilt, tooBig, savedSource, cutoff, overlay, driverSet, driverWaiting, cogsMethod, gmPct, lineBasis]); // eslint-disable-line react-hooks/exhaustive-deps
  const draft = built?.bundle;
  const driverNotes = built?.notes ?? [];

  // A master's units locked by a sign-off: saving a change to them is refused.
  const [signState, setSignState] = useState<SignState>();
  useEffect(() => {
    setSignState(undefined);
    if (!planId) return;
    let live = true;
    planStore.getData<SignState>(planId, SIGN_DATA).then((st) => live && setSignState(st), () => undefined);
    return () => {
      live = false;
    };
  }, [planId, planStore]);
  const locked = useMemo(() => lockedUnits(signState), [signState]);

  const ws = usePlanWorkspace(planId, {
    draft,
    locked,
    // A saved plan becomes the plan in progress on the other Planning pages too.
    onCreated: (id) => (setPlanId(id), openInWorkspace(id)),
    draftPatch: name.trim() ? { name: name.trim() } : undefined,
    settingsPatch: spreadChoice ? { detailSpread: spreadChoice } : undefined,
  });
  const plan = ws.bundle?.plan;
  // Opening a saved plan sets Building, Fiscal year and Basis to what it was built with (not a user change: no new draft).
  const synced = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!planId) {
      synced.current = undefined;
      setOpened(undefined);
      return;
    }
    if (!plan || plan.id !== planId || synced.current === planId) return;
    synced.current = planId;
    chosen.current = true;
    const spec = specFromBaseline(plan.baselineMethod, plan.baselineParams, plan.fiscalYear);
    setOpened({ fy: plan.fiscalYear, spec });
    setType(plan.kind === 'budget' ? 'budget' : 'forecast');
    setFy(plan.fiscalYear);
    if (spec) setBasisKey(specKey(spec));
    setLineBasis(plan.settings.lineBasis ?? {});
  }, [planId, plan]);
  const spread: DetailSpread = spreadChoice ?? plan?.settings.detailSpread ?? 'baseline';
  // Another plan (or a new draft) starts from its own stored setting.
  useEffect(() => setSpread(null), [planId]);
  const tree = ws.tree;
  const out = ws.out;

  // Changing what the plan is built on starts a new draft.
  const guard = (fn: () => void) => {
    if ((ws.pending.length || (planId && ws.dirty)) && !confirm('Start over with these settings? Unsaved changes will be lost (saved ones stay on Submitted Budgets & Plans).')) return;
    setPlanId(undefined);
    setSel(null);
    asked.current.clear();
    fn();
  };

  const add = (a: NewAssumption) => ws.add(a);

  // Apply a copied scenario once, to the fresh draft for its year and basis.
  const applied = useRef(false);
  useEffect(() => {
    if (!incoming || applied.current || !ws.tree || !plan || planId) return;
    if (plan.fiscalYear !== incoming.fy || basisKey !== `${incoming.basis}:${incoming.fy}`) return;
    applied.current = true;
    const { add: list, skipped } = toAssumptions(incoming, ws.tree, alloc);
    list.forEach((a) => ws.add(a));
    setCopied({ added: list.length, skipped, from: [...new Set(incoming.items.map((i) => i.label))] });
    clearScenario();
  }, [incoming, ws.tree, plan, planId, basisKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // A scenario for a year the Builder doesn't plan (it plans the current and next fiscal year).
  const incomingOff = !!incoming && !!current && !applied.current && incoming.fy !== current && incoming.fy !== current + 1;
  useEffect(() => {
    if (incomingOff) clearScenario();
  }, [incomingOff]);
  const label = ws.label;
  const actualsThrough = plan?.actualsThrough ?? 0;
  const openAll = ALL.filter((m) => m > actualsThrough);

  // ---- in-view columns -------------------------------------------------
  // Series of the model by node; broken out, each unit reads its own history (plain keys = the grand total).
  const unitTrees = useMemo(() => {
    const m = new Map<string, Tree>();
    if (unitsBuilt) for (const u of unitsBuilt.units) m.set(u.key, buildTree(unitsBuilt.leaves[u.key] ?? []));
    return m;
  }, [unitsBuilt]);
  const totalTree = useMemo(() => (unitsBuilt ? buildTree(unitTotals(unitsBuilt).leaves) : undefined), [unitsBuilt]);
  const seriesFor = (spec: ReturnType<typeof parseSpec>): ((n: string) => number[] | null) => {
    if (!h || !tree) return () => null;
    if (!unitsBuilt || !totalTree) return seriesOf(h, tree, spec);
    const cache = new Map<string, (n: string) => number[] | null>();
    const get = (unit: string | null) => {
      const k = unit ?? '';
      if (!cache.has(k)) cache.set(k, unit === null ? seriesOf(h, totalTree, spec) : seriesOf(byUnit?.get(unit) ?? (emptyHistory(h.lastClosed) as History), unitTrees.get(unit) ?? buildTree([]), spec));
      return cache.get(k)!;
    };
    return (n) => {
      const { unit, node } = splitUnit(n);
      return node ? get(unit)(node) : null;
    };
  };

  const lead: LeadCol[] = useMemo(() => {
    if (!h || !tree || !out || !basisKey) return [];
    const basis = parseSpec(basisKey);
    /** Actual + Plan / Budget: which periods are actuals, and the model series they are compared with. */
    const mixOf = (spec: ReturnType<typeof parseSpec>, through?: number): LeadCol['mix'] => {
      if (spec.kind !== 'act-pln' && spec.kind !== 'act-bgt') return undefined;
      const closed = through ?? closedIn(h, spec.year);
      if (!closed || closed >= 12) return undefined;
      const kind = spec.kind === 'act-pln' ? 'pln' : 'bgt';
      return { actualThrough: closed, model: seriesFor({ kind, year: spec.year }), modelLabel: kind === 'pln' ? 'Plan' : 'Budget' };
    };
    // The basis column names its series ("FY2027 Act + Plan") on every column.
    const cols: LeadCol[] = [{ key: 'basis', label: 'Basis', sub: labelOf(basis).label, periodSub: labelOf(basis).label, of: (n) => out.base.get(n) ?? null, tone: 'basis', mix: mixOf(basis, cutoff) }];
    const byKey = new Map<string, (n: string) => number[] | null>();
    for (const k of views) {
      const spec = parseSpec(k);
      const of = seriesFor(spec);
      byKey.set(k, of);
      const l = specLabel(spec, h);
      cols.push({ key: k, label: l.label, sub: l.sub, periodSub: l.periodSub, of, mix: mixOf(spec), input: <CopyBtn noun={noun} onClick={() => copyToPlan(of, l.label)} /> });
    }
    for (const d of derived) {
      const baseOf = byKey.get(d.base) ?? seriesFor(parseSpec(d.base));
      const of = derivedOf(tree, baseOf, d);
      const l = derivedLabel(d, specLabel(parseSpec(d.base), h).label);
      cols.push({
        key: d.id,
        label: l,
        sub: 'calculated',
        of,
        input: (
          <span className="flex items-center gap-0.5">
            <AdderInput
              target={sel && !isMarginKey(sel.node) ? label(sel.node) : undefined}
              onEnter={(e) =>
                setDerived((ds) =>
                  ds.map((x) =>
                    x.id !== d.id ? x : e.kind === 'pct' ? { ...x, pct: e.value } : sel ? { ...x, adds: { ...x.adds, [sel.node]: (x.adds[sel.node] ?? 0) + e.value } } : x
                  )
                )
              }
            />
            <CopyBtn noun={noun} onClick={() => copyToPlan(of, l)} />
          </span>
        ),
      });
    }
    return cols;
  }, [h, tree, out, basisKey, views, derived, sel, unitsBuilt, byUnit, noun, cutoff]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Sets every line's full-year total to a column's (months follow the plan's current pattern). */
  function copyToPlan(of: (n: string) => number[] | null, from: string) {
    if (!tree || ws.readOnly) return;
    if (
      !confirm(
        `Use “${from}” as the starting point for the ${noun}? Every income-statement line's full year is set to it; months follow the ${noun.toLowerCase()}'s current pattern and accounts are distributed by ${ALLOC_METHODS.find((m) => m.value === alloc)?.label.toLowerCase()}.`
      )
    )
      return;
    const prefixes = tree.units ? tree.units.map((u) => u.key) : [''];
    for (const prefix of prefixes)
      for (const line of PLAN_LINES) {
        const node = prefix + line;
        const s = of(node);
        if (!s || !tree.nodes.has(node)) continue;
        add({ kind: 'set', node, periods: ALL, mode: 'total', value: Math.round(s.reduce((a, b) => a + b, 0) * 100) / 100, basis: 'current', monthMethod: 'current', alloc: { method: alloc }, label: `${label(node)} from ${from}` });
      }
  }

  // ---- adjustment strip ------------------------------------------------
  const stripRow = sel && !isMarginKey(sel.node) ? sel.node : null;
  const applyStrip = (node: string, periods: number[], mode: 'each' | 'total', entry: Ok<Entry>, how: AllocMethod) => {
    const n = tree?.nodes.get(node);
    add({
      kind: entry.kind,
      node,
      periods,
      mode,
      value: entry.value,
      basis: 'baseline',
      monthMethod: mode === 'total' ? 'current' : undefined,
      alloc: n?.children.length ? { method: how } : undefined,
    });
  };
  /**
   * The same row in every unit. A % applies as entered to each unit; a $ amount is split among the
   * units by their basis share of that row (or prior year, or equally).
   */
  const applyStripAll = (node: string, periods: number[], mode: 'each' | 'total', entry: Ok<Entry>, how: AllocMethod, split: 'basis' | 'py' | 'equal') => {
    if (!tree?.units) return applyStrip(node, periods, mode, entry, how);
    const { node: suffix } = splitUnit(node);
    const targets = tree.units.map((u) => u.key + suffix).filter((k) => tree.nodes.has(k));
    if (entry.kind === 'pct') return targets.forEach((k) => applyStrip(k, periods, mode, entry, how));
    const pyOf = seriesFor({ kind: 'act', year: (plan?.fiscalYear ?? 0) - 1 });
    const weight = (k: string) =>
      split === 'equal' ? 1 : Math.abs((split === 'py' ? (pyOf(k) ?? []) : (out?.base.get(k) ?? [])).reduce((a, b) => a + b, 0));
    const ws0 = targets.map(weight);
    const total = ws0.reduce((a, b) => a + b, 0);
    targets.forEach((k, i) => {
      const share = total > 0 ? ws0[i] / total : 1 / targets.length;
      applyStrip(k, periods, mode, { ...entry, value: Math.round(entry.value * share * 100) / 100 }, how);
    });
  };
  // The selected row's closed months against the model's own Plan / Budget for them: whether the open months need to move.
  // Not for broken-out plans (their rows carry a unit; the model's series are by unit in its own history).
  const ytdInfo = (() => {
    if (!stripRow || !tree?.nodes.has(stripRow) || tree.units?.length || !h || !plan) return null;
    const fy = plan.fiscalYear;
    const closed = closedIn(h, fy);
    if (closed < 1) return null;
    const model = type === 'budget' ? 'bgt' : 'pln';
    const sumTo = (s: number[]) => s.slice(0, closed).reduce((a, b) => a + b, 0);
    const act = sumTo(nodeSeries(h, tree, stripRow, fy, 'act'));
    const target = sumTo(nodeSeries(h, tree, stripRow, fy, model));
    if (Math.abs(target) < 0.5 && Math.abs(act) < 0.5) return null;
    const gap = act - target; // model sign: revenue +, costs −, so a positive gap is always favourable
    const open = ALL_PERIODS.filter((m) => m > Math.max(closed, actualsThrough) && m >= plan.startPeriod && m <= plan.endPeriod);
    const per = open.length ? -gap / open.length : 0;
    const word = type === 'budget' ? 'Budget' : 'Plan';
    const $ = (v: number) => `${v < 0 ? '−' : ''}$${Math.round(Math.abs(v)).toLocaleString('en-US')}`;
    return (
      <span className="mt-1 grid gap-0.5 font-normal text-[10.5px] text-gray-700 max-w-[360px] whitespace-normal">
        <span>
          YTD (P01–P{String(closed).padStart(2, '0')}) actual {$(act)} vs model {word} {$(target)}:{' '}
          <b className={gap >= -0.5 ? 'text-[#1F7A4D]' : 'text-neg'}>
            {gap >= 0 ? '+' : '−'}
            {$(Math.abs(gap))}
            {Math.abs(target) > 0.5 ? ` (${gap >= 0 ? '+' : '−'}${Math.abs((gap / Math.abs(target)) * 100).toFixed(1)}%)` : ''}
          </b>{' '}
          {Math.abs(gap) < 0.5 ? 'on target' : gap > 0 ? 'ahead' : 'behind'}
        </span>
        {!ws.readOnly && open.length > 0 && Math.abs(gap) >= 0.5 && (
          <span>
            <button
              type="button"
              onClick={() =>
                add({ kind: 'delta', node: stripRow, periods: open, mode: 'each', value: Math.round(per * 100) / 100, basis: 'current', alloc: tree.nodes.get(stripRow)?.children.length ? { method: alloc } : undefined, label: `Land the year on the model ${word} (YTD gap)` })
              }
              title={`Adds ${$(per)} to each of the ${open.length} open months, making up the YTD gap so the full year lands on the model ${word} (one change; Undo removes it)`}
              className="rounded border border-[#E0B400] bg-white px-1.5 py-px font-semibold text-[#7A5A00] hover:bg-brand-soft"
            >
              Land on {word}: {per >= 0 ? '+' : ''}
              {$(per)} per open month
            </button>
          </span>
        )}
      </span>
    );
  })();

  const onStrip = (periods: number[], col: ColKey, entry: Ok<Entry>) => {
    if (!stripRow) return;
    const mode = col.t === 'm' ? 'each' : 'total';
    // The first entry on a row asks: all periods or just this one, and how to distribute below.
    const seen = asked.current.get(stripRow);
    if (!seen) setStripAsk({ node: stripRow, periods, col, entry });
    else if (seen.all) applyStripAll(stripRow, periods, mode, entry, alloc, seen.split);
    else applyStrip(stripRow, periods, mode, entry, alloc);
  };

  // ---- trend chart -----------------------------------------------------
  // A clicked row takes over the chart again.
  useEffect(() => setChartPick(''), [sel?.node]);
  const chart = useMemo(() => {
    if (!chartOpen || !tree || !out || !h || !basisKey || !lead.length) return null;
    const unitLabel = (prefix: string) => tree.units?.find((u) => u.key === prefix)?.label;
    // What is charted: a node of the plan, or a subtotal (of a unit when broken out).
    type Target = { node: string } | { sub: SubtotalKey; prefix: string };
    const followed: Target | null = (() => {
      if (!sel) return null;
      const { unit, node } = splitUnit(sel.node);
      if (node.startsWith('pct:')) return { sub: node.slice(4) as SubtotalKey, prefix: unit ?? '' };
      return tree.nodes.has(sel.node) ? { node: sel.node } : null;
    })();
    const target: Target = chartPick.startsWith('pl:') ? { sub: chartPick.slice(3) as SubtotalKey, prefix: '' } : (followed ?? { sub: 'niat', prefix: '' });
    const prefixes = tree.units?.length ? tree.units.map((u) => u.key) : [''];
    const get = (of: (n: string) => number[] | null): number[] | null => {
      if ('node' in target) return of(target.node);
      const ps = target.prefix ? [target.prefix] : prefixes;
      const parts = ps.map((pfx) => calcSeries(of, target.sub, pfx));
      if (parts.some((x) => !x)) return null;
      return ALL.map((m) => parts.reduce((t, x) => t + x![m - 1], 0));
    };
    const titleOf = (t: Target) => ('node' in t ? label(t.node) : `${SUBTOTAL_LABELS[t.sub]}${t.prefix ? ` — ${unitLabel(t.prefix) ?? t.prefix}` : ''}`);
    const basis = parseSpec(basisKey);
    const series: TrendSeries[] = [];
    const push = (name: string, color: string, values: number[] | null, extra: Partial<TrendSeries> = {}) => {
      if (values) series.push({ name, color, values, ...extra });
    };
    push(`${noun} FY${plan?.fiscalYear ?? fy}`, PLAN_COLOR, get((n) => out.values.get(n) ?? null), { primary: true });
    push(`Basis (${labelOf(basis).label})`, BASIS_COLOR, get((n) => out.base.get(n) ?? null), { dashed: true });
    const others = lead.filter((l) => l.key !== 'basis');
    let note: string | undefined;
    // Averages carry their years ("3-year average (FY2024–FY2026)").
    if (others.length) others.forEach((l, i) => push(/^FY\d{4}–FY\d{4}$/.test(l.sub ?? '') ? `${l.label} (${l.sub})` : l.label, CHART_COLORS[i % CHART_COLORS.length], get(l.of)));
    else if (current) {
      // Nothing in view: the last full year and the 3-year average, for context.
      const defaults: SeriesSpec[] = [
        { kind: 'act', year: current - 1 },
        { kind: 'avg', year: current - 1, n: 3 },
      ];
      const shown = defaults.filter((d) => specKey(d) !== basisKey && seriesExists(h, d));
      shown.forEach((d, i) => {
        const l = specLabel(d, h);
        push(d.kind === 'avg' ? `${l.label} (${l.sub})` : l.label, CHART_COLORS[i], get(seriesFor(d)), { dashed: true });
      });
      if (shown.length) note = 'Nothing is in view, so the last full year and the 3-year average are shown for context. Choose In view series to chart those instead.';
    }
    const picks = [
      { value: '', label: followed ? `Selected row: ${titleOf(followed)}` : 'Net income after taxes (click a row name to chart it)' },
      ...(Object.keys(SUBTOTAL_LABELS) as SubtotalKey[]).map((k) => ({ value: `pl:${k}`, label: SUBTOTAL_LABELS[k] })),
    ];
    return { title: titleOf(target), series, note, picks };
  }, [chartOpen, chartPick, tree, out, h, basisKey, lead, sel, noun, plan, fy, current]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- margins -------------------------------------------------------
  /** A cost line inside the margin follows a rule, so it would move with revenue: backing into revenue can't hit the margin. */
  const costDriven = (key: 'gm' | 'ebitda' | 'tc', prefix = '') => {
    const costs = (key === 'gm' ? ['cogs'] : ['cogs', OPEX_GROUP]).map((c) => prefix + c);
    return ws.active.some((a) => a.kind === 'driver' && a.driver && costs.includes(a.node));
  };
  const backIntoRevenue = (e: MarginEdit): string | null => {
    const prefix = e.unit ?? '';
    const pl = prefix ? out?.unitPl?.get(prefix) : out?.pl;
    if (!pl) return 'No income statement.';
    const opex = out?.values.get(prefix + OPEX_GROUP) ?? [];
    const at = (ps: number[]) => ({ cogs: ps.reduce((t, m) => t + pl.cogs[m - 1], 0), opex: ps.reduce((t, m) => t + (opex[m - 1] ?? 0), 0), da: ps.reduce((t, m) => t + pl.da[m - 1], 0) });
    if (e.mode === 'total') {
      const r = revenueForMargin(e.key, e.value, at(e.periods));
      if (r === null) return 'Costs are zero in those periods, so no revenue gives that margin.';
      add({ kind: 'set', node: `${prefix}rev`, periods: e.periods, mode: 'total', value: Math.round(r * 100) / 100, basis: 'current', monthMethod: 'current', alloc: { method: alloc }, label: `Revenues for ${MARGIN_INFO[e.key].label} ${(e.value * 100).toFixed(1)}%` });
      return null;
    }
    for (const m of e.periods) {
      const r = revenueForMargin(e.key, e.value, at([m]));
      if (r === null) return `Costs are zero in ${pp(m)}, so no revenue gives that margin.`;
      add({ kind: 'set', node: `${prefix}rev`, periods: [m], mode: 'each', value: Math.round(r * 100) / 100, basis: 'current', alloc: { method: alloc }, label: `Revenues for ${MARGIN_INFO[e.key].label} ${(e.value * 100).toFixed(1)}%` });
    }
    return null;
  };
  const backIntoCost = (e: MarginEdit, monthly: 'ratio' | 'py-month') => {
    const d = MARGIN_INFO[e.key].driver;
    add({ kind: 'driver', node: (e.unit ?? '') + DRIVERS[d].node, driver: d, periods: e.periods, mode: 'total', value: e.value, basis: 'current', monthMethod: e.mode === 'each' ? 'ratio' : monthly, label: `${MARGIN_INFO[e.key].label} ${(e.value * 100).toFixed(1)}%` });
  };

  const issues = out?.issues ?? [];
  const errs = issues.filter((i) => i.level === 'error').length;
  const warns = issues.filter((i) => i.level === 'warning').length;

  const context = (
    <>
      <div className="w-full flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Seg
          label="Building"
          value={type}
          onChange={(v) =>
            !cycleSet &&
            guard(() => {
              chosen.current = true;
              setType(v);
              // A Plan is for the current year unless the year is then changed (a Budget is always next year's).
              if (v === 'forecast' && current) setFy(current);
            })
          }
          options={[
            { value: 'budget', label: 'Budget', title: 'Next fiscal year’s budget, built from a basis you choose.' },
            { value: 'forecast', label: 'Plan', title: 'A re-plan of the current fiscal year (closed periods locked to actuals when based on Actual + Plan), or a plan for next year.' },
          ]}
          info={
            <InfoTip label="About Building" title="Building: Budget or Plan">
              <p>
                <b>Budget</b> — next fiscal year&apos;s budget. <b>Plan</b> — a re-plan of the current fiscal year (or a plan for next year). Every label on this page
                follows the choice.
              </p>
              {suggested && !chosen.current && (
                <p className="mt-1.5 text-[11px] text-gray-600">
                  <b>
                    Opened on {suggested.type === 'budget' ? 'Budget' : 'Plan'} FY
                    {suggested.fy}:
                  </b>{' '}
                  {suggested.reason}
                </p>
              )}
              <p className="mt-1.5 text-[11px] text-gray-500">Changing it starts a new draft (saved ones stay on Submitted Budgets &amp; Plans).</p>
            </InfoTip>
          }
        />
        <label className="inline-flex items-center gap-1.5 text-[11.5px] text-gray-600">
          Fiscal year
          <InfoTip label="About Fiscal year" title="Fiscal year">
            The year the {noun.toLowerCase()} covers (FY runs July–June). A Budget is for next fiscal year only; a Plan can be for the current or the next fiscal year.
          </InfoTip>
          <select
            value={fy ?? ''}
            disabled={!!cycleSet}
            title={cycleSet ? `Set by the planning cycle (${wf.cycle!.name})` : `The fiscal year the ${noun.toLowerCase()} covers`}
            onChange={(e) =>
              guard(() => {
                chosen.current = true;
                setFy(Number(e.target.value));
              })
            }
            className={`${inputCls} font-semibold bg-[#FFF8DB]`}
          >
            {years.map((y) => (
              <option key={y} value={y}>
                FY{y} {y === current ? '(current)' : '(next)'}
              </option>
            ))}
          </select>
        </label>
        <span className="inline-flex items-center gap-1.5 text-[11.5px] text-gray-600">
          Basis
          <InfoTip label="About Basis" title="Basis">
            What the {noun.toLowerCase()} starts from: its baseline values, period by period. Every % in the yellow strip is measured against it. Open the list to see what
            each option means. Changing it starts a new draft.
          </InfoTip>
          <OptionSelect
            label="Basis"
            value={basisKey}
            onChange={(v) => guard(() => setBasisKey(v))}
            className="font-semibold bg-[#FFF8DB] max-w-[520px]"
            width={420}
            options={bases.map((b) => {
              const l = labelOf(b);
              const saved = b.kind === 'saved' ? savedById.get(b.id ?? '') : undefined;
              return { value: specKey(b), label: l.label, sub: l.sub, help: saved ? savedHelp(saved) : specHelp(b, h, noun) };
            })}
          />
          <button
            type="button"
            onClick={() => setLineBasisOpen((o) => !o)}
            aria-expanded={lineBasisOpen}
            className="ml-1 underline text-[11.5px] text-gray-700 hover:text-ink"
            title="Use a different basis for some lines of the income statement"
          >
            {Object.values(lineBasis).some(Boolean) ? `Customised by line (${Object.values(lineBasis).filter(Boolean).length})` : 'Customise by line'}
          </button>
        </span>
        {lineBasisOpen && (
          <div className="basis-full rounded-xl border border-line bg-white px-4 py-3 text-[12px]">
            <div className="flex flex-wrap items-baseline gap-2">
              <p className="font-semibold text-ink">Basis by line</p>
              <p className="text-muted">Every line starts from the basis above unless you pick another here. Inputs still win on their lines.</p>
              {Object.values(lineBasis).some(Boolean) && (
                <button type="button" className="ml-auto underline text-gray-700" onClick={() => guard(() => setLineBasis({}))}>
                  Reset all to the basis above
                </button>
              )}
            </div>
            <table className="mt-2">
              <tbody>
                {PLAN_LINES.map((line) => {
                  const fromInput = line === 'rev' && driverSet ? 'From Volume & Price' : null;
                  return (
                    <tr key={line} className="border-b border-line/50 last:border-0">
                      <td className="py-1 pr-4 text-ink">{LINE_NAMES[line]}</td>
                      <td className="py-1">
                        {fromInput ? (
                          <span className="inline-flex h-8 items-center rounded-md bg-soft px-2.5 text-muted" title="This line comes from the input; its basis doesn't apply.">
                            {fromInput}
                          </span>
                        ) : (
                          <select
                            aria-label={`${LINE_NAMES[line]} basis`}
                            value={lineBasis[line] ?? ''}
                            onChange={(e) => guard(() => setLineBasis((b) => ({ ...b, [line]: e.target.value || undefined })))}
                            className={`${inputCls} h-8 min-w-[16rem] ${lineBasis[line] ? 'font-semibold bg-[#FFF8DB] text-[#1A1A1A]' : 'text-gray-600'}`}
                          >
                            <option value="">Same as above</option>
                            {modelBases.map((b) => (
                              <option key={specKey(b)} value={specKey(b)}>
                                {labelOf(b).label}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {basisKey &&
          /^act-(pln|bgt):/.test(basisKey) &&
          h &&
          (() => {
            const spec = parseSpec(basisKey);
            const closed = closedIn(h, spec.year);
            const m = spec.kind === 'act-pln' ? 'Plan' : 'Budget';
            const through = cutoff ?? closed;
            if (!closed) return null;
            return (
              <span className="inline-flex items-center gap-1.5 text-[11.5px] text-gray-600">
                Actuals through
                <InfoTip label="About Actuals through" title="Actuals through">
                  <p>
                    The basis takes FY{spec.year} actuals up to this period and the model {m} after it. *Only actuals from closed books are included, so totals can be understated
                    where a company hasn't closed a period yet. Pick an earlier period to use the model {m} for those months instead.
                  </p>
                </InfoTip>
                <select
                  aria-label="Actuals through"
                  value={through}
                  title={`FY${spec.year} actuals up to this period, the model ${m} after it`}
                  onChange={(e) => guard(() => setCutoff(Number(e.target.value) === closed ? undefined : Number(e.target.value)))}
                  className={`${inputCls} ${through < closed ? 'bg-[#FFF8DB] font-semibold' : ''}`}
                >
                  {Array.from({ length: closed + 1 }, (_, i) => closed - i).map((p) => (
                    <option key={p} value={p}>
                      {p === 0 ? `None — all model ${m}` : `P${String(p).padStart(2, '0')}${p === closed ? ' (all closed)' : ''}`}
                    </option>
                  ))}
                </select>
              </span>
            );
          })()}
        <span className="inline-flex items-center gap-1.5 text-[11.5px] text-gray-600">
          Distribute to accounts by
          <InfoTip label="About Distribute to accounts by" title="Distribute to accounts by">
            When you change a line or group (Revenues, Operating expenses…), how that change is shared among the GL accounts beneath it. It also applies to
            “Use ▸ {noun}”. Open the list for what each method does.
          </InfoTip>
          <OptionSelect
            label="Distribute to accounts by"
            value={alloc}
            onChange={(v) => setAlloc(v)}
            className="bg-white"
            width={400}
            options={ALLOC_METHODS.filter((m) => m.value !== 'custom').map((m) => ({ value: m.value, label: m.label, help: m.help }))}
          />
        </span>
      </div>
      {!planId && (setsForYear.length > 0 || driverSetId) && (
        <span className="inline-flex flex-wrap items-center gap-1.5 text-[11.5px] text-gray-600">
          Revenue from drivers
          <InfoTip label="About Revenue from drivers" title="Revenue from drivers">
            <p>
              A published volume × price driver set (Planning › Volume &amp; Price) for FY{fy}, laid over the basis: every revenue row with driver volume becomes volume × price, by
              company, profit center and revenue GL (closed actual periods keep their actuals). Other revenue rows and every other line keep the basis.
            </p>
            <p className="mt-1">Cost of sales then keeps the basis gross margin %, takes a gross margin % you set, uses the price deck’s cost prices, or stays at the basis.</p>
            <p className="mt-1">It becomes part of the basis, so % changes in the strip are measured against it. Changing it starts a new draft.</p>
          </InfoTip>
          <select
            aria-label="Revenue from drivers"
            value={driverSetId}
            onChange={(e) => guard(() => setDriverSetId(e.target.value))}
            disabled={driversOff}
            className={`${inputCls} max-w-[260px] ${driverSetId ? 'bg-[#FFF8DB] font-semibold' : ''}`}
            title={driversOff ? 'Drivers need Detail: accounts (Planning view)' : undefined}
          >
            <option value="">None (basis only)</option>
            {setsForYear.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {money(s.revenue)}
              </option>
            ))}
          </select>
          {driverSetId && !driversOff && (
            <>
              <select
                aria-label="Cost of sales with drivers"
                value={cogsMethod}
                onChange={(e) => guard(() => setCogsMethod(e.target.value as CogsRule['method']))}
                className={inputCls}
                title={COGS_RULES.find((c) => c.value === cogsMethod)?.help}
              >
                {COGS_RULES.filter((c) => c.value !== 'cost' || driverSet?.cost !== undefined).map((c) => (
                  <option key={c.value} value={c.value} title={c.help}>
                    Cost of sales: {c.label.toLowerCase()}
                  </option>
                ))}
              </select>
              {cogsMethod === 'gm' && (
                <label className="inline-flex items-center gap-1">
                  <input
                    type="number"
                    step="0.5"
                    value={gmPct}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) guard(() => setGmPct(v));
                    }}
                    className={`${inputCls} w-16`}
                    aria-label="Gross margin %"
                  />
                  % gross margin
                </label>
              )}
            </>
          )}
          {driversOff && driverSetId && <span className="text-[#9A6A00]">Drivers need Detail: accounts.</span>}
          {driverRows && 'error' in driverRows && driverRows.id === driverSetId && <span className="text-neg">{driverRows.error}</span>}
          {driverWaiting && <Busy label="Placing the drivers…" />}
          {driverSetId && driverNotes.length > 0 && <span className="text-gray-700">{driverNotes.join(' ')}</span>}
        </span>
      )}
      {planId && plan?.settings.drivers && (
        <span className="text-[11.5px] text-gray-600">
          Revenue from drivers: <b>{plan.settings.drivers.setName}</b> · cost of sales {COGS_RULES.find((c) => c.value === plan.settings.drivers!.cogs.method)?.label.toLowerCase()}
          {plan.settings.drivers.cogs.method === 'gm' ? ` (${(plan.settings.drivers.cogs.pct * 100).toFixed(1)}%)` : ''}
        </span>
      )}
      <span className="inline-flex items-center gap-1.5 text-[11.5px] text-gray-600">
        Spread to profit center &amp; GL by
        <InfoTip label="About Spread to profit center & GL by" title="Spread to profit center & GL by">
          Every save also stores the {noun.toLowerCase()} at company × profit center × GL account × period (the PlanDetail table) — the grain it is submitted
          at. You plan at account-group level; this is how each value is shared among the company, profit center and GL rows beneath it. The rows always add
          up to the {noun.toLowerCase()}. Closed months of an Actual + {noun} basis follow the actuals exactly.
        </InfoTip>
        <OptionSelect
          label="Spread to profit center & GL by"
          value={spread}
          onChange={(v) => setSpread(v)}
          className="bg-white"
          width={400}
          options={DETAIL_SPREADS.map((m) => ({ value: m.value, label: m.label, help: m.help }))}
        />
      </span>
      <span className="ml-auto inline-flex flex-wrap items-center gap-2">
        {ws.saving && <Busy label={ws.saveStep ?? 'Saving…'} />}
        {out && (
          <button
            type="button"
            onClick={() => setShowIssues((s) => !s)}
            title={`Validation: whether accounts add up to their lines, targets were reached and no assumptions conflict. Click to ${showIssues ? 'hide' : 'show'} the checks.`}
            className={`text-[11px] underline decoration-dotted ${errs ? 'text-neg font-semibold' : warns ? 'text-[#9A6A00]' : 'text-[#1F7A4D]'}`}
          >
            {errs ? `${errs} unresolved` : warns ? `${warns} warning${warns === 1 ? '' : 's'}` : '✓ Reconciled'}
          </button>
        )}
        <Btn small onClick={ws.undo} disabled={!ws.canUndo} title="Undo the last change (Ctrl+Z)">
          Undo
        </Btn>
        <Btn small onClick={ws.redo} disabled={!ws.canRedo} title="Redo the change you undid (Ctrl+Y)">
          Redo
        </Btn>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={draft?.plan.name ?? 'Name'}
          aria-label={`${noun} name`}
          title={planId ? 'The name is set when it is first saved.' : `Name for the saved ${noun.toLowerCase()} (defaults to ${draft?.plan.name ?? `FY ${noun}`})`}
          className={`${inputCls} w-44`}
          disabled={!!planId}
        />
        <Btn
          small
          tone="primary"
          onClick={() => void ws.save()}
          disabled={!out || ws.saving || (!!planId && !ws.dirty)}
          title={
            planId
              ? `Save the changes to ${plan?.name ?? `this ${noun.toLowerCase()}`}`
              : `Save the ${noun.toLowerCase()} to the app's database. Nothing is stored until you save; then Submit lists it on Submitted Budgets & Plans.`
          }
        >
          {planId ? 'Save' : `Save ${noun.toLowerCase()}`}
        </Btn>
      </span>
    </>
  );

  return (
    <PlanningShell title="Master Plans" help={BUILDER_HELP} context={context}>
      {/* No filter pane: what the master covers and how it's broken out sit here, in the build view. */}
      <section aria-label="Master scope and view" className="bg-white rounded-lg border border-line px-3 py-2.5 grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <MasterScope cycleScope={wf.cycle?.scope} selected={filters.companies} onChange={(companies) => guard(() => setFilters({ companies, profitCenters: [], companyScope: undefined, profitCenterScope: undefined }))} />
        <PlanningView
          groupBy={groupBy}
          setGroupBy={(g) => guard(() => setGroupBy(g))}
          detail={detail}
          setDetail={(d) => guard(() => setDetail(d))}
          metric={metric}
          setMetric={setMetric}
          share={share}
          setShare={setShare}
          options={metricOptions(totalTree ?? tree)}
          unitCount={tree?.units?.length}
        />
      </section>
      {hist.mismatch && (
        <Notice title="The break-out doesn't add up to the totals, so it isn't shown" tone="error">
          The model returned incomplete detail for this break-out (usually a response too large for one query): {hist.mismatch.slice(0, 3).join('; ')}
          {hist.mismatch.length > 3 ? ` and ${hist.mismatch.length - 3} more` : ''}. Narrow the Filters, choose a higher level, or set Detail to lines.
        </Notice>
      )}
      {tooBig && unitsBuilt && groupBy && (
        <Notice title={`Too many ${ORG_LEVEL[groupBy].label.toLowerCase()}s to break out here`}>
          This scope has {unitsBuilt.units.length.toLocaleString()} units and {unitLeafCount.toLocaleString()} unit × account series (limits: {MAX_UNITS} units,{' '}
          {MAX_UNIT_LEAVES.toLocaleString()} series). Narrow the Filters, choose a higher level, or set <b>Detail</b> to lines.
        </Notice>
      )}
      {!hasScope && !planId && (
        <Notice title="Choose what to plan for">
          Select a company, company group, segment or profit center in the <b>Filters</b> panel. The {noun.toLowerCase()} covers that scope.
        </Notice>
      )}
      {ws.saveError && <Notice title="Saving failed — your changes are still here" tone="error">{ws.saveError}</Notice>}
      {locked.size > 0 && (
        <Notice title={`${locked.size} unit${locked.size === 1 ? ' is' : 's are'} signed off`}>
          Changes to them (or to the totals) can't be saved until the sign-off is returned on Submitted Budgets &amp; Plans.
        </Notice>
      )}
      {ws.detailStatus?.error && (
        <Notice title={`Saved — but the profit center / GL detail wasn't written`} tone="error">
          {ws.detailStatus.error} The {noun.toLowerCase()} itself is saved; saving again writes the detail.
        </Notice>
      )}
      {ws.detailStatus && !ws.detailStatus.error && ws.detailStatus.unallocated.length > 0 && (
        <Notice title={`${ws.detailStatus.unallocated.length} row${ws.detailStatus.unallocated.length === 1 ? '' : 's'} couldn't be spread to profit centers`}>
          No company / profit center / GL history to spread by, so each is stored whole as an “(unallocated)” row: {ws.detailStatus.unallocated.slice(0, 8).join(', ')}
          {ws.detailStatus.unallocated.length > 8 ? ` and ${ws.detailStatus.unallocated.length - 8} more` : ''}.
        </Notice>
      )}
      {savedSource && 'error' in savedSource && savedSource.id === savedId && (
        <Notice title="The saved budget or plan couldn't be loaded as the basis" tone="error">
          {savedSource.error}
        </Notice>
      )}
      {copied && (
        <Notice title={`Copied ${copied.added} change${copied.added === 1 ? '' : 's'} from the Income Statement scenario`}>
          {copied.from.join(' · ')}. They are listed under <b>Changes to the basis</b> below; nothing is saved until <b>Save {noun.toLowerCase()}</b>.
          {copied.skipped.length > 0 && <span className="block mt-1 text-[#9A6A00]">Not carried over: {copied.skipped.join('; ')}.</span>}
        </Notice>
      )}
      {incomingOff && incoming && (
        <Notice title="The scenario wasn't copied" tone="error">
          It adjusts FY{incoming.fy}; the Budget Builder plans the current and next fiscal year (FY{current} and FY{(current ?? 0) + 1}).
        </Notice>
      )}
      {planId && plan && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#1F7A4D]">
          <span>
            ✓ Saved as <b>{plan.name}</b> ({ws.dirty ? `${ws.dirty} unsaved change${ws.dirty === 1 ? '' : 's'}` : 'all changes saved'})
            {ws.detailStatus && !ws.detailStatus.error ? ` · ${ws.detailStatus.rows.toLocaleString()} company × profit center × GL rows stored` : ''}.
          </span>
          {submittedAt && !ws.dirty ? (
            <span className="text-ink">
              Submitted {new Date(submittedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })} —{' '}
              <Link to="/planning/submitted" className="underline">
                see Submitted Budgets &amp; Plans
              </Link>
            </span>
          ) : (
            <span className="inline-flex flex-wrap items-center gap-2">
              {plan && setup.canLead(plan) && canBeMaster(plan) && !isMaster(plan) && !submittedAt && (
                <span
                  className="inline-flex items-center gap-1.5 rounded border border-line bg-white px-2 py-0.5"
                  title="Planning leads: submit it as a master plan, whose units are assigned to people who submit them into it"
                >
                  <label className="inline-flex items-center gap-1">
                    <input type="checkbox" checked={asMaster} onChange={(e) => setAsMaster(e.target.checked)} />
                    as a master plan
                  </label>
                  {asMaster && setup.cycles.length > 0 && <CycleSelect value={masterCycle} onChange={setMasterCycle} cycles={setup.cycles} fy={plan.fiscalYear} plan={plan} />}
                </span>
              )}
              <Btn
                small
                tone="primary"
                disabled={!!ws.dirty || submitting || ws.saving}
                title={
                  ws.dirty
                    ? `Save the ${noun.toLowerCase()} first`
                    : `Submit the saved ${noun.toLowerCase()}: it is listed on Submitted Budgets & Plans with who submitted it and when`
                }
                onClick={async () => {
                  if (!plan || !confirm(`Submit “${plan.name}”${asMaster ? ' as a master plan' : ''}?`)) return;
                  setSubmitting(true);
                  try {
                    await setStatus(planStore, user, plan, 'submitted');
                    if (asMaster && canBeMaster(plan) && !isMaster(plan)) await makeMaster(planStore, user, plan, masterCycle || undefined);
                    setSubmittedAt(new Date().toISOString());
                    void refreshPlans();
                  } catch (e) {
                    alert(`Couldn't submit: ${e instanceof Error ? e.message : String(e)}`);
                  } finally {
                    setSubmitting(false);
                  }
                }}
              >
                {submitting ? 'Submitting…' : submittedAt ? `Submit again` : `Submit ${noun.toLowerCase()}${asMaster ? ' as master' : ''}`}
              </Btn>
            </span>
          )}
          {submittedAt && asMaster && (
            <span className="text-ink">
              It is now a master plan: assign its units on{' '}
              <Link to="/planning/submitted" className="underline">
                Submitted Budgets &amp; Plans
              </Link>
              .
            </span>
          )}
          {submittedAt && ws.dirty > 0 && <span className="text-[#9A6A00]">Changed since it was submitted: save, then submit again.</span>}
        </div>
      )}
      {hasScope && !decided && !planId && <Busy label={`Checking whether the model's FY${current ?? ''} Plan still matches its Budget, to choose what to build…`} />}
      {((hasScope && decided) || planId) && (
        <Loaded state={planId ? ws.history.states : hist.states} height="h-64">
          {tree && out && plan ? (
            <Section
              index={1}
              title="Income statement"
              question={`FY${plan.fiscalYear} ${noun} · ${cycleScopeName(planId ? plan.scope : scope) ?? (planId ? plan.scopeLabel : scopeText(scope))}`}
              controls={
                <>
                  <EditHelp noun={noun} />
                  <select
                    aria-label="Units"
                    title="Show amounts in dollars, thousands or millions. Numbers typed without k / m follow this unit."
                    value={unit}
                    onChange={(e) => setUnit(e.target.value as Unit)}
                    className="border border-gray-300 rounded px-1.5 py-0.5 text-[11px] bg-white"
                  >
                    {(['1', 'K', 'M'] as const).map((u) => (
                      <option key={u} value={u}>
                        {UNIT_LABEL[u]}
                      </option>
                    ))}
                  </select>
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-gray-600">
                    Compare columns
                    <span role="group" aria-label="Compare columns" className="inline-flex rounded border border-gray-300 overflow-hidden">
                      {(
                        [
                          ['side', 'Full year, left'],
                          ['period', 'By period'],
                        ] as const
                      ).map(([v, l]) => (
                        <button
                          key={v}
                          type="button"
                          aria-pressed={leadLayout === v}
                          onClick={() => setLeadLayout(v)}
                          title={
                            v === 'side'
                              ? `Basis and in-view columns as full-year totals left of the ${noun.toLowerCase()}; + in a column header breaks it out by period`
                              : `Under each period: the basis and in-view values next to the ${noun.toLowerCase()}'s`
                          }
                          className={`px-2 py-0.5 ${leadLayout === v ? 'bg-[#53565A] text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}
                        >
                          {l}
                        </button>
                      ))}
                    </span>
                  </span>
                  <label className="inline-flex items-center gap-1 text-[11px]" title="Add a total column after each quarter's three periods">
                    <input type="checkbox" checked={quarters} onChange={(e) => setQuarters(e.target.checked)} /> Quarters
                  </label>
                  <label className="inline-flex items-center gap-1 text-[11px]" title={`A small chart beside each row's name: the basis (orange, dashed) and the ${noun.toLowerCase()} (blue) by period. Hover it for the values.`}>
                    <input type="checkbox" checked={spark} onChange={(e) => setSpark(e.target.checked)} /> Sparklines
                  </label>
                  {(spark || chartOpen) && (
                    <span role="group" aria-label="Trend values" className="inline-flex rounded border border-gray-300 overflow-hidden text-[11px]">
                      {(
                        [
                          [false, 'By month', 'Sparklines and the chart show each period on its own'],
                          [true, 'Cumulative', 'Sparklines and the chart show running year-to-date totals: how each series builds toward its full-year total'],
                        ] as const
                      ).map(([v, l, t]) => (
                        <button
                          key={l}
                          type="button"
                          aria-pressed={cumulative === v}
                          title={t}
                          onClick={() => setCumulative(v)}
                          className={`px-2 py-0.5 ${cumulative === v ? 'bg-[#53565A] text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}
                        >
                          {l}
                        </button>
                      ))}
                    </span>
                  )}
                  <button
                    type="button"
                    aria-pressed={chartOpen}
                    onClick={() => setChartOpen((o) => !o)}
                    title={`A pop-out line chart by period: the ${noun.toLowerCase()}, its basis and the In view series, for net income or the row you click`}
                    className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${chartOpen ? 'border-ink bg-ink text-white' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'}`}
                  >
                    <svg viewBox="0 0 16 16" aria-hidden className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M2 13.5h12M3 10l3.5-4 3 2.5L14 3.5" />
                    </svg>
                    Chart
                  </button>
                </>
              }
            >
              <InView
                options={current && fy ? viewOptions(fy, current).filter((o) => !h || seriesExists(h, o)) : []}
                past={current ? pastOptions(current).map(specKey) : []}
                views={views}
                setViews={setViews}
                derived={derived}
                setDerived={setDerived}
                labelOf={(k) => specLabel(parseSpec(k), h).label}
                helpOf={(k) => specHelp(parseSpec(k), h, noun)}
                noun={noun}
              />
              <div className="h-2" />
              <PlanGrid
                key={`${plan.id}`}
                tree={tree}
                out={out}
                statement="pnl"
                actualsThrough={actualsThrough}
                start={1}
                end={12}
                readOnly={ws.readOnly}
                unit={unit}
                showQuarters={quarters}
                extra={new Set()}
                py={() => null}
                budget={() => null}
                selection={sel}
                onSelect={setSel}
                onEdit={(e) => {
                  const n = tree.nodes.get(e.node);
                  add({ kind: e.entry.kind, node: e.node, periods: e.periods, mode: e.mode, value: e.entry.value, basis: 'current', monthMethod: e.mode === 'total' ? 'current' : undefined, alloc: n?.children.length ? { method: alloc } : undefined });
                }}
                onRevert={(s) => add({ kind: 'revert', node: s.node, periods: s.periods, mode: 'each', value: 0, basis: 'current' })}
                onUndo={ws.undo}
                onRedo={ws.redo}
                explain={(id) => {
                  const a = ws.active.find((x) => x.id === id);
                  return a ? `${a.label ? `${a.label}: ` : ''}${describe(a, label)}` : 'Explicit value';
                }}
                issues={issues}
                lead={lead}
                leadLayout={leadLayout}
                groupView={{ metric, share }}
                planNoun={noun}
                fyFirst
                strip={{ label: stripRow ? label(stripRow) : 'click a row name', onEnter: onStrip, info: ytdInfo }}
                spark={spark && (cumulative ? 'cumulative' : true)}
                onMarginEdit={(e) => setMarginAsk(e)}
              />
              {chart && (
                <TrendPanel
                  title={chart.title}
                  picks={chart.picks}
                  pick={chartPick}
                  onPick={setChartPick}
                  series={chart.series}
                  note={chart.note}
                  actualThrough={actualsThrough}
                  cumulative={cumulative}
                  onCumulative={setCumulative}
                  onClose={() => setChartOpen(false)}
                />
              )}
              <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-gray-600" aria-label="Legend">
                {PROV_LEGEND.filter((l) => l.prov !== 'linked' && l.prov !== 'outside').map((l) => (
                  <li key={l.prov} title={l.help}>
                    <b>{l.label}</b>: {l.help}
                  </li>
                ))}
              </ul>
              {showIssues && (
                <div className="mt-3">
                  <IssuePanel
                    issues={issues}
                    onGo={(node, periods) => setSel({ node, periods: periods.length ? [periods[0]] : ALL, col: periods.length ? { t: 'm', p: periods[0] } : { t: 'fy' } })}
                    checks={[
                      { label: 'Accounts add up to lines', ok: !issues.some((i) => i.code === 'recon') },
                      { label: 'Targets reached', ok: !issues.some((i) => i.code === 'unresolved' || i.code === 'not-met') },
                      { label: 'No conflicting assumptions', ok: !issues.some((i) => i.code === 'conflict') },
                    ]}
                  />
                </div>
              )}
              <ChangeSummary
                rows={basisChanges(out)}
                changes={ws.active.map((a) => ({ id: a.id, text: `${a.label ? `${a.label} — ` : ''}${describe(a, label)}` }))}
                onRemove={ws.remove}
                noun={noun}
                basisLabel={basisKey ? labelOf(parseSpec(basisKey)).label : 'the basis'}
                unit={unit}
              />
            </Section>
          ) : (
            <Busy label="Building the statement…" />
          )}
        </Loaded>
      )}

      {stripAsk && tree && (
        <StripPrompt
          ask={stripAsk}
          label={label(stripAsk.node)}
          hasChildren={(tree.nodes.get(stripAsk.node)?.children.length ?? 0) > 0}
          alloc={alloc}
          openAll={openAll}
          onCancel={() => setStripAsk(null)}
          unitLabel={tree.units ? (splitUnit(stripAsk.node).unit ?? undefined) : undefined}
          unitCount={tree.units?.length}
          onApply={(periods, mode, how, all, split) => {
            asked.current.set(stripAsk.node, { all, split });
            if (all) applyStripAll(stripAsk.node, periods, mode, stripAsk.entry, how, split);
            else applyStrip(stripAsk.node, periods, mode, stripAsk.entry, how);
            setStripAsk(null);
          }}
        />
      )}
      {marginAsk && (
        <MarginPrompt
          ask={marginAsk}
          costDriven={costDriven(marginAsk.key, marginAsk.unit)}
          onCancel={() => setMarginAsk(null)}
          onCost={(monthly) => {
            backIntoCost(marginAsk, monthly);
            setMarginAsk(null);
          }}
          onRevenue={() => {
            const err = backIntoRevenue(marginAsk);
            if (err) alert(err);
            setMarginAsk(null);
          }}
        />
      )}
      <CycleMasters />
    </PlanningShell>
  );
}

// ---------------------------------------------------------------------------

function Seg<T extends string>({
  label,
  value,
  onChange,
  options,
  info,
}: {
  label: string;
  value: NoInfer<T>;
  onChange: (v: NoInfer<T>) => void;
  options: readonly { value: T; label: string; title?: string }[];
  info?: React.ReactNode;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11.5px] text-gray-600">
      {label}
      {info}
      <span role="group" aria-label={label} className="inline-flex rounded border border-gray-300 overflow-hidden">
        {options.map((o) => (
          <button key={o.value} type="button" title={o.title} aria-pressed={o.value === value} onClick={() => o.value !== value && onChange(o.value)} className={`px-2.5 py-1 text-[11.5px] ${o.value === value ? 'bg-ink text-white font-semibold' : 'bg-white text-gray-700 hover:bg-soft'}`}>
            {o.label}
          </button>
        ))}
      </span>
    </span>
  );
}

function CopyBtn({ noun, onClick }: { noun: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={`Use this column as the starting point for the ${noun}: sets every line's full year to it, and these values distribute down to the accounts by the “Distribute to accounts by” selection above.`}
      className="w-full rounded border border-[#E0B400] bg-white px-1 py-0.5 text-[10.5px] font-semibold text-ink hover:bg-brand"
    >
      Use ▸ {noun}
    </button>
  );
}

/**
 * Expandable summary under the grid: how the Budget / Plan differs from its basis, line by line for the
 * full year, then every change applied (each can be removed).
 */
function ChangeSummary({
  rows,
  changes,
  onRemove,
  noun,
  basisLabel,
  unit,
}: {
  rows: ReturnType<typeof basisChanges>;
  changes: { id: string; text: string }[];
  onRemove: (id: string) => void;
  noun: string;
  basisLabel: string;
  unit: Unit;
}) {
  const ni = rows.find((r) => r.key === 'niat');
  const moved = rows.filter((r) => r.kind === 'line' && Math.abs(r.plan - r.basis) >= 0.5).length;
  const d = ni ? ni.plan - ni.basis : 0;
  const tone = (x: number) => (Math.abs(x) < 0.5 ? 'text-gray-400' : x > 0 ? 'text-[#1F7A4D]' : 'text-neg');
  return (
    <details className="mt-3 rounded border border-line bg-white text-[11.5px]">
      <summary className="cursor-pointer px-3 py-2 text-gray-700 hover:bg-soft">
        <b>Changes to the basis</b> · {changes.length} change
        {changes.length === 1 ? '' : 's'} applied
        {ni && (
          <>
            {' '}
            · net income {money(ni.plan)}{' '}
            <span className={tone(d)}>
              ({Math.abs(d) < 0.5 ? 'same as basis' : `${d > 0 ? '+' : '−'}${money(Math.abs(d))} vs basis`})
            </span>
          </>
        )}
      </summary>
      <div className="px-3 pb-3 grid gap-3">
        <p className="text-gray-600">
          Full year, {noun} against its basis (<b>{basisLabel}</b>). {moved ? `${moved} line${moved === 1 ? '' : 's'} moved.` : 'Nothing has moved yet.'} Amounts in{' '}
          {UNIT_LABEL[unit]}; green is favourable, red unfavourable.
        </p>
        <table className="w-full max-w-[760px] border-separate border-spacing-0 text-[11.5px]">
          <thead>
            <tr className="text-white">
              <th className="bg-ink px-2 py-1 text-left font-bold rounded-tl">Line</th>
              <th className="bg-[#1F4E8A] px-2 py-1 text-right font-bold">Basis</th>
              <th className="bg-ink px-2 py-1 text-right font-bold">{noun}</th>
              <th className="bg-ink px-2 py-1 text-right font-bold">Change</th>
              <th className="bg-ink px-2 py-1 text-right font-bold rounded-tr">Change %</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const dd = r.plan - r.basis;
              const margin = r.kind === 'margin';
              const same = margin ? Math.abs(dd) < 0.00005 : Math.abs(dd) < 0.5;
              return (
                <tr key={r.key} className={r.kind === 'total' ? 'bg-[#F4F3EE] font-semibold' : margin ? 'italic text-gray-600' : ''}>
                  <th scope="row" className={`px-2 py-0.5 text-left border-b border-line ${r.kind === 'total' ? 'font-bold' : 'font-normal'}`}>
                    {r.label}
                  </th>
                  <td className="px-2 py-0.5 text-right tabular-nums border-b border-line bg-[#EAF1FA]/60">{margin ? pct(r.basis) : amount(r.basis, unit)}</td>
                  <td className="px-2 py-0.5 text-right tabular-nums border-b border-line">{margin ? pct(r.plan) : amount(r.plan, unit)}</td>
                  <td className={`px-2 py-0.5 text-right tabular-nums border-b border-line ${tone(margin ? dd * 1e6 : dd)}`}>
                    {same ? '–' : margin ? `${dd > 0 ? '+' : '−'}${Math.abs(dd * 100).toFixed(1)} pts` : `${dd > 0 ? '+' : '−'}${amount(Math.abs(dd), unit)}`}
                  </td>
                  <td className={`px-2 py-0.5 text-right tabular-nums border-b border-line ${tone(margin ? 0 : dd)}`}>
                    {same || margin || Math.abs(r.basis) < 0.5 ? '–' : signedPct(dd / Math.abs(r.basis))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div>
          <p className="font-semibold text-gray-700">Changes applied, in order</p>
          {changes.length ? (
            <ol className="mt-1 grid gap-0.5 list-decimal pl-5">
              {changes.map((c) => (
                <li key={c.id}>
                  {c.text}{' '}
                  <button type="button" className="underline text-gray-500" onClick={() => onRemove(c.id)}>
                    remove
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-1 text-gray-500">None yet: the {noun.toLowerCase()} equals its basis.</p>
          )}
        </div>
      </div>
    </details>
  );
}

/** The "how to change a number" help, kept out of the way behind a link. */
function EditHelp({ noun }: { noun: string }) {
  const n = noun.toLowerCase();
  return (
    <InfoTip
      label="How to change numbers"
      title="Two ways to change a number"
      width={380}
      trigger={<span className="inline-flex items-center gap-1 text-[11px] text-[#1F5FA8] underline decoration-dotted">How to edit</span>}
    >
      <ol className="list-decimal pl-4 grid gap-1.5">
        <li>
          <b>In a cell.</b> Click a white {n} cell, then click it again (or press Enter / double-click) to edit its value. Keep the number and add to it —{' '}
          <b>+250k</b>, <b>-100k</b>, <b>*1.05</b>, <b>+5%</b> — or type over it: <b>30m</b> sets it. The line under the cell shows the result before you press
          Enter. With a cell selected, typing <b>+</b>, <b>*</b> or <b>/</b> starts from its value; a digit or <b>-</b> starts a new number. <b>+=250k</b> /{' '}
          <b>-=250k</b> add or subtract.
        </li>
        <li>
          <b>In the yellow strip.</b> Click a row name, then type under a period in the strip under the headers. Switch it between <b>%</b> (ups and downs
          against the basis) and <b>$</b> (adders, + or −).
        </li>
      </ol>
      <p className="mt-1.5">
        <b>Margin % rows</b> (purple) take a margin and ask what to back into. Gross margin, EBITDA, operating income and net income are calculated and locked.
      </p>
      <p className="mt-1.5">
        In the column headers, <b>+</b> breaks an in-view column out by period; <b>By period</b> puts every in-view value beside the {n} under each period.
      </p>
    </InfoTip>
  );
}

/** "+5%" sets the column's %; "+250k" adds to the selected row. */
function AdderInput({ target, onEnter }: { target?: string; onEnter: (e: { kind: 'pct' | 'delta'; value: number }) => void }) {
  const [text, setText] = useState('');
  return (
    <input
      aria-label="Calculated column adder"
      title={`+5% scales the whole column; +250k adds to ${target ?? 'the selected row'}`}
      placeholder="+5% / +250k"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key !== 'Enter') return;
        const t = text.trim().replace(/[$,\s]/g, '');
        const pctM = /^([+-]?\d*\.?\d+)%$/.exec(t);
        const amtM = /^([+-]?\d*\.?\d+)([kmb])?$/i.exec(t.replace(/^\+=|^-=/, (x) => (x[0] === '-' ? '-' : '')));
        if (pctM) onEnter({ kind: 'pct', value: Number(pctM[1]) / 100 });
        else if (amtM && target) onEnter({ kind: 'delta', value: Number(amtM[1]) * ({ k: 1e3, m: 1e6, b: 1e9 }[(amtM[2] ?? '').toLowerCase() as 'k'] ?? 1) });
        else return;
        setText('');
      }}
      className="w-[76px] rounded border border-[#E0B400] px-1 py-0.5 text-right text-[10.5px] text-ink bg-white"
    />
  );
}

function InView({
  options,
  past,
  views,
  setViews,
  derived,
  setDerived,
  labelOf,
  helpOf,
  noun,
}: {
  options: SeriesSpec[];
  /** Keys of the older years and averages: offered from a list rather than as chips, to keep the row short. */
  past: string[];
  views: string[];
  setViews: (v: string[]) => void;
  derived: Derived[];
  setDerived: (f: (d: Derived[]) => Derived[]) => void;
  labelOf: (k: string) => string;
  helpOf: (k: string) => string;
  noun: string;
}) {
  const keys = options.map(specKey);
  const more = keys.filter((k) => past.includes(k));
  // Older years and averages show as chips once chosen.
  const chips = keys.filter((k) => !more.includes(k) || views.includes(k));
  const toAdd = more.filter((k) => !views.includes(k));
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11.5px]">
      <span className="inline-flex items-center gap-1 font-semibold text-gray-700">
        In view
        <InfoTip label="About In view" title="In view">
          Other series shown beside the {noun.toLowerCase()} for reference, without changing the basis. Each can be broken out by period (+ in its header) or used as the{' '}
          {noun.toLowerCase()}&apos;s starting point (“Use ▸ {noun}”). Hover a choice for what it contains.
        </InfoTip>
      </span>
      {chips.map((k) => (
        <label key={k} title={helpOf(k)} className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 cursor-pointer ${views.includes(k) ? 'border-[#3A506B] bg-[#E8EEF5]' : 'border-gray-300 bg-white'}`}>
          <input type="checkbox" checked={views.includes(k)} onChange={(e) => setViews(e.target.checked ? [...views, k] : views.filter((x) => x !== k))} />
          {labelOf(k)}
        </label>
      ))}
      {toAdd.length > 0 && (
        <select
          aria-label="Add a past year or average"
          value=""
          onChange={(e) => e.target.value && setViews([...views, e.target.value])}
          title="Show actuals for an earlier fiscal year, or the average of several fully closed years, beside the grid"
          className="rounded border border-dashed border-gray-400 px-1 py-0.5 bg-white text-gray-700 hover:bg-soft"
        >
          <option value="">＋ Past year or average…</option>
          {toAdd.map((k) => (
            <option key={k} value={k} title={helpOf(k)}>
              {labelOf(k)}
              {k.startsWith('avg:') ? ` (FY${parseSpec(k).year - (parseSpec(k).n ?? 3) + 1}–FY${parseSpec(k).year})` : ''}
            </option>
          ))}
        </select>
      )}
      {derived.map((d) => (
        <span key={d.id} className="inline-flex items-center gap-1 rounded border border-[#3A506B] bg-[#E8EEF5] px-1.5 py-0.5">
          Calculated:
          <select aria-label="Calculated column base" value={d.base} onChange={(e) => setDerived((ds) => ds.map((x) => (x.id === d.id ? { ...x, base: e.target.value } : x)))} className="border border-gray-300 rounded px-1 bg-white">
            {keys.map((k) => (
              <option key={k} value={k}>
                {labelOf(k)}
              </option>
            ))}
          </select>
          × (1 +
          <input
            aria-label="Calculated column percent"
            type="number"
            step="0.1"
            value={Math.round(d.pct * 1000) / 10}
            onChange={(e) => setDerived((ds) => ds.map((x) => (x.id === d.id ? { ...x, pct: (Number(e.target.value) || 0) / 100 } : x)))}
            className="w-14 border border-gray-300 rounded px-1 bg-white text-right"
          />
          %)
          {Object.keys(d.adds).length > 0 && ` + ${Object.keys(d.adds).length} row adder${Object.keys(d.adds).length === 1 ? '' : 's'}`}
          <button
            type="button"
            aria-label="Remove calculated column"
            onClick={() => setDerived((ds) => ds.filter((x) => x.id !== d.id))}
            className="ml-1 text-gray-500 hover:text-neg"
          >
            ✕
          </button>
        </span>
      ))}
      <button
        type="button"
        // Defaults to the oldest actuals offered: the last full fiscal year.
        onClick={() => setDerived((ds) => [...ds, { id: `calc-${Date.now()}`, base: [...keys].reverse().find((k) => k.startsWith('act:')) ?? keys[0], pct: 0, adds: {} }])}
        title="Add a column that is another series × (1 + %), plus $ adders on chosen rows — e.g. last year's actuals +3%"
        className="rounded border border-dashed border-gray-400 px-1.5 py-0.5 text-gray-700 hover:bg-soft"
      >
        ＋ Calculated column (× % / + adder)
      </button>
    </div>
  );
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div role="dialog" aria-modal aria-label={title} className="fixed inset-0 z-[100] grid place-items-center bg-black/30 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-md rounded-lg border border-line bg-white shadow-xl">
        <div className="h-1 bg-brand rounded-t-lg" />
        <div className="p-4 grid gap-3 text-[12.5px]">
          <h2 className="text-[15px] font-bold">{title}</h2>
          {children}
        </div>
      </div>
    </div>
  );
}

function StripPrompt({
  ask,
  label,
  hasChildren,
  alloc,
  openAll,
  onCancel,
  onApply,
  unitLabel,
  unitCount,
}: {
  ask: { periods: number[]; col: ColKey; entry: Ok<Entry> };
  label: string;
  hasChildren: boolean;
  alloc: AllocMethod;
  openAll: number[];
  onCancel: () => void;
  onApply: (periods: number[], mode: 'each' | 'total', how: AllocMethod, all: boolean, split: Split) => void;
  /** Broken-out plans: the unit of the selected row and how many units there are. */
  unitLabel?: string;
  unitCount?: number;
}) {
  const { entry, col } = ask;
  const [all, setAll] = useState(false);
  const [split, setSplit] = useState<Split>('basis');
  const what = entry.kind === 'pct' ? `${entry.value >= 0 ? '+' : '−'}${Math.abs(entry.value * 100).toFixed(1)}%` : `${entry.value >= 0 ? '+' : '−'}${money(Math.abs(entry.value))}`;
  const here = col.t === 'm' ? pp(col.p) : col.t === 'q' ? `Q${col.q}` : 'the full year';
  type Choice = 'here' | 'each' | 'spread';
  const [choice, setChoice] = useState<Choice>(col.t === 'fy' ? 'spread' : 'here');
  const [how, setHow] = useState<AllocMethod>(alloc);
  const choices: { value: Choice; label: string }[] =
    col.t === 'fy'
      ? [
          { value: 'spread', label: entry.kind === 'pct' ? `${what} on the full-year total (every open period moves ${what})` : `${what} on the full-year total, spread over the open periods` },
          ...(entry.kind === 'delta' ? [{ value: 'each' as Choice, label: `${what} in every open period (${openAll.length} × ${money(Math.abs(entry.value))})` }] : []),
        ]
      : [
          { value: 'here', label: `Only ${here} (${periodsText(ask.periods)})` },
          { value: 'each', label: entry.kind === 'pct' ? `All open periods (${periodsText(openAll)}), each ${what}` : `Every open period, ${what} each` },
          ...(entry.kind === 'delta' ? [{ value: 'spread' as Choice, label: `${what} in total, spread over the open periods` }] : []),
        ];
  return (
    <Modal title={`Apply ${what} to ${label}`} onClose={onCancel}>
      <p className="text-gray-600">Changes are measured against the basis. Later entries on this row apply to the column you type in.</p>
      <fieldset className="grid gap-1.5">
        <legend className="font-semibold mb-1">Periods</legend>
        {choices.map((c) => (
          <label key={c.value} className="inline-flex items-start gap-2">
            <input type="radio" name="periods" checked={choice === c.value} onChange={() => setChoice(c.value)} className="mt-0.5" />
            {c.label}
          </label>
        ))}
      </fieldset>
      {unitLabel && unitCount && unitCount > 1 && (
        <fieldset className="grid gap-1.5">
          <legend className="font-semibold mb-1">Units</legend>
          <label className="inline-flex items-start gap-2">
            <input type="radio" name="units" checked={!all} onChange={() => setAll(false)} className="mt-0.5" />
            Only {unitLabel}
          </label>
          <label className="inline-flex items-start gap-2">
            <input type="radio" name="units" checked={all} onChange={() => setAll(true)} className="mt-0.5" />
            All {unitCount} units{entry.kind === 'pct' ? `, each ${what}` : ''}
          </label>
          {all && entry.kind === 'delta' && (
            <label className="ml-6 inline-flex flex-wrap items-center gap-2 text-[11.5px]">
              Split {what} among the units by
              <select value={split} onChange={(e) => setSplit(e.target.value as Split)} className={inputCls}>
                <option value="basis">Basis share (default)</option>
                <option value="py">Prior full-year share</option>
                <option value="equal">Equal</option>
              </select>
            </label>
          )}
        </fieldset>
      )}
      {hasChildren && (
        <label className="grid gap-1">
          <span className="font-semibold">Distribute to the accounts below by</span>
          <select value={how} onChange={(e) => setHow(e.target.value as AllocMethod)} className={inputCls}>
            {ALLOC_METHODS.filter((m) => m.value !== 'custom').map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
          <span className="text-[11px] text-gray-500">{ALLOC_METHODS.find((m) => m.value === how)?.help}</span>
        </label>
      )}
      <div className="flex justify-end gap-2">
        <Btn onClick={onCancel}>Cancel</Btn>
        <Btn
          tone="primary"
          onClick={() =>
            choice === 'here'
              ? onApply(ask.periods, col.t === 'm' ? 'each' : 'total', how, all, split)
              : choice === 'each'
                ? onApply(openAll, 'each', how, all, split)
                : onApply(col.t === 'fy' ? ask.periods : openAll, 'total', how, all, split)
          }
        >
          Apply
        </Btn>
      </div>
    </Modal>
  );
}

function MarginPrompt({
  ask,
  costDriven,
  onCancel,
  onCost,
  onRevenue,
}: {
  ask: MarginEdit;
  costDriven: boolean;
  onCancel: () => void;
  onCost: (monthly: 'ratio' | 'py-month') => void;
  onRevenue: () => void;
}) {
  const info = MARGIN_INFO[ask.key];
  const [pick, setPick] = useState<'cost' | 'rev'>('cost');
  const [monthly, setMonthly] = useState<'ratio' | 'py-month'>('ratio');
  return (
    <Modal title={`${info.label} → ${(ask.value * 100).toFixed(1)}% (${ask.mode === 'total' ? `${periodsText(ask.periods)} total` : periodsText(ask.periods)})`} onClose={onCancel}>
      <p className="text-gray-600">A margin is calculated, so the plan needs to know which number moves to reach it.</p>
      <label className="inline-flex items-start gap-2">
        <input type="radio" name="back" checked={pick === 'cost'} onChange={() => setPick('cost')} className="mt-0.5" />
        <span>
          <b>Back into {info.cost}</b> — revenue stays. Kept as a rule: the margin holds if revenue changes later.
        </span>
      </label>
      {pick === 'cost' && ask.mode === 'total' && (
        <label className="ml-6 inline-flex items-center gap-2 text-[11.5px]">
          Months
          <select value={monthly} onChange={(e) => setMonthly(e.target.value as 'ratio' | 'py-month')} className={inputCls}>
            <option value="ratio">Same margin every month</option>
            <option value="py-month">Year total at the margin, months by prior-year seasonality</option>
          </select>
        </label>
      )}
      <label className={`inline-flex items-start gap-2 ${costDriven ? 'text-gray-400' : ''}`}>
        <input type="radio" name="back" checked={pick === 'rev'} disabled={costDriven} onChange={() => setPick('rev')} className="mt-0.5" />
        <span>
          <b>Back into Revenues</b> — costs stay. Revenue is set once to the amount that gives this margin today.
          {costDriven && <span className="block text-[11px]">Not available: a cost line inside this margin follows a margin rule, so it would move with revenue. Change that rule instead.</span>}
        </span>
      </label>
      <div className="flex justify-end gap-2">
        <Btn onClick={onCancel}>Cancel</Btn>
        <Btn tone="primary" onClick={() => (pick === 'cost' ? onCost(monthly) : onRevenue())}>
          Apply
        </Btn>
      </div>
    </Modal>
  );
}

/** Rows a broken-out view can show per unit: subtotals, margins, lines and accounts. */
function metricOptions(tree: Tree | undefined): { group: string; items: { value: string; label: string }[] }[] {
  const lines = ['rev', 'cogs', OPEX_GROUP, 'opex', 'mkt', 'ga', 'da', 'other', 'int', 'tax'];
  const accounts: { value: string; label: string }[] = [];
  if (tree)
    for (const n of tree.nodes.values())
      if (n.kind === 'account' && !n.key.includes('§')) accounts.push({ value: n.key, label: `${tree.nodes.get(n.parent ?? '')?.label ?? ''} › ${n.label}` });
  accounts.sort((a, b) => a.label.localeCompare(b.label));
  const lineLabel: Record<string, string> = {
    rev: 'Revenues',
    cogs: 'Cost of sales',
    [OPEX_GROUP]: 'Operating expenses (total)',
    opex: 'Operating expenses',
    mkt: 'Marketing expenses',
    ga: 'General & administrative',
    da: 'Depreciation & amortization',
    other: 'Other income (expense)',
    int: 'Interest & financing',
    tax: 'Provision for income taxes',
  };
  return [
    {
      group: 'Totals',
      items: [
        { value: 'pl:niat', label: 'Net income after taxes' },
        { value: 'pl:nibt', label: 'Net income before taxes' },
        { value: 'pl:tc', label: 'Operating income' },
        { value: 'pl:ebitda', label: 'EBITDA' },
        { value: 'pl:gm', label: 'Gross margin' },
      ],
    },
    {
      group: 'Margins',
      items: [
        { value: 'pct:gm', label: 'Gross margin %' },
        { value: 'pct:ebitda', label: 'EBITDA margin %' },
        { value: 'pct:tc', label: 'Operating margin %' },
        { value: 'pct:niat', label: 'Net margin %' },
      ],
    },
    { group: 'Lines', items: lines.map((l) => ({ value: l, label: lineLabel[l] })) },
    { group: 'GL accounts', items: accounts },
  ];
}

const MASTER_COMPANIES_Q = 'EVALUATE SUMMARIZECOLUMNS(DIM_COMPANY[Business Segment], DIM_COMPANY[CompanyGroup], DIM_COMPANY[CompanyNameWithCode])';
type ScopeLevelKey = 'segment' | 'group' | 'company';
const SCOPE_LEVELS: { key: ScopeLevelKey; label: string }[] = [
  { key: 'segment', label: 'Segment' },
  { key: 'group', label: 'Company group' },
  { key: 'company', label: 'Company' },
];

/**
 * What the master covers, picked in the build view: only the levels below the cycle's own (a cycle for segment SEG
 * offers company group and company inside SEG; a company cycle, its company), from the companies the person sees
 * (the model's security already limits the list). Segment only for a whole-business cycle and someone who sees the
 * whole business. Nothing picked = everything the cycle covers.
 */
function MasterScope({ cycleScope, selected, onChange }: { cycleScope?: LeadScope; selected: string[]; onChange: (companies: string[]) => void }) {
  const access = useRlsAccess();
  const q = useDax(MASTER_COMPANIES_Q);
  const rows = useMemo(() => {
    const all = (q.rows ?? []).map((r) => ({ segment: String(r['Business Segment'] ?? ''), group: String(r.CompanyGroup ?? ''), company: String(r.CompanyNameWithCode ?? '') })).filter((r) => r.company);
    return cycleScope?.companies.length ? all.filter((r) => cycleScope.companies.includes(r.company)) : all;
  }, [q.rows, cycleScope]);
  const cycleDepth = cycleScope ? { segment: 0, group: 1, company: 2, pc: 3 }[cycleScope.level] : -1;
  const levels = SCOPE_LEVELS.filter((l, i) => i > cycleDepth && (l.key !== 'segment' || access.full));
  const [pick, setPick] = useState<Partial<Record<ScopeLevelKey, string>>>({});
  const cycleCompanies = useMemo(() => [...new Set(rows.map((r) => r.company))], [rows]);
  // Opens on everything the cycle covers.
  useEffect(() => {
    if (!selected.length && cycleScope && cycleCompanies.length) onChange(cycleCompanies);
  }, [cycleCompanies.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const apply = (next: Partial<Record<ScopeLevelKey, string>>) => {
    setPick(next);
    const match = rows.filter((r) => (!next.segment || r.segment === next.segment) && (!next.group || r.group === next.group) && (!next.company || r.company === next.company));
    onChange(next.segment || next.group || next.company ? [...new Set(match.map((r) => r.company))] : cycleScope ? cycleCompanies : []);
  };
  const options = (k: ScopeLevelKey) =>
    [...new Set(rows.filter((r) => (k === 'segment' || !pick.segment || r.segment === pick.segment) && (k !== 'company' || !pick.group || r.group === pick.group)).map((r) => r[k]))].filter(Boolean).sort();
  return (
    <div className="grid gap-1.5 text-[11.5px]" aria-label="What the master covers">
      <span className="font-semibold text-gray-700">
        Covers{cycleScope ? <span className="font-normal text-muted"> · within the cycle: {scopeLabel(cycleScope)}</span> : null}
      </span>
      <span className="flex flex-wrap items-end gap-2">
        {levels.map((l) => (
          <label key={l.key} className="grid gap-0.5">
            <span className="text-muted">{l.label}</span>
            <select
              aria-label={l.label}
              value={pick[l.key] ?? ''}
              onChange={(e) => {
                const v = e.target.value || undefined;
                // Picking a level clears the ones below it.
                const order: ScopeLevelKey[] = ['segment', 'group', 'company'];
                const next = { ...pick, [l.key]: v };
                for (const k of order.slice(order.indexOf(l.key) + 1)) delete next[k];
                apply(next);
              }}
              className={`${inputCls} max-w-[260px]`}
            >
              <option value="">All</option>
              {options(l.key).map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
        ))}
        {!levels.length && <span className="text-gray-700">{cycleScope ? scopeLabel(cycleScope) : 'The whole business'}</span>}
        {q.loading && <Busy label="Reading companies…" />}
      </span>
      <span className="text-muted">{selected.length ? `${selected.length} compan${selected.length === 1 ? 'y' : 'ies'}` : 'Everything the cycle covers'}</span>
    </div>
  );
}

/** "Planning view": the break-out level, the row shown per unit, and $ or % of grand total. */
function PlanningView({
  groupBy,
  setGroupBy,
  detail,
  setDetail,
  metric,
  setMetric,
  share,
  setShare,
  options,
  unitCount,
}: {
  groupBy: OrgLevel | undefined;
  setGroupBy: (g: OrgLevel | undefined) => void;
  detail: 'account' | 'line';
  setDetail: (d: 'account' | 'line') => void;
  metric: string;
  setMetric: (m: string) => void;
  share: boolean;
  setShare: (s: boolean) => void;
  options: { group: string; items: { value: string; label: string }[] }[];
  unitCount?: number;
}) {
  const [find, setFind] = useState('');
  const q = find.trim().toLowerCase();
  const shown = options.map((g) => ({ ...g, items: g.items.filter((i) => !q || i.label.toLowerCase().includes(q) || i.value === metric) })).filter((g) => g.items.length);
  const isPct = metric.startsWith('pct:');
  return (
    <section className="grid gap-2" aria-label="Planning view">
      <SlicerHeader>Planning view</SlicerHeader>
      <label className="grid gap-1 text-[11.5px]">
        <span className="font-semibold text-gray-700">Break out by</span>
        <select aria-label="Break out by" value={groupBy ?? ''} onChange={(e) => setGroupBy((e.target.value || undefined) as OrgLevel | undefined)} className={inputCls}>
          <option value="">None — one income statement</option>
          {ORG_LEVELS.map((l) => (
            <option key={l.key} value={l.key}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      {groupBy && (
        <>
          <label className="grid gap-1 text-[11.5px]">
            <span className="font-semibold text-gray-700">Detail</span>
            <select aria-label="Detail" value={detail} onChange={(e) => setDetail(e.target.value as 'account' | 'line')} className={inputCls}>
              <option value="account">Lines and GL accounts</option>
              <option value="line">Lines only (faster for many units)</option>
            </select>
          </label>
          <div className="grid gap-1 text-[11.5px]">
            <span className="font-semibold text-gray-700">Show per {ORG_LEVEL[groupBy].label.toLowerCase()}</span>
            <input aria-label="Find a row" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a line or GL account…" className={inputCls} />
            <select aria-label="Show per unit" value={metric} onChange={(e) => setMetric(e.target.value)} size={8} className={`${inputCls} py-0.5`}>
              {shown.map((g) => (
                <optgroup key={g.group} label={g.group}>
                  {g.items.map((i) => (
                    <option key={i.value} value={i.value}>
                      {i.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <div className="grid gap-1 text-[11.5px]">
            <span className="font-semibold text-gray-700">Values</span>
            <span role="group" aria-label="Values" className="inline-flex rounded border border-gray-300 overflow-hidden w-fit">
              {(
                [
                  [false, '$'],
                  [true, '% of grand total'],
                ] as const
              ).map(([v, l]) => (
                <button
                  key={l}
                  type="button"
                  aria-pressed={share === v}
                  disabled={v && isPct}
                  title={v && isPct ? 'Margins are already ratios' : undefined}
                  onClick={() => setShare(v)}
                  className={`px-2 py-0.5 ${share === v ? 'bg-[#53565A] text-white' : 'bg-white text-gray-700 hover:bg-gray-50'} disabled:text-gray-300`}
                >
                  {l}
                </button>
              ))}
            </span>
          </div>
          <p className="text-[10.5px] text-gray-500 leading-snug">
            {unitCount ? `${unitCount} units. ` : ''}Each unit starts collapsed, showing the chosen row; expand one to plan its full income statement. Type in a unit row to change that row for
            the unit (in $ view, for lines and accounts).
          </p>
        </>
      )}
    </section>
  );
}
