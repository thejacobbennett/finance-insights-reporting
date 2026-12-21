/**
 * Canonical DAX → a profile's model, and result columns back.
 *
 * Works on a token level so names inside string literals are never touched
 * (only whole literals, through `literals`). Order: expression rewrites,
 * string literals, column refs, bare table refs, duplicate group-by columns
 * (two canonical columns can map to one target), then shim measures.
 */
import type { ColumnMap, ModelMapping, ValueKind } from './types';

const lower = (s: string) => s.toLowerCase();
const unquote = (t: string) => (t.startsWith("'") ? t.slice(1, -1).replace(/''/g, "'") : t);
/** Quotes a table name when DAX needs it. */
export const tableRef = (t: string) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(t) ? t : `'${t.replace(/'/g, "''")}'`);
const splitRef = (ref: string): [string, string] => {
  const m = ref.match(/^('(?:[^']|'')+'|[^[]+)\[(.+)\]$/);
  if (!m) throw new Error(`Not a Table[Column] reference: ${ref}`);
  return [unquote(m[1]), m[2]];
};
const asMap = (c: string | ColumnMap): ColumnMap => (typeof c === 'string' ? { to: c } : c);

/** Pieces of a query: code, or a complete string literal (quotes included). */
function segments(dax: string): { code: boolean; text: string }[] {
  const out: { code: boolean; text: string }[] = [];
  let i = 0;
  while (i < dax.length) {
    const q = dax.indexOf('"', i);
    if (q < 0) {
      out.push({ code: true, text: dax.slice(i) });
      break;
    }
    if (q > i) out.push({ code: true, text: dax.slice(i, q) });
    let j = q + 1;
    for (;;) {
      const e = dax.indexOf('"', j);
      if (e < 0) {
        j = dax.length;
        break;
      }
      if (dax[e + 1] === '"') j = e + 2;
      else {
        j = e + 1;
        break;
      }
    }
    out.push({ code: false, text: dax.slice(q, j) });
    i = j;
  }
  return out;
}

const COLUMN_REF = /('(?:[^']|'')+'|\b[A-Za-z_][A-Za-z0-9_]*)\[([^\]]+)\]/g;

export interface Translator {
  /** Canonical query → the profile model's query. */
  query(dax: string): string;
  /** Canonical bare names for a result column `Table[Col]` (several when canonical columns share a target). */
  resultNames(column: string): { name: string; value?: ValueKind }[];
  /** Converts one result value back to canonical. */
  resultValue(value: unknown, kind?: ValueKind): unknown;
}

export function createTranslator(p: ModelMapping): Translator {
  const tables = new Map(Object.entries(p.tables).map(([k, v]) => [lower(k), v]));
  const columns = new Map<string, ColumnMap>();
  // Target column (lower) → canonical bare names, in declaration order.
  const reverse = new Map<string, { name: string; value?: ValueKind }[]>();
  for (const [from, c] of Object.entries(p.columns)) {
    const [t, col] = splitRef(from);
    const m = asMap(c);
    columns.set(`${lower(t)}[${lower(col)}]`, m);
    const [tt, tc] = splitRef(m.to);
    const key = `${lower(tt)}[${lower(tc)}]`;
    reverse.set(key, [...(reverse.get(key) ?? []), { name: col, value: m.value }]);
  }
  const literals = new Map(Object.entries(p.literals));
  const reverseLiterals = new Map(Object.entries(p.literals).map(([k, v]) => [v, k]));
  const identity =
    !tables.size && !columns.size && !literals.size && !p.rewrites.length && !Object.keys(p.shimMeasures).length;

  const mapColumn = (table: string, col: string): string => {
    const t = unquote(table);
    const hit = columns.get(`${lower(t)}[${lower(col)}]`);
    if (hit) {
      const [tt, tc] = splitRef(hit.to);
      return `${tableRef(tt)}[${tc}]`;
    }
    const tt = tables.get(lower(t));
    return tt ? `${tableRef(tt)}[${col}]` : `${table}[${col}]`;
  };

  const mapCode = (code: string): string => {
    // Column refs first, protected by placeholders, so the bare-table pass can't re-match their table part.
    const held: string[] = [];
    let s = code.replace(COLUMN_REF, (_m, t: string, c: string) => {
      held.push(mapColumn(t, c));
      return `${held.length - 1}`;
    });
    s = s.replace(/('(?:[^']|'')+'|\b[A-Za-z_][A-Za-z0-9_]*\b)/g, (m) => {
      const tt = tables.get(lower(unquote(m)));
      return tt ? tableRef(tt) : m;
    });
    return s.replace(/(\d+)/g, (_m, i: string) => held[Number(i)]);
  };

  function translate(dax: string): string {
    if (identity) return dax;
    let s = dax;
    for (const [re, to] of p.rewrites) s = typeof to === 'string' ? s.replace(re, to) : s.replace(re, to as (m: string, ...g: string[]) => string);
    s = segments(s)
      .map((g) => {
        if (g.code) return mapCode(g.text);
        const inner = g.text.slice(1, -1).replace(/""/g, '"');
        const to = literals.get(inner);
        return to === undefined ? g.text : `"${to.replace(/"/g, '""')}"`;
      })
      .join('');
    s = dedupeGroupBy(s);
    return addShims(s, p);
  }

  return {
    query: translate,
    resultNames(column) {
      const m = column.match(/^(.*)\[(.+)\]$/);
      if (!m || identity) return [{ name: m ? m[2] : column }];
      const hits = reverse.get(`${lower(unquote(m[1]))}[${lower(m[2])}]`);
      return hits ?? [{ name: m[2] }];
    },
    resultValue(value, kind) {
      if (value === null || value === undefined || !kind) return value;
      if (kind === 'number') {
        const n = Number(value);
        return Number.isFinite(n) ? n : value;
      }
      return reverseLiterals.get(String(value)) ?? value;
    },
  };
}

