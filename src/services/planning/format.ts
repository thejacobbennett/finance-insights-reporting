/**
 * Number display and cell-entry parsing for the planning grid. Amounts show
 * like the report matrices: negatives in parentheses.
 */

export type Unit = '1' | 'K' | 'M';

export const UNIT_SCALE: Record<Unit, number> = { '1': 1, K: 1e3, M: 1e6 };
export const UNIT_LABEL: Record<Unit, string> = { '1': '$', K: '$ thousands', M: '$ millions' };

/** 1,234,567 · 1,235 (K) · 1.2 (M); negatives in parentheses; "–" when missing. */
export function amount(v: number | null | undefined, unit: Unit = '1'): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  const x = v / UNIT_SCALE[unit];
  const digits = unit === 'M' ? 1 : 0;
  const s = Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const zero = Number(s.replace(/,/g, '')) === 0;
  if (zero) return unit === 'M' ? '0.0' : '0';
  return x < 0 ? `(${s})` : s;
}

/** $1.2M style, for chips and summaries. */
export function money(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  const a = Math.abs(v);
  const s = a >= 1e9 ? `$${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `$${(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `$${(a / 1e3).toFixed(1)}K` : `$${a.toFixed(0)}`;
  return v < 0 ? `(${s})` : s;
}

export function pct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  return `${(v * 100).toFixed(digits)}%`;
}

export function signedPct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(digits)}%`;
}

export type Entry = { kind: 'set' | 'pct' | 'delta'; value: number } | { error: string };

/**
 * Parses a cell entry. Plain numbers are in the grid's display unit; a k / m / b
 * suffix gives the scale explicitly.
 *
 * - `1500`, `1.5m`, `-40,000`, `(40,000)` → set the value
 * - `+10%`, `-5%`, `10%` → change by a percentage
 * - `+=250k`, `-=250k` → add or subtract an amount
 */
export function parseEntry(text: string, unit: Unit = '1'): Entry {
  let s = text.trim().replace(/[$\s,]/g, '').replace(/−/g, '-');
  if (!s) return { error: 'Enter a value.' };
  let kind: 'set' | 'pct' | 'delta' = 'set';
  let sign = 1;
  if (/^[+-]=/.test(s)) {
    kind = 'delta';
    sign = s[0] === '-' ? -1 : 1;
    s = s.slice(2);
  } else if (s.endsWith('%')) {
    kind = 'pct';
    s = s.slice(0, -1);
  }
  const paren = /^\((.*)\)$/.exec(s);
  if (paren) {
    s = paren[1];
    sign *= -1;
  }
  const m = /^([+-]?\d*\.?\d+)([kmb])?$/i.exec(s);
  if (!m) return { error: `“${text}” isn't a number. Try 1.5m, 250k, -40000, +10% or +=50k.` };
  let v = Number(m[1]) * sign;
  if (kind === 'pct') {
    if (m[2]) return { error: 'A percentage takes no k / m suffix.' };
    return { kind, value: v / 100 };
  }
  const scale = m[2] ? { k: 1e3, m: 1e6, b: 1e9 }[m[2].toLowerCase() as 'k' | 'm' | 'b'] : UNIT_SCALE[unit];
  v *= scale;
  return { kind, value: Math.round(v * 100) / 100 };
}

/**
 * One cell of the adjustment strip. In % mode a number is a % up or down ("5", "-3", "+2.5%");
 * in $ mode it is an amount to add or subtract ("250k", "-1.2m", "+40,000").
 */
export function parseStrip(text: string, mode: '%' | '$', unit: Unit): Exclude<Entry, { error: string }> | null {
  const t = text.trim();
  if (!t) return null;
  if (mode === '%') {
    const v = Number(t.replace(/%$/, '').replace(/^\+/, '').replace(/−/g, '-').replace(/,/g, ''));
    return Number.isFinite(v) ? { kind: 'pct', value: v / 100 } : null;
  }
  const e = parseEntry(t.replace(/^\+=|^-=/, (x) => (x[0] === '-' ? '-' : '')), unit);
  if ('error' in e || e.kind === 'pct') return null;
  return { kind: 'delta', value: e.value };
}

/** The value a cell editor opened with: the text shown and the exact number behind it. */
export interface CellStart {
  text: string;
  value: number;
}

/** The text a cell editor opens with: the current value in the grid's unit, without parentheses. */
export function editText(v: number, unit: Unit = '1'): string {
  const x = v / UNIT_SCALE[unit];
  return x.toLocaleString('en-US', { maximumFractionDigits: unit === 'M' ? 3 : 2, useGrouping: true });
}

const norm = (t: string) => t.trim().replace(/[$\s,]/g, '').replace(/[−–]/g, '-').replace(/×/g, '*').replace(/÷/g, '/');

