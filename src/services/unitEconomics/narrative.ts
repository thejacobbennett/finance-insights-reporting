/**
 * Rule-based text for the Unit Economics page: the key findings (the briefing's three columns) and the
 * figures the Insights panel is given. **text** renders bold.
 */
import { mm, pf } from '../analysis/format';

import {
  costPerUnit,
  profitPerUnit,
  fit,
  monthProfit,
  opportunity,
  perUnitOf,
  revPerUnit,
  seasonality,
  yearMonths,
  type Month,
  type UnitData,
} from './calc';
import { compact, perUnit, perUnitDelta } from './format';
import { linesOf, SEGMENT_NAME, UNITS, type VolumeUnit } from './model';

export interface NarrativeInput {
  d: UnitData;
  L: number;
  labels: string[];
  unit: VolumeUnit;
  months: Month[];
  monthYears: number[];
}

export interface Finding {
  text: string;
  /** The tab that shows it. */
  tab: string;
}

export interface FindingColumn {
  title: string;
  tone: 'ink' | 'blue' | 'red';
  items: Finding[];
}

const short = (pc: string) => pc.replace(/^P\d+\s+/, '');

export function findings({ d, L, labels, unit, months, monthYears }: NarrativeInput): FindingColumn[] {
  const u = UNITS[unit];
  const pu = (v: number | null) => perUnit(v, unit);
  const P = d.profit;
  const e = d.scope[L];
  const first = Math.max(0, L - 2);
  const a = d.scope[first];

  // What is happening
  const happening: Finding[] = [
    {
      text: `${labels[L]}: **${compact(e.volume)} ${u.plural}** sold by ${e.pcs} profit centers, **${mm(e.rev)}** revenue and **${mm(e.profit)}** ${P.text}: **${pu(profitPerUnit(e))} a ${u.singular}**.`,
      tab: 'Summary',
    },
  ];
  const ea = profitPerUnit(a);
  const eb = profitPerUnit(e);
  if (first < L && ea !== null && eb !== null) {
    const moves = linesOf(P).map((c) => ({ c, d: (perUnitOf(e, e.cost[c.key]) ?? 0) - (perUnitOf(a, a.cost[c.key]) ?? 0) })).sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
    const rev = (revPerUnit(e) ?? 0) - (revPerUnit(a) ?? 0);
    const cost = (costPerUnit(e) ?? 0) - (costPerUnit(a) ?? 0);
    happening.push({
      text: `${P.label} per ${u.singular} ${eb >= ea ? 'rose' : 'fell'} from **${pu(ea)}** (${labels[first]}) to **${pu(eb)}** (${labels[L]}): revenue per ${u.singular} ${perUnitDelta(rev, unit)}, ${P.costText} ${perUnitDelta(cost, unit)}, the largest move in ${moves[0].c.label.toLowerCase()} (${perUnitDelta(moves[0].d, unit)}).`,
      tab: 'Performance',
    });
  }
  const last = yearMonths(months, monthYears[monthYears.length - 1]);
  const pts = last.filter((m): m is Month => m !== null && m.vol[unit] > 0);
  const f = fit(pts.map((m) => ({ x: m.vol[unit], y: monthProfit(m, P) })));
  const s = seasonality(last, unit, P);
  if (f && f.r > 0.6 && f.breakEven && f.breakEven > 0) {
    const losing = pts.filter((m) => monthProfit(m, P) < 0).length;
    happening.push({
      text: `${P.label} follows ${u.plural} (r = ${f.r.toFixed(2)}): months under **~${compact(f.breakEven)} ${u.plural}** lose money (${losing} of ${pts.length} months in FY${String(monthYears[monthYears.length - 1]).slice(2)}); each extra ${u.singular} adds about ${pu(f.slope)}.`,
      tab: 'Performance',
    });
  } else if (s) {
    const eRow = s.rows.find((r) => r.key === 'profit')!;
    happening.push({ text: `A typical peak month earns **${mm(eRow.peakAvg)}** ${P.text}; a typical off-season month **${mm(eRow.offAvg)}**.`, tab: 'Cost to Serve' });
  }

  // How the profit centers compare
  const ranked = d.peers
    .map((p) => ({ p, v: profitPerUnit(p.e) }))
    .filter((x): x is { p: (typeof d.peers)[number]; v: number } => x.v !== null)
    .sort((x, y) => y.v - x.v);
  const compare: Finding[] = [];
  if (ranked.length > 1) {
    const losers = ranked.filter((x) => x.v < 0).length;
    compare.push({
      text: `${P.label} per ${u.singular} runs from **${pu(ranked[ranked.length - 1].v)}** (${short(ranked[ranked.length - 1].p.pc)}) to **${pu(ranked[0].v)}** (${short(ranked[0].p.pc)}) across ${ranked.length} profit centers${losers ? `; **${losers}** lose money` : ''}.`,
      tab: 'Profit Centers',
    });
  }
  const share = e.rev > 0 ? e.costTotal / e.rev : null;
  const shareA = a.rev > 0 ? a.costTotal / a.rev : null;
  const biggest = linesOf(P).filter((c) => c.key !== 'cogs').sort((x, y) => e.cost[y.key] - e.cost[x.key])[0];
  compare.push({
    text: `${P.costLabel} takes **${pf(share)}** of revenue (${labels[first]}: ${pf(shareA)})${biggest ? `; after cost of sales the largest line is ${biggest.label.toLowerCase()} at **${pu(perUnitOf(e, e.cost[biggest.key]))} a ${u.singular}** (${mm(e.cost[biggest.key])})` : ''}.`,
    tab: 'Cost to Serve',
  });
  const lineCount = linesOf(P).length;
  if (s && lineCount > 1) {
    const flat = s.rows.filter((r) => r.kind === 'Flat all year').length;
    compare.push({
      text: `${flat} of the ${lineCount} cost lines stay flat through the year while revenue swings ${pf(s.rows[0].change, 0)} between the peak and off-season months: the fixed base is carried by the peak months.`,
      tab: 'Cost to Serve',
    });
  }

  // Where the largest gaps are
  const levers = opportunity(d).levers.filter((l) => l.value > 0);
  const total = levers.reduce((t, l) => t + l.value, 0);
  const gaps: Finding[] = [];
  if (levers.length) {
    const top = levers.slice(0, 2);
    gaps.push({
      text: `${top.map((l) => `${l.label} (~${mm(l.value)})`).join(' and ')} are **${pf(top.reduce((t, l) => t + l.value, 0) / (total || 1), 0)}** of the measured cost gap to the profit centers’ best quartile.`,
      tab: 'Opportunity',
    });
    if (levers.length > 2) gaps.push({ text: `The rest: ${levers.slice(2).map((l) => `${l.label.toLowerCase()} (~${mm(l.value)})`).join('; ')}.`, tab: 'Opportunity' });
    gaps.push({
      text: `Together **~${mm(total)} a year**: ${P.text} per ${u.singular} ${pu(eb)} → **~${pu(eb !== null && e.volume > 0 ? eb + total / e.volume : null)}**.`,
      tab: 'Opportunity',
    });
  } else {
    gaps.push({ text: 'Every profit center in scope is at or better than the best quartile on the four cost lines sized.', tab: 'Opportunity' });
  }

  return [
    { title: 'What is happening in the business?', tone: 'ink', items: happening },
    { title: 'How do the profit centers compare?', tone: 'blue', items: compare },
    { title: 'Where are the largest gaps?', tone: 'red', items: gaps },
  ];
}

/** The page's figures for the Insights panel. */
export function unitContext(v: NarrativeInput, companyText: string, pcText: string): string {
  const { d, labels, unit } = v;
  const u = UNITS[unit];
  const P = d.profit;
  const lines = [
    `Page: Unit Economics (${SEGMENT_NAME} segment): revenue, ${P.costText} and ${P.text} per ${u.singular} by profit center.`,
    companyText,
    pcText,
    ...labels.map((l, i) => {
      const e = d.scope[i];
      return `${l}: ${e.pcs} profit centers, ${compact(e.volume)} ${u.plural}, revenue ${mm(e.rev)}, ${P.text} ${mm(e.profit)}, revenue/${u.abbr} ${perUnit(revPerUnit(e), unit)}, ${P.costText}/${u.abbr} ${perUnit(costPerUnit(e), unit)}, ${P.text}/${u.abbr} ${perUnit(profitPerUnit(e), unit)}.`;
    }),
    ...findings(v).flatMap((c) => c.items.map((i) => i.text.replace(/\*\*/g, ''))),
  ];
  return lines.filter(Boolean).join('\n');
}
