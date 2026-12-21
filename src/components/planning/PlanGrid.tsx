import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import { TwinSpark } from '@/components/charts/TwinSpark';
import { MONTH_NAMES, PERIODS as ALL_PERIODS, periodLabel, periodsText, pp, QUARTERS } from '@/services/planning/calendar';

import type { Issue, PlanOutput, Prov } from '@/services/planning/engine';
import { amount, editText, evalCell, money, parseStrip, pct, signedPct, type CellStart, type Entry, type Unit } from '@/services/planning/format';
import type { Series } from '@/services/planning/history';
import { OPEX_GROUP, type Statement, type Tree } from '@/services/planning/structure';
import { CALC_LINES, calcSeries, cumulate } from '@/services/planning/subtotals';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ColKey = { t: 'm'; p: number } | { t: 'q'; q: number } | { t: 'fy' };

export interface Selection {
  node: string;
  /** Periods the selection covers (a month, a range of months, a quarter or the year). */
  periods: number[];
  /** The column clicked: a quarter or year column means its periods as one total. */
  col: ColKey;
}

/** A typed cell entry, ready to become an assumption. */
export interface GridEdit {
  node: string;
  periods: number[];
  mode: 'each' | 'total';
  entry: Exclude<Entry, { error: string }>;
}

export type ExtraCol = 'py' | 'base' | 'var' | 'varPct' | 'bgt';

export const EXTRA_COLS: { key: ExtraCol; label: string }[] = [
  { key: 'py', label: 'Prior-year actual' },
  { key: 'base', label: 'Baseline' },
  { key: 'var', label: 'Δ vs baseline' },
  { key: 'varPct', label: 'Δ% vs baseline' },
  { key: 'bgt', label: 'Model budget' },
];

interface Props {
  tree: Tree;
  out: PlanOutput;
  statement: Statement;
  actualsThrough: number;
  start: number;
  end: number;
  readOnly: boolean;
  unit: Unit;
  showQuarters: boolean;
  extra: Set<ExtraCol>;
  /** Prior-year actuals and the model's budget per node (budget only for lines/groups). */
  py: (node: string) => Series | null;
  budget: (node: string) => Series | null;
  selection: Selection | null;
  onSelect: (s: Selection | null) => void;
  onEdit: (e: GridEdit) => void;
  onRevert: (s: Selection) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  /** Explains an explicit value: the assumption behind it. */
  explain: (assumptionId: string) => string;
  issues: Issue[];
  /** Budget Builder: series shown before the periods ("in view"), as full-year values. */
  lead?: LeadCol[];
  /** Budget Builder: the plan's full-year column comes first, next to the in-view columns. */
  fyFirst?: boolean;
  /** Makes Gross margin %, EBITDA margin % and Operating margin % editable; the page decides what to back into. */
  onMarginEdit?: (e: MarginEdit) => void;
  /** An adjustment row under the column headers that applies % / $ changes to the selected row. */
  strip?: {
    label: string;
    onEnter: (periods: number[], col: ColKey, entry: Exclude<Entry, { error: string }>) => void;
    /** Shown under the label, e.g. the row's year to date against the plan. */
    info?: React.ReactNode;
  } | null;
  /**
   * How in-view columns sit beside the plan: "side" = full-year columns to the left (each can be broken out
   * by period with its +); "period" = under every period, the in-view values next to the plan's.
   */
  leadLayout?: 'side' | 'period';
  /**
   * Broken-out plans: the row shown on each (collapsed) unit and the grand total — a node ("rev",
   * "rev:1REVSPEC", "g:opex"), a subtotal ("pl:niat") or a margin ("pct:gm") — and whether as a % of the grand total.
   */
  groupView?: { metric: string; share: boolean };
  /** What the plan columns are called ("Plan", or "Budget" when building a budget). */
  planNoun?: string;
  /** A basis vs plan sparkline beside each row's name; "cumulative" draws running (year-to-date) totals. */
  spark?: boolean | 'cumulative';
}

const SPARK_LABELS = ALL_PERIODS.map(periodLabel);
const SPARK_LABELS_CUM = ALL_PERIODS.map((p) => (p === 1 ? `${periodLabel(1)} (year to date)` : `P01–${periodLabel(p)} (year to date)`));

/** One rendered column: a plan period, an in-view series at a period, or an extra comparison column. */
type GCol =
  | { kind: 'plan'; c: ColKey; group: string | null; first: boolean }
  | { kind: 'lead'; l: LeadCol; c: ColKey; group: string | null; first: boolean; anchor: boolean }
  | { kind: 'extra'; e: { key: ExtraCol; label: string }; group: null; first: boolean };

/**
 * The grid's own scrollbars, drawn at a fixed 12px so they never collapse to thin overlay bars: the one
 * horizontal scrollbar sits at the bottom of the grid box (68% of the screen tall, so it stays in view).
 */
const GRID_SCROLLBARS =
  '[&::-webkit-scrollbar]:w-3 [&::-webkit-scrollbar]:h-3 [&::-webkit-scrollbar-track]:bg-[#F4F3EE] [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#B3B2AC] [&::-webkit-scrollbar-thumb:hover]:bg-[#8A8E93] [&::-webkit-scrollbar-corner]:bg-[#F4F3EE]';

const colId = (c: ColKey) => (c.t === 'm' ? `m${c.p}` : c.t === 'q' ? `q${c.q}` : 'fy');
const H1 = 26;
const H2 = 42;

/** A column of another series beside the plan (prior year, budget, prior year + 5%…). */
export interface LeadCol {
  key: string;
  label: string;
  /** Subheading of its full-year column. */
  sub?: string;
  /** Subheading of its period (and quarter) columns, when it differs (e.g. no "Full Year"). */
  periodSub?: string;
  /** The series per node (lines, groups, accounts); null where it has none. */
  of: (node: string) => Series | null;
  /** Control under the header (e.g. the adder of a derived column). */
  input?: ReactNode;
  /** Highlight (e.g. the basis). */
  tone?: 'basis';
  /**
   * An Actual + Plan / Budget series: periods through `actualThrough` are closed actuals, the rest the
   * model's `modelLabel` series (`model`), which the actual periods are also compared with (over / under).
   */
  mix?: { actualThrough: number; model: (node: string) => Series | null; modelLabel: string };
}

export type MarginKey = 'gm' | 'ebitda' | 'tc';
export interface MarginEdit {
  key: MarginKey;
  /** The unit (prefix) of a broken-out plan whose margin it is. */
  unit?: string;
  periods: number[];
  mode: 'each' | 'total';
  /** The margin entered, as a fraction (0.32). */
  value: number;
}

const MARGIN_KEYS: MarginKey[] = ['gm', 'ebitda', 'tc'];

/** `s` = the unit prefix of a broken-out plan's statement row ("CR Plant§"). */
type Row =
  | { t: 'node'; key: string }
  | { t: 'calc'; key: 'gm' | 'ebitda' | 'tc' | 'nibt' | 'niat'; label: string; strong?: boolean; s?: string }
  | { t: 'pct'; key: 'gm' | 'ebitda' | 'tc' | 'niat'; label: string; s?: string }
  | { t: 'bs-le'; label: string }
  | { t: 'bs-check'; label: string }
  | { t: 'unit'; key: string; label: string }
  | { t: 'total'; label: string };

const zeros = (): Series => Array.from({ length: 12 }, () => 0);
const sum = (s: Series, ps: number[]) => ps.reduce((t, p) => t + (s[p - 1] ?? 0), 0);
const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/** Visual treatment of each kind of value. */
const PROV_CLS: Record<Prov, string> = {
  actual: 'bg-[#EEEDE8] text-gray-600',
  outside: 'bg-[#F7F6F2] text-gray-400',
  baseline: '',
  allocated: 'text-[#1F5FA8]',
  override: 'bg-[#FFF1B8] font-semibold text-ink',
  target: 'bg-[#FFF1B8] font-semibold text-ink',
  driver: 'bg-[#ECE6F6] font-semibold text-[#4B2E83]',
  sum: '',
  linked: 'bg-[#E3F1E7] text-[#1F6B43]',
  plug: 'bg-[#E3F1E7] text-[#1F6B43] italic',
};

