import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { Toggle } from '@/components/analysis/ui';
import { InfoTip } from '@/components/help/InfoTip';
import { MetricInfo } from '@/components/help/MetricInfo';
import { LoadingIndicator } from '@/components/LoadingIndicator';
import { Sparkline } from '@/components/charts/Sparkline';
import { HScroll } from '@/components/visual/HScroll';
import { cell, isZeroish, splitFlag, toNumber } from '@/lib/format';
import { findMetric } from '@/lib/glossary';
import {
  amountOf,
  baseOf,
  basisOptions,
  growthKind,
  isPercentMeasure,
  isVarianceMeasure,
  millions,
  SHARE_ROWS,
  thousands,
  pct1,
  priorYearKey,
  signedPct,
} from '@/lib/matrixBasis';
import { useReport } from '@/hooks/ReportContext';
import { useDax } from '@/hooks/useDax';
import { useMobileLayout } from '@/hooks/useMobileLayout';
import { sendScenario, type ScenarioTransfer, type TransferItem } from '@/services/planning/transfer';
import { routeEnabled } from '@/profile';
import {
  BS_SIDES,
  filterArgs,
  matrixQuery,
  periodListQuery,
  rootMembersQuery,
  sideTotalsQuery,
  treatas,
  type Filters,
  type MatrixColumns,
} from '@/services/financials/dax';
import { STATEMENTS, type StatementKey } from '@/services/financials/model';
import { resultKey, runDax, type DaxRow } from '@/services/financials/runDax';
import { canDrill } from '@/services/drill/dax';

interface MatrixRow {
  path: string[];
  label: string;
  gl: string | null;
  sort: number;
  /** Keyed by `${columnKey}${SEP}${measureIndex}`. */
  values: Record<string, unknown>;
}

const SEP = '\u0001';
/** Joins a column-dimension value and its drilled sub-value (Year → Period). */
const SUB = '\u0003';
const TOTAL = '\u0002Total';
const pathKey = (path: string[]) => path.join(SEP);
const bare = (col: string) => col.replace(/^.*\[/, '').replace(/\]$/, '');

interface Props {
  statement: StatementKey;
  view: string;
  columns: MatrixColumns;
  filters: Filters;
  /** Hide rows whose values are all zero or blank. */
  hideZeroRows: boolean;
  /** Dashboards: the row header selected for cross-filtering the charts. */
  selectedRow?: string[];
  /** Dashboards: clicking a row header selects it (again clears it). */
  onSelectRow?: (row: string[] | undefined) => void;
  /** Header bands over the measure columns, e.g. Month · YTD · Full Year (views without a column axis). */
  columnGroups?: { title: string; span: number }[];
  /**
   * 'page' (default): the matrix takes its full height and the page scrolls up and down; a matrix wider
   * than its card scrolls sideways inside the card, with the header row pinned while the page scrolls
   * and the Accounts column pinned while it scrolls sideways. 'self': it fills its box and scrolls inside it.
   */
  scroll?: 'page' | 'self';
  /**
   * Drill-through: clicking an amount on a line that holds postings calls this with the row and, for views
   * with a column axis, the clicked column as filters (see services/drill). Absent: cells aren't clickable.
   */
  onDrill?: (path: string[], column: { label: string; filters: string[] } | undefined, measure: { label: string; ref: string }) => void;
}

/** Income-statement lines where an increase is unfavourable. */
const COST_ACCOUNTS = new Set(['cost of sales', 'expenses', 'provision for income taxes']);

/**
 * Power BI-style matrix for one statement. Rows drill AccountType → Level 3 →
 * 4 → 5/GL; the level below every visible row is fetched ahead of time (one
 * query per expand), so a row only shows "+" when it has visible children and
 * expanding is instant. Views with a second column level (Year → Period) get
 * a "+" on each column header.
 */
