/**
 * Rule-based narrative panels: Executive
 * Insights, Questions for Leadership, What to Investigate and Executive
 * Commentary. Each panel appears only when its condition holds.
 */
import { expenses, growth, isSupport, margin, type Driver, type Pl, type Unit } from './calc';
import { mm, pf, pts, sdol, spct } from './format';
import { LINE } from './model';

export interface Panel {
  title: string;
  /** Plain text; **double asterisks** mark emphasis. */
  body: string;
  flag?: boolean;
}

export interface QuestionColumn {
  title: string;
  questions: string[];
}

const CAT_WORD = { opex: 'operating', mkt: 'marketing', ga: 'G&A' } as const;
const last = <T,>(s: T[]) => s[s.length - 1];
const span = (labels: string[]) => `${labels[0]} to ${last(labels)}`;
const grow = (s: number[]) => growth(s[0], last(s));
const m = (pl: Pl, k: keyof Pl, i: number) => margin(pl[k][i], pl.rev[i]);

function peakIndex(s: (number | null)[]): number {
  let best = 0;
  s.forEach((v, i) => {
    if (v !== null && (s[best] === null || v > (s[best] as number))) best = i;
  });
  return best;
}

/** P&L Analysis §07. `children` are the units one level beneath the scope; `leaves` its profit centers. */
export function executiveInsights(pl: Pl, labels: string[], drivers: Driver[], children: Unit[], leaves: Unit[]): Panel[] {
  const L = labels.length - 1;
  const out: Panel[] = [];
  const revG = grow(pl.rev);
  const eb0 = m(pl, 'ebitda', 0);
  const ebL = m(pl, 'ebitda', L);
  const gm0 = m(pl, 'gm', 0);
  const gmL = m(pl, 'gm', L);

  if (revG !== null && eb0 !== null && ebL !== null) {
    out.push({
      flag: ebL < eb0,
      title: ebL < eb0 ? 'Margin compression, not a revenue problem' : 'Margins held up with revenue',
      body:
        `Revenue ${revG >= 0 ? 'grew' : 'fell'} **${spct(revG)}** from ${span(labels)} while EBITDA margin moved **${pts(ebL - eb0)}** (${pf(eb0)} → ${pf(ebL)}). ` +
        (gm0 !== null && gmL !== null ? `Gross margin moved ${pts(gmL - gm0)}.` : ''),
    });
  }

  if (labels.length >= 4) {
    const pe = peakIndex(pl.ebitda);
    const pm = peakIndex(pl.ebitda.map((_, i) => m(pl, 'ebitda', i)));
    if (pe > 0 && pe < L) {
      const rise = pl.ebitda[pe] - pl.ebitda[0];
      const fall = pl.ebitda[L] - pl.ebitda[pe];
      const below = pl.ebitda[L] < pl.ebitda[0];
      out.push({
        flag: true,
        title: `${labels[pe]} was the peak, not the baseline`,
        body:
          `EBITDA climbed ${mm(Math.abs(rise))} from ${labels[0]} to ${labels[pe]}, then gave back ${mm(Math.abs(fall))} through ${labels[L]}. ` +
          (below
            ? `EBITDA now sits **below** its ${labels[0]} level (${mm(pl.ebitda[L])} vs ${mm(pl.ebitda[0])}).`
            : `EBITDA remains above ${labels[0]} but has surrendered ${pf(Math.abs(fall / (rise || 1)))} of the gain.`),
      });
    }
    if (pm !== pe && pm > 0) {
      out.push({
        title: 'Margin peaked separately from dollars',
        body: `EBITDA margin was highest in **${labels[pm]}** at ${pf(m(pl, 'ebitda', pm))}, while EBITDA dollars peaked in ${labels[pe]} — later dollar gains came on a thinner margin.`,
      });
    }
  }

  const costKeys = ['cogs', 'opex', 'mkt', 'ga', 'da'] as const;
  const fast = costKeys
    .map((k) => ({ k, g: grow(pl[k]), d: Math.abs(pl[k][L]) - Math.abs(pl[k][0]) }))
    .filter((x) => x.g !== null && revG !== null && x.g > revG)
    .sort((a, b) => b.g! - a.g!);
  if (fast.length) {
    out.push({
      flag: true,
      title: fast.length === costKeys.length ? 'Every major cost line outgrew revenue' : `${fast.length} of ${costKeys.length} cost lines outgrew revenue`,
      body:
        `Against revenue growth of ${spct(revG)}: ` +
        fast.map((x) => `${LINE[x.k].label.toLowerCase()} **${spct(x.g)}**`).join(', ') +
        `. Combined, these added ${sdol(fast.reduce((s, x) => s + x.d, 0))} of cost.`,
    });
  }

  const drv = [...drivers].sort((a, b) => b.delta - a.delta);
  if (drv.length && drv[0].delta > 0) {
    const next = drv.slice(1, 3).map((d) => `${d.name} (${mm(d.delta)})`).join(' and ');
    out.push({
      title: 'Largest single cost driver',
      body: `**${drv[0].name}** within ${CAT_WORD[drv[0].cat]} expense rose ${mm(drv[0].delta)} from ${span(labels)} — the largest unfavourable movement in the expense detail.${next ? ` Next: ${next}.` : ''}`,
    });
  }

  const totalD = pl.niat[L] - pl.niat[0];
  const kids = children
    .map((u) => ({ name: u.name, d: u.pl.niat[L] - u.pl.niat[0], ni: u.pl.niat[L], revG: grow(u.pl.rev) }))
    .filter((x) => Math.abs(x.d) > 1)
    .sort((a, b) => a.d - b.d);
  if (kids.length > 1) {
    const w = kids[0];
    if (w.d < 0) {
      out.push({
        flag: true,
        title: 'Largest profit deterioration by unit',
        body:
          `**${w.name}** net income fell ${mm(Math.abs(w.d))} to ${mm(w.ni)}` +
          (w.revG !== null ? ` on revenue ${w.revG >= 0 ? 'growth' : 'decline'} of ${pf(Math.abs(w.revG))}` : '') +
          (Math.abs(totalD) > 1 ? `. That is ${pf(Math.abs(w.d / totalD))} of the total net-income change in scope.` : '.'),
      });
    }
    const b = kids[kids.length - 1];
    if (b.d > 0) out.push({ title: 'Offsetting strength', body: `**${b.name}** improved net income ${mm(b.d)} to ${mm(b.ni)}, partially offsetting declines elsewhere.` });
  }

  const losses = leaves.filter((u) => !isSupport(u.pl) && u.pl.niat[L] < 0).sort((a, b) => a.pl.niat[L] - b.pl.niat[L]);
  if (losses.length) {
    out.push({
      flag: true,
      title: `${losses.length} revenue-bearing profit center${losses.length > 1 ? 's' : ''} lost money in ${labels[L]}`,
      body:
        `Combined net loss ${mm(losses.reduce((s, u) => s + u.pl.niat[L], 0))}. Largest: ` +
        losses.slice(0, 3).map((u) => `${u.name} (${mm(u.pl.niat[L])})`).join(', ') +
        '. These are candidates for operational review.',
    });
  }

  const active = (u: Unit, i: number) => Math.abs(u.pl.rev[i]) + Math.abs(expenses(u.pl)[i]) > 1;
  const news = leaves.filter((u) => !active(u, 0) && active(u, L));
  const gone = leaves.filter((u) => active(u, 0) && !active(u, L));
  if (news.length || gone.length) {
    out.push({
      title: 'Footprint changed during the window',
      body:
        (news.length
          ? `${news.length} profit center${news.length > 1 ? 's' : ''} appear only after ${labels[0]} (${news.slice(0, 4).map((u) => u.name).join(', ')}), contributing ${mm(news.reduce((s, u) => s + u.pl.rev[L], 0))} of ${labels[L]} revenue. `
          : '') +
        (gone.length ? `${gone.length} active in ${labels[0]} no longer report in ${labels[L]}. ` : '') +
        'Growth rates for affected units are not like-for-like.',
    });
  }
  return out;
}

