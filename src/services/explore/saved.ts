/**
 * Saved explorations and the starter templates. Saved ones are kept in this browser for now
 * (localStorage); moving them into the app's Fabric SQL database (like Planning) would let people
 * share them — see the page's "Where this goes next".
 */
import { EMPTY_SPEC, type ExploreSpec } from './query';

export interface SavedExploration {
  id: string;
  name: string;
  spec: ExploreSpec;
  savedAt: string;
}

const KEY = 'ecc-explore-saved';

export function loadSaved(): SavedExploration[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as SavedExploration[];
    return Array.isArray(list) ? list.map((s) => ({ ...s, spec: { ...EMPTY_SPEC, ...s.spec } })) : [];
  } catch {
    return [];
  }
}

export function storeSaved(list: SavedExploration[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false; // private window or storage blocked: kept for this visit only
  }
}

export interface Template {
  name: string;
  desc: string;
  /** Builds the spec; `fy` is the current fiscal year (the As Of default's year). */
  spec: (fy: number) => ExploreSpec;
}

export const TEMPLATES: Template[] = [
  {
    name: 'Income statement by year',
    desc: 'Sections and lines across the last three fiscal years, as a matrix.',
    spec: (fy) => ({ ...EMPTY_SPEC, rows: ['section', 'line'], columns: ['fy'], values: ['act'], years: [fy - 2, fy - 1, fy], visual: 'matrix' }),
  },
  {
    name: 'Revenue trend by company',
    desc: 'Monthly revenue this year and last, one line per company.',
    spec: (fy) => ({ ...EMPTY_SPEC, rows: ['fp'], columns: ['company'], values: ['rev:act'], years: [fy - 1, fy], visual: 'line' }),
  },
  {
    name: 'Expenses vs budget',
    desc: 'Expense account groups year to date: actual, budget and the gap, costs shown positive.',
    spec: (fy) => ({
      ...EMPTY_SPEC,
      rows: ['subline'],
      values: ['act', 'bgt', 'vBgt'],
      filters: [{ dim: 'section', values: ['Expenses'] }],
      years: [fy],
      periods: 'ytd',
      sign: 'posted',
      visual: 'table',
    }),
  },
  {
    name: 'Volume by profit center',
    desc: 'Short tons and revenue per ton by division.',
    spec: (fy) => ({ ...EMPTY_SPEC, rows: ['pcl3'], values: ['tons', 'perTon'], years: [fy], visual: 'bar' }),
  },
  {
    name: 'Net income by segment',
    desc: 'Last full year’s net income (all income-statement accounts) by business segment, stacked by fiscal quarter.',
    spec: (fy) => ({ ...EMPTY_SPEC, rows: ['segment'], columns: ['fq'], values: ['act'], years: [fy - 1], visual: 'stacked' }),
  },
];