export function FinancialMatrix({ statement, view, columns, filters, hideZeroRows, selectedRow, onSelectRow, columnGroups, scroll = 'page', onDrill }: Props) {
  const selectedKey = selectedRow ? selectedRow.join('') : null;
  const { matrixBasis, setMatrixBasis } = useReport();
  const mobile = useMobileLayout();
  const def = STATEMENTS[statement];
  const lastDepth = def.levels.length - 1;
  const expandAllRoots = def.defaultExpanded === 'all';

  /** Children lists keyed by parent path ('' = top level). */
  const [nodes, setNodes] = useState<Record<string, MatrixRow[]>>({});
  const [error, setError] = useState<string>();
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(Array.isArray(def.defaultExpanded) ? def.defaultExpanded.map((k) => pathKey([k])) : [])
  );
  const [expandedCols, setExpandedCols] = useState<Set<string>>(() => new Set());
  const requested = useRef(new Set<string>());
  const generation = useRef(0);
  /** Generation whose data is on screen; newer data is staged until its top level arrives. */
  const committed = useRef(-1);
  const staged = useRef<{ gen: number; nodes: Record<string, MatrixRow[]> }>({ gen: -1, nodes: {} });
  const [reloading, setReloading] = useState(false);
  /** Columns of the data on screen (the new view's columns apply once its data commits). */
  const [shown, setShown] = useState(columns);
  const pendingColumns = useRef(columns);
  const [retryTick, setRetryTick] = useState(0);
  /** Queries still in flight (any level); drives the header spinner. */
  const [inFlight, setInFlight] = useState(0);
  /**
   * Scenario: % changes to Plan / Budget columns, each on one line or GL account (the target, picked by
   * clicking its row) and spread to the accounts beneath it by a chosen mix. Whether the input row shows.
   */
  const [scen, setScen] = useState<ScenAdj[]>([]);
  const [scenOpen, setScenOpen] = useState(false);
  const [scenTarget, setScenTarget] = useState<string[] | null>(null);
  const [scenHow, setScenHow] = useState<ScenHow>('plan');
  /** What the scenario inputs take: a % of the line's plan, or a $ amount added to it. */
  const [scenMode, setScenMode] = useState<'%' | '$'>('%');
  const [scenNote, setScenNote] = useState<string>();
  // The As Of period's fiscal year and period, for copying a scenario to the Budget Builder.
  const periodList = useDax(statement === 'pnl' ? periodListQuery() : null);
  const navigate = useNavigate();
  useEffect(() => {
    setScen([]);
    setScenOpen(false);
    setScenTarget(null);
    setScenNote(undefined);
  }, [statement, view]);

  // New view, slicers or column drill: refetch, but keep the current rows on
  // screen until the new top level is ready so the page doesn't collapse or jump.
  const signature = JSON.stringify([statement, view, columns, filters, [...expandedCols]]);
  useEffect(() => {
    generation.current++;
    requested.current = new Set();
    pendingColumns.current = columns;
    setError(undefined);
    setReloading(committed.current >= 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `signature` covers columns
  }, [signature]);

  /** Applies an update for generation `gen`, staging it until the top level exists. */
  const commit = useCallback((gen: number, update: (n: Record<string, MatrixRow[]>) => Record<string, MatrixRow[]>) => {
    if (gen !== generation.current) return;
    if (committed.current === gen) {
      setNodes(update);
      return;
    }
    const base = staged.current.gen === gen ? staged.current.nodes : {};
    staged.current = { gen, nodes: update(base) };
    if (staged.current.nodes['']) {
      committed.current = gen;
      setNodes(staged.current.nodes);
      setShown(pendingColumns.current);
      setReloading(false);
    }
  }, []);
  // Column drill state belongs to a view.
  useEffect(() => setExpandedCols(new Set()), [view]);

  /** Fetches every row at `depth` beneath `under` and files them under their parents. */
  const fetchLevel = useCallback(
    async (under: string[], depth: number) => {
      const req = `${pathKey(under)}#${depth}`;
      if (depth > lastDepth || requested.current.has(req)) return;
      requested.current.add(req);
      setInFlight((n) => n + 1);
      const gen = generation.current;
      const base = { key: statement, view, under, depth, cols: columns, filters };
      const d1 = columns.dimension;
      const d2 = columns.dimension2;
      const variants: { dims: string[]; extraFilters?: string[]; expanded?: string[]; colKey: (r: DaxRow) => string }[] = [];
      if (!d1) variants.push({ dims: [], colKey: () => '' });
      else {
        variants.push({ dims: [d1], colKey: (r) => String(r[resultKey(d1)]) });
        if (def.columnTotals) variants.push({ dims: [], colKey: () => TOTAL });
        if (d2 && expandedCols.size)
          variants.push({
            dims: [d1, d2],
            extraFilters: [treatas([...expandedCols], d1)],
            expanded: [...expandedCols],
            colKey: (r) => `${r[resultKey(d1)]}${SUB}${r[resultKey(d2)]}`,
          });
      }
      try {
        const [results, members] = await Promise.all([
          Promise.all(variants.map((v) => runDax(matrixQuery({ ...base, dims: v.dims, extraFilters: v.extraFilters, expanded: v.expanded })))),
          depth === 0 && def.levels[0].depth === undefined ? runDax(rootMembersQuery(statement)) : null,
        ]);
        if (gen !== generation.current) return;

        const levelCols = def.levels.slice(0, depth + 1).map((l) => bare(l.column));
        const rows = new Map<string, MatrixRow>();
        const upsert = (r: DaxRow, colKey: string | null) => {
          const path = levelCols.map((c) => r[c]);
          if (path.some((p) => p === null || p === undefined || p === '')) return; // subtotal / blank member
          const p = path.map(String);
          const k = pathKey(p);
          let row = rows.get(k);
          if (!row) {
            row = {
              path: p,
              label: p[p.length - 1],
              gl: r.gl ? String(r.gl) : null,
              sort: typeof r.sort === 'number' ? r.sort : Number.MAX_SAFE_INTEGER,
              values: {},
            };
            rows.set(k, row);
          }
          if (colKey === null) return;
          columns.measures.forEach((_, i) => {
            row.values[`${colKey}${SEP}${i}`] = r[`m${i}`] ?? null;
          });
        };
        results.forEach((res, i) => res.forEach((r) => upsert(r, variants[i].colKey(r))));
        members?.forEach((r) => upsert(r, null));

        // A statement-order override for this depth (Balance Sheet lines), else the model's sort.
        const order = def.levelOrder?.[depth];
        const rank = (r: MatrixRow) => {
          const i = order ? order.indexOf(r.label) : -1;
          return order ? (i < 0 ? order.length : i) : 0;
        };
        const byParent = new Map<string, MatrixRow[]>();
        for (const row of rows.values()) {
          const pk = pathKey(row.path.slice(0, -1));
          byParent.set(pk, [...(byParent.get(pk) ?? []), row]);
        }
        for (const list of byParent.values())
          list.sort((a, b) => rank(a) - rank(b) || a.sort - b.sort || a.label.localeCompare(b.label));

        commit(gen, (n) => {
          const next = { ...n };
          // Parents known at depth-1 with no rows here have no children: record that.
          const parents =
            depth === 0
              ? ['']
              : Object.values(n)
                  .flat()
                  .filter((r) => r.path.length === depth && under.every((u, i) => r.path[i] === u))
                  .map((r) => pathKey(r.path));
          for (const pk of new Set([...parents, ...byParent.keys()])) next[pk] = byParent.get(pk) ?? [];
          return next;
        });
      } catch (e) {
        if (gen !== generation.current) return;
        requested.current.delete(req);
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setInFlight((n) => n - 1);
      }
    },
    [statement, view, columns, filters, def, lastDepth, expandedCols, commit]
  );

  const isOpen = useCallback(
    (r: MatrixRow) => {
      const k = pathKey(r.path);
      return expanded.has(k) || (expandAllRoots && r.path.length === 1 && !expanded.has(`!${k}`));
    },
    [expanded, expandAllRoots]
  );

  // Keep one level of look-ahead below everything visible.
  useEffect(() => {
    void fetchLevel([], 0);
    void fetchLevel([], 1);
    if (expandAllRoots) void fetchLevel([], 2);
    const visit = (rows: MatrixRow[] | undefined) => {
      for (const r of rows ?? []) {
        if (!isOpen(r)) continue;
        const d = r.path.length - 1;
        if (!(expandAllRoots && d === 0)) void fetchLevel(r.path, d + 2);
        visit(nodes[pathKey(r.path)]);
      }
    };
    visit(nodes['']);
  }, [nodes, isOpen, fetchLevel, expandAllRoots, retryTick]);

  const retry = () => {
    setError(undefined);
    setRetryTick((t) => t + 1);
  };

  // Balance Sheet: a "Total assets / liabilities / equity" row under each side, from the
  // numeric measures behind the view's display measures. Omitted if the query fails.
  const [sideTotals, setSideTotals] = useState<Record<string, Record<string, unknown>>>({});
  useEffect(() => {
    if (statement !== 'bs' || !columns.measures.length) return;
    let live = true;
    const d1 = columns.dimension;
    const colKey = (r: DaxRow) => (d1 ? String(r[resultKey(d1)]) : '');
    runDax(sideTotalsQuery({ view, cols: columns, filters, dims: d1 ? [d1] : [] })).then(
      (rows) => {
        if (!live) return;
        const out: Record<string, Record<string, unknown>> = {};
        for (const r of rows) {
          const side = String(r[bare(def.levels[0].column)] ?? '');
          columns.measures.forEach((_, i) => ((out[side] ??= {})[`${colKey(r)}${SEP}${i}`] = r[`m${i}`] ?? null));
        }
        setSideTotals(out);
      },
      () => live && setSideTotals({})
    );
    return () => {
      live = false;
    };
  }, [statement, view, columns, filters, def]);

  // Visibility: a row shows if it has a non-zero (or, when not hiding zeros,
  // non-blank) value, or any visible child — heading rows like "Liquidity" rely on the latter.
  const visibleChildren = (key: string): MatrixRow[] => (nodes[key] ?? []).filter(isVisible);
  function isVisible(r: MatrixRow): boolean {
    const vals = Object.values(r.values);
    const hasValue = hideZeroRows ? vals.some((v) => !isZeroish(v)) : vals.some((v) => v !== null && v !== '');
    return hasValue || (r.path.length - 1 < lastDepth && visibleChildren(pathKey(r.path)).length > 0);
  }

  const toggleRow = (r: MatrixRow) => {
    const k = pathKey(r.path);
    setExpanded((prev) => {
      const next = new Set(prev);
      const marker = expandAllRoots && r.path.length === 1 ? `!${k}` : k;
      if (next.has(marker)) next.delete(marker);
      else next.add(marker);
      return next;
    });
  };

  const toggleCol = (v: string) =>
    setExpandedCols((prev) => {
      const next = new Set(prev);
      if (next.has(v)) next.delete(v);
      else next.add(v);
      return next;
    });

  // Column layout: dimension values (sorted), each optionally drilled into its
  // sub-values plus a subtotal, then the grand total.
  const colGroups = useMemo(() => {
    if (!shown.dimension) return [{ top: '', subs: null as string[] | null }];
    const tops = new Set<string>();
    const subs = new Map<string, Set<string>>();
    for (const list of Object.values(nodes))
      for (const r of list)
        for (const k of Object.keys(r.values)) {
          const ck = k.split(SEP)[0];
          if (ck === TOTAL) continue;
          const [top, sub] = ck.split(SUB);
          tops.add(top);
          if (sub !== undefined) subs.set(top, (subs.get(top) ?? new Set()).add(sub));
        }
    const order = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
    const groups = [...tops].sort(order).map((top) => ({
      top,
      subs: expandedCols.has(top) && subs.get(top) ? [...subs.get(top)!].sort(order) : null,
    }));
    const hasTotal = Object.values(nodes).some((l) =>
      l.some((r) => Object.keys(r.values).some((k) => k.startsWith(TOTAL) && r.values[k] !== null))
    );
    return hasTotal ? [...groups, { top: TOTAL, subs: null }] : groups;
  }, [nodes, shown.dimension, expandedCols]);

  if (!columns.measures.length) {
    return (
      <Empty>
        The “{view}” view has no measures in the model’s {def.title} field parameter yet, so Power BI shows it
        empty too.
      </Empty>
    );
  }
  if (error && !nodes[''])
    return (
      <Empty tone="error">
        {error}{' '}
        <button type="button" onClick={retry} className="underline font-semibold">
          Retry
        </button>
      </Empty>
    );
  if (!nodes[''])
    return (
      <Empty>
        <LoadingIndicator label={`Loading ${def.title.toLowerCase()}…`} />
      </Empty>
    );

  const M = shown.measures.length;
  const hasDim = !!shown.dimension;
  const drillable = !!shown.dimension2;
  const anyDrilled = colGroups.some((g) => g.subs);
  const showMeasureRow = !hasDim || M > 1;
  const colKeysOf = (g: (typeof colGroups)[number]) => (g.subs ? [...g.subs.map((s) => `${g.top}${SUB}${s}`), g.top] : [g.top]);
  const colKeys = colGroups.flatMap(colKeysOf).flatMap((ck) => shown.measures.map((_, i) => `${ck}${SEP}${i}`));
  const banded = !hasDim && !!columnGroups?.length;
  const headerRows = (hasDim ? 1 : 0) + (anyDrilled ? 1 : 0) + (showMeasureRow ? 1 : 0) + (banded ? 1 : 0);
  // First column of each band gets a divider.
  const bandStarts = new Set(columnGroups?.reduce<number[]>((acc, _g, i) => [...acc, i ? acc[i - 1] + columnGroups[i - 1].span : 0], []) ?? []);
  const th = 'px-2.5 py-2 whitespace-pre-line leading-tight font-bold';
  // Trend views (columns are periods, quarters or years) get a sparkline
  // column between the period columns and the Total, from the first measure
  // across the top-level columns.
  const isTrend = !!shown.dimension && /DisconnectedDateView|ProjectYrMonthScenario/.test(shown.dimension);
  /** Columns are months (trend and Curr Yr Plan / Budget views): the only views a plan scenario is offered on. */
  const monthly = !!shown.dimension && /DisconnectedDateView|ProjectYrMonthScenario|CurrYrTrendScenario/.test(shown.dimension);
  const sparkKeys = colGroups.filter((g) => g.top !== TOTAL).map((g) => `${g.top}${SEP}0`);
  const mainKeys = colKeys.filter((k) => !k.startsWith(TOTAL));
  const totalKeys = colKeys.filter((k) => k.startsWith(TOTAL));
  /** The measure behind a cell (Curr Mth, YTD, vs. Plan…), for the drill's single amount. */
  const drillMeasure = (ck: string) => {
    const m = shown.measures[Number(ck.split(SEP)[1])];
    return { label: m?.label ?? '', ref: m?.ref ?? '' };
  };
  /** A cell's column as drill filters: its column-axis value (and drilled sub-value); none for plain views and the Total. */
  const drillColumn = (ck: string) => {
    const [top, sub] = ck.split(SEP)[0].split(SUB);
    if (!shown.dimension || !top || top === TOTAL) return undefined;
    return {
      label: sub === undefined ? top : `${top} › ${sub}`,
      filters: [treatas([top], shown.dimension), ...(sub !== undefined && shown.dimension2 ? [treatas([sub], shown.dimension2)] : [])],
    };
  };
  // ---- Number basis: $ actual · $ millions · $ thousands · % of revenue / GM / NI / EBITDA (IS) or parent · growth (BS) (see lib/matrixBasis).
  const measures = shown.measures;
  const tops = colGroups.filter((g) => g.top !== TOTAL).map((g) => g.top);
  const topSet = new Set(tops);
  const hasPriorYear = isTrend && tops.some((t) => topSet.has(priorYearKey(t) ?? ''));
  const growth = growthKind(measures, isTrend, hasPriorYear);
  const options = basisOptions(statement, growth);
  const basis = options.some((o) => o.value === matrixBasis[statement]) ? matrixBasis[statement] : 'd';
  const basisLabel = options.find((o) => o.value === basis)!.label;
  const shareRow = SHARE_ROWS[basis];
  const denominatorRow = statement === 'pnl' && shareRow ? nodes['']?.find((r) => shareRow.test(r.label.trim())) : undefined;

  // ---- Scenario (Income Statement): a % on a Plan / Budget column for one line or GL account. The change
  // spreads to the accounts beneath it (plan mix by default, or actual mix, or equally), rolls up through its
  // parents and into the subtotals (gross profit, EBITDA, operating income, NIBT, net income); margin % is
  // recalculated. "vs." columns, their % and a trend view's Total (the projected full year) follow.
  // Not offered in the share views (% of revenue, gross margin, net income, EBITDA); changes made in $ resume when you switch back.
  const scenPaused = statement === 'pnl' && !!shareRow;
  // Only months still ahead of the As Of period can be planned: a trend view's Plan / Budget months after it.
  // Single-period views (Curr Mth, QTD, YTD Plan…) look back at months that have already happened.
  const asOfKey = Number((periodList.rows ?? []).find((r) => String(r.YearMonthDefaultAll) === filters.period)?.key ?? 0);
  const futureMonth = (ck: string) => {
    const m = /(\d{4})-(\d{2})(?!.*\d{4}-\d{2})/s.exec(ck.split(SEP)[0]);
    return !!asOfKey && !!m && Number(m[1]) * 1000 + Number(m[2]) > asOfKey;
  };
  const scenKeys =
    statement !== 'pnl' || scenPaused || !monthly
      ? []
      : mainKeys.filter((ck) => /\b(PLN|BGT)\b/i.test(ck.split(SEP)[0]) && futureMonth(ck));
  const scenNoun = /BGT/i.test(scenKeys[0] ?? '') ? 'Budget' : 'Plan';
  const scenActive = scen.filter((x) => (x.kind === 'amt' ? x.amt : x.pct) && scenKeys.includes(x.ck));
  /** How much a change moves its line in its column: a % of the line's plan, or the $ entered. */
  const moveOf = (x: ScenAdj, planValue: number | null) => (x.kind === 'amt' ? x.amt : (planValue ?? 0) * x.pct);
  /** "+5.0%" / "+$250,000". */
  const scenText = (x: ScenAdj) => (x.kind === 'amt' ? `${x.amt >= 0 ? '+' : '−'}${cell(Math.abs(x.amt), false)}` : `${x.pct > 0 ? '+' : ''}${(x.pct * 100).toFixed(1)}%`);
  /** Typed $ amounts without k / m follow the Show basis (millions, thousands or dollars). */
  const unitScale = basis === 'm' ? 1e6 : basis === 'k' ? 1e3 : 1;
  const rowByKey = new Map<string, MatrixRow>();
  for (const list of Object.values(nodes)) for (const row of list) rowByKey.set(pathKey(row.path), row);
  /** Lines a scenario can move: revenue, cost and expense sections and anything beneath them (not subtotals or margins). */
  const scenTargetable = (path: string[]) => statement === 'pnl' && !!ROLLUP[path[0].toLowerCase()];
  const scenHows: { value: ScenHow; label: string; help: string }[] = [
    { value: 'plan', label: `${scenNoun} mix (default)`, help: `Each account keeps its share of the line's ${scenNoun.toLowerCase()} — the existing proportions` },
    ...(monthly ? [] : [{ value: 'actual' as const, label: 'Actual mix', help: 'Each account takes its share of the line’s actual in the same column group (e.g. Curr Mth)' }]),
    { value: 'equal', label: 'Equal', help: 'The same dollar amount to every account directly beneath the line (each then spreads by its own mix)' },
  ];
  /** The share of a change on `target` that its child `child` takes, in one column. */
  const shareOf = (x: ScenAdj, target: MatrixRow, child: string[], ck: string): number => {
    const kids = visibleChildren(pathKey(target.path));
    const n = kids.length || 1;
    const ck0 = pathKey(child);
    if (x.how === 'equal') return kids.some((k) => pathKey(k.path) === ck0) ? 1 / n : 0;
    if (x.how === 'actual') {
      const [colKey, mi] = ck.split(SEP);
      const k = baseOf(measures, Number(mi));
      const ak = k === null ? null : `${colKey}${SEP}${k}`;
      const tot = ak ? kids.reduce((t, r) => t + (amountOf(r.values[ak]) ?? 0), 0) : 0;
      const mine = ak ? (amountOf(rowByKey.get(ck0)?.values[ak]) ?? 0) : 0;
      if (Math.abs(tot) > 0.5) return mine / tot;
    }
    const tv = amountOf(target.values[ck]) ?? 0;
    const cv = amountOf(rowByKey.get(ck0)?.values[ck]) ?? 0;
    return Math.abs(tv) > 0.5 ? cv / tv : 1 / n;
  };
  /** How much the scenario moves a row's value in one column (`own`: the row's model value there). */
  const deltaOf = (path: string[], ck: string, own: number): number => {
    let d = 0;
    for (const x of scenActive) {
      if (x.ck !== ck) continue;
      const target = rowByKey.get(pathKey(x.path));
      const tv = target ? amountOf(target.values[ck]) : null;
      if (!target || (tv === null && x.kind !== 'amt')) continue;
      const D = moveOf(x, tv);
      const T = x.path;
      if (path.length <= T.length && path.every((p, i) => p === T[i])) d += D; // the target or a parent
      else if (path.length > T.length && T.every((p, i) => p === path[i])) {
        // Beneath it: the child's share, then (deeper) in proportion within that child.
        const child = path.slice(0, T.length + 1);
        const dc = D * shareOf(x, target, child, ck);
        if (path.length === child.length) d += dc;
        else {
          const cv = amountOf(rowByKey.get(pathKey(child))?.values[ck]) ?? 0;
          if (Math.abs(cv) > 0.5) d += dc * (own / cv);
        }
      } else if (path.length === 1) {
        // A subtotal row (GROSS PROFIT, EBITDA…): the target's section decides the sign; D&A sits outside EBITDA.
        const sub = path[0].toLowerCase();
        const da = /depreciation/i.test(T[1] ?? '');
        const sign = sub === 'ebitda' && da ? 0 : (ROLLUP[T[0].toLowerCase()]?.[sub] ?? 0);
        d += sign * D;
      }
    }
    return d;
  };
  /** A row's values with the scenario applied, and the cells it changed. */
  const adjust = (values: Record<string, unknown>, cost: boolean, ratioRow = false, path: string[] = []): { values: Record<string, unknown>; changed: Set<string> } => {
    const changed = new Set<string>();
    if (!scenActive.length) return { values, changed };
    const out = { ...values };
    const totalDelta = new Map<number, number>();
    const pctText = (x: number, bad: boolean) => `${x > 0 ? '+' : x < 0 ? '-' : ''}${Math.abs(x * 100).toFixed(1)}%${bad ? (x > 0 ? '🔺' : '🔻') : ''}`;
    for (const ck of scenKeys) {
      const [colKey, mi] = ck.split(SEP);
      const i = Number(mi);
      if (ratioRow) {
        // Margin %: gross profit over revenue, both as the scenario leaves them.
        const gp = rowByKey.get(pathKey(['GROSS PROFIT']));
        const rev = rowByKey.get(pathKey(['Revenues']));
        const g0 = gp ? amountOf(gp.values[ck]) : null;
        const r0 = rev ? amountOf(rev.values[ck]) : null;
        if (g0 === null || r0 === null) continue;
        const dg = deltaOf(['GROSS PROFIT'], ck, g0);
        const dr = deltaOf(['Revenues'], ck, r0);
        if (Math.abs(dg) < 0.005 && Math.abs(dr) < 0.005) continue;
        const ratio = Math.abs(r0 + dr) > 0.5 ? (g0 + dg) / (r0 + dr) : null;
        out[ck] = ratio;
        changed.add(ck);
        if (monthly) continue;
        const k = baseOf(measures, i);
        const act = k === null ? null : toNumber(values[`${colKey}${SEP}${k}`]);
        measures.forEach((m, vi) => {
          if (!isVarianceMeasure(m) || baseOf(measures, vi) !== i) return;
          for (let pi = vi + 1; pi < measures.length && isPercentMeasure(measures[pi]); pi++) {
            const pk = `${colKey}${SEP}${pi}`;
            if (act === null || ratio === null) continue;
            const x = act - ratio;
            out[pk] = pctText(x, x <= -0.0005);
            changed.add(pk);
          }
        });
        continue;
      }
      const plan = amountOf(values[ck]);
      if (plan === null) continue;
      const d = deltaOf(path, ck, plan);
      if (Math.abs(d) < 0.005) continue;
      const adj = plan + d;
      out[ck] = adj;
      changed.add(ck);
      if (monthly) {
        totalDelta.set(i, (totalDelta.get(i) ?? 0) + d);
        continue;
      }
      measures.forEach((m, vi) => {
        if (!isVarianceMeasure(m) || baseOf(measures, vi) !== i) return;
        const vk = `${colKey}${SEP}${vi}`;
        const v = amountOf(values[vk]);
        if (v === null) return;
        const k = baseOf(measures, i);
        const act = k === null ? null : amountOf(values[`${colKey}${SEP}${k}`]);
        // The model's variances are actual − plan; follow the data if a view has them the other way round.
        const sign = act !== null && Math.abs(v - (plan - act)) < Math.abs(v - (act - plan)) ? -1 : 1;
        const nv = v - sign * d;
        out[vk] = nv;
        changed.add(vk);
        // The "vs. … %" right after it, written like the model's: "-13.6%🔻" (flag when unfavourable).
        for (let pi = vi + 1; pi < measures.length && isPercentMeasure(measures[pi]); pi++) {
          const pk = `${colKey}${SEP}${pi}`;
          if (Math.abs(adj) < 0.5) {
            out[pk] = null;
            continue;
          }
          const x = nv / Math.abs(adj);
          out[pk] = pctText(x, Math.abs(x) >= 0.0005 && (cost ? sign * x > 0 : sign * x < 0));
          changed.add(pk);
        }
      });
    }
    for (const [i, d] of totalDelta) {
      const tk = `${TOTAL}${SEP}${i}`;
      const t = amountOf(values[tk]);
      if (t === null) continue;
      out[tk] = t + d;
      changed.add(tk);
    }
    return { values: out, changed };
  };
  const denominatorValues = denominatorRow ? adjust(denominatorRow.values, false, false, denominatorRow.path).values : undefined;
  // Column order for "vs the period before": top-level columns and drilled sub-columns each in their own sequence.
  const ordered = colGroups.filter((g) => g.top !== TOTAL).flatMap(colKeysOf);
  const previous = (colKey: string) => {
    const same = ordered.filter((k) => k.includes(SUB) === colKey.includes(SUB));
    const i = same.indexOf(colKey);
    return i > 0 ? same[i - 1] : null;
  };
  const priorYear = (colKey: string) => {
    const k = colKey
      .split(SUB)
      .map((part) => priorYearKey(part) ?? part)
      .join(SUB);
    return ordered.includes(k) ? k : null;
  };
  /**
   * A cell in the chosen basis: `text` (and the number behind it) when it
   * changes; the raw value when the basis doesn't apply (ratios, % columns,
   * margin rows, lines without a denominator).
   */
  const present = (values: Record<string, unknown>, ck: string, side?: string, percentRow = false): Shown => {
    const raw = values[ck];
    if (basis === 'd' || percentRow) return { value: raw };
    const [colKey, mi] = ck.split(SEP);
    const i = Number(mi);
    const m = measures[i];
    const share = basis !== 'm' && basis !== 'k' && basis !== 'growth';
    const shareSource = statement === 'pnl' ? denominatorValues : side ? sideTotals[side] : undefined;
    // Share views: a "vs." column is the difference of the two shares, in points (e.g. % of revenue vs plan's % of revenue);
    // a "vs. … %" column keeps the model's own % change.
    if (share && m && isPercentMeasure(m)) return { value: raw };
    if (share && m && isVarianceMeasure(m)) {
      const j = baseOf(measures, i);
      const k = j === null ? null : baseOf(measures, j);
      if (j === null || k === null || !shareSource) return { value: null, text: '' };
      const shareOf = (c: number) => {
        const a = amountOf(values[`${colKey}${SEP}${c}`]);
        const den = amountOf(shareSource[`${colKey}${SEP}${c}`]);
        return a === null || !den ? null : a / Math.abs(den);
      };
      const a = shareOf(k);
      const b = shareOf(j);
      if (a === null || b === null) return { value: null, text: '—' };
      const n0 = amountOf(raw);
      const act = amountOf(values[`${colKey}${SEP}${k}`]);
      const pl = amountOf(values[`${colKey}${SEP}${j}`]);
      const sign = n0 !== null && act !== null && pl !== null && Math.abs(n0 - (pl - act)) < Math.abs(n0 - (act - pl)) ? -1 : 1;
      const v = sign * (a - b);
      return { value: v, text: Math.abs(v) < 0.00005 ? '0.0 pts' : `${v > 0 ? '+' : '-'}${Math.abs(v * 100).toFixed(1)} pts`, growth: true };
    }
    const n = amountOf(raw);
    if (n === null || !m || isPercentMeasure(m)) return { value: raw };
    if (basis === 'm') return { value: n, text: millions(n) };
    if (basis === 'k') return { value: n, text: thousands(n) };
    const ratio = (num: number, den: number | null) => (den ? num / Math.abs(den) : null);
    if (basis !== 'growth') {
      const source = shareSource;
      if (!source) return { value: raw };
      const v = ratio(n, amountOf(source[`${colKey}${SEP}${i}`]));
      return { value: v, text: v === null ? '—' : pct1(v) };
    }
    if (isVarianceMeasure(m)) {
      const j = baseOf(measures, i);
      const v = j === null ? null : ratio(n, amountOf(values[`${colKey}${SEP}${j}`]));
      return { value: v, text: v === null ? '—' : signedPct(v), growth: true };
    }
    if (isTrend && colKey !== TOTAL) {
      const cmp = hasPriorYear ? priorYear(colKey) : previous(colKey);
      const b = cmp ? amountOf(values[`${cmp}${SEP}${i}`]) : null;
      const v = b === null ? null : ratio(n - b, b);
      return { value: v, text: v === null ? '—' : signedPct(v), growth: true };
    }
    return { value: raw };
  };
  const basisToolbar = (
    <div data-matrix-toolbar className="flex flex-wrap items-center justify-end gap-2 px-3 py-1.5 border-b border-line bg-white max-md:px-2 max-md:py-1 max-md:gap-1">
      {scenPaused && scen.length > 0 && (
        <span className="mr-auto text-[11px] text-muted" title="Switch Show back to an amount ($ actual, millions or thousands) to see and edit the scenario">
          Plan scenario paused in % views ({scen.length} change{scen.length === 1 ? '' : 's'} kept)
        </span>
      )}
      {scenKeys.length > 0 && (
        <span className="mr-auto inline-flex items-center gap-2">
          <button
            type="button"
            aria-pressed={scenOpen}
            onClick={() => setScenOpen((o) => !o)}
            title={`Click a line or GL account, then type a % above a ${scenNoun} column: that ${scenNoun.toLowerCase()} moves, spreads to the accounts beneath it, and flows into the subtotals, variances${monthly ? ' and the projected total' : ''}. Nothing is saved.`}
            className={`h-6 px-2 rounded border text-[11px] font-semibold ${scenOpen ? 'bg-ink text-white border-ink' : 'bg-white text-gray-700 border-gray-300 hover:bg-soft'}`}
          >
            ± {scenNoun} scenario
          </button>
          {scenActive.length > 0 && (
            <>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[#7A5A00] bg-[#FFF8DB] border border-[#E0B400] rounded px-1.5 py-px">
                Scenario: {scenActive.length} change{scenActive.length === 1 ? '' : 's'}
                <InfoTip
                  label="Scenario summary"
                  title={`${scenNoun} scenario`}
                  width={420}
                  trigger={<span className="underline decoration-dotted text-ink">Summary</span>}
                >
                  <ScenarioSummary />
                </InfoTip>
              </span>
              <button type="button" onClick={() => setScen([])} className="text-[11px] underline text-gray-600 hover:text-ink">
                Reset
              </button>
              {/* The Budget Builder is in this build only when it includes Planning (not the reporting app). */}
              {routeEnabled('/planning/builder') && <button
                type="button"
                onClick={copyToBuilder}
                title={`Open the Budget Builder on a ${scenNoun} for this fiscal year, based on the model ${scenNoun}, with these changes applied to the same lines and months. Nothing is saved until you save it there.`}
                className="h-6 px-2 rounded border border-[#E0B400] bg-brand text-ink text-[11px] font-semibold hover:brightness-95"
              >
                Copy to Budget Builder ›
              </button>}
            </>
          )}
        </span>
      )}
      {mobile ? (
        <div className="flex w-full min-w-0 items-center justify-between gap-2">
          <label className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
            Show
            <select aria-label="Number basis" value={basis} onChange={e => setMatrixBasis(statement, e.target.value as MatrixBasisValue)} className="min-w-0 max-w-[190px] rounded-[4px] border border-line bg-white text-ink py-1 px-1.5">
              {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <span className="shrink-0 text-[10px] text-muted">Swipe for more →</span>
        </div>
      ) : (
        <>
          <span className="text-[10.5px] text-muted" title={options.find((o) => o.value === basis)!.hint}>Show</span>
          <Toggle<MatrixBasisValue> label="Number basis" options={options.map((o) => ({ value: o.value, label: o.label }))} value={basis} onChange={(b) => setMatrixBasis(statement, b)} />
        </>
      )}
    </div>
  );

  /**
   * The scenario in words: what it does to revenue, gross profit and net income (summed over the adjusted
   * columns), the changes grouped by line, and the list (each removable).
   */
  function ScenarioSummary() {
    const effect = (label: string) => {
      const row = rowByKey.get(pathKey([label]));
      if (!row) return null;
      const cols = [...new Set(scenActive.map((x) => x.ck))];
      return cols.reduce((t, ck) => t + deltaOf([label], ck, amountOf(row.values[ck]) ?? 0), 0);
    };
    const signed = (v: number) => `${v >= 0 ? '+' : '−'}${cell(Math.abs(v), false)}`;
    const effects = (
      [
        ['Revenues', 'revenue'],
        ['GROSS PROFIT', 'gross profit'],
        ['NET INCOME', 'net income'],
      ] as const
    )
      .map(([row, name]) => [name, effect(row)] as const)
      .filter(([, v]) => v !== null && Math.abs(v) >= 0.5) as [string, number][];
    const byLine = new Map<string, ScenAdj[]>();
    for (const x of scenActive) {
      const k = x.path[x.path.length - 1];
      byLine.set(k, [...(byLine.get(k) ?? []), x]);
    }
    const cols = new Set(scenActive.map((x) => x.ck)).size;
    return (
      <div className="grid gap-2">
        <p>
          {scenActive.length} change{scenActive.length === 1 ? '' : 's'} to the model {scenNoun.toLowerCase()} across {cols} column{cols === 1 ? '' : 's'}
          {effects.length ? (
            <>
              {', moving '}
              {effects.map(([n, v], i) => (
                <span key={n}>
                  {i ? (i === effects.length - 1 ? ' and ' : ', ') : ''}
                  {n} by <b className={v >= 0 ? 'text-[#1F7A4D]' : 'text-neg'}>{signed(v)}</b>
                </span>
              ))}
              {' in total.'}
            </>
          ) : (
            '.'
          )}
        </p>
        <ul className="grid gap-1">
          {[...byLine].map(([line, xs]) => (
            <li key={line}>
              <b>{line}</b>
              {xs[0].how !== 'plan' && <span className="text-muted"> (spread {xs[0].how === 'equal' ? 'equally' : 'by actual mix'})</span>}:{' '}
              {xs.map((x, i) => (
                <span key={x.id} className="whitespace-nowrap">
                  {i ? ', ' : ''}
                  {scenLabel(x.ck)} {scenText(x)}
                  <button type="button" aria-label={`Remove ${line} ${scenLabel(x.ck)}`} onClick={() => setScen((all) => all.filter((y) => y.id !== x.id))} className="ml-0.5 text-gray-400 hover:text-neg">
                    ✕
                  </button>
                </span>
              ))}
            </li>
          ))}
        </ul>
        <p className="text-[10.5px] text-muted">Each change is measured against the model's {scenNoun.toLowerCase()}. Click a line in the matrix to change or clear its entries.</p>
      </div>
    );
  }

  /** "Plan" / "YTD Plan" / "2027-05" for a scenario column. */
  function scenLabel(ck: string) {
    const [colKey, mi] = ck.split(SEP);
    if (monthly) return colKey.replace(/\s*\n.*$/s, '');
    const label = measures[Number(mi)].label;
    // Views with two Plan columns (Curr Mth and YTD): name them by the amount column they follow.
    const k = baseOf(measures, Number(mi));
    return scenKeys.length > 1 && k !== null ? `${measures[k].label} ${label}` : label;
  }
  /** The scenario as Budget Builder changes: each one's rows, months, % and dollars. */
  function copyToBuilder() {
    const asOf = (periodList.rows ?? []).find((r) => String(r.YearMonthDefaultAll) === filters.period);
    const key = Number(asOf?.key ?? 0);
    const asFy = Math.floor(key / 1000);
    const asP = Math.min(key % 1000, 12);
    const range = (a: number, z: number) => Array.from({ length: Math.max(0, z - a + 1) }, (_, k) => a + k);
    const notes: string[] = [];
    /** The fiscal year and periods a Plan / Budget column covers. */
    const windowOf = (ck: string): { fy: number; periods: number[] } => {
      const [colKey, mi] = ck.split(SEP);
      const tm = /^(\d{4})-(\d{2})/.exec(colKey);
      if (monthly && tm) return { fy: Number(tm[1]), periods: [Number(tm[2])] };
      const i = Number(mi);
      const k = baseOf(measures, i);
      const what = `${k === null ? '' : measures[k].label} ${measures[i].label}`;
      if (/total|proj/i.test(what)) return { fy: asFy, periods: range(1, 12) };
      if (/ttm|r12|rolling/i.test(what)) {
        notes.push(`${scenLabel(ck)}: only the months of FY${asFy} (P01–P${String(asP).padStart(2, '0')}) carry over; the rest of the 12 months are in FY${asFy - 1}`);
        return { fy: asFy, periods: range(1, asP) };
      }
      if (/ytd/i.test(what)) return { fy: asFy, periods: range(1, asP) };
      if (/qtd/i.test(what)) return { fy: asFy, periods: range(asP - ((asP - 1) % 3), asP) };
      return { fy: asFy, periods: [asP] };
    };
    const basisOf = (ck: string): 'pln' | 'bgt' => (/budget|bgt/i.test(monthly ? ck : measures[Number(ck.split(SEP)[1])].label) ? 'bgt' : 'pln');
    const first = scenActive[0];
    const fy = windowOf(first.ck).fy;
    const basis = basisOf(first.ck);
    const items: TransferItem[] = [];
    for (const x of scenActive) {
      const w = windowOf(x.ck);
      const label = `${x.path[x.path.length - 1]} · ${scenLabel(x.ck)} ${scenText(x)}`;
      if (w.fy !== fy || basisOf(x.ck) !== basis) {
        notes.push(`${label}: a different ${w.fy !== fy ? 'fiscal year' : 'series'} from the first change, so it was left out`);
        continue;
      }
      const target = rowByKey.get(pathKey(x.path));
      const tv = target ? amountOf(target.values[x.ck]) : null;
      if (!target || (tv === null && x.kind !== 'amt')) continue;
      const D = moveOf(x, tv);
      const kids = visibleChildren(pathKey(target.path));
      // A plan-mix % goes over as the same %; a $ amount (or another mix) as the dollars on each line.
      if (x.how === 'plan' || !kids.length) items.push({ path: x.path, pct: x.pct, amount: D, as: x.how === 'plan' && x.kind === 'pct' ? 'pct' : 'amount', periods: w.periods, label });
      else
        for (const c of kids) {
          const dc = D * shareOf(x, target, c.path, x.ck);
          if (Math.abs(dc) >= 0.005) items.push({ path: c.path, pct: 0, amount: dc, as: 'amount', periods: w.periods, label: `${label} (${x.how === 'equal' ? 'equal' : 'actual mix'})` });
        }
    }
    const t: ScenarioTransfer = { fy, basis, items, notes };
    sendScenario(t);
    navigate('/planning/builder');
  }

  const targetRow = scenTarget ? rowByKey.get(pathKey(scenTarget)) : undefined;
  // Columns a YTD catch-up spreads over: the trend views' planned months (single-period views have nowhere to put it).
  const catchUpKeys = monthly ? mainKeys.filter((k) => scenKeys.includes(k)) : [];
  const targetKids = targetRow ? visibleChildren(pathKey(targetRow.path)).length : 0;
  const scenFor = (ck: string) => (scenTarget ? scen.find((x) => x.ck === ck && pathKey(x.path) === pathKey(scenTarget)) : undefined);
  const scenRow = scenOpen && scenKeys.length > 0 && (
    <tr>
      <th className="sticky left-0 z-30 bg-[#FFF8DB] text-ink text-left px-3 py-1 text-[11px] font-semibold border-b border-[#E0B400] align-top">
        {targetRow ? (
          <span className="grid gap-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate">
                {scenNoun} ▸ <span className="underline decoration-brand decoration-2">{targetRow.label}</span>
              </span>
              <span role="group" aria-label="Enter as" className="inline-flex shrink-0 rounded border border-[#E0B400] overflow-hidden bg-white font-normal">
                {(['%', '$'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={scenMode === m}
                    title={m === '%' ? `A % up or down on the line's ${scenNoun.toLowerCase()}` : `A $ amount added to (+) or taken off (−) the line's ${scenNoun.toLowerCase()}; 250k, 1.2m, or a number in the Show units`}
                    onClick={() => setScenMode(m)}
                    className={`px-1.5 py-px text-[10.5px] font-bold ${scenMode === m ? 'bg-ink text-white' : 'text-gray-600 hover:bg-brand-soft'}`}
                  >
                    {m}
                  </button>
                ))}
              </span>
              <button type="button" onClick={() => setScenTarget(null)} aria-label="Clear the selected line" className="text-gray-500 hover:text-ink font-normal">
                ✕
              </button>
            </span>
            {statement === 'pnl' && (
              <YtdCheck
                path={targetRow.path}
                filters={filters}
                noun={scenNoun}
                cost={COST_ACCOUNTS.has(targetRow.path[0].toLowerCase())}
                remaining={catchUpKeys}
                onCatchUp={(perColumn) => {
                  setScenMode('$');
                  setScen((all) => {
                    const rest = all.filter((x) => !(catchUpKeys.includes(x.ck) && pathKey(x.path) === pathKey(targetRow.path)));
                    return [
                      ...rest,
                      ...catchUpKeys.map((k) => ({ id: `${pathKey(targetRow.path)}|${k}`, path: targetRow.path, ck: k, kind: 'amt' as const, pct: 0, amt: perColumn, how: scenHow })),
                    ];
                  });
                }}
              />
            )}
            {targetKids > 0 && (
              <span className="flex flex-wrap items-center gap-1 font-normal text-gray-700">
                Spread by
                <InfoTip label="About Spread by" title="Spread to the accounts beneath by">
                  <ul className="grid gap-1">
                    {scenHows.map((h) => (
                      <li key={h.value}>
                        <b>{h.label}</b> — {h.help}.
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1.5 text-[10.5px] text-muted">Switching it re-spreads the selected line's changes, and applies to the next ones you enter.</p>
                </InfoTip>
                <span role="group" aria-label="Spread by" className="inline-flex rounded border border-[#E0B400] overflow-hidden bg-white">
                  {scenHows.map((h) => (
                    <button
                      key={h.value}
                      type="button"
                      aria-pressed={scenHow === h.value}
                      title={h.help}
                      onClick={() => {
                        setScenHow(h.value);
                        // Re-spread the selected line's existing changes.
                        if (scenTarget) setScen((all) => all.map((x) => (pathKey(x.path) === pathKey(scenTarget) ? { ...x, how: h.value } : x)));
                      }}
                      className={`px-1.5 py-px text-[10.5px] ${scenHow === h.value ? 'bg-ink text-white font-semibold' : 'text-gray-700 hover:bg-brand-soft'}`}
                    >
                      {h.label.replace(' (default)', '')}
                    </button>
                  ))}
                </span>
              </span>
            )}
          </span>
        ) : (
          <span className="font-normal italic text-[#7A5A00]">{scenNote ?? 'Click an account header first'}</span>
        )}
      </th>
      {[...mainKeys, ...(isTrend ? ['__spark'] : []), ...totalKeys].map((ck) => {
        // "Fill right": the period columns after this one (not the totals, which would count it twice).
        const right = mainKeys.filter((k, i) => i > mainKeys.indexOf(ck) && scenKeys.includes(k));
        const fill = () =>
          scenTarget &&
          setScen((all) => {
            const src = all.find((x) => x.ck === ck && pathKey(x.path) === pathKey(scenTarget));
            if (!src) return all;
            const rest = all.filter((x) => !(right.includes(x.ck) && pathKey(x.path) === pathKey(scenTarget)));
            return [...rest, ...right.map((k) => ({ ...src, id: `${pathKey(scenTarget)}|${k}`, ck: k }))];
          });
        return (
          <th key={`scen-${ck}`} className="bg-[#FFF8DB] px-1 py-1 border-b border-[#E0B400] font-normal align-top">
            {scenKeys.includes(ck) && (
              <ScenarioInput
                label={`${scenLabel(ck)} scenario ${scenMode}`}
                disabled={!targetRow}
                mode={scenMode}
                unitScale={unitScale}
                current={scenFor(ck)}
                onFill={right.length ? fill : undefined}
                fillTitle={`Copy to the ${right.length} column${right.length === 1 ? '' : 's'} to the right (Shift+Enter)`}
                onChange={(v) =>
                  scenTarget &&
                  setScen((all) => {
                    const rest = all.filter((x) => !(x.ck === ck && pathKey(x.path) === pathKey(scenTarget)));
                    const change: ScenAdj = { id: `${pathKey(scenTarget)}|${ck}`, path: scenTarget, ck, kind: scenMode === '$' ? 'amt' : 'pct', pct: scenMode === '%' ? v : 0, amt: scenMode === '$' ? v : 0, how: scenHow };
                    return v ? [...rest, change] : rest;
                  })
                }
              />
            )}
          </th>
        );
      })}
    </tr>
  );

  const sparkTh = isTrend && (
    <th key="__spark" rowSpan={headerRows} className={`${th} text-center font-semibold text-white/80`}>
      Trend
    </th>
  );
  const accountsTh = (
    <th rowSpan={headerRows} className="sticky left-0 z-30 bg-ink text-left px-3 py-2 font-bold">
      <span data-matrix-account-title className="inline-flex items-center gap-2">
        {(inFlight > 0 || reloading) && <LoadingIndicator tone="light" label="" />}
        Accounts
        {basis !== 'd' && <span className="font-normal text-white/70 text-[11px]">· {basisLabel}</span>}
      </span>
    </th>
  );

  /** A changed cell's tooltip: the model's value, the scenario's, and the difference. */
  const scenTip = (before: Record<string, unknown>, after: Record<string, unknown>, ck: string, percentRow: boolean): string => {
    const txt = (vals: Record<string, unknown>) => splitFlag(present(vals, ck, undefined, percentRow).text ?? cell(vals[ck], percentRow)).text || '—';
    const a = amountOf(before[ck]);
    const b = amountOf(after[ck]);
    const isRatio = percentRow || typeof after[ck] === 'string';
    const diff = !isRatio && a !== null && b !== null ? ` (${b - a >= 0 ? '+' : '−'}${cell(Math.abs(b - a), false)})` : '';
    return `Scenario\nModel: ${txt(before)}\nScenario: ${txt(after)}${diff}`;
  };

  /** A row's sparkline in the chosen basis ($, millions, % of revenue, growth…), with each period's text for the tooltip. */
  const spark = (vals: Record<string, unknown>, side: string | undefined, percentRow: boolean) => {
    const shown = sparkKeys.map((k) => present(vals, k, side, percentRow));
    return {
      values: shown.map((p) => (typeof p.value === 'number' ? (Number.isFinite(p.value) ? p.value : null) : toNumber(p.value))),
      texts: shown.map((p) => splitFlag(p.text ?? cell(p.value, percentRow)).text || '—'),
      labels: sparkKeys.map((k) => k.split(SEP)[0].replace(/\s*\n\s*/g, ' ')),
    };
  };

  const renderRows = (rows: MatrixRow[]): React.ReactNode =>
    rows.filter(isVisible).map((r) => {
      const k = pathKey(r.path);
      const depth = r.path.length - 1;
      const kids = depth < lastDepth ? visibleChildren(k) : [];
      const canExpand = kids.length > 0;
      const open = canExpand && isOpen(r);
      const percentRow = statement === 'pnl' && r.path[0] === 'Margin %';
      const isSelected = selectedKey === k;
      const kind = rowKind(r.label, depth, canExpand, percentRow);
      const isCost = statement === 'pnl' && COST_ACCOUNTS.has(r.path[0].toLowerCase());
      const drillRow = !!onDrill && statement === 'pnl' && !percentRow && canDrill(r.path);
      const { values: vals, changed } = adjust(r.values, isCost, percentRow && r.path.length === 1, r.path);
      const isTarget = scenOpen && !!scenTarget && pathKey(scenTarget) === k;
      const pickTarget = () => {
        if (scenTargetable(r.path)) {
          setScenTarget(r.path);
          setScenNote(undefined);
          const own = scen.find((x) => pathKey(x.path) === k);
          if (own) setScenHow(own.how);
        } else setScenNote(`${r.label} is calculated — click Revenues, Cost of Sales, Expenses, Other Income, Taxes or a line under them`);
      };
      // Balance Sheet sides read like the statement: a heading, its lines, then "Total …" at the bottom.
      const heading = depth === 0 && statement === 'bs' && BS_SIDES.includes(r.label) && !!sideTotals[r.label];
      const labelContent = mobile ? (
        <span data-matrix-label className="min-w-0">
          {r.gl && <span className="text-muted font-normal tabular-nums">{r.gl.replace(/^0+/, '')} </span>}
          {r.label}
        </span>
      ) : (
        <>
          {r.gl && <span className="text-muted font-normal tabular-nums">{r.gl.replace(/^0+/, '')}</span>}
          {r.label}
        </>
      );
      return (
        <Fragment key={k}>
          <tr data-selected={isSelected || undefined} className={isSelected ? `${ROW_CLASS[kind]} bg-[#FFE88A]!` : ROW_CLASS[kind]}>
            <th
              scope="row"
              data-depth={depth}
              className={`sticky left-0 z-10 bg-inherit text-left whitespace-nowrap py-[5px] pr-6 [font-weight:inherit] ${
                scenOpen && scenKeys.length ? 'cursor-pointer hover:underline decoration-dotted underline-offset-2' : ''
              } ${isTarget ? 'shadow-[inset_4px_0_0_#E0B400] bg-[#FFF8DB]!' : ''}`}
              style={{ paddingLeft: 10 + depth * 20 }}
              title={scenOpen && scenKeys.length ? (scenTargetable(r.path) ? `Adjust ${r.label}'s ${scenNoun.toLowerCase()}` : `${r.label} is calculated`) : undefined}
              onClick={
                scenOpen && scenKeys.length
                  ? (e) => {
                      // The expand button keeps its own job.
                      if ((e.target as HTMLElement).closest('button')) return;
                      pickTarget();
                    }
                  : undefined
              }
            >
              <span data-matrix-row-label className="inline-flex items-center gap-2">
                {canExpand ? (
                  <button
                    type="button"
                    onClick={() => toggleRow(r)}
                    aria-expanded={open}
                    aria-label={`${open ? 'Collapse' : 'Expand'} ${r.label}`}
                    className="grid place-items-center w-4 h-4 rounded-[3px] border border-gray-300 bg-white text-gray-600 hover:border-gray-500 hover:text-ink"
                  >
                    <svg viewBox="0 0 12 12" aria-hidden className={`w-2.5 h-2.5 transition-transform duration-150 ${open ? 'rotate-90' : ''}`}>
                      <path d="M4.5 2.5 8 6 4.5 9.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                ) : (
                  <span className="w-4 h-4" />
                )}
                {onSelectRow && !(scenOpen && scenKeys.length) ? (
                  <button
                    type="button"
                    onClick={() => onSelectRow(isSelected ? undefined : r.path)}
                    aria-pressed={isSelected}
                    title={isSelected ? 'Clear chart filter' : 'Filter the charts to this row'}
                    className="inline-flex items-center gap-1.5 text-left font-[inherit] hover:underline decoration-dotted underline-offset-2"
                  >
                    {labelContent}
                  </button>
                ) : (
                  labelContent
                )}
                {!r.gl && <MetricInfo metric={metricFor(r.label, percentRow)} />}
              </span>
            </th>
            {mainKeys.map((ck, ci) => {
              const p = heading ? { value: null } : present(vals, ck, statement === 'bs' ? r.path[0] : undefined, percentRow);
              const tip = changed.has(ck) ? scenTip(r.values, vals, ck, percentRow) : undefined;
              return (
                <Cell
                  key={ck}
                  value={p.value}
                  text={p.text}
                  percentRow={percentRow}
                  variance={p.growth || shown.measures[Number(ck.split(SEP)[1])]?.variance}
                  cost={isCost}
                  band={banded && bandStarts.has(ci)}
                  scenario={tip}
                  onDrill={drillRow && !isZeroish(p.value) ? () => onDrill!(r.path, drillColumn(ck), drillMeasure(ck)) : undefined}
                />
              );
            })}
            {isTrend && <td className="px-2 py-[3px] text-center">{!heading && <Sparkline {...spark(vals, statement === 'bs' ? r.path[0] : undefined, percentRow)} />}</td>}
            {totalKeys.map((ck, i) => {
              const p = heading ? { value: null } : present(vals, ck, statement === 'bs' ? r.path[0] : undefined, percentRow);
              return (
                <Cell
                  key={ck}
                  value={p.value}
                  text={p.text}
                  percentRow={percentRow}
                  total
                  first={i === 0}
                  scenario={changed.has(ck) ? scenTip(r.values, vals, ck, percentRow) : undefined}
                  onDrill={drillRow && !isZeroish(p.value) ? () => onDrill!(r.path, undefined, drillMeasure(ck)) : undefined}
                />
              );
            })}
          </tr>
          {open && renderRows(kids)}
          {depth === 0 && statement === 'bs' && BS_SIDES.includes(r.label) && sideTotals[r.label] && (
            <tr className={ROW_CLASS.subtotal}>
              <th scope="row" className="sticky left-0 z-10 bg-inherit text-left whitespace-nowrap py-[5px] pr-6 [font-weight:inherit]" style={{ paddingLeft: 34 }}>
                Total {r.label.toLowerCase()}
              </th>
              {mainKeys.map((ck) => {
                const p = present(sideTotals[r.label], ck, r.label);
                return <Cell key={ck} value={p.value} text={p.text} percentRow={false} variance={p.growth} />;
              })}
              {isTrend && (
                <td className="px-2 py-[3px] text-center">
                  <Sparkline {...spark(sideTotals[r.label], r.label, false)} />
                </td>
              )}
              {totalKeys.map((ck, i) => {
                const p = present(sideTotals[r.label], ck, r.label);
                return <Cell key={ck} value={p.value} text={p.text} percentRow={false} total first={i === 0} />;
              })}
            </tr>
          )}
        </Fragment>
      );
    });

  return (
    <>
      {basisToolbar}
      <Frame self={scroll === 'self'}>
        {reloading && <div aria-hidden className="sticky top-0 z-40 h-0.5 bg-brand animate-pulse" />}
        {error && (
          <p className="px-3 py-1 text-xs text-red-700 bg-red-50">
            {error}{' '}
            <button type="button" onClick={retry} className="underline font-semibold">
              Retry
            </button>
          </p>
        )}
        <table data-financial-matrix data-resize={mobile ? "off" : undefined} className="min-w-full border-collapse text-[12.5px] tabular-nums text-ink">
          <thead className={`${scroll === 'self' ? 'sticky top-0 z-20' : ''} bg-ink text-white`}>
            {scenRow}
            {hasDim && (
              <tr>
                {accountsTh}
                {colGroups.flatMap((g) => {
                  const span = (g.subs ? g.subs.length + 1 : 1) * M;
                  const rowSpan = !g.subs && anyDrilled ? 2 : 1;
                  const canDrill = drillable && g.top !== TOTAL;
                  const cellTh = (
                    <th
                      key={g.top}
                      colSpan={span}
                      rowSpan={rowSpan}
                      className={`${th} ${M > 1 || g.subs ? 'text-center' : 'text-right'} ${g.top === TOTAL ? TOTAL_HEAD : ''}`}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {g.top === TOTAL ? 'Total' : g.top}
                        {canDrill && (
                          <button
                            type="button"
                            onClick={() => toggleCol(g.top)}
                            aria-expanded={!!g.subs}
                            aria-label={`${g.subs ? 'Collapse' : 'Expand'} ${g.top} to periods`}
                            className="grid place-items-center w-3.5 h-3.5 rounded-[3px] border border-white/60 text-[10px] leading-none hover:bg-white/20"
                          >
                            {g.subs ? '−' : '+'}
                          </button>
                        )}
                      </span>
                    </th>
                  );
                  return g.top === TOTAL ? [sparkTh, cellTh] : [cellTh];
                })}
                {!colGroups.some((g) => g.top === TOTAL) && sparkTh}
              </tr>
            )}
            {anyDrilled && (
              <tr>
                {colGroups.flatMap((g) =>
                  g.subs
                    ? [...g.subs, 'Total'].map((s) => (
                        <th key={`${g.top}${SUB}${s}`} colSpan={M} className={`${th} text-center font-semibold border-t border-white/15`}>
                          {s}
                        </th>
                      ))
                    : []
                )}
              </tr>
            )}
            {banded && (
              <tr>
                {accountsTh}
                {columnGroups!.map((g, gi) => (
                  <th key={g.title} colSpan={g.span} className={`px-2 pt-2 pb-1 text-center font-bold ${gi ? 'border-l-2 border-brand' : ''}`}>
                    <span className="block border-b-2 border-brand pb-1 whitespace-nowrap">{g.title}</span>
                  </th>
                ))}
              </tr>
            )}
            {showMeasureRow && (
              <tr>
                {!hasDim && !banded && accountsTh}
                {[...mainKeys, ...totalKeys].map((ck, ci) => (
                  <th
                    key={ck}
                    className={`px-2.5 py-1.5 text-right whitespace-nowrap font-semibold ${hasDim ? 'border-t border-white/15' : ''} ${
                      ck.startsWith(TOTAL) ? TOTAL_HEAD : ''
                    } ${banded && bandStarts.has(ci) && ci ? 'border-l-2 border-brand' : ''}`}
                  >
                    {shown.measures[Number(ck.split(SEP)[1])].label}
                  </th>
                ))}
              </tr>
            )}
          </thead>
          <tbody>{renderRows(nodes[''])}</tbody>
        </table>
      </Frame>
    </>
  );
}

type MatrixBasisValue = ReturnType<typeof basisOptions>[number]['value'];

/** How a scenario change spreads to the accounts beneath the line it is entered on. */
type ScenHow = 'plan' | 'actual' | 'equal';
/** One scenario change: a % on a Plan / Budget column (`ck`) for one line or GL account (`path`). */
interface ScenAdj {
  id: string;
  path: string[];
  ck: string;
  /** A % of the line's plan, or a $ amount added to it. */
  kind: 'pct' | 'amt';
  pct: number;
  amt: number;
  how: ScenHow;
}

/**
 * Income Statement sections a scenario can move, and how a change in each reaches the subtotals. The model
 * returns costs as positive amounts and Other Income (Expense) as income, so cost sections subtract.
 */
const ROLLUP: Record<string, Record<string, number>> = {
  revenues: { 'gross profit': 1, ebitda: 1, 'operating income': 1, 'net income before taxes': 1, 'net income': 1 },
  'cost of sales': { 'gross profit': -1, ebitda: -1, 'operating income': -1, 'net income before taxes': -1, 'net income': -1 },
  expenses: { ebitda: -1, 'operating income': -1, 'net income before taxes': -1, 'net income': -1 },
  'other income (expense)': { 'net income before taxes': 1, 'net income': 1 },
  'provision for income taxes': { 'net income': -1 },
};

/** A cell in the chosen basis: the value behind it and, when the basis reformats it, its text. */
interface Shown {
  value: unknown;
  text?: string;
  /** Growth figures are coloured favourable / unfavourable like variances. */
  growth?: boolean;
}

/**
 * How a row reads: sections have detail beneath them, subtotals are the
 * model's calculated lines (Gross Profit, Operating Income…), Net Income is
 * the statement's bottom line, and ratio rows are margins.
 */
/** Glossary entry for a row: lines under Margin % are ratios ("Gross Profit" there means gross margin %). Unknown labels show no "?". */
function metricFor(label: string, percentRow: boolean) {
  return (percentRow && findMetric(/%|margin/i.test(label) ? label : `${label} %`)) || findMetric(label) || label;
}

type RowKind = 'section' | 'subtotal' | 'grand' | 'ratio' | 'detail';

function rowKind(label: string, depth: number, canExpand: boolean, percentRow: boolean): RowKind {
  if (/^net income$/i.test(label.trim())) return 'grand';
  if (depth === 0) return canExpand ? 'section' : percentRow ? 'ratio' : 'subtotal';
  if (/^total\b/i.test(label)) return 'subtotal';
  return percentRow ? 'ratio' : 'detail';
}

const ROW_CLASS: Record<RowKind, string> = {
  section: 'bg-white font-bold border-t border-line',
  subtotal: 'bg-soft font-bold border-t border-line',
  grand: 'bg-brand-soft font-bold border-t-2 border-ink',
  ratio: 'bg-white italic text-muted font-normal',
  detail: 'bg-white font-normal',
};

/** Header cell over the Total column, set apart from the period columns. */
const TOTAL_HEAD = 'bg-[#2e2d2a]';

function Cell({
  value,
  text: override,
  percentRow,
  total,
  first,
  variance,
  cost,
  band,
  scenario,
  onDrill,
}: {
  value: unknown;
  /** Text in the chosen number basis (else the value's own format). */
  text?: string;
  percentRow: boolean;
  total?: boolean;
  first?: boolean;
  /** A difference column: green when favourable, red when not (reversed for costs). */
  variance?: boolean;
  cost?: boolean;
  /** First column of a header band: divider on the left. */
  band?: boolean;
  /** Changed by the scenario %: its before → after tooltip. */
  scenario?: string;
  /** Drill-through to the documents behind the amount. */
  onDrill?: () => void;
}) {
  const { text, flag } = splitFlag(override ?? cell(value, percentRow));
  // Negatives in red: numbers below zero, and the model's text such as "($1,234)" or "-2.4%".
  const negative = typeof value === 'number' ? value < 0 && !isZeroish(value) : /^\s*[(-]/.test(text);
  const tone =
    variance && typeof value === 'number' && !isZeroish(value)
      ? (cost ? value < 0 : value > 0)
        ? 'text-[#1F7A4D]'
        : 'text-neg'
      : negative
        ? 'text-neg'
        : '';
  return (
    <td
      data-v={typeof value === 'number' && Number.isFinite(value) ? value : undefined}
      title={scenario ?? (onDrill ? 'Drill through to the accounting documents behind this amount' : undefined)}
      onClick={onDrill}
      className={`px-2.5 py-[5px] text-right whitespace-nowrap ${tone} ${band ? 'border-l-2 border-brand/60' : ''} ${
        total ? `${first ? 'border-l border-line' : ''} ${scenario ? '' : 'bg-black/[0.035]'}` : ''
      } ${scenario ? 'bg-[#FFF3C4] italic' : ''} ${onDrill ? 'cursor-pointer hover:underline hover:decoration-dotted underline-offset-2 hover:bg-[#FFF8DB]' : ''}`}
    >
      {text}
      {flag && <span className="ml-1 text-neg not-italic">{flag}</span>}
    </td>
  );
}

/** The matrix's scrolling box: its own box ('self'), or sideways only with a scrollbar frozen at the screen's bottom. */
function Frame({ self, children }: { self: boolean; children: React.ReactNode }) {
  return self ? <div className="overflow-auto h-full">{children}</div> : <HScroll>{children}</HScroll>;
}

function Empty({ children, tone }: { children: React.ReactNode; tone?: 'error' }) {
  return <div className={`p-6 text-sm ${tone === 'error' ? 'text-red-700' : 'text-gray-500'}`}>{children}</div>;
}

/**
 * The entry above a Plan / Budget column: a % ("5", "+5%", "-2.5") or a $ amount ("250k", "-1.2m", "40,000";
 * plain numbers in the Show units). It shows the change already on the line in its own form. Enter or leaving
 * the box applies it; empty clears it.
 */
function ScenarioInput({
  label,
  current,
  onChange,
  onFill,
  fillTitle,
  disabled,
  mode,
  unitScale,
}: {
  label: string;
  current: ScenAdj | undefined;
  onChange: (v: number) => void;
  /** Copies this cell's change to every column to its right (shown once the cell has a change). */
  onFill?: () => void;
  fillTitle?: string;
  disabled?: boolean;
  mode: '%' | '$';
  unitScale: number;
}) {
  const shownText = !current
    ? ''
    : current.kind === 'amt'
      ? `${current.amt >= 0 ? '+' : '-'}${Math.abs(current.amt).toLocaleString('en-US', { maximumFractionDigits: 0 })}`
      : `${current.pct > 0 ? '+' : ''}${(current.pct * 100).toFixed(1)}%`;
  const [text, setText] = useState(shownText);
  const [bad, setBad] = useState(false);
  useEffect(() => setText(shownText), [shownText]);
  const apply = () => {
    if (text === shownText) return;
    const t = text.trim().replace(/[$,\s]/g, '').replace(/^\+/, '').replace(/−/g, '-');
    if (!t) return onChange(0);
    if (mode === '%') {
      const n = Number(t.replace(/%$/, ''));
      if (!Number.isFinite(n) || n <= -100) return setBad(true);
      setBad(false);
      return onChange(n / 100);
    }
    const m = /^(-?\d*\.?\d+)([kmb])?$/i.exec(t);
    if (!m) return setBad(true);
    setBad(false);
    onChange(Number(m[1]) * (m[2] ? { k: 1e3, m: 1e6, b: 1e9 }[m[2].toLowerCase() as 'k' | 'm' | 'b'] : unitScale));
  };
  return (
    <span className="flex items-center gap-0.5">
    <input
      aria-label={label}
      title={
        disabled
          ? 'Click an account header first'
          : mode === '%'
            ? 'A % up or down for the selected line in this column (e.g. 5 or -3). Enter applies; clear it to remove.'
            : 'A $ amount to add (+) or take off (−) the selected line in this column (e.g. 250k, -1.2m). Enter applies; clear it to remove.'
      }
      disabled={disabled}
      value={text}
      placeholder={disabled ? '—' : mode === '%' ? '±%' : '±$'}
      onChange={(e) => (setText(e.target.value), setBad(false))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          apply();
          if (e.shiftKey) onFill?.();
        }
        if (e.key === 'Escape') setText(shownText);
      }}
      onBlur={apply}
      className={`w-full min-w-[52px] rounded border px-1 py-0.5 text-right text-[11px] font-normal text-ink bg-white placeholder:text-gray-400 disabled:bg-[#F4F3EE] disabled:cursor-not-allowed ${bad ? 'border-neg' : 'border-[#E0B400]'}`}
    />
    {onFill && current && !disabled && <FillRight onClick={onFill} title={fillTitle ?? 'Copy to the columns to the right'} />}
    </span>
  );
}

function FillRight({ onClick, title }: { onClick: () => void; title: string }) {
  return (
    <button
      type="button"
      aria-label={title}
      title={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="shrink-0 h-[22px] w-5 grid place-items-center rounded border border-[#E0B400] bg-white text-[11px] font-bold text-[#7A5A00] hover:bg-brand-soft"
    >
      →
    </button>
  );
}


/**
 * The selected line's year to date against the plan (or budget) it is being adjusted on: from the model's line-level
 * [Act YTD (P&L)], [Pln|Bgt YTD (P&L)] and [Pln|Bgt CY Total (P&L)] at the As Of period, so it shows whether the
 * months still to come need to move. "Catch up" spreads the gap over the planned months, landing the full year on plan.
 */
function YtdCheck({
  path,
  filters,
  noun,
  cost,
  remaining,
  onCatchUp,
}: {
  path: string[];
  filters: Filters;
  noun: 'Plan' | 'Budget';
  cost: boolean;
  /** Planned columns a catch-up can go to (empty: not offered). */
  remaining: string[];
  onCatchUp: (perColumn: number) => void;
}) {
  const s = STATEMENTS.pnl;
  const m = noun === 'Budget' ? 'Bgt' : 'Pln';
  const q = `EVALUATE SUMMARIZECOLUMNS(${[...path.map((v, i) => treatas([v], s.levels[i].column)), ...filterArgs(filters), '"act", [Act YTD (P&L)]', `"plan", [${m} YTD (P&L)]`, `"full", [${m} CY Total (P&L)]`].join(', ')})`;
  const r = useDax(q).rows?.[0];
  const act = toNumber(r?.act);
  const plan = toNumber(r?.plan);
  const full = toNumber(r?.full);
  if (act === null || plan === null) return <span className="font-normal text-[10.5px] text-muted">YTD vs {noun}: …</span>;
  const gap = act - plan;
  const pct = Math.abs(plan) > 0.5 ? gap / Math.abs(plan) : null;
  const good = Math.abs(gap) < 0.5 || (cost ? gap < 0 : gap > 0);
  const need = plan - act; // what the rest of the year must add so the full year still lands on the plan
  const per = remaining.length ? need / remaining.length : 0;
  const $ = (v: number) => `${v < 0 ? '−' : ''}$${Math.round(Math.abs(v)).toLocaleString('en-US')}`;
  return (
    <span className="grid gap-0.5 font-normal text-[10.5px] text-gray-700 max-w-[340px]">
      <span>
        YTD actual {$(act)} vs {noun.toLowerCase()} {$(plan)}:{' '}
        <b className={good ? 'text-[#1F7A4D]' : 'text-neg'}>
          {gap >= 0 ? '+' : '−'}
          {$(Math.abs(gap)).replace('−', '')}
          {pct !== null ? ` (${gap >= 0 ? '+' : '−'}${Math.abs(pct * 100).toFixed(1)}%)` : ''}
        </b>{' '}
        {Math.abs(gap) < 0.5 ? 'on plan' : (cost ? gap > 0 : gap < 0) ? `behind ${noun.toLowerCase()}` : `ahead of ${noun.toLowerCase()}`}
      </span>
      {full !== null && (
        <span className="text-muted">
          Full-year {noun.toLowerCase()} {$(full)}; actual + remaining {noun.toLowerCase()} lands at {$(full + gap)}.
        </span>
      )}
      {remaining.length > 0 && Math.abs(need) >= 0.5 && (
        <span>
          <button
            type="button"
            onClick={() => onCatchUp(per)}
            title={`Adds ${$(per)} to each of the ${remaining.length} planned columns so the full year lands on the ${noun.toLowerCase()} again (you can edit them after)`}
            className="rounded border border-[#E0B400] bg-white px-1.5 py-px font-semibold text-[#7A5A00] hover:bg-brand-soft"
          >
            Land on {noun}: {per >= 0 ? '+' : ''}
            {$(per)} per month
          </button>
        </span>
      )}
    </span>
  );
}
