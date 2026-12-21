/**
 * The planning hierarchy, built on the existing reporting definitions rather
 * than a new chart of accounts:
 *
 * - Income statement: the nine base lines of the P&L Analysis
 *   (services/analysis/model.ts — each an Summit Ridge PC Standard hierarchy node),
 *   with Operating, Marketing and G&A grouped under "Operating expenses" so
 *   they can be planned top-down together. At account granularity each line
 *   holds the next hierarchy level beneath it (product groups under Revenues,
 *   GL accounts under Cost of sales, sub-categories under the expense lines).
 *   Subtotals and margins are not nodes: they are computed with the analysis
 *   `plOf`, so a plan's Gross margin, EBITDA … are defined exactly as on the
 *   reporting pages.
 * - Balance sheet: the statement's four sides, each holding its Level 3 lines
 *   (Current Assets, Property, Plant & Equipment, …). Balances are
 *   point-in-time and never summed across periods.
 *
 * Node keys are stable identifiers stored with every plan:
 * "rev" (a line), "rev:1REVSPEC" (an account under it), "g:opex" (a group),
 * "bs:Assets" (a side), "bs:Assets|Current Assets" (a balance line).
 */
import { LINE, type BaseKey } from '@/services/analysis/model';
import { STATEMENTS } from '@/services/financials/model';

export type Statement = 'pnl' | 'bs';
export type NodeKind = 'group' | 'line' | 'account';

export interface PNode {
  key: string;
  label: string;
  statement: Statement;
  kind: NodeKind;
  parent: string | null;
  children: string[];
  /** Balance-sheet balances: point in time, never summed across periods. */
  balance: boolean;
  depth: number;
}

export interface Tree {
  nodes: Map<string, PNode>;
  /** Top-level nodes per statement, in statement order. */
  roots: Record<Statement, string[]>;
  leaves: string[];
  /** Broken-out plans: the units at the top of the hierarchy (key = the unit's prefix, e.g. "CR Plant§"). */
  units?: { key: string; label: string }[];
}

/** A plannable leaf as stored with a plan (PlanBaseline row). */
export interface LeafDef {
  node: string;
  label: string;
  sort: number;
}

export const OPEX_GROUP = 'g:opex';

/** Income-statement top-level nodes in statement order (subtotals sit between them). */
export const PNL_ROOTS = ['rev', 'cogs', OPEX_GROUP, 'da', 'other', 'int', 'tax'] as const;
export const OPEX_LINES: BaseKey[] = ['opex', 'mkt', 'ga'];
export const PLAN_LINES: BaseKey[] = ['rev', 'cogs', 'opex', 'mkt', 'ga', 'da', 'other', 'int', 'tax'];

const GROUP_LABEL: Record<string, string> = { [OPEX_GROUP]: 'Operating expenses (total)' };

/** Balance-sheet sides, in statement order. */
export const BS_SIDE_ORDER = ['Assets', 'Liabilities', 'Minority Interests', "Stockholders' Equity"];
export const BS_LINE_ORDER = STATEMENTS.bs.levelOrder?.[1] ?? [];

export const bsSideKey = (side: string) => `bs:${side}`;
export const bsLineKey = (side: string, line: string) => `bs:${side}|${line}`;
export const CURRENT_EARNINGS = bsLineKey("Stockholders' Equity", 'Current Earnings');

/** The line an income-statement key belongs to ("cogs:0003206510" → "cogs"). */
export function lineOf(key: string): BaseKey | null {
  const line = key.split(':')[0] as BaseKey;
  return PLAN_LINES.includes(line) ? line : null;
}

export const isBsKey = (key: string) => key.startsWith('bs:');

/**
 * Builds the tree from the plan's leaves. A leaf may be a whole line ("rev",
 * line granularity) or an account under it ("rev:1REVSPEC"); a balance-sheet
 * leaf names its side ("bs:Assets|Current Assets").
 */
