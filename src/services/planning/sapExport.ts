/**
 * SAP export in accounting's upload layout (FY2027 EAE Projections Full Company (For Accounting).xlsx, sheet
 * "upload file data"): one row per profit center × GL account, all profit centers stacked, months Jul–Jun across,
 * then TOTALS. Whole dollars; SAP sign (revenue and credits negative, expenses positive) — the opposite of the app's
 * statement sign. Zero rows are kept, as in the accounting sheet. Companies are not a column: rows of the same profit
 * center × GL in different companies are added together.
 */
import type { DetailRow } from './detail';

export const SAP_HEADER = ['Profit Center', 'PC Description', 'GL account', 'GL Description', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'TOTALS'];

const cell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Whole dollars without "-0". */
const dollars = (v: number) => Math.round(v) || 0;

export interface SapExport {
  csv: string;
  rowCount: number;
  /** Rows with no profit center (plan values with nothing to spread to): exported with a blank profit center. */
  unallocated: number;
}

export function sapExport(rows: DetailRow[]): SapExport {
  const merged = new Map<string, { pc: string; pcName: string; gl: string; glName: string; values: number[] }>();
  for (const r of rows) {
    // Unallocated rows (no profit center, often no GL) stay one per plan row rather than collapsing together.
    const k = r.profitCenter ? `${r.profitCenter}\u0001${r.glAccount}` : `\u0002${r.node}\u0001${r.glAccount}`;
    let m = merged.get(k);
    if (!m) merged.set(k, (m = { pc: r.profitCenter, pcName: r.profitCenterName, gl: r.glAccount, glName: r.glDescription, values: Array.from({ length: 12 }, () => 0) }));
    r.values.forEach((v, i) => (m.values[i] -= v));
  }
  const sorted = [...merged.values()].sort((a, b) => (a.pc === b.pc ? a.gl.localeCompare(b.gl) : !a.pc ? 1 : !b.pc ? -1 : a.pc.localeCompare(b.pc)));
  const out = [SAP_HEADER.join(',')];
  for (const m of sorted) {
    const months = m.values.map(dollars);
    // GLs as accounting's sheet has them (5209201), not SAP's 10-digit padded key (0005209201).
    out.push([m.pc, m.pcName, m.gl.replace(/^0+(?=\d)/, ''), m.glName, ...months, months.reduce((a, b) => a + b, 0)].map(cell).join(','));
  }
  return { csv: out.join('\r\n'), rowCount: sorted.length, unallocated: sorted.filter((m) => !m.pc).length };
}
