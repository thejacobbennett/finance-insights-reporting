/**
 * Moving an Income Statement matrix scenario into the Budget Builder.
 *
 * The matrix records each scenario change against its own rows (account type → Level 3 → 4 → 5, costs
 * positive) and one Plan / Budget column (a window of fiscal periods). The Builder plans lines and accounts
 * of one fiscal year in model sign (costs negative). A transfer carries the changes with their row path,
 * periods, the % and the dollars they moved, and `toAssumptions` places them on the Builder's tree.
 */
import type { NewAssumption } from '@/hooks/usePlanWorkspace';

import type { AllocMethod } from './distribute';
import { OPEX_GROUP, type Tree } from './structure';

export interface TransferItem {
  /** The matrix row the change lands on: ["Revenues", "Specialty Coatings"]. */
  path: string[];
  /** The % entered (plan-mix changes carry over as this %). */
  pct: number;
  /** What it moved this row by over the column's periods, in the matrix's sign (costs positive). */
  amount: number;
  /** "plan": a % on the row; "amount": dollars on the row (equal / actual mix, already spread by the matrix). */
  as: 'pct' | 'amount';
  periods: number[];
  /** What the change was entered as, for the change list: "Revenues · Curr Mth Plan +5.0%". */
  label: string;
}

export interface ScenarioTransfer {
  fy: number;
  /** The model series the scenario adjusted: the Builder's basis. */
  basis: 'pln' | 'bgt';
  items: TransferItem[];
  /** Changes the matrix couldn't send (e.g. months before the fiscal year). */
  notes: string[];
}

const KEY = 'ecc-insights.scenarioTransfer';
let pending: ScenarioTransfer | null = null;

/** Hands a scenario to the Budget Builder (it picks it up once, on opening). */
export function sendScenario(t: ScenarioTransfer) {
  pending = t;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(t));
  } catch {
    // Storage blocked: the in-memory copy still reaches the Builder in this tab.
  }
}

/** The scenario waiting for the Builder, if any (left in place until {@link clearScenario}). */
export function peekScenario(): ScenarioTransfer | null {
  if (pending) return pending;
  try {
    const s = sessionStorage.getItem(KEY);
    return s ? (JSON.parse(s) as ScenarioTransfer) : null;
  } catch {
    return null;
  }
}

/** Forgets the waiting scenario once the Builder has applied it. */
export function clearScenario() {
  pending = null;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Storage blocked: nothing was stored.
  }
}

/** Matrix sections whose amounts are costs (positive in the matrix, negative in the Builder). */
const COST_SECTIONS = new Set(['cost of sales', 'expenses', 'provision for income taxes']);
/** Builder nodes a whole matrix section stands for. */
const SECTION_NODES: Record<string, string[]> = {
  revenues: ['rev'],
  'cost of sales': ['cogs'],
  expenses: [OPEX_GROUP, 'da'],
  'other income (expense)': ['other', 'int'],
  'provision for income taxes': ['tax'],
};

/** The Builder line for a Level 3 row under Expenses or Other Income (Expense). */
function lineFor(section: string, label: string): string | null {
  const l = label.toLowerCase();
  if (section === 'expenses') {
    if (/deprec|amorti/.test(l)) return 'da';
    if (/market/.test(l)) return 'mkt';
    if (/general|admin/.test(l)) return 'ga';
    if (/operat/.test(l)) return 'opex';
    return null;
  }
  if (section === 'other income (expense)') return /interest|financ/.test(l) ? 'int' : /other/.test(l) ? 'other' : null;
  return null;
}

/** A child of `parent` in the Builder tree whose label matches (ignoring case and spacing). */
function childByLabel(tree: Tree, parent: string, label: string): string | null {
  const want = label.trim().toLowerCase().replace(/\s+/g, ' ');
  for (const c of tree.nodes.get(parent)?.children ?? []) if ((tree.nodes.get(c)?.label ?? '').trim().toLowerCase().replace(/\s+/g, ' ') === want) return c;
  return null;
}

/**
 * The Builder nodes a matrix row stands for, and whether they are the row itself (`exact`) or the nearest
 * line or account above it (a GL account below the Builder's detail, or a name the Builder doesn't have).
 */
export function resolvePath(tree: Tree, path: string[]): { nodes: string[]; exact: boolean } | null {
  const section = path[0]?.toLowerCase() ?? '';
  const top = SECTION_NODES[section];
  if (!top) return null;
  if (path.length === 1) return { nodes: top.filter((n) => tree.nodes.has(n)), exact: true };
  // Level 3: a line (Expenses, Other Income) or an account of the section's line.
  let node: string | null;
  if (section === 'expenses' || section === 'other income (expense)') node = lineFor(section, path[1]);
  else node = childByLabel(tree, top[0], path[1]);
  if (!node || !tree.nodes.has(node)) return { nodes: top.filter((n) => tree.nodes.has(n)), exact: false };
  if (path.length === 2) return { nodes: [node], exact: true };
  // Level 4: an account of an expense line.
  const acct = tree.nodes.get(node)?.kind === 'line' ? childByLabel(tree, node, path[2]) : null;
  if (!acct) return { nodes: [node], exact: false };
  return { nodes: [acct], exact: path.length === 3 };
}

/**
 * The Builder assumptions for a transfer, and the changes that couldn't be placed. A plan-mix % on a row the
 * Builder has becomes the same % on it (each period, against the basis); everything else becomes the dollars
 * the scenario moved, spread over the column's periods by the plan's own pattern.
 */
export function toAssumptions(t: ScenarioTransfer, tree: Tree, alloc: AllocMethod = 'baseline'): { add: NewAssumption[]; skipped: string[] } {
  const add: NewAssumption[] = [];
  const skipped: string[] = [...t.notes];
  for (const it of t.items) {
    const where = resolvePath(tree, it.path);
    if (!where || !where.nodes.length) {
      skipped.push(`${it.label}: ${it.path.join(' › ')} isn't a line the Builder plans`);
      continue;
    }
    const periods = it.periods.filter((p) => p >= 1 && p <= 12);
    if (!periods.length) continue;
    const allocOf = (node: string) => (tree.nodes.get(node)?.children.length ? { method: alloc } : undefined);
    if (it.as === 'pct' && where.exact) {
      for (const node of where.nodes)
        add.push({ kind: 'pct', node, periods, mode: 'each', value: it.pct, basis: 'baseline', alloc: allocOf(node), label: `Scenario: ${it.label}` });
      continue;
    }
    if (where.nodes.length !== 1) {
      skipped.push(`${it.label}: ${it.path.join(' › ')} spans several Builder lines`);
      continue;
    }
    const sign = COST_SECTIONS.has(it.path[0].toLowerCase()) ? -1 : 1;
    const node = where.nodes[0];
    add.push({
      kind: 'delta',
      node,
      periods,
      mode: 'total',
      value: Math.round(it.amount * sign * 100) / 100,
      basis: 'baseline',
      monthMethod: 'current',
      alloc: allocOf(node),
      label: `Scenario: ${it.label}${where.exact ? '' : ` (on ${tree.nodes.get(node)?.label ?? node})`}`,
    });
  }
  return { add, skipped };
}
