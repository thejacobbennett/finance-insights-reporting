/**
 * Actual history in planning shape: per plannable leaf, per fiscal year, the
 * 12 period values (P013 folded into P12). Lines take their accounts exactly
 * as the P&L Analysis does: Revenues and Cost of sales are Level 2 nodes,
 * Operating / Marketing / G&A / D&A / Interest / Taxes are Level 3 nodes
 * under Expenses, and "Other income (expense)" is every other Level 3 node
 * under Expenses.
 */
import { EXPENSE_L3, type BaseKey } from '@/services/analysis/model';
import type { DaxRow } from '@/services/financials/runDax';

import { closedThrough } from './calendar';
import { bsLineKey, buildTree, leavesUnder, lineOf, OPEX_LINES, type LeafDef, type Tree } from './structure';

export type Series = number[];

export interface History {
  /** FiscalYearPeriod key of the model's last closed period, e.g. 2027003. */
  lastClosed: number;
  /** Every leaf seen in the history, with its label and hierarchy sort. */
  leaves: Map<string, LeafDef>;
  /** Actuals per leaf per fiscal year (periods not yet closed are 0; see {@link closedIn}). */
  act: Map<string, Map<number, Series>>;
  /** The model's own Budget and Plan per income-statement line (accounts differ from actuals below line level). */
  bgt: Map<BaseKey, Map<number, Series>>;
  pln: Map<BaseKey, Map<number, Series>>;
  /** The model's Budget and Plan per plannable leaf (account), for a baseline taken from them. */
  bgtLeaf: Map<string, Map<number, Series>>;
  plnLeaf: Map<string, Map<number, Series>>;
  /** Accounts that carry only model Budget / Plan (e.g. "Cost Of Sales (Budget)"), no actuals. */
  modelLeaves: Map<string, LeafDef>;
}

const zeros = (): Series => Array.from({ length: 12 }, () => 0);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export function emptyHistory(lastClosed: number): History {
  return { lastClosed, leaves: new Map(), act: new Map(), bgt: new Map(), pln: new Map(), bgtLeaf: new Map(), plnLeaf: new Map(), modelLeaves: new Map() };
}

const NAMED: Record<string, BaseKey> = {
  [EXPENSE_L3.opex]: 'opex',
  [EXPENSE_L3.mkt]: 'mkt',
  [EXPENSE_L3.ga]: 'ga',
  '1DEPRAMORT': 'da',
  '1INTEREST': 'int',
  '1PROVTAXES': 'tax',
};

/** Where an income-statement history row belongs: its line and plannable leaf. */
export function pnlLeafOf(r: DaxRow, granularity: 'line' | 'account'): { line: BaseKey; node: string; label: string } | null {
  const l2 = String(r.AccountL2Key ?? '');
  const l3 = r.AccountL3Key === null || r.AccountL3Key === undefined ? '' : String(r.AccountL3Key);
  let line: BaseKey;
  let child: [string, string];
  if (l2 === '1REVENUES') [line, child] = ['rev', [l3, String(r.AccountL3 ?? l3)]];
  else if (l2 === '1COSTS') [line, child] = ['cogs', [l3, String(r.AccountL3 ?? l3)]];
  else if (l2 === '1EXPENSES') {
    const named = NAMED[l3];
    if (named) {
      const l4 = r.AccountL4Key === null || r.AccountL4Key === undefined ? '' : String(r.AccountL4Key);
      [line, child] = [named, l4 ? [l4, String(r.AccountL4 ?? l4)] : [l3, String(r.AccountL3 ?? l3)]];
    } else [line, child] = ['other', [l3, String(r.AccountL3 ?? l3)]];
  } else return null;
  if (granularity === 'line' || !child[0]) return { line, node: line, label: line };
  return { line, node: `${line}:${child[0]}`, label: child[1] };
}

const periodOf = (v: unknown) => Math.min(Number(String(v ?? '').replace(/\D/g, '')) || 0, 13);

function bump(map: Map<string, Map<number, Series>>, key: string, fy: number, p: number, v: number) {
  let byYear = map.get(key);
  if (!byYear) map.set(key, (byYear = new Map()));
  let s = byYear.get(fy);
  if (!s) byYear.set(fy, (s = zeros()));
  s[Math.min(p, 12) - 1] += v;
}

/** Adds one fiscal year of {@link pnlHistoryQuery} rows. */
export function addPnlRows(h: History, rows: DaxRow[], fy: number, granularity: 'line' | 'account'): void {
  const closed = closedThrough(fy, h.lastClosed);
  for (const r of rows) {
    const leaf = pnlLeafOf(r, granularity);
    // executeQueries names the column "FiscalPeriod" although the model lists it as FISCALPERIOD.
    const p = periodOf(r.FISCALPERIOD ?? r.FiscalPeriod);
    if (!leaf || p < 1) continue;
    // Actuals only for closed periods (P013 belongs to a closed year only).
    const isClosed = p === 13 ? closed >= 12 : p <= closed;
    const a = num(r.a);
    if (isClosed && a !== 0) bump(h.act, leaf.node, fy, p, a);
    if (num(r.b)) {
      bump(h.bgt as Map<string, Map<number, Series>>, leaf.line, fy, p, num(r.b));
      bump(h.bgtLeaf, leaf.node, fy, p, num(r.b));
    }
    if (num(r.p)) {
      bump(h.pln as Map<string, Map<number, Series>>, leaf.line, fy, p, num(r.p));
      bump(h.plnLeaf, leaf.node, fy, p, num(r.p));
    }
    if (leaf.node !== leaf.line && (num(r.b) || num(r.p)) && !h.modelLeaves.has(leaf.node)) h.modelLeaves.set(leaf.node, { node: leaf.node, label: leaf.label, sort: num(r.s) });
    if (leaf.node !== leaf.line && !h.leaves.has(leaf.node) && isClosed && a !== 0) {
      h.leaves.set(leaf.node, { node: leaf.node, label: leaf.label, sort: num(r.s) });
    }
    if (leaf.node === leaf.line && !h.leaves.has(leaf.node)) h.leaves.set(leaf.node, { node: leaf.node, label: leaf.node, sort: PLAN_SORT[leaf.line] });
  }
}