/** P&L Analysis §08 (the report's trimmed set of two questions per column). */
export function leadershipQuestions(pl: Pl, labels: string[], children: Unit[]): QuestionColumn[] {
  const L = labels.length - 1;
  const revG = grow(pl.rev);
  const worst = children.map((u) => ({ name: u.name, d: u.pl.niat[L] - u.pl.niat[0] })).sort((a, b) => a.d - b.d)[0];
  const mkt0 = pl.rev[0] > 0 ? Math.abs(pl.mkt[0]) / pl.rev[0] : null;
  const mktL = pl.rev[L] > 0 ? Math.abs(pl.mkt[L]) / pl.rev[L] : null;
  return [
    {
      title: 'Operations',
      questions: [
        worst ? `${worst.name} net income moved ${sdol(worst.d)} from ${span(labels)} — what operationally changed, and what is being done about it?` : null,
        `Operating expense grew ${spct(grow(pl.opex))} against revenue growth of ${spct(revG)} — which of those costs are fixed, and what is the plan to re-align them?`,
      ].filter((q): q is string => !!q),
    },
    {
      title: 'Sales & pricing',
      questions: [
        `Revenue rose ${spct(revG)} while cost of sales rose ${spct(grow(pl.cogs))}. Are price increases keeping pace with input-cost inflation?`,
        `Marketing expense is ${pf(mktL)} of revenue, from ${pf(mkt0)} in ${labels[0]}. What incremental revenue has that spend produced?`,
      ],
    },
    {
      title: 'Finance & capital',
      questions: [
        `D&A rose ${spct(grow(pl.da))} to ${mm(Math.abs(pl.da[L]))}. What capital was deployed, and is it earning its cost?`,
        `Terminal contribution margin is ${pf(m(pl, 'tc', L))} versus ${pf(m(pl, 'tc', 0))} in ${labels[0]}. What is the target, and what bridges the gap?`,
      ],
    },
  ];
}

