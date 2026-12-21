/**
 * Pareto (80/20) view of a set of amounts: items largest first, each one's share and the running total, and the
 * "vital few" — the fewest items that together reach the threshold (80% by default). Beyond `maxBars`, the rest are
 * folded into a last "Other (n)" bar so the chart stays readable; the counts always refer to every item.
 */
export interface ParetoItem {
  label: string;
  /** Positive amount (a cost, a balance, an unfavourable variance). Items of 0 or less are left out. */
  value: number;
}

export interface ParetoBar extends ParetoItem {
  /** Share of the total, and the running total up to and including this bar (0–1). */
  share: number;
  cum: number;
  vital: boolean;
  /** For the folded tail: how many items it holds. */
  other?: number;
}

export interface Pareto {
  bars: ParetoBar[];
  total: number;
  /** Items counted (positive ones), and how many reach the threshold. */
  count: number;
  vital: number;
  threshold: number;
  /** The vital few, largest first (for commentary). */
  top: ParetoItem[];
  /** Every item counted, largest first. */
  items: ParetoItem[];
}

/** The most bars a chart draws, however many items it takes to reach the threshold. */
export const MAX_BARS = 24;

export function pareto(items: ParetoItem[], opts: { maxBars?: number; threshold?: number } = {}): Pareto {
  const maxBars = opts.maxBars ?? 12;
  const threshold = opts.threshold ?? 0.8;
  const sorted = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  const total = sorted.reduce((t, i) => t + i.value, 0);
  let cum = 0;
  let vital = 0;
  for (const i of sorted) {
    if (vital && cum / total >= threshold - 1e-9) break;
    cum += i.value;
    vital++;
  }
  // Enough bars to show where the running total crosses the threshold, up to MAX_BARS.
  const limit = Math.min(Math.max(maxBars, vital + 1), MAX_BARS);
  const keep = sorted.length > limit ? limit - 1 : sorted.length;
  const shown: (ParetoItem & { other?: number })[] = sorted.slice(0, keep);
  if (keep < sorted.length) {
    const rest = sorted.slice(keep);
    shown.push({ label: `Other (${rest.length})`, value: rest.reduce((t, i) => t + i.value, 0), other: rest.length });
  }
  let run = 0;
  const bars = shown.map((b, i) => {
    run += b.value;
    return { ...b, share: total ? b.value / total : 0, cum: total ? run / total : 0, vital: i < vital && !b.other };
  });
  return { bars, total, count: sorted.length, vital, threshold, top: sorted.slice(0, vital), items: sorted };
}

/** "A, B and C" — the first few names, then "and n more". */
export function nameList(names: string[], max = 3): string {
  const shown = names.slice(0, max);
  const more = names.length - shown.length;
  if (more > 0) return `${shown.join(', ')} and ${more} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : (shown[0] ?? '');
}

/** The smallest items that together come to less than `amount` (smallest first), e.g. to say a cut elsewhere outweighs them. */
export function tailBelow(p: Pareto, amount: number): ParetoItem[] {
  const out: ParetoItem[] = [];
  let sum = 0;
  for (const i of [...p.items].reverse()) {
    if (sum + i.value >= amount) break;
    sum += i.value;
    out.push(i);
  }
  return out;
}

/** The headline sentence: how few items make up how much. */
export function paretoHeadline(p: Pareto, noun: string): string {
  if (!p.count) return `No ${noun} to rank.`;
  const reach = p.top.reduce((t, i) => t + i.value, 0) / (p.total || 1);
  return `**${p.vital} of ${p.count}** ${noun} (${Math.round((p.vital / p.count) * 100)}% of the count) make up **${Math.round(reach * 100)}%** of the total: ${nameList(p.top.map((i) => i.label))}.`;
}