export function buildTree(leaves: LeafDef[]): Tree {
  const nodes = new Map<string, PNode>();
  const add = (n: Omit<PNode, 'children' | 'depth'>) => {
    if (!nodes.has(n.key)) nodes.set(n.key, { ...n, children: [], depth: 0 });
    return nodes.get(n.key)!;
  };
  const sorted = [...leaves].sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label));
  const pnlLeaves = sorted.filter((l) => !isBsKey(l.node));
  const bsLeaves = sorted.filter((l) => isBsKey(l.node));

  // Income statement: every line exists, whether or not it has accounts.
  if (pnlLeaves.length) {
    add({ key: OPEX_GROUP, label: GROUP_LABEL[OPEX_GROUP], statement: 'pnl', kind: 'group', parent: null, balance: false });
    for (const line of PLAN_LINES) {
      add({
        key: line,
        label: LINE[line].label,
        statement: 'pnl',
        kind: 'line',
        parent: OPEX_LINES.includes(line) ? OPEX_GROUP : null,
        balance: false,
      });
    }
    for (const l of pnlLeaves) {
      const line = lineOf(l.node);
      if (!line || l.node === line) continue;
      add({ key: l.node, label: l.label, statement: 'pnl', kind: 'account', parent: line, balance: false });
    }
  }

  // Balance sheet: sides, then their lines in statement order.
  if (bsLeaves.length) {
    const sideOf = (k: string) => k.slice(3).split('|')[0];
    const sides = BS_SIDE_ORDER.filter((s) => bsLeaves.some((l) => sideOf(l.node) === s));
    for (const s of sides) add({ key: bsSideKey(s), label: s, statement: 'bs', kind: 'group', parent: null, balance: true });
    const order = (k: string) => {
      const i = BS_LINE_ORDER.indexOf(k.split('|')[1] ?? '');
      return i < 0 ? 999 : i;
    };
    for (const l of [...bsLeaves].sort((a, b) => order(a.node) - order(b.node))) {
      const side = sideOf(l.node);
      if (!BS_SIDE_ORDER.includes(side)) continue;
      add({ key: l.node, label: l.label, statement: 'bs', kind: 'line', parent: bsSideKey(side), balance: true });
    }
  }

  for (const n of nodes.values()) if (n.parent) nodes.get(n.parent)!.children.push(n.key);
  const depthOf = (n: PNode): number => (n.parent ? depthOf(nodes.get(n.parent)!) + 1 : 0);
  for (const n of nodes.values()) n.depth = depthOf(n);

  return {
    nodes,
    roots: {
      pnl: pnlLeaves.length ? [...PNL_ROOTS] : [],
      bs: BS_SIDE_ORDER.map(bsSideKey).filter((k) => nodes.has(k)),
    },
    leaves: [...nodes.values()].filter((n) => !n.children.length).map((n) => n.key),
  };
}

/** Leaves at or beneath `key`. */
export function leavesUnder(tree: Tree, key: string): string[] {
  const n = tree.nodes.get(key);
  if (!n) return [];
  return n.children.length ? n.children.flatMap((c) => leavesUnder(tree, c)) : [key];
}

/** `key` and every node beneath it. */
export function subtree(tree: Tree, key: string): string[] {
  const n = tree.nodes.get(key);
  return n ? [key, ...n.children.flatMap((c) => subtree(tree, c))] : [];
}

/** The top-level node above `key`. */
export function rootOf(tree: Tree, key: string): string {
  let n = tree.nodes.get(key);
  while (n?.parent) n = tree.nodes.get(n.parent);
  return n?.key ?? key;
}

/** Every node in display order (depth-first, statement order). */
export function displayOrder(tree: Tree, statement: Statement): string[] {
  const walk = (k: string): string[] => [k, ...(tree.nodes.get(k)?.children ?? []).flatMap(walk)];
  return tree.roots[statement].flatMap(walk);
}