/** Expense Analysis "What to Investigate". */
export function investigate(pl: Pl, labels: string[], drivers: Driver[], children: Unit[]): Panel[] {
  const L = labels.length - 1;
  const revG = grow(pl.rev);
  const tot = expenses(pl);
  const costs = drivers.filter((d) => d.values[L] > 0 && d.values[0] >= 0);
  const out: Panel[] = [];

  const struct = costs.filter((d) => d.yearsUp === L && d.delta > 0).sort((a, b) => b.delta - a.delta);
  if (struct.length)
    out.push({
      flag: true,
      title: `${struct.length} cost line${struct.length > 1 ? 's' : ''} rose every single year`,
      body:
        `These climbed in all ${L} year-over-year steps, which makes them structural rather than timing: ` +
        struct.slice(0, 4).map((d) => `**${d.name}** (${sdol(d.delta)})`).join(', ') +
        `. Combined ${sdol(struct.reduce((s, d) => s + d.delta, 0))}.`,
    });

  const spikes = costs
    .filter((d) => {
      const mx = Math.max(...d.values);
      const i = d.values.indexOf(mx);
      return i > 0 && i < L && mx > d.values[L] * 1.35 && mx > 1e5;
    })
    .sort((a, b) => Math.max(...b.values) - Math.max(...a.values));
  if (spikes.length)
    out.push({
      title: `${spikes.length} line${spikes.length > 1 ? 's' : ''} spiked then receded`,
      body:
        spikes
          .slice(0, 3)
          .map((d) => `**${d.name}** peaked at ${mm(Math.max(...d.values))} in ${labels[d.values.indexOf(Math.max(...d.values))]} and is ${mm(d.values[L])} now`)
          .join('; ') + '. These look like timing or one-off events and should not be extrapolated.',
    });

  const fast = costs
    .filter((d) => d.values[0] > 5e5 && revG !== null && d.values[L] / d.values[0] - 1 > Math.max(revG, 0.01) * 3 && d.delta > 0)
    .sort((a, b) => b.delta - a.delta);
  if (fast.length)
    out.push({
      flag: true,
      title: 'Lines growing more than three times faster than revenue',
      body:
        fast.slice(0, 4).map((d) => `**${d.name}** ${spct(d.values[L] / d.values[0] - 1)}`).join(', ') +
        ` against revenue's ${spct(revG)}. Together they added ${sdol(fast.reduce((s, d) => s + d.delta, 0))}.`,
    });

  const kids = children.map((u) => ({ name: u.name, d: last(expenses(u.pl)) - expenses(u.pl)[0] })).sort((a, b) => b.d - a.d);
  const totD = tot[L] - tot[0];
  if (kids.length > 1 && kids[0].d > 0 && totD > 0) {
    const share = kids[0].d / totD;
    out.push({
      title: 'Concentration of the increase',
      body:
        `**${kids[0].name}** accounts for ${pf(share)} of the total expense increase. ` +
        (share > 0.5
          ? 'More than half the problem sits in one unit, so a targeted review there addresses most of it.'
          : 'The increase is spread across units, so a run-rate review across the business is more effective than a single deep dive.'),
    });
  }
  return out;
}