export const PROV_LEGEND: { prov: Prov; label: string; help: string }[] = [
  { prov: 'actual', label: 'Actual', help: 'Closed-period actuals from the model (read-only).' },
  { prov: 'baseline', label: 'Baseline', help: 'The value the plan started from.' },
  { prov: 'allocated', label: 'Allocated', help: 'Inherited from a higher-level target by the allocation method.' },
  { prov: 'override', label: 'Override / target', help: 'Explicitly entered on this row; kept when other rows change.' },
  { prov: 'driver', label: 'Driver', help: 'Calculated from a margin or ratio driver.' },
  { prov: 'linked', label: 'Linked / plug', help: 'Balance sheet: follows net income, or balances the sheet.' },
  { prov: 'outside', label: 'Outside horizon', help: 'Outside the planning start and end periods; keeps the baseline.' },
];

// ---------------------------------------------------------------------------

export function PlanGrid(p: Props) {
  const { tree, out, statement, actualsThrough, start, end, readOnly, unit, showQuarters, extra } = p;
  const [open, setOpen] = useState<Set<string>>(() => new Set(statement === 'pnl' ? [OPEX_GROUP] : tree.roots.bs));
  // `start`: the value the editor opened with, so "+250k", "*1.05" or "+5%" typed after it build on it.
  const [editing, setEditing] = useState<{ text: string; start?: CellStart } | null>(null);
  const [error, setError] = useState<string>();
  const [anchor, setAnchor] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  // Enter (or Tab) commits and closes the editor; the closing input then blurs. Commit once per edit.
  const done = useRef(false);
  const startEdit = (text: string, start?: CellStart) => {
    done.current = false;
    setEditing({ text, start });
  };
  // The editor opens with the caret after the text: keep the value and add to it, or change it in place.
  const onEditorFocus = (e: { currentTarget: HTMLInputElement }) => {
    const el = e.currentTarget;
    el.setSelectionRange(el.value.length, el.value.length);
  };
  const noun = p.planNoun ?? 'Plan';

  const rows = useMemo(() => buildRows(tree, statement, open), [tree, statement, open]);
  const gv = p.groupView ?? { metric: 'pl:niat', share: false };
  const cols = useMemo<ColKey[]>(() => {
    const c: ColKey[] = p.fyFirst ? [{ t: 'fy' }] : [];
    for (let q = 1; q <= 4; q++) {
      for (const m of QUARTERS[q - 1]) c.push({ t: 'm', p: m });
      if (showQuarters) c.push({ t: 'q', q });
    }
    if (!p.fyFirst) c.push({ t: 'fy' });
    return c;
  }, [showQuarters, p.fyFirst]);

  const isBalance = statement === 'bs';
  const periodsOf = (c: ColKey) => (c.t === 'm' ? [c.p] : c.t === 'q' ? QUARTERS[c.q - 1] : ALL);
  /** Flow rows add up; balances take the period-end value. */
  const agg = (s: Series, ps: number[]) => (isBalance ? (s[Math.max(...ps) - 1] ?? 0) : sum(s, ps));
  const openIn = (ps: number[]) => ps.filter((m) => m >= start && m <= end && m > actualsThrough);

  /** The statement of a unit (prefix) or, with no prefix, of the plan / grand total. */
  const plOf = (s?: string) => (s ? out.unitPl?.get(s) : out.pl) ?? null;
  const metricPct = gv.metric.startsWith('pct:');
  const share = gv.share && !metricPct;
  /** The chosen metric for a unit prefix ('' = grand total) over periods, from the plan or a lead series. */
  const metricOver = (prefix: string, ps: number[], of?: (node: string) => Series | null): number | null => {
    const m = gv.metric;
    if (m.startsWith('pl:') || m.startsWith('pct:')) {
      const key = m.slice(m.indexOf(':') + 1) as keyof typeof CALC_LINES;
      const num = of ? calcSeries(of, key, prefix) : (plOf(prefix || undefined)?.[key] ?? null);
      if (!num) return null;
      if (!m.startsWith('pct:')) return sum(num, ps);
      const rev = of ? of(`${prefix}rev`) : (plOf(prefix || undefined)?.rev ?? null);
      const t = rev ? sum(rev, ps) : 0;
      return Math.abs(t) > 0.5 ? sum(num, ps) / t : null;
    }
    const x = of ? of(prefix + m) : (out.values.get(prefix + m) ?? null);
    return x ? sum(x, ps) : null;
  };
  /** A unit's cell: the metric, or its share of the grand total. */
  const unitValue = (prefix: string, ps: number[], of?: (node: string) => Series | null): number | null => {
    const v = metricOver(prefix, ps, of);
    if (!share || v === null) return v;
    const t = metricOver('', ps, of);
    return t !== null && Math.abs(t) > 0.5 ? v / t : null;
  };
  /** A unit row stands for this node when the metric is an editable account / line / group shown in $. */
  const unitNode = (prefix: string) => (!share && !gv.metric.includes(':') ? prefix + gv.metric : !share && /^(rev|cogs|opex|mkt|ga|da|other|int|tax|g):/.test(gv.metric) ? prefix + gv.metric : null);
  const unitNodeOk = (prefix: string) => {
    const k = unitNode(prefix);
    return k && tree.nodes.has(k) ? k : null;
  };

  const valuesOf = (r: Row): Series => {
    const pl = r.t === 'calc' ? plOf(r.s) : out.pl;
    if (r.t === 'node') return out.values.get(r.key) ?? zeros();
    if (r.t === 'calc') return pl ? pl[r.key] : zeros();
    if (r.t === 'bs-le') return ALL.map((m) => tree.roots.bs.filter((s) => s !== 'bs:Assets').reduce((t, s) => t + (out.values.get(s)?.[m - 1] ?? 0), 0));
    if (r.t === 'bs-check') return ALL.map((m) => (out.values.get('bs:Assets')?.[m - 1] ?? 0) - tree.roots.bs.filter((s) => s !== 'bs:Assets').reduce((t, s) => t + (out.values.get(s)?.[m - 1] ?? 0), 0));
    return zeros();
  };
  /** A row's basis and plan by period, for its sparkline (lines, groups, accounts and subtotals). */
  const twinOf = (r: Row): { basis: Series; plan: Series } | null => {
    if (isBalance) return null;
    if (r.t === 'node') {
      const b = out.base.get(r.key);
      return b ? { basis: b, plan: out.values.get(r.key) ?? zeros() } : null;
    }
    if (r.t === 'calc') {
      const pl = plOf(r.s);
      const b = calcSeries((k) => out.base.get(k) ?? null, r.key, r.s);
      return pl && b ? { basis: b, plan: pl[r.key] } : null;
    }
    return null;
  };
  // A plan with changes gives every row a little headroom for the change notes (see changeMark), so they never sit on the digits.
  const PAD = useMemo(
    () => ([...out.prov.values()].some((ps) => ps.some((x) => x === 'override' || x === 'target' || x === 'driver' || x === 'allocated')) ? 'pt-[9px] pb-[2px]' : 'py-[3px]'),
    [out.prov],
  );
  /**
   * How far a cell's plan is from the basis over its open (plannable) months: "+5%" against the basis
   * (signed, so +5% on a cost line reads +5%), or "+$10K" where the basis is zero. Null when unchanged.
   */
  const changeOf = (r: Row, ps: number[]): { text: string; tip: string } | null => {
    const open = openIn(ps);
    if (!open.length) return null;
    const pair = r.t === 'node' ? { basis: out.base.get(r.key), plan: out.values.get(r.key) } : r.t === 'calc' ? twinOf(r) : null;
    if (!pair?.basis || !pair.plan) return null;
    const b = isBalance ? (pair.basis[Math.max(...open) - 1] ?? 0) : sum(pair.basis, open);
    const d = (isBalance ? (pair.plan[Math.max(...open) - 1] ?? 0) : sum(pair.plan, open)) - b;
    if (Math.abs(d) < 0.5 || (b && Math.abs(d / b) < 0.0005)) return null;
    const sign = d > 0 ? '+' : '−';
    const a = Math.abs(d);
    const dollars = `${sign}$${a >= 1e6 ? `${+(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${+(a / 1e3).toFixed(1)}K` : Math.round(a)}`;
    const ratio = b ? d / b : null;
    const pctText = ratio === null ? null : `${ratio > 0 ? '+' : '−'}${Math.abs(ratio) < 0.1 ? +(Math.abs(ratio) * 100).toFixed(1) : Math.round(Math.abs(ratio) * 100)}%`;
    return {
      text: pctText && Math.abs(ratio!) < 10 ? pctText : dollars,
      tip: `vs basis: ${dollars}${pctText ? ` (${pctText})` : ''}${open.length < ps.length ? ' over the open months' : ''}`,
    };
  };
  /** The change from the basis, in small grey type in the cell's top-right corner. */
  const changeMark = (ch: { text: string } | null) =>
    ch && (
      <span aria-hidden className="pointer-events-none absolute top-0 right-[7px] text-[8px] leading-[9px] font-normal not-italic text-gray-400 tabular-nums">
        {ch.text}
      </span>
    );
  const ratio = (r: Extract<Row, { t: 'pct' }>, ps: number[]) => {
    const pl = plOf(r.s);
    if (!pl) return null;
    const rev = sum(pl.rev, ps);
    return Math.abs(rev) > 0.5 ? sum(pl[r.key], ps) / rev : null;
  };

  const marginRow = (r: Row): r is Extract<Row, { t: 'pct' }> & { key: MarginKey } => r.t === 'pct' && !!p.onMarginEdit && (MARGIN_KEYS as string[]).includes(r.key);
  const editable = (r: Row, c: ColKey) => {
    if (!readOnly && marginRow(r)) return openIn(periodsOf(c)).length > 0;
    if (readOnly || r.t !== 'node') return false;
    const ps = openIn(periodsOf(c));
    if (!ps.length) return false;
    if (c.t === 'm') {
      const prov = out.prov.get(r.key)?.[c.p - 1];
      return prov !== 'linked' && prov !== 'plug';
    }
    return true;
  };

  const unresolved = useMemo(() => {
    const s = new Set<string>();
    for (const i of p.issues) if (i.code === 'unresolved' && i.node) for (const m of i.periods ?? []) s.add(`${i.node}|${m}`);
    return s;
  }, [p.issues]);

  /** Rows the selection can sit on: accounts / lines / groups, and editable margin rows (keyed "pct:gm"). */
  const keyOf = (r: Row) => (r.t === 'node' ? r.key : r.t === 'pct' ? `${r.s ?? ''}pct:${r.key}` : r.t === 'unit' ? unitNodeOk(r.key) : null);
  const nodeRows = rows
    .filter((r) => r.t === 'node' || marginRow(r) || (r.t === 'unit' && !!unitNodeOk(r.key)))
    .map((r) => (r.t === 'unit' ? { key: unitNodeOk(r.key)!, row: { t: 'node', key: unitNodeOk(r.key)! } as Row } : { key: keyOf(r)!, row: r }));
  const sel = p.selection;
  const colIndex = (c: ColKey) => cols.findIndex((x) => x.t === c.t && (x.t !== 'm' || x.p === (c as { p: number }).p) && (x.t !== 'q' || x.q === (c as { q: number }).q));
  const isSelected = (node: string, c: ColKey) => {
    if (!sel || sel.node !== node) return false;
    if (c.t === 'm') return sel.col.t === 'm' && sel.periods.includes(c.p);
    return colIndex(c) === colIndex(sel.col);
  };

  const select = (node: string, c: ColKey, extend = false) => {
    setEditing(null);
    setError(undefined);
    if (extend && sel && sel.node === node && sel.col.t === 'm' && c.t === 'm') {
      const a = anchor ?? sel.periods[0];
      const [lo, hi] = [Math.min(a, c.p), Math.max(a, c.p)];
      p.onSelect({ node, col: c, periods: ALL.filter((m) => m >= lo && m <= hi) });
      return;
    }
    if (c.t === 'm') setAnchor(c.p);
    p.onSelect({ node, col: c, periods: periodsOf(c) });
  };

  const commit = (text: string, move?: 'down' | 'right') => {
    if (!sel || done.current) return;
    const row = nodeRows.find((r) => r.key === sel.node)?.row;
    if (!row || !editable(row, sel.col)) return setEditing(null);
    if (row.t === 'pct') {
      const v = Number(text.trim().replace(/%$/, '').replace(/,/g, ''));
      if (!Number.isFinite(v) || text.trim() === '') return setError('Enter a margin percentage, e.g. 32 or 32%.');
      if (v <= -100 || v >= 100) return setError('A margin must be between −100% and 100%.');
      done.current = true;
      p.onMarginEdit!({ key: row.key as MarginKey, unit: row.s, periods: openIn(sel.periods), mode: sel.col.t === 'm' ? 'each' : 'total', value: v / 100 });
      setEditing(null);
      setError(undefined);
      wrap.current?.focus();
      return;
    }
    const e = evalCell(text, unit, editing?.start).entry;
    if ('error' in e) {
      setError(e.error);
      return;
    }
    const periods = openIn(sel.periods);
    // Opened and closed unchanged: nothing to record.
    if (editing?.start && e.kind === 'set' && Math.abs(e.value - editing.start.value) < 0.005) {
      done.current = true;
      setEditing(null);
      setError(undefined);
      if (move) moveBy(move === 'down' ? 1 : 0, move === 'right' ? 1 : 0);
      wrap.current?.focus();
      return;
    }
    const mode: 'each' | 'total' = sel.col.t === 'm' ? 'each' : 'total';
    done.current = true;
    p.onEdit({ node: sel.node, periods, mode, entry: e });
    setEditing(null);
    setError(undefined);
    if (move) moveBy(move === 'down' ? 1 : 0, move === 'right' ? 1 : 0);
    wrap.current?.focus();
  };

  const moveBy = (dRow: number, dCol: number) => {
    if (!sel) return;
    const ri = nodeRows.findIndex((r) => r.key === sel.node);
    const ci = colIndex(sel.col);
    const nr = nodeRows[Math.max(0, Math.min(nodeRows.length - 1, ri + dRow))];
    const nc = cols[Math.max(0, Math.min(cols.length - 1, ci + dCol))];
    if (nr && nc) select(nr.key, nc);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (editing) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) p.onRedo?.();
      else p.onUndo?.();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      p.onRedo?.();
      return;
    }
    if (!sel) return;
    const arrows: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (arrows[e.key]) {
      e.preventDefault();
      if (e.shiftKey && sel.col.t === 'm' && e.key.startsWith('ArrowL') !== e.key.startsWith('ArrowR')) {
        const edge = Math.max(1, Math.min(12, (e.key === 'ArrowLeft' ? Math.min(...sel.periods) : Math.max(...sel.periods)) + arrows[e.key][1]));
        select(sel.node, { t: 'm', p: edge }, true);
      } else moveBy(...arrows[e.key]);
      return;
    }
    const row = nodeRows.find((r) => r.key === sel.node)?.row;
    if (!row || !editable(row, sel.col)) return;
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      if (row.t === 'pct') {
        const v = ratio(row, sel.periods);
        startEdit(v === null ? '' : (v * 100).toFixed(1));
        return;
      }
      editValue(sel.node, sel.periods);
    } else if (row.t === 'pct' && (e.key === 'Delete' || e.key === 'Backspace')) {
      return;
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      p.onRevert(sel);
    } else if (row.t !== 'pct' && (e.key === '+' || e.key === '*' || e.key === '/') && !e.ctrlKey && !e.metaKey) {
      // + * / continue from the current value: "1,250,000+" then 250k, 5% or 1.05.
      e.preventDefault();
      editValue(sel.node, sel.periods, e.key);
    } else if (e.key.length === 1 && /[\d.\-=(%]/.test(e.key) && !e.ctrlKey && !e.metaKey) {
      // A digit (or "-") starts a new value.
      e.preventDefault();
      startEdit(e.key);
    }
  };

  /** Opens the editor on a node's current value (over `periods`), optionally followed by an operator. */
  function editValue(node: string, periods: number[], then = '') {
    const v = agg(out.values.get(node) ?? zeros(), periods);
    const text = editText(v, unit);
    startEdit(text + then, { text, value: v });
  }

  useEffect(() => {
    if (!p.selection) setEditing(null);
  }, [p.selection]);

  // A selection made elsewhere (Validation, the Adjust panel) may sit under a collapsed row: open its ancestors.
  // Only when the selection moves, so a row's parent can still be collapsed while the row is selected.
  const selNode = p.selection?.node;
  useEffect(() => {
    if (!selNode) return;
    const up: string[] = [];
    for (let n = tree.nodes.get(selNode); n?.parent; n = tree.nodes.get(n.parent)) up.push(n.parent);
    setOpen((s) => (up.some((k) => !s.has(k)) ? new Set([...s, ...up]) : s));
  }, [selNode, tree]);

  const toggle = (k: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const expandAll = (on: boolean) => setOpen(on ? new Set([...tree.nodes.values()].filter((n) => n.children.length).map((n) => n.key)) : new Set());

  const extraCols = EXTRA_COLS.filter((c) => extra.has(c.key) && !(c.key === 'bgt' && isBalance));
  const fyLabel = isBalance ? 'Year-end' : 'FY total';

  const cellText = (v: number | null) => (v === null ? '–' : amount(v, unit));

  const extraValue = (r: Row, c: ExtraCol): { text: string; raw: number | null; tone?: string } => {
    if (r.t === 'unit' || r.t === 'total') {
      const k = r.t === 'unit' ? unitNodeOk(r.key) : null;
      return k ? extraValue({ t: 'node', key: k }, c) : { text: '', raw: null };
    }
    if (r.t === 'pct') {
      const pl = out.pl;
      if (!pl || c !== 'base') return { text: '', raw: null };
      return { text: '', raw: null };
    }
    const key = r.t === 'node' ? r.key : r.t === 'calc' ? `pl:${r.key}` : null;
    const cur = agg(valuesOf(r), ALL);
    const base = r.t === 'node' ? agg(out.base.get(r.key) ?? zeros(), ALL) : r.t === 'calc' ? calcBase(out, tree, r.key, r.s) : null;
    if (c === 'py') {
      const s = r.t === 'node' ? p.py(r.key) : r.t === 'calc' ? calcSeries(p.py, r.key, r.s) : null;
      return s ? { text: cellText(agg(s, ALL)), raw: agg(s, ALL) } : { text: '–', raw: null };
    }
    if (c === 'bgt') {
      const s = r.t === 'node' ? p.budget(r.key) : r.t === 'calc' ? calcSeries(p.budget, r.key, r.s) : null;
      return s ? { text: cellText(sum(s, ALL)), raw: sum(s, ALL) } : { text: '', raw: null };
    }
    if (base === null || key === null) return { text: '', raw: null };
    if (c === 'base') return { text: cellText(base), raw: base };
    const d = cur - base;
    if (c === 'var') return { text: Math.abs(d) < 0.5 ? '–' : cellText(d), raw: d, tone: Math.abs(d) < 0.5 ? undefined : d > 0 ? 'text-[#1F7A4D]' : 'text-neg' };
    const g = Math.abs(base) > 0.5 ? d / Math.abs(base) : null;
    return { text: g === null || Math.abs(d) < 0.5 ? '–' : signedPct(g), raw: g, tone: !g ? undefined : g > 0 ? 'text-[#1F7A4D]' : 'text-neg' };
  };

  /** Value of a lead (in-view) series for a row over some periods (a month, a quarter or the year). */
  const leadValue = (r: Row, l: LeadCol, ps: number[] = ALL): number | null => {
    if (r.t === 'unit') return unitValue(r.key, ps, l.of);
    if (r.t === 'total') return unitValue('', ps, l.of);
    if (r.t === 'node') {
      const x = l.of(r.key);
      return x ? agg(x, ps) : null;
    }
    if (r.t === 'calc') {
      const x = calcSeries(l.of, r.key, r.s);
      return x ? sum(x, ps) : null;
    }
    if (r.t === 'pct') {
      const num = calcSeries(l.of, r.key, r.s);
      const rev = l.of(`${r.s ?? ''}rev`);
      if (!num || !rev) return null;
      const t = sum(rev, ps);
      return Math.abs(t) > 0.5 ? sum(num, ps) / t : null;
    }
    return null;
  };
  /**
   * Actual + Plan / Budget columns: which periods of a cell are closed actuals, and how those actuals
   * compare with the model series they stand in for (▲ over / ▼ under; green favourable, red not).
   */
  const mixOf = (r: Row, l: LeadCol, ps: number[]): { actual: boolean; tip: string; mark: ReactNode } | null => {
    const mix = l.mix;
    if (!mix) return null;
    const act = ps.filter((m) => m <= mix.actualThrough);
    const rest = ps.filter((m) => m > mix.actualThrough);
    const name = mix.modelLabel;
    const restText = rest.length ? `${periodsText(rest)}: model ${name}${r.t === 'pct' ? '' : ` ${money(leadValue(r, l, rest))}`} (not yet closed)` : '';
    if (!act.length) return { actual: false, tip: `Model ${name} — ${restText}`, mark: null };
    const whole = act.length === ps.length;
    if (r.t === 'pct') return { actual: whole, tip: [`${periodsText(act)}: closed actuals`, restText].filter(Boolean).join(' · '), mark: null };
    const a = leadValue(r, l, act);
    const m = leadValue(r, { ...l, of: mix.model }, act);
    if (a === null || m === null) return { actual: whole, tip: `${periodsText(act)}: closed actuals`, mark: null };
    const d = a - m;
    const flat = Math.abs(d) < 0.5;
    // Model sign: revenue positive, costs negative, so a higher number is always the better one.
    const over = Math.abs(a) > Math.abs(m);
    const vs = flat
      ? `on ${name}`
      : `${over ? 'over' : 'under'} ${name} by ${money(Math.abs(d))}${Math.abs(m) > 0.5 ? ` (${signedPct(d / Math.abs(m))})` : ''}, ${d > 0 ? 'favourable' : 'unfavourable'}`;
    const tip = [`${periodsText(act)} actual ${money(a)} vs model ${name} ${money(m)}: ${vs}`, restText].filter(Boolean).join(' · ');
    const mark = flat ? null : (
      <span aria-hidden className={`ml-1 text-[9px] ${d > 0 ? 'text-[#1F7A4D]' : 'text-neg'}`}>
        {over ? '▲' : '▼'}
      </span>
    );
    return { actual: whole, tip, mark };
  };

  const lead = p.lead ?? [];
  const hasStrip = !!p.strip || lead.some((l) => l.input);
  const layout = p.leadLayout ?? 'side';
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [stripMode, setStripMode] = useState<'%' | '$'>('%');
  const periodName = (c: ColKey) => (c.t === 'm' ? `${pp(c.p)} ${MONTH_NAMES[c.p - 1]}` : c.t === 'q' ? `Q${c.q}` : fyLabel);

  /** Every column in display order, with the group header it sits under (matrix-style two-level headers). */
  const gcols: GCol[] = (() => {
    const out: GCol[] = [];
    const push = (g: GCol) => {
      const prev = out[out.length - 1];
      out.push({ ...g, first: !prev || prev.group !== g.group || g.group === null } as GCol);
    };
    if (layout === 'period' && lead.length) {
      for (const c of cols) {
        const group = periodName(c);
        lead.forEach((l) => push({ kind: 'lead', l, c, group, first: false, anchor: c.t === 'fy' }));
        push({ kind: 'plan', c, group, first: false });
      }
    } else {
      for (const l of lead) {
        if (expanded.has(l.key)) {
          for (const c of cols) push({ kind: 'lead', l, c, group: l.label, first: false, anchor: c.t === 'fy' });
        } else push({ kind: 'lead', l, c: { t: 'fy' }, group: null, first: false, anchor: true });
      }
      const grouped = out.some((g) => g.group !== null);
      for (const c of cols) push({ kind: 'plan', c, group: grouped ? noun : null, first: false });
    }
    for (const e of extraCols) out.push({ kind: 'extra', e, group: null, first: true });
    return out;
  })();
  const hasGroups = gcols.some((g) => g.group !== null);
  const stripTop = hasGroups ? H1 + H2 : H2;
  const toggleLead = (k: string) =>
    setExpanded((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  /** Under a mixed column's period header: "Actual", "Plan" (model), or both for a quarter / year. */
  const mixHead = (l: LeadCol, c: ColKey): string | null => {
    if (!l.mix) return null;
    const ps = periodsOf(c);
    const act = ps.filter((m) => m <= l.mix!.actualThrough).length;
    return act === ps.length ? 'Actual' : act === 0 ? l.mix.modelLabel : `Act + ${l.mix.modelLabel}`;
  };

  /** A lead column's subheading: the full-year one on FY columns, else Actual / Plan for a mixed series, else its period one. */
  const leadSub = (l: LeadCol, c: ColKey) => (c.t === 'fy' ? l.sub : (mixHead(l, c) ?? l.periodSub ?? l.sub));

  /** The second-level (or only) header of a column. */
  const headCell = (g: GCol, top: number, rowSpan?: number) => {
    const key = g.kind === 'extra' ? `x-${g.e.key}` : g.kind === 'lead' ? `l-${g.l.key}-${colId(g.c)}` : `p-${colId(g.c)}`;
    const edge = g.first && hasGroups ? 'border-l border-l-[#6b6a66]' : '';
    const style = { top };
    if (g.kind === 'extra')
      return (
        <th key={key} rowSpan={rowSpan} style={style} className="sticky z-20 px-2 py-1.5 text-right font-bold whitespace-nowrap min-w-[96px] bg-[#3A506B]">
          {g.e.label}
        </th>
      );
    if (g.kind === 'lead') {
      const tone = g.l.tone === 'basis' ? 'bg-[#1F4E8A]' : 'bg-[#3A506B]';
      // A collapsed in-view column (full year), with + to break it out by period.
      if (g.group === null)
        return (
          <th key={key} rowSpan={rowSpan} style={style} className={`sticky z-20 px-2 py-1.5 text-right font-bold whitespace-nowrap min-w-[112px] ${tone}`}>
            <div className="flex items-start justify-end gap-1.5">
              <button
                type="button"
                onClick={() => toggleLead(g.l.key)}
                aria-label={`Show ${g.l.label} by period`}
                title="Show by period"
                className="mt-px w-4 h-4 grid place-items-center rounded-sm border border-white/50 text-[11px] leading-none hover:bg-white/20"
              >
                +
              </button>
              <div>
                <div className="leading-tight">{g.l.label}</div>
                {g.l.sub && <div className="text-[9.5px] font-normal opacity-80 leading-tight">{g.l.sub}</div>}
              </div>
            </div>
          </th>
        );
      return (
        <th key={key} style={style} className={`sticky z-20 px-2 py-1.5 text-right font-bold whitespace-nowrap min-w-[88px] ${tone} ${edge}`} title={`${g.l.label}${g.l.sub ? ` (${g.l.sub})` : ''}`}>
          {layout === 'period' ? (
            <>
              <div className="leading-tight max-w-[120px] truncate">{g.l.label}</div>
              {leadSub(g.l, g.c) && <div className="text-[9.5px] font-normal opacity-80 leading-tight max-w-[120px] truncate">{leadSub(g.l, g.c)}</div>}
            </>
          ) : (
            <>
              <div className="leading-tight">{periodName(g.c)}</div>
              {mixHead(g.l, g.c) && <div className="text-[9.5px] font-normal opacity-80 leading-tight">{mixHead(g.l, g.c)}</div>}
            </>
          )}
        </th>
      );
    }
    const c = g.c;
    const sideBySide = layout === 'period' && lead.length > 0;
    if (c.t === 'm') {
      const actual = c.p <= actualsThrough;
      const outside = c.p < start || c.p > end;
      const status = actual ? 'Act' : outside ? '—' : noun;
      return (
        <th
          key={key}
          rowSpan={rowSpan}
          style={style}
          className={`sticky z-20 px-2 py-1.5 text-right font-bold whitespace-nowrap min-w-[80px] ${actual ? 'bg-[#4A4A48]' : 'bg-ink'} ${edge}`}
          title={actual ? 'Actual (closed period, read-only)' : outside ? 'Outside the planning horizon' : `${noun} (editable)`}
        >
          {sideBySide ? (
            <div className="leading-tight">{actual ? 'Actual' : outside ? '—' : noun}</div>
          ) : (
            <>
              <div className="leading-tight">{pp(c.p)}</div>
              <div className="text-[9.5px] font-normal opacity-75 leading-tight">
                {MONTH_NAMES[c.p - 1]} · {status}
              </div>
            </>
          )}
        </th>
      );
    }
    return (
      <th key={key} rowSpan={rowSpan} style={style} className={`sticky z-20 px-2 py-1.5 text-right font-bold whitespace-nowrap min-w-[92px] bg-[#2E2E2C] ${edge}`}>
        {sideBySide ? noun : c.t === 'q' ? `Q${c.q}` : fyLabel}
        {isBalance && c.t === 'q' && <div className="text-[9.5px] font-normal opacity-75 leading-tight">end</div>}
      </th>
    );
  };

  /** Group header row: consecutive columns in the same group share one cell. */
  const groupRow = () => {
    const cells: ReactNode[] = [];
    for (let i = 0; i < gcols.length; ) {
      const g = gcols[i];
      if (g.group === null) {
        cells.push(headCell(g, 0, 2));
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < gcols.length && gcols[j + 1].group === g.group && !gcols[j + 1].first) j++;
      const leadGroup = g.kind === 'lead' && layout === 'side' ? g.l : null;
      cells.push(
        <th
          key={`g-${i}`}
          colSpan={j - i + 1}
          style={{ top: 0, height: H1 }}
          className={`sticky z-20 px-2 text-center text-[11px] font-bold whitespace-nowrap border-l border-l-[#6b6a66] border-b border-b-[#55554f] ${
            leadGroup ? (leadGroup.tone === 'basis' ? 'bg-[#173d6e]' : 'bg-[#2c3e54]') : 'bg-black'
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            {leadGroup && (
              <button
                type="button"
                onClick={() => toggleLead(leadGroup.key)}
                aria-label={`Show ${leadGroup.label} as a full-year total`}
                title="Collapse to the full year"
                className="w-4 h-4 grid place-items-center rounded-sm border border-white/50 text-[11px] leading-none hover:bg-white/20"
              >
                −
              </button>
            )}
            {g.group}
            {leadGroup?.sub ? <span className="font-normal opacity-75">· {leadGroup.sub}</span> : null}
          </span>
        </th>
      );
      i = j + 1;
    }
    return cells;
  };

  const renderCell = (r: Row, c: ColKey): ReactNode => {
    const ps = periodsOf(c);
    const key = c.t === 'm' ? `m${c.p}` : c.t === 'q' ? `q${c.q}` : 'fy';
    const agg2 = c.t !== 'm';
    if (r.t === 'unit' || r.t === 'total') {
      const nodeKey = r.t === 'unit' ? unitNodeOk(r.key) : null;
      if (nodeKey) return renderCell({ t: 'node', key: nodeKey }, c);
      const v = unitValue(r.t === 'unit' ? r.key : '', ps);
      const asPct = share || metricPct;
      return (
        <td key={key} data-v={v ?? ''} className={`px-2 ${PAD} text-right tabular-nums font-semibold ${r.t === 'total' ? 'bg-[#ECEBE5]' : agg2 ? 'bg-[#F4F3EE]' : ''} ${metricPct ? 'italic' : ''}`}>
          {v === null ? '–' : asPct ? pct(v) : cellText(v)}
        </td>
      );
    }
    if (r.t === 'pct') {
      const v = ratio(r, ps);
      if (!marginRow(r))
        return (
          <td key={key} data-v={v ?? ''} className={`px-2 ${PAD} text-right tabular-nums italic text-gray-500 ${agg2 ? 'bg-soft' : ''}`}>
            {v === null ? '–' : pct(v)}
          </td>
        );
      // Editable margin: entering a margin backs into revenue or cost (the page asks which).
      const mk = `${r.s ?? ''}pct:${r.key}`;
      const selected = isSelected(mk, c);
      const canEdit = editable(r, c);
      const isEditing = selected && editing && (c.t !== 'm' || sel?.periods[0] === c.p);
      return (
        <td
          key={key}
          data-v={v ?? ''}
          title={canEdit ? 'Type a margin % to back into revenue or cost' : undefined}
          onMouseDown={(e) => e.detail === 1 && select(mk, c, e.shiftKey)}
          onDoubleClick={() => canEdit && startEdit(v === null ? '' : (v * 100).toFixed(1))}
          className={`relative px-2 ${PAD} text-right tabular-nums italic cursor-cell select-none ${canEdit ? 'text-[#4B2E83] bg-[#F7F4FC]' : 'text-gray-500'} ${agg2 ? 'font-semibold' : ''} ${
            selected ? 'outline outline-2 -outline-offset-2 outline-[#1F5FA8] z-[1]' : ''
          }`}
        >
          {isEditing ? (
            <input
              autoFocus
              aria-label={`${r.label} ${c.t === 'm' ? pp(c.p) : c.t === 'q' ? `Q${c.q}` : fyLabel}`}
              value={editing!.text}
              onChange={(e) => setEditing({ text: e.target.value, start: editing?.start })}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') commit(editing!.text);
                else if (e.key === 'Escape') {
                  done.current = true;
                  setEditing(null);
                  wrap.current?.focus();
                }
              }}
              onBlur={() => editing && commit(editing.text)}
              onFocus={onEditorFocus}
              className="absolute inset-0 w-full h-full px-1.5 text-right text-[12px] bg-white outline outline-2 outline-[#1F5FA8] tabular-nums"
            />
          ) : v === null ? (
            '–'
          ) : (
            pct(v)
          )}
        </td>
      );
    }
    const s = valuesOf(r);
    const v = agg(s, ps);
    if (r.t !== 'node') {
      const bad = r.t === 'bs-check' && Math.abs(v) > 1;
      const ch = changeOf(r, ps);
      return (
        <td key={key} data-v={v} title={ch?.tip} className={`relative px-2 ${PAD} text-right tabular-nums font-semibold ${bad ? 'text-neg' : ''} ${agg2 ? 'bg-[#ECEBE5]' : ''}`}>
          {changeMark(ch)}
          {r.t === 'bs-check' && Math.abs(v) <= 1 ? '✓' : cellText(v)}
        </td>
      );
    }
    const prov = c.t === 'm' ? out.prov.get(r.key)?.[c.p - 1] ?? 'baseline' : null;
    const node = tree.nodes.get(r.key)!;
    const parent = node.children.length > 0;
    const srcId = c.t === 'm' ? out.src.get(r.key)?.[c.p - 1] : undefined;
    const selected = isSelected(r.key, c);
    const canEdit = editable(r, c);
    const bad = c.t === 'm' ? unresolved.has(`${r.key}|${c.p}`) : ps.some((m) => unresolved.has(`${r.key}|${m}`));
    const isEditing = selected && editing && (c.t !== 'm' || sel?.periods[0] === c.p);
    const ch = prov === 'actual' || prov === 'outside' ? null : changeOf(r, ps);
    const baseTitle =
      prov === 'actual'
        ? 'Actual — closed period, read-only'
        : prov === 'outside'
          ? 'Outside the planning horizon'
          : srcId
            ? p.explain(srcId)
            : prov === 'allocated'
              ? 'Allocated from a higher-level target'
              : prov === 'linked'
                ? 'Follows planned net income (year to date)'
                : prov === 'plug'
                  ? 'Balancing line: the amount that keeps assets = liabilities + equity'
                  : canEdit
                    ? 'Click again (or Enter) to edit the value: keep it and add +250k, *1.05 or +5%, or type a new number · Delete reverts'
                    : undefined;
    const title = ch ? (baseTitle ? `${baseTitle} · ${ch.tip}` : ch.tip) : baseTitle;
    return (
      <td
        key={key}
        data-v={v}
        title={bad ? `${title ? `${title} — ` : ''}Target not reached: see Validation` : title}
        onMouseDown={(e) => {
          if (e.detail > 1 || isEditing) return;
          // A second click on the selected cell opens it for editing, like a double-click.
          if (selected && canEdit && !e.shiftKey && (c.t !== 'm' || sel?.periods.length === 1)) {
            e.preventDefault();
            editValue(r.key, ps);
            return;
          }
          select(r.key, c, e.shiftKey);
        }}
        onDoubleClick={() => canEdit && !isEditing && editValue(r.key, ps)}
        className={[
          `relative px-2 ${PAD} text-right tabular-nums cursor-cell select-none`,
          prov ? PROV_CLS[prov] : 'bg-[#F4F3EE] font-semibold',
          parent && prov !== 'target' && prov !== 'driver' ? 'font-semibold' : '',
          selected ? 'outline outline-2 -outline-offset-2 outline-[#1F5FA8] z-[1]' : '',
          bad ? 'shadow-[inset_0_0_0_2px_#B42318]' : '',
          !canEdit && !readOnly && c.t === 'm' && prov !== 'actual' && prov !== 'outside' ? 'cursor-not-allowed' : '',
        ].join(' ')}
      >
        {(prov === 'override' || prov === 'target' || prov === 'driver') && (
          <span aria-hidden className={`absolute top-0 right-0 w-0 h-0 border-t-[6px] border-l-[6px] border-l-transparent ${prov === 'driver' ? 'border-t-[#7A5BC0]' : 'border-t-[#C99A00]'}`} />
        )}
        {!isEditing && changeMark(ch)}
        {isEditing ? (
          <input
            autoFocus
            aria-label={`${node.label} ${c.t === 'm' ? pp(c.p) : c.t === 'q' ? `Q${c.q}` : fyLabel}`}
            value={editing!.text}
            onChange={(e) => setEditing({ text: e.target.value, start: editing?.start })}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') commit(editing!.text, 'down');
              else if (e.key === 'Tab') {
                e.preventDefault();
                commit(editing!.text, 'right');
              } else if (e.key === 'Escape') {
                done.current = true;
                setEditing(null);
                setError(undefined);
                wrap.current?.focus();
              }
            }}
            onBlur={() => editing && commit(editing.text)}
            onFocus={onEditorFocus}
            className="absolute inset-y-0 right-0 z-30 w-full min-w-[180px] h-full px-1.5 text-right text-[12px] bg-white outline outline-2 outline-[#1F5FA8] tabular-nums shadow-md"
          />
        ) : (
          cellText(v)
        )}
        {isEditing && <EditPreview text={editing!.text} unit={unit} start={editing!.start} />}
      </td>
    );
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-600">
        <button type="button" onClick={() => expandAll(true)} className="underline decoration-dotted hover:text-ink">
          Expand all
        </button>
        <button type="button" onClick={() => expandAll(false)} className="underline decoration-dotted hover:text-ink">
          Collapse all
        </button>
        <span className="text-gray-400">|</span>
        <span>
          Amounts in <b>{unit === '1' ? 'dollars' : unit === 'K' ? 'thousands' : 'millions'}</b>
          {isBalance ? ' · balances are month-end (quarter and year columns show the period-end balance)' : ' · revenue positive, costs negative (model sign)'}
        </span>
        {error && (
          <span role="alert" className="text-neg font-semibold">
            {error}
          </span>
        )}
      </div>
      <div
        ref={wrap}
        tabIndex={0}
        onKeyDown={onKey}
        aria-label="Planning grid: arrow keys move, Enter edits, Delete reverts to baseline"
        className={`max-h-[68vh] overflow-auto rounded border border-line focus:outline-none focus:ring-2 focus:ring-[#1F5FA8]/40 ${GRID_SCROLLBARS}`}
      >
        {/* Frozen panes: the header row and the account column stick inside this scroll box (opted out of page-level header pinning). */}
        <table data-pin="off" className="border-separate border-spacing-0 text-[12px] min-w-full">
          <thead className="bg-ink text-white">
            {hasGroups ? (
              <>
                <tr style={{ height: H1 }}>
                  <th rowSpan={2} style={{ top: 0 }} className="sticky left-0 z-30 bg-ink px-3 py-1.5 text-left font-bold min-w-[260px] border-r border-[#444]">
                    {isBalance ? 'Balance sheet line' : 'Account'}
                  </th>
                  {groupRow()}
                </tr>
                <tr style={{ height: H2 }}>{gcols.filter((g) => g.group !== null).map((g) => headCell(g, H1))}</tr>
              </>
            ) : (
              <tr style={{ height: H2 }}>
                <th style={{ top: 0 }} className="sticky left-0 z-30 bg-ink px-3 py-1.5 text-left font-bold min-w-[260px] border-r border-[#444]">
                  {isBalance ? 'Balance sheet line' : 'Account'}
                </th>
                {gcols.map((g) => headCell(g, 0))}
              </tr>
            )}
            {hasStrip && (
              <tr>
                <th style={{ top: stripTop }} className="sticky left-0 z-30 bg-[#FFF8DB] text-ink px-3 py-1 text-left text-[11px] font-semibold border-r border-line border-b border-b-[#E0B400]">
                  {p.strip ? (
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        Adjust ▸ <span className="underline decoration-brand decoration-2">{p.strip.label}</span>
                      </span>
                      <span role="group" aria-label="Adjust by" className="inline-flex shrink-0 rounded border border-[#E0B400] overflow-hidden bg-white">
                        {(['%', '$'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            aria-pressed={stripMode === m}
                            title={m === '%' ? 'Enter a % up or down against the basis' : 'Enter a $ amount to add (+) or subtract (−)'}
                            onClick={() => setStripMode(m)}
                            className={`px-1.5 py-px text-[11px] font-bold ${stripMode === m ? 'bg-ink text-white' : 'text-gray-600 hover:bg-brand-soft'}`}
                          >
                            {m}
                          </button>
                        ))}
                      </span>
                    </span>
                  ) : (
                    'Adjust'
                  )}
                  {p.strip?.info}
                </th>
                {gcols.map((g) => {
                  const key = g.kind === 'extra' ? `x-${g.e.key}` : g.kind === 'lead' ? `l-${g.l.key}-${colId(g.c)}` : `p-${colId(g.c)}`;
                  const edge = g.first && hasGroups ? 'border-l border-l-[#E0B400]' : '';
                  if (g.kind === 'lead')
                    return (
                      <th key={key} style={{ top: stripTop }} className={`sticky z-20 bg-[#FFF8DB] px-1 py-1 border-b border-[#E0B400] font-normal ${edge}`}>
                        {g.anchor ? g.l.input : null}
                      </th>
                    );
                  if (g.kind === 'extra') return <th key={key} style={{ top: stripTop }} className="sticky z-20 bg-[#FFF8DB] border-b border-[#E0B400]" />;
                  const openPs = openIn(periodsOf(g.c));
                  // Fill right (months): this month and every later open month, each taking the same entry (one change).
                  const c = g.c;
                  const laterPs = c.t === 'm' ? openIn(ALL.filter((m) => m >= c.p)) : [];
                  return (
                    <th key={key} style={{ top: stripTop }} className={`sticky z-20 bg-[#FFF8DB] px-1 py-1 border-b border-[#E0B400] font-normal ${edge}`}>
                      {p.strip && !readOnly && openPs.length > 0 && (
                        <StripInput
                          label={`Adjust ${p.strip.label} ${periodName(g.c)}`}
                          unit={unit}
                          mode={stripMode}
                          onEnter={(entry) => p.strip!.onEnter(openPs, g.c, entry)}
                          onFill={laterPs.length > 1 ? (entry) => p.strip!.onEnter(laterPs, g.c, entry) : undefined}
                          fillTitle={`Apply to ${periodName(g.c)} and the ${laterPs.length - 1} open month${laterPs.length === 2 ? '' : 's'} after it (Shift+Enter)`}
                        />
                      )}
                    </th>
                  );
                })}
              </tr>
            )}
          </thead>
          <tbody>
            {rows.map((r) => {
              const isNode = r.t === 'node';
              const n = isNode ? tree.nodes.get(r.key)! : null;
              const depth = n?.depth ?? 0;
              const label = r.t === 'node' ? n!.label : r.label;
              const calcRow = r.t === 'calc' || r.t === 'bs-le' || r.t === 'bs-check' || r.t === 'total';
              const strong = (r.t === 'calc' && r.strong) || (n && !n.parent) || r.t === 'unit' || r.t === 'total';
              const uOpen = r.t === 'unit' && open.has(r.key);
              const rowKey = r.t === 'node' ? r.key : r.t === 'unit' ? `unit:${r.key}` : `${'s' in r ? (r.s ?? '') : ''}${r.t}:${'key' in r ? r.key : r.label}`;
              return (
                <tr key={rowKey} className={r.t === 'unit' ? `bg-white ${uOpen ? 'border-t-2 border-t-ink' : ''}` : calcRow ? 'bg-[#F4F3EE]' : 'bg-white'}>
                  <th
                    scope="row"
                    data-depth={depth}
                    className={`sticky left-0 z-10 text-left px-3 ${PAD} whitespace-nowrap border-r border-line ${calcRow ? 'bg-[#F4F3EE] font-bold' : r.t === 'pct' ? 'bg-white italic font-normal text-gray-500' : 'bg-white'} ${
                      strong ? 'font-bold' : 'font-normal'
                    } ${r.t === 'calc' && r.key === 'niat' ? 'bg-brand' : ''} ${r.t === 'total' ? 'bg-[#E4E2DA]' : ''} ${uOpen ? 'bg-[#FFF8DB]' : ''} ${sel && keyOf(r) && sel.node === keyOf(r) ? 'shadow-[inset_4px_0_0_#1F5FA8]' : ''} ${
                      r.t === 'node' || marginRow(r) || r.t === 'unit' ? 'cursor-pointer' : ''
                    }`}
                    style={{ paddingLeft: 12 + depth * 16 }}
                    onClick={(e) => {
                      // Clicking a row's name selects the row (its full year), e.g. for the adjustment strip.
                      if ((e.target as HTMLElement).closest('button')) return;
                      const k = keyOf(r);
                      if (k && (r.t === 'node' || marginRow(r) || r.t === 'unit')) select(k, { t: 'fy' });
                      else if (r.t === 'unit') toggle(r.key);
                    }}
                  >
                    <span className="flex items-center gap-1">
                      {r.t === 'unit' ? (
                        <button
                          type="button"
                          aria-expanded={uOpen}
                          aria-label={`${uOpen ? 'Collapse' : 'Expand'} ${r.label}`}
                          onClick={() => toggle(r.key)}
                          className="w-4 h-4 grid place-items-center text-gray-600 hover:text-ink"
                        >
                          <svg viewBox="0 0 10 10" className={`w-2.5 h-2.5 transition-transform ${uOpen ? 'rotate-90' : ''}`} aria-hidden>
                            <path d="M3 1.5 7 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                          </svg>
                        </button>
                      ) : n && n.children.length > 0 ? (
                        <button
                          type="button"
                          aria-expanded={open.has(n.key)}
                          aria-label={`${open.has(n.key) ? 'Collapse' : 'Expand'} ${n.label}`}
                          onClick={() => toggle(n.key)}
                          className="w-4 h-4 grid place-items-center text-gray-500 hover:text-ink"
                        >
                          <svg viewBox="0 0 10 10" className={`w-2.5 h-2.5 transition-transform ${open.has(n.key) ? 'rotate-90' : ''}`} aria-hidden>
                            <path d="M3 1.5 7 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
                          </svg>
                        </button>
                      ) : (
                        <span className="w-4" />
                      )}
                      <span className="truncate max-w-[300px]" title={label}>
                        {label}
                      </span>
                      {p.spark && (() => {
                        const tw = twinOf(r);
                        const cum = p.spark === 'cumulative';
                        return tw ? (
                          <span className="ml-auto pl-2">
                            <TwinSpark
                              basis={cum ? cumulate(tw.basis) : tw.basis}
                              plan={cum ? cumulate(tw.plan) : tw.plan}
                              labels={cum ? SPARK_LABELS_CUM : SPARK_LABELS}
                              format={money}
                              planName={p.planNoun ?? 'Plan'}
                            />
                          </span>
                        ) : null;
                      })()}
                    </span>
                  </th>
                  {gcols.map((g) => {
                    if (g.kind === 'plan') return <Fragment key={`p-${colId(g.c)}`}>{renderCell(r, g.c)}</Fragment>;
                    if (g.kind === 'extra') {
                      const x = extraValue(r, g.e.key);
                      return (
                        <td key={`x-${g.e.key}`} data-v={x.raw ?? ''} className={`px-2 ${PAD} text-right tabular-nums bg-[#F2F5F9] ${x.tone ?? ''}`}>
                          {x.text}
                        </td>
                      );
                    }
                    const v = leadValue(r, g.l, periodsOf(g.c));
                    const total = g.c.t !== 'm';
                    const mx = mixOf(r, g.l, periodsOf(g.c));
                    return (
                      <td
                        key={`l-${g.l.key}-${colId(g.c)}`}
                        data-v={v ?? ''}
                        title={mx?.tip}
                        className={`px-2 ${PAD} text-right tabular-nums ${mx?.actual ? 'bg-[#E6E5DF]' : g.l.tone === 'basis' ? 'bg-[#EAF1FA]' : 'bg-[#F2F5F9]'} ${r.t === 'pct' ? 'italic text-gray-500' : ''} ${
                          calcRow || (n && !n.parent) || total ? 'font-semibold' : ''
                        } ${g.first && hasGroups ? 'border-l border-line' : ''}`}
                      >
                        {v === null ? '–' : r.t === 'pct' ? pct(v) : cellText(v)}
                        {mx?.mark}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {lead.some((l) => l.mix) && (
        <p className="text-[10.5px] text-gray-600">
          <span className="inline-block w-3 h-2.5 align-middle rounded-sm bg-[#E6E5DF] border border-line mr-1" />
          <b>Actual + Plan / Budget columns:</b> shaded periods are closed actuals, the rest the model series. <span className="text-[#1F7A4D]">▲</span>/
          <span className="text-neg">▼</span> mark actuals over / under the model series (green favourable, red unfavourable); hover a cell for the amounts.
        </p>
      )}
    </div>
  );
}

/** Under the cell editor: what the entry will do, or why it can't be read. */
function EditPreview({ text, unit, start }: { text: string; unit: Unit; start?: CellStart }) {
  const { entry, result } = evalCell(text, unit, start);
  let msg: string;
  let bad = false;
  if (!text.trim()) msg = 'Type 30m, or keep the value and add +250k, *1.05, +5%';
  else if ('error' in entry) {
    msg = 'Not a value yet: try 30m, +250k, *1.05, +5%';
    bad = true;
  } else {
    const change = entry.kind === 'pct' ? ` (${signedPct(entry.value)})` : entry.kind === 'delta' ? ` (${entry.value >= 0 ? '+' : '−'}${amount(Math.abs(entry.value), '1')})` : '';
    msg = result !== undefined ? `= ${amount(result, unit)}${change}` : entry.kind === 'pct' ? `${signedPct(entry.value)} on each period` : `${entry.value >= 0 ? '+' : '−'}${amount(Math.abs(entry.value), '1')}`;
  }
  return (
    <span
      role="status"
      className={`pointer-events-none absolute right-0 top-full z-40 mt-px whitespace-nowrap rounded px-1.5 py-0.5 text-[10.5px] font-normal shadow ${bad ? 'bg-red-50 text-neg border border-red-200' : 'bg-ink text-white'}`}
    >
      {msg}
    </span>
  );
}

/** Income-statement or balance-sheet rows in statement order, with subtotals and margins. */
function buildRows(tree: Tree, statement: Statement, open: Set<string>): Row[] {
  const rows: Row[] = [];
  const walk = (k: string) => {
    rows.push({ t: 'node', key: k });
    const n = tree.nodes.get(k);
    if (n && open.has(k)) n.children.forEach(walk);
  };
  if (statement === 'bs') {
    tree.roots.bs.forEach(walk);
    if (tree.roots.bs.length) {
      rows.push({ t: 'bs-le', label: 'Liabilities + minority interests + equity' });
      rows.push({ t: 'bs-check', label: 'Balance check (assets − liabilities − equity)' });
    }
    return rows;
  }
  /** An income statement in order, with its subtotals and margins (`s` = unit prefix). */
  const statementRows = (roots: string[], s?: string) => {
    for (const k of roots) {
      walk(k);
      const line = s ? k.slice(s.length) : k;
      if (line === 'cogs') rows.push({ t: 'calc', key: 'gm', label: 'Gross margin', strong: true, s }, { t: 'pct', key: 'gm', label: 'Gross margin %', s });
      if (line === OPEX_GROUP) rows.push({ t: 'calc', key: 'ebitda', label: 'EBITDA', strong: true, s }, { t: 'pct', key: 'ebitda', label: 'EBITDA margin %', s });
      if (line === 'da') rows.push({ t: 'calc', key: 'tc', label: 'Operating income (terminal contribution)', strong: true, s }, { t: 'pct', key: 'tc', label: 'Operating margin %', s });
      if (line === 'int') rows.push({ t: 'calc', key: 'nibt', label: 'Net income before taxes', strong: true, s });
      if (line === 'tax') rows.push({ t: 'calc', key: 'niat', label: 'Net income after taxes', strong: true, s }, { t: 'pct', key: 'niat', label: 'Net margin %', s });
    }
  };
  if (tree.units?.length) {
    // Broken out: the grand total first, then one row per unit (its chosen metric); expanded, the unit's whole statement.
    rows.push({ t: 'total', label: 'Grand total' });
    for (const u of tree.units) {
      rows.push({ t: 'unit', key: u.key, label: u.label });
      if (open.has(u.key)) statementRows(tree.nodes.get(u.key)?.children ?? [], u.key);
    }
    return rows;
  }
  statementRows(tree.roots.pnl);
  return rows;
}

function calcBase(out: PlanOutput, _tree: Tree, key: keyof typeof CALC_LINES, prefix = ''): number {
  return CALC_LINES[key].reduce((t, k) => t + (out.base.get(prefix + k) ?? zeros()).reduce((a, b) => a + b, 0), 0);
}

/** One cell of the adjustment strip (see `parseStrip`). */
function StripInput({
  label,
  unit,
  mode,
  onEnter,
  onFill,
  fillTitle,
}: {
  label: string;
  unit: Unit;
  mode: '%' | '$';
  onEnter: (e: Exclude<Entry, { error: string }>) => void;
  /** Applies the entry to this month and every later open month (shown while there is text; Shift+Enter). */
  onFill?: (e: Exclude<Entry, { error: string }>) => void;
  fillTitle?: string;
}) {
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  const go = (fill = false) => {
    if (!text.trim()) return;
    const e = parseStrip(text, mode, unit);
    if (!e) {
      setBad(true);
      return;
    }
    setBad(false);
    setText('');
    (fill && onFill ? onFill : onEnter)(e);
  };
  return (
    <span className="flex items-center gap-0.5">
    <input
      aria-label={label}
      title={mode === '%' ? 'A % up or down against the basis, e.g. 5 or -3. Enter applies.' : 'An amount to add or subtract, e.g. 250k or -1.2m. Enter applies.'}
      value={text}
      placeholder={mode === '%' ? '±%' : '±$'}
      onChange={(e) => (setText(e.target.value), setBad(false))}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') go(e.shiftKey);
        if (e.key === 'Escape') setText('');
      }}
      className={`w-full min-w-[56px] rounded border px-1 py-0.5 text-right text-[11px] text-ink bg-white placeholder:text-gray-400 ${bad ? 'border-neg' : 'border-[#E0B400]'}`}
    />
    {onFill && text.trim() && (
      <button
        type="button"
        aria-label={fillTitle ?? 'Apply to this month and the months after it'}
        title={fillTitle ?? 'Apply to this month and the months after it'}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => go(true)}
        className="shrink-0 h-[22px] w-5 grid place-items-center rounded border border-[#E0B400] bg-white text-[11px] font-bold text-[#7A5A00] hover:bg-brand-soft"
      >
        →
      </button>
    )}
    </span>
  );
}