/** Index of the parenthesis closing the one opened just before `start`, skipping string literals. */
function closingParen(s: string, start: number): number {
  let depth = 1;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"') {
      i++;
      while (i < s.length && !(s[i] === '"' && s[i + 1] !== '"')) i += s[i] === '"' ? 2 : 1;
    } else if (ch === '(') depth++;
    else if (ch === ')' && --depth === 0) return i;
  }
  return -1;
}

/** Top-level comma-separated arguments of an argument list. */
function splitArgs(s: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"') {
      i++;
      while (i < s.length && !(s[i] === '"' && s[i + 1] !== '"')) i += s[i] === '"' ? 2 : 1;
    } else if (ch === '(' || ch === '{') depth++;
    else if (ch === ')' || ch === '}') depth--;
    else if (ch === ',' && depth === 0) {
      args.push(s.slice(from, i));
      from = i + 1;
    }
  }
  args.push(s.slice(from));
  return args;
}

const PURE_COLUMN = /^\s*('(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_]*)\[[^\]]+\]\s*$/;

/**
 * Two canonical group-by columns can land on one target column (a key and its
 * name, when the model has no separate key). SUMMARIZECOLUMNS / SUMMARIZE
 * reject a repeated column, so later repeats are dropped; the result column
 * is copied back under every canonical name.
 */
export function dedupeGroupBy(dax: string): string {
  const re = /\b(SUMMARIZECOLUMNS|SUMMARIZE)\s*\(/gi;
  let out = '';
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(dax))) {
    const open = m.index + m[0].length;
    const close = closingParen(dax, open);
    if (close < 0) break;
    const inner = dedupeGroupBy(dax.slice(open, close));
    const seen = new Set<string>();
    const args = splitArgs(inner).filter((a) => {
      if (!PURE_COLUMN.test(a)) return true;
      const k = a.trim().toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    out += dax.slice(last, open) + args.join(',');
    last = close;
    re.lastIndex = close;
  }
  return out + dax.slice(last);
}

/** Adds a DEFINE MEASURE for each shim measure the query references (and doesn't define itself). */
function addShims(dax: string, p: ModelMapping): string {
  const code = segments(dax)
    .filter((g) => g.code)
    .map((g) => g.text)
    .join(' ');
  const needed = Object.entries(p.shimMeasures).filter(
    ([name]) =>
      code.toLowerCase().includes(`[${name.toLowerCase()}]`) &&
      !new RegExp(`MEASURE\\s+[^\\[]+\\[${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]`, 'i').test(code)
  );
  if (!needed.length) return dax;
  const defs = needed.map(([name, m]) => `  MEASURE ${tableRef(m.table)}[${name}] = ${m.expression}`).join('\n');
  const define = /^\s*DEFINE\b/i.exec(dax);
  return define ? `${dax.slice(0, define.index + define[0].length)}\n${defs}${dax.slice(define.index + define[0].length)}` : `DEFINE\n${defs}\n${dax}`;
}
