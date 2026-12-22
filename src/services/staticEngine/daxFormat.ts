/**
 * DAX FORMAT(value, "…") for the custom numeric format strings the Finance Demo model's "… Display" and "… Label"
 * measures use (static build only; see bsDisplay.ts). Follows .NET custom numeric formats as the engine applies them:
 * - Up to three ";" sections: positive, negative, zero. A non-zero number that rounds to zero under its section
 *   takes the zero section; a negative number with no negative section gets a leading "-".
 * - "0" / "#" digit placeholders, "," between them groups thousands, "," right before the decimal point (or the end
 *   of the number) divides by 1,000 each, "%" multiplies by 100. Anything else is literal text.
 * - Rounding is half away from zero. An amount exactly on a half (x.50) can still show $1 off the model: the model
 *   sums the ledger's floating-point lines in its own order, so its total lands a hair either side of the half.
 * FORMAT(BLANK(), …) is the empty string.
 */

interface Section {
  prefix: string;
  suffix: string;
  decimals: number;
  group: boolean;
  scale: number;
  percent: boolean;
}

function parseSection(s: string): Section {
  const first = s.search(/[0#]/);
  if (first < 0) return { prefix: s, suffix: '', decimals: 0, group: false, scale: 1, percent: false };
  // The number pattern: placeholders, ",", "." and the placeholders after it.
  let end = first;
  while (end < s.length && /[0#,.]/.test(s[end])) end++;
  const pattern = s.slice(first, end);
  const prefix = s.slice(0, first);
  const suffix = s.slice(end);
  const dot = pattern.indexOf('.');
  const intPart = dot < 0 ? pattern : pattern.slice(0, dot);
  const fracPart = dot < 0 ? '' : pattern.slice(dot + 1);
  const trailing = intPart.match(/,+$/)?.[0].length ?? 0;
  const body = intPart.slice(0, intPart.length - trailing);
  return {
    prefix,
    suffix,
    decimals: fracPart.replace(/[^0#]/g, '').length,
    group: body.includes(','),
    scale: 1000 ** trailing,
    percent: (prefix + suffix).includes('%'),
  };
}

/** Half away from zero at `decimals` places (.NET's rounding for format strings). */
function round(x: number, decimals: number): number {
  const k = 10 ** decimals;
  const r = Math.round(Number((Math.abs(x) * k).toFixed(6))) / k;
  return x < 0 ? -r : r;
}

function render(abs: number, sec: Section): string {
  const fixed = abs.toFixed(sec.decimals);
  const [i, d] = fixed.split('.');
  const int = sec.group ? i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : i;
  return `${sec.prefix}${int}${d ? `.${d}` : ''}${sec.suffix}`;
}

export function daxFormat(value: number | null | undefined, format: string): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '';
  const parts = format.split(';').map(parseSection);
  const pos = parts[0];
  const neg = parts[1];
  const zero = parts[2];
  const scaled = (sec: Section) => (value * (sec.percent ? 100 : 1)) / sec.scale;
  if (value > 0) {
    const v = round(scaled(pos), pos.decimals);
    return v === 0 && zero ? render(0, zero) : render(v, pos);
  }
  if (value < 0) {
    const sec = neg ?? pos;
    const v = round(scaled(sec), sec.decimals);
    if (v === 0 && zero) return render(0, zero);
    return neg ? render(Math.abs(v), neg) : `-${render(Math.abs(v), pos)}`;
  }
  return render(0, zero ?? pos);
}