/**
 * Evaluates `start` followed by a chain of operations (`+250k`, `-1.2m`, `*1.05`, `/12`, `+5%`, `-=50k`).
 * Amounts after + / − take the grid's unit (or a k / m / b suffix); factors after * / / are plain numbers
 * (`*105%` = ×1.05). A percentage after + / − changes everything to its left by that much (`+5%` = ×1.05),
 * as on a calculator. * and / bind tighter than + and −. Null when the text isn't such a chain.
 */
function evalChain(start: number, rest: string, unit: Unit): number | null {
  let sum = 0;
  let term = start;
  let s = rest.replace(/([+-])=/g, '$1');
  while (s) {
    const m = /^([+\-*/])(-?\d*\.?\d+)([kmb%]?)/i.exec(s);
    if (!m) return null;
    s = s.slice(m[0].length);
    const [, op, num, suffix] = m;
    const x = Number(num);
    const sfx = suffix.toLowerCase();
    if (op === '*' || op === '/') {
      if (sfx && sfx !== '%') return null;
      const f = sfx === '%' ? x / 100 : x;
      if (op === '/' && f === 0) return null;
      term = op === '*' ? term * f : term / f;
      continue;
    }
    const sign = op === '-' ? -1 : 1;
    if (sfx === '%') {
      // Relative to everything so far.
      term = (sum + term) * (1 + (sign * x) / 100);
      sum = 0;
      continue;
    }
    sum += term;
    term = sign * x * (sfx ? { k: 1e3, m: 1e6, b: 1e9 }[sfx as 'k' | 'm' | 'b'] : UNIT_SCALE[unit]);
  }
  return sum + term;
}

/**
 * A cell entry that may build on the value the editor opened with (`start`):
 *
 * - the opening value followed by operations — `1,250,000+250k`, `1,250,000*1.05`, `1,250,000+5%` — is a
 *   change to it: a pure factor becomes a % change, a pure addition a $ change, anything else a new value;
 * - operations alone — `*1.05`, `/2` — apply to the opening value the same way;
 * - otherwise as {@link parseEntry} (`30m`, `+5%`, `+=250k`), or a plain sum such as `1.2m+300k`.
 *
 * `result` is the cell's value after the entry (for a live preview), when it can be known.
 */
export function evalCell(text: string, unit: Unit = '1', start?: CellStart): { entry: Entry; result?: number } {
  const t = norm(text);
  if (!t) return { entry: { error: 'Enter a value.' } };
  const from = start ? norm(start.text) : '';
  // Operations after the opening value (or "*" / "/" alone) build on it; "0" then ".5" is just a new number.
  const after = from && t.startsWith(from) ? t.slice(from.length) : null;
  const relative = !start ? null : after !== null && (after === '' || /^[+\-*/]/.test(after)) ? after : /^[*/]/.test(t) ? t : null;
  if (start && relative !== null) {
    if (!relative) return { entry: { kind: 'set', value: start.value }, result: start.value };
    const f = (c: number) => evalChain(c, relative, unit);
    const at = f(start.value);
    if (at === null) return { entry: { error: `“${text}” isn't a calculation the grid understands. Try 1,250,000+250k, *1.05 or +5%.` } };
    const b = f(0)!;
    const a = f(1)! - b;
    const round = (v: number) => Math.round(v * 100) / 100;
    if (Math.abs(b) < 1e-9) return { entry: { kind: 'pct', value: a - 1 }, result: round(at) };
    if (Math.abs(a - 1) < 1e-12) return { entry: { kind: 'delta', value: round(b) }, result: round(at) };
    return { entry: { kind: 'set', value: round(at) }, result: round(at) };
  }
  const e = parseEntry(text, unit);
  if (!('error' in e)) {
    const result = !start ? (e.kind === 'set' ? e.value : undefined) : e.kind === 'set' ? e.value : e.kind === 'pct' ? start.value * (1 + e.value) : start.value + e.value;
    return { entry: e, result: result === undefined ? undefined : Math.round(result * 100) / 100 };
  }
  // A plain calculation: "1.2m+300k", "100k*12".
  const head = /^([+-]?\d*\.?\d+)([kmb]?)/i.exec(t);
  if (head && head[0].length < t.length) {
    const v = Number(head[1]) * (head[2] ? { k: 1e3, m: 1e6, b: 1e9 }[head[2].toLowerCase() as 'k' | 'm' | 'b'] : UNIT_SCALE[unit]);
    const r = evalChain(v, t.slice(head[0].length), unit);
    if (r !== null) return { entry: { kind: 'set', value: Math.round(r * 100) / 100 }, result: Math.round(r * 100) / 100 };
  }
  return { entry: e };
}