/** Expense Analysis "Executive Commentary". */
export function commentary(pl: Pl, labels: string[], drivers: Driver[]): Panel[] {
  const L = labels.length - 1;
  const revG = grow(pl.rev);
  const tot = expenses(pl);
  const expG = growth(tot[0], tot[L]);
  const cpd0 = pl.rev[0] > 0 ? tot[0] / pl.rev[0] : null;
  const cpdL = pl.rev[L] > 0 ? tot[L] / pl.rev[L] : null;
  const struct = drivers.filter((d) => d.values[L] > 0 && d.yearsUp === L && d.delta > 0);
  const revUpEvery = pl.rev.every((v, i) => i === 0 || v >= pl.rev[i - 1]);
  const faster = expG !== null && revG !== null && expG > revG;
  return [
    {
      title: faster ? 'The business grew; the cost base grew faster' : 'Expenses stayed in step with the business',
      body: `Revenue ${revG !== null && revG >= 0 ? 'rose' : 'fell'} ${spct(revG)} from ${span(labels)}${revUpEvery ? ' — every year, without a decline' : ''}. Expenses rose ${spct(expG)} over the same period.`,
    },
    {
      title: 'Where the compression sits',
      body: `Cost of sales grew ${spct(grow(pl.cogs))} against revenue's ${spct(revG)}, taking gross margin to ${pf(m(pl, 'gm', L))} (from ${pf(m(pl, 'gm', 0))}). Operating, marketing and G&A moved ${sdol(tot[L] - tot[0])}.`,
    },
    {
      title: struct.length ? 'It is structural, not timing' : 'No line rose every year',
      body:
        `${struct.length} expense line${struct.length === 1 ? '' : 's'} rose in all ${L} year-over-year steps. ` +
        (cpd0 !== null && cpdL !== null
          ? `Expense per revenue dollar moved ${pf(cpd0)} → ${pf(cpdL)}, a ${pts(cpdL - cpd0)} shift worth ${mm(Math.abs((cpdL - cpd0) * pl.rev[L]))} at current volume.`
          : ''),
    },
  ];
}

/** Expense Analysis "Questions for Leadership". */
export function expenseQuestions(pl: Pl, labels: string[], drivers: Driver[], children: Unit[]): QuestionColumn[] {
  const L = labels.length - 1;
  const tot = expenses(pl);
  const struct = drivers.filter((d) => d.values[L] > 0 && d.yearsUp === L && d.delta > 0).sort((a, b) => b.delta - a.delta);
  const totD = tot[L] - tot[0];
  const kids = children
    .map((u) => {
      const e = expenses(u.pl);
      return { name: u.name, d: e[L] - e[0], cpd: u.pl.rev[L] > 0 ? e[L] / u.pl.rev[L] : null };
    })
    .sort((a, b) => b.d - a.d);
  const cpd = (i: number) => (pl.rev[i] > 0 ? tot[i] / pl.rev[i] : null);
  const c0 = cpd(0);
  const cL = cpd(L);
  return [
    {
      title: 'Run-rate & structure',
      questions: [
        struct.length ? `${struct.slice(0, 2).map((d) => d.name).join(' and ')} rose in every one of the last ${L} years. What changes the run-rate rather than the single-year number?` : null,
        c0 !== null && cL !== null ? `Expenses per revenue dollar moved ${pts(cL - c0)} to ${pf(cL)}. What is the target, and by when?` : null,
      ].filter((q): q is string => !!q),
    },
    {
      title: 'Where to look first',
      questions: [
        kids.length && totD > 0 ? `${kids[0].name} contributed ${pf(kids[0].d / totD)} of the increase. Is that volume-driven or rate-driven?` : null,
        kids.length > 1 && kids[0].cpd !== null && kids[1].cpd !== null
          ? `${kids[0].name} spends ${pf(kids[0].cpd)} of revenue on expenses versus ${pf(kids[1].cpd)} at ${kids[1].name}. What explains the gap?`
          : null,
      ].filter((q): q is string => !!q),
    },
  ];
}