const PLAN_SORT: Record<BaseKey, number> = { rev: 1, cogs: 2, opex: 3, mkt: 4, ga: 5, da: 6, other: 7, int: 8, tax: 9 };

/**
 * Adds one fiscal year of {@link bsHistoryQuery} rows. `sideOf` maps a Level 3
 * line to its side (Assets, Liabilities, …). The P013 balance, when present,
 * is the year-end after adjustments and stands as the P12 balance.
 */
export function addBsRows(h: History, rows: DaxRow[], fy: number, sideOf: Map<string, string>): void {
  const closed = closedThrough(fy, h.lastClosed);
  const at13 = new Set<string>();
  const sorted = [...rows].sort((a, b) => String(a.FiscalYearPeriod).localeCompare(String(b.FiscalYearPeriod)));
  for (const r of sorted) {
    const l3 = r.FinStmtLevel3;
    if (l3 === null || l3 === undefined || l3 === '') continue;
    const side = sideOf.get(String(l3));
    if (!side) continue;
    const key = Number(r.FiscalYearPeriod);
    const p = key % 1000;
    if (p === 13 ? closed < 12 : p > closed) continue;
    const node = bsLineKey(side, String(l3));
    if (!h.leaves.has(node)) h.leaves.set(node, { node, label: String(l3), sort: 0 });
    let byYear = h.act.get(node);
    if (!byYear) h.act.set(node, (byYear = new Map()));
    let s = byYear.get(fy);
    if (!s) byYear.set(fy, (s = zeros()));
    if (p === 13) at13.add(node);
    else if (p === 12 && at13.has(node)) continue;
    s[Math.min(p, 12) - 1] = num(r.v);
  }
}

/** Closed periods of `fy` (0–12). */
export const closedIn = (h: History, fy: number) => closedThrough(fy, h.lastClosed);

/** True when the scope has any actuals in `fy` (years before its history starts are not zeros, they are unknown). */
export function yearHasData(h: History, fy: number): boolean {
  if (closedIn(h, fy) === 0) return false;
  for (const byYear of h.act.values()) if (byYear.has(fy)) return true;
  return false;
}

/** True when any leaf beneath `node` has actuals in `fy`. */
export function nodeHasData(h: History, tree: Tree, node: string, fy: number): boolean {
  return closedIn(h, fy) > 0 && leavesUnder(tree, node).some((l) => h.act.get(l)?.has(fy));
}

/** Actuals of one leaf for `fy` (zeros when it had none). */
export function leafActual(h: History, leaf: string, fy: number): Series {
  return [...(h.act.get(leaf)?.get(fy) ?? zeros())];
}

/** Actuals of any node (sum of its leaves; balances are summed per period, never across periods). */
export function nodeActual(h: History, tree: Tree, node: string, fy: number): Series {
  const out = zeros();
  for (const leaf of leavesUnder(tree, node)) {
    const s = h.act.get(leaf)?.get(fy);
    if (s) for (let i = 0; i < 12; i++) out[i] += s[i];
  }
  return out;
}

/** Any series of a node from per-leaf maps: actuals, or the model's Budget / Plan by account. */
export function nodeSeries(h: History, tree: Tree, node: string, fy: number, which: 'act' | 'bgt' | 'pln'): Series {
  const map = which === 'act' ? h.act : which === 'bgt' ? h.bgtLeaf : h.plnLeaf;
  const out = zeros();
  for (const leaf of leavesUnder(tree, node)) {
    const s = map.get(leaf)?.get(fy);
    if (s) for (let i = 0; i < 12; i++) out[i] += s[i];
  }
  return out;
}

/** Model Budget or Plan of a line or group (null below line level: those accounts don't match actuals). */
export function nodeModel(h: History, which: 'bgt' | 'pln', node: string, fy: number): Series | null {
  const lines: BaseKey[] | null = node === 'g:opex' ? OPEX_LINES : lineOf(node) && !node.includes(':') ? [node as BaseKey] : null;
  if (!lines) return null;
  const out = zeros();
  for (const l of lines) {
    const s = h[which].get(l)?.get(fy);
    if (s) for (let i = 0; i < 12; i++) out[i] += s[i];
  }
  return out;
}

/** Tree of every leaf in the history, for previewing a baseline before a plan exists. */
export const historyTree = (h: History, statement: 'pnl' | 'bs' | 'both') =>
  buildTree([...h.leaves.values()].filter((l) => statement === 'both' || (statement === 'bs') === l.node.startsWith('bs:')));
