import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';

import { useWorkflow } from '@/hooks/useWorkflow';
import { type WorkflowRole } from '@/services/planning/workflow';

/**
 * Coach marks for each Budget Builder page: the page dims and every labelled control gets a short note (orange
 * title, white text) placed in open space, with a curved arrow pointing at it — all at once, like a camera app's
 * first-run overlay. Opens by itself on someone's first visit to a page (remembered per page and browser) and from
 * the header's "How it works" button. Clicking anywhere closes it and passes the click through.
 *
 * The guide follows what's on screen: targets are found on the page by `data-tour`, aria-label or visible text, and
 * any element can carry its own note (`data-guide-title` / `data-guide-text`), so a section that is expanded,
 * collapsed, added or removed as the budget moves along gets (or loses) its note. A target that isn't on the page
 * is skipped, and while the guide is open it re-places itself whenever the page changes.
 */

type Find = () => Element | null | undefined;
interface Mark {
  find: Find;
  /** The heading; a function reads the page (e.g. which step it is) when the guide is placed. */
  title: string | (() => string);
  /** The note; a function reads the target (e.g. its current state) when the guide is placed. */
  text: string | ((el: Element) => string);
  /** Shown only when this holds (e.g. a stage of the budget). */
  when?: () => boolean;
  /** Preferred label spot from the target's box (tried first), e.g. the open space inside a card. */
  at?: (r: DOMRect) => { x: number; y: number };
  /** Exactly where the arrow points, from the target's box (instead of its nearest edge). */
  point?: (r: DOMRect) => { x: number; y: number };
  /** The note may sit inside its own target (its open space), e.g. a card with room in the middle. */
  inside?: boolean;
  /** Which side of the label the arrow leaves from (default: the side facing the target). */
  from?: 'left' | 'right' | 'top' | 'bottom';
}

const byTour = (id: string): Find => () => document.querySelector(`[data-tour="${id}"]`);
const byLabel = (label: string): Find => () => document.querySelector(`[aria-label="${label}"]`);
/** The first element whose aria-label starts with this (e.g. the first GL group's "Hide the … lines" button). */
const byLabelStart = (label: string): Find => () => document.querySelector(`main [aria-label^="${label}"]`)?.closest('tr') ?? null;
/** The nearest section (or the element) holding a heading / button / label with this text. */
const byText =
  (text: string, within = 'main'): Find =>
  () => {
    const root = document.querySelector(within) ?? document.body;
    const el = [...root.querySelectorAll('h1, h2, h3, p, button, a, label, span, th')].find((e) => e.textContent?.trim().startsWith(text));
    return el?.closest('section') ?? el;
  };

/**
 * What each step's page is for, for its step bar's note: titled with the step, saying what you actually do here.
 * Keyed by route (on-screen entry pages included).
 */
const STEP_NOTES: Record<string, { title: string; text: string }> = {
  '/planning/drivers': {
    title: 'Volume & Price: what to do here',
    text: 'Sales uploads volume and price files (or enters them on Sales Projections). A lead clears the exceptions and publishes the set plans use for revenue.',
  },
  '/planning/sales-projections': {
    title: 'Sales Projections: what to do here',
    text: 'Enter volume and price by plant and product for each month, then Submit to add them to this year’s volume file and price deck.',
  },
  '/planning/opex': {
    title: 'OpEx Files: what to do here',
    text: 'A lead generates the template (last 12 months × escalator). Owners fill it in by file or on screen; then apply it to the master plans.',
  },
  '/planning/opex-submissions': {
    title: 'OpEx Submissions: what to do here',
    text: 'Enter each of your profit centers’ operating expenses by month — history is beside them — and Submit each one when it’s right.',
  },
  '/planning/budget-lines': {
    title: 'Budget Lines: what to do here',
    text: 'Pick a profit center and change its full P&L as its master has it. Saved to the master at once and kept as a version; revenue and cost of sales changes are noted as overrides.',
  },
  '/planning/opex-lines': {
    title: 'OpEx on screen: what to do here',
    text: 'Every profit center’s operating expenses with an escalator per GL. Changes save into the cycle’s OpEx load as you go.',
  },
  '/planning/depreciation': {
    title: 'Depreciation: what to do here',
    text: 'Load SAP’s depreciation projection (CSV), check the asset schedule, then apply it to the master plans’ D&A.',
  },
  '/planning/builder': {
    title: 'Master Plans: what to do here',
    text: 'Build each area’s master from a starting basis plus the inputs, hand out its profit centers, and rebuild when inputs change.',
  },
  '/planning/contribute': {
    title: 'My Profit Centers: what to do here',
    text: 'Plan each profit center assigned to you, check its revenue, and submit it to its master. Returned ones come back here.',
  },
  '/planning/submitted': {
    title: 'Review & Approve: what to do here',
    text: 'Check each submitted profit center against the validation summary, then accept it into the master or return it with a note.',
  },
  '/planning/consolidated': {
    title: 'Roll-ups: what to do here',
    text: 'See the masters rolled up by company, division, plant or region, compare versions, and sign off when the totals are right.',
  },
  '/planning/sap-export': {
    title: 'SAP Export: what to do here',
    text: 'Once masters are approved, download the upload file in accounting’s layout (PC × GL, Jul–Jun, whole dollars).',
  },
};
const stepNote = () => STEP_NOTES[window.location.pathname];

/** The option picked in a tab bar or switch (role tablist / group), by its aria-label: its text, e.g. "Uploads". */
const pickedEl = (group: Element) => group.querySelector('[aria-selected="true"], [aria-pressed="true"]');

/**
 * What each option of a page's switches means, keyed by the switch's aria-label then the option's text. A switch not
 * listed here still gets a note: the picked option's own tooltip, or a plain "showing …".
 */
const OPTION_NOTES: Record<string, Record<string, string>> = {
  'Volume & Price': {
    'Review & publish': 'Pick a volume file and price deck, clear the exceptions, then publish them as the set the masters use.',
    Uploads: 'Load this year’s volume file or price deck (from Sales) and see every file loaded.',
    'Product map': 'Each product code with its unit and gallons per unit. Planning leads keep it.',
  },
  View: {
    Annual: 'One figure per GL for the year, spread like the last 12 months. Switch to Monthly to set months.',
    Monthly: 'Jul–Jun, month by month. Switch to Annual to enter one figure per GL.',
  },
  File: {
    Volume: 'Loading a volume file (tons / gallons by plant and month).',
    Price: 'Loading a price deck ($ per unit by plant and month).',
  },
};

/** A note on every switch on the page, saying what the picked option shows (and that the others are a click away). */
function optionMarks(): Mark[] {
  return [...document.querySelectorAll<HTMLElement>('main [role="group"][aria-label], [role="tablist"][aria-label]')]
    .filter((g) => g.offsetParent !== null && g.querySelector('[aria-selected], [aria-pressed]'))
    .map((g) => {
      const label = g.getAttribute('aria-label') ?? '';
      return {
        find: () => g,
        title: () => {
          const p = pickedEl(g)?.textContent?.trim();
          return p ? `${label}: ${p}` : label;
        },
        text: () => {
          const el = pickedEl(g);
          const p = el?.textContent?.trim() ?? '';
          return OPTION_NOTES[label]?.[p] ?? el?.getAttribute('title') ?? (p ? `Showing ${p}. Click another option to switch.` : 'Click an option to switch.');
        },
      };
    });
}

/** Shown on every Budget Builder page that has steps. */
const COMMON: Mark[] = [
  { find: byTour('steps'), title: 'The steps', text: 'The whole budget, top to bottom. Click any step to open it.' },
  {
    find: byLabel('Budget workflow'),
    title: () => stepNote()?.title ?? 'Where this step stands',
    text: () => stepNote()?.text ?? 'What this step needs, whose move it is, and Back / Continue to the next step.',
  },
  { find: byLabel('Next step'), title: 'Next up', text: 'Shows when this step is done, with a button to what comes next.' },
];

const GUIDES: Record<string, Mark[]> = {
  '/planning': [
    { find: byTour('steps'), title: 'The steps', text: 'The budget, start to finish. Inputs first (any order), then masters, profit centers, review, roll-ups, SAP.' },
    // Placed by the layout like every other note (its old fixed spot and arrow ends led its arrow onto another label).
    {
      find: byTour('getting-started'),
      title: 'Initial setup',
      text: 'One-time setup: leads, a cycle, its deadlines. Done items stay clickable to review or change.',
      // In the card's open middle (between its title and its checklist), pointing at the title on the left.
      at: (r) => ({ x: r.left + r.width * 0.5 - LABEL_W / 2, y: r.top + 6 }),
      point: (r) => ({ x: r.left + Math.min(260, r.width * 0.3), y: r.top + 26 }),
      inside: true,
    },
    { find: byTour('up-next'), title: 'Up next', text: 'The one thing that needs you now. Start here each visit.' },
    { find: byTour('inputs'), title: 'Inputs', text: 'Volume & price, OpEx and depreciation, in any order, each with its status and due date.' },
    { find: byTour('todo'), title: 'Your to-do list', text: 'Everything on your plate, boxed by section, with due dates.' },
    { find: byTour('dates'), title: 'Key dates', text: 'When each step is due. Set in the cycle’s settings on Planning Cycles.' },
    { find: byTour('masters'), title: 'Master plans', text: 'Each master and how many profit centers have submitted.' },
    { find: byTour('progress'), title: 'Progress', text: 'The whole budget at a glance; stays at the top. Click a section to go to it.' },
    { find: byTour('options'), title: 'Options', text: 'Switch cycle, preview another role, refresh, settings.' },
  ],
  '/planning/cycles': [
    { find: byLabel('Next step'), title: 'What to do next', text: (el) => el.querySelector('p')?.textContent?.trim() || 'Setup in order: leads, then a cycle, then the inputs.' },
    { find: byText('Planning leads'), title: 'Planning leads', text: 'Who runs the budget, for everything or one segment, group, company or profit centers.' },
    { find: byTour('pc-assignments'), title: 'Profit center assignments', text: 'Who enters or reviews which profit centers of each master. + Assign profit centers to add someone.' },
    { find: byText('Cycles'), title: 'Cycles', text: 'One budget or plan round: what it covers, its due dates. Close it to lock it.' },
  ],
  // Notes for every tab; only the open tab's targets are on the page, so the guide follows the tab (and redraws when
  // it changes). The tab bar's own note comes from optionMarks.
  '/planning/drivers': [
    ...COMMON,
    // Product map
    { find: byText('Product map'), title: 'Product map', text: 'Add or edit products; inactive ones are left out of uploads.', when: () => new URLSearchParams(window.location.search).get('tab') === 'products' },
    // Uploads
    { find: byText('Upload a file'), title: 'Upload a file', text: 'Volume or price, the fiscal year, then the file. Check the preview, then Save.' },
    { find: byText('Uploaded files'), title: 'Uploaded files', text: 'Every file loaded, newest first. Open one to see its rows.' },
    // Review & publish
    { find: byLabel('Volume file'), title: 'Files to review', text: 'Pick the volume file and price deck to check together.' },
    { find: byText('Exceptions'), title: 'Exceptions', text: 'Rows that look off against last year. Clear or explain them before publishing.' },
    { find: byText('Publish as a basis option'), title: 'Publish', text: 'Name the set and publish it; masters take their revenue from it.' },
    { find: byText('Revenue bridge'), title: 'Revenue bridge', text: 'What moves revenue from last year: volume, price and mix.' },
    { find: byText('Published driver sets'), title: 'Published sets', text: 'Sets published before; the latest is what masters use.' },
  ],
  '/planning/sales-projections': [
    ...COMMON,
    { find: byLabel('Product'), title: 'Product tabs', text: 'Emulsion in gallons; asphalt and polymer in tons.' },
    { find: byText('Company', 'main section'), title: 'Filter', text: 'Pick the company and plant, then Filter.' },
    { find: byText('✈ Submit Projections'), title: 'Submit', text: 'Saves to this year’s volume file and price deck.' },
    { find: byText('Add a row'), title: 'Add a row', text: 'A plant and material that isn’t on the grid yet.' },
  ],
  '/planning/opex': [
    ...COMMON,
    { find: byText('Generate template'), title: 'Template', text: 'Pre-filled from the last 12 months × escalator, by month.' },
    { find: byText('Upload filled template'), title: 'Upload', text: 'Changed months need a reason; checked before loading.' },
    { find: byText('Or enter on screen'), title: 'On screen', text: 'OpEx on screen: the same numbers, typed in.' },
    { find: byText('Apply to master plans'), title: 'Apply', text: 'Puts the load into each master and recalculates.' },
  ],
  '/planning/opex-lines': [
    ...COMMON,
    { find: byText('Profit Center'), title: 'Pick a profit center', text: 'Company, plant and profit center, then Filter.' },
    { find: byText('Budget Entry'), title: 'Budget entry', text: 'Three years and TTM for reference, the escalator, then Jul–Jun. Changed months need a reason.' },
    { find: byLabelStart('Hide the'), title: 'GL groups', text: 'Group totals; − / + hides or shows its lines.' },
    { find: byText('Tab away from a cell'), title: 'Auto-save', text: 'Leaving a cell saves it into the cycle’s OpEx load.' },
  ],
  '/planning/budget-lines': [...COMMON],
  '/planning/opex-submissions': [
    ...COMMON,
    { find: byText('Profit Center'), title: 'Your profit centers', text: 'Only the ones assigned to you. Pick one, then Filter.' },
    { find: byText('OpEx Budget'), title: 'Operating expenses', text: 'Three years and TTM for reference, then Jul–Jun. Changed months need a reason.' },
    { find: byLabelStart('Hide the'), title: 'GL groups', text: 'Group totals; − / + hides or shows its lines.' },
    {
      find: byText('✈ Submit'),
      title: 'Submit',
      text: () => (document.querySelector('main')?.textContent?.includes('Submitted ') ? 'Already submitted; submit again after changes.' : 'Saves and marks this profit center submitted.'),
    },
  ],
  '/planning/depreciation': [
    ...COMMON,
    { find: byText('Choose file'), title: 'Load the SAP export', text: 'Save the SAP sheet as CSV and choose it.' },
    { find: byText('Apply to master plans'), title: 'Apply', text: 'Sets each master’s D&A from the load.' },
    { find: byText('Depreciation schedule'), title: 'Schedule', text: 'Asset by asset, with class and cost-center totals.' },
  ],
  '/planning/builder': [...COMMON],
  '/planning/contribute': [...COMMON],
  '/planning/submitted': [...COMMON],
  '/planning/consolidated': [...COMMON],
  '/planning/sap-export': [...COMMON, { find: byText('Download CSV'), title: 'Download', text: 'Accounting’s layout: PC × GL, Jul–Jun, whole dollars.' }],
  '/planning/regions': [
    { find: byText('Download table'), title: 'The mapping', text: 'Download, fill in regions, upload it back.' },
    { find: byText('masters rolled up', 'main'), title: 'Roll-up', text: 'The cycle’s masters by division, plant or region.' },
  ],
};

/** Who does what, shown on Home. */
const PATHS: { role: WorkflowRole; who: string; steps: string }[] = [
  { role: 'admin', who: 'Planning leads & approvers', steps: 'Cycle → collect and load inputs → masters → review → roll-ups → SAP' },
  { role: 'contributor', who: 'Profit center owners', steps: 'Plan the profit centers assigned to you → submit' },
  { role: 'viewer', who: 'Viewers', steps: 'See the roll-ups, read-only' },
];

export const hasGuide = (path: string) => !!GUIDES[path];

/**
 * Notes carried by the page itself: every visible element with `data-guide-title` (and `data-guide-text`), unless
 * the page's list already points at it. A section that's shown, expanded or added brings its note along.
 */
function pageMarks(listed: Mark[]): Mark[] {
  const taken = new Set(listed.map((m) => m.find()).filter(Boolean));
  return [...document.querySelectorAll<HTMLElement>('main [data-guide-title]')]
    .filter((el) => !taken.has(el) && el.offsetParent !== null)
    .map((el) => ({ find: () => el, title: el.dataset.guideTitle ?? '', text: el.dataset.guideText ?? '' }));
}

// ---------------------------------------------------------------------------
// Open / closed, shared by the header button and the overlay
// ---------------------------------------------------------------------------

const seenKey = (path: string) => `bb.guideSeen:${path}`;
let open = false;
const listeners = new Set<() => void>();
export const setGuideOpen = (v: boolean, path = window.location.pathname) => {
  open = v;
  if (!v)
    try {
      localStorage.setItem(seenKey(path), '1');
    } catch {
      /* ignore */
    }
  listeners.forEach((l) => l());
};
export const useGuideOpen = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => open
  );

/** The header button. */
export function GuideButton() {
  const on = useGuideOpen();
  return (
    <button
      type="button"
      aria-pressed={on}
      data-tour-toggle
      aria-label={on ? 'Hide the guide' : 'How this page works'}
      title={on ? 'Hide the guide' : 'How this page works'}
      onClick={() => setGuideOpen(!on)}
      // Icon only, matching the light/dark switch beside it.
      className={`relative z-[201] h-8 w-8 shrink-0 grid place-items-center rounded-md ${on ? 'bg-[#FFA51F] text-[#1A1A1A]' : 'text-gray-600 hover:bg-soft hover:text-ink'}`}
    >
      {/* A question mark in a circle. */}
      <svg viewBox="0 0 16 16" aria-hidden className="w-[18px] h-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <circle cx="8" cy="8" r="6.5" />
        <path d="M6.2 6.2a1.9 1.9 0 1 1 2.6 1.7c-.5.2-.8.6-.8 1.1v.4" />
        <circle cx="8" cy="11.6" r=".4" fill="currentColor" />
      </svg>
    </button>
  );
}

// ---------------------------------------------------------------------------
// The overlay
// ---------------------------------------------------------------------------

const LABEL_W = 184;
const OFFSET = 56;

/** A mark as shown: its note resolved to text. */
type ShownMark = Omit<Mark, 'text' | 'title'> & { title: string; text: string };

interface Placed {
  mark: ShownMark;
  r: DOMRect;
  x: number;
  y: number;
  /** The label's drawn height (estimated from its text, and used when drawing so layout and screen agree). */
  h: number;
  /** Arrow: from the label to the target. */
  from: { x: number; y: number };
  to: { x: number; y: number };
  /** Drawn straight (shortened to stop before another label). */
  straight?: boolean;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A label's drawn height from its text: padding + title (wraps past ~24 characters) + ~29 characters per text line. */
const labelHeight = (title: string, text: string) => 18 + 16 * Math.ceil(title.length / 24) + 15 * Math.max(1, Math.ceil(text.length / 29));

/** Space kept between a label and anything else (another label, an arrow). */
const GAP = 24;
/** An arrow ending this close to another label reads as pointing at it. */
const NEAR = 60;

const inBox = (b: Box, x: number, y: number, pad = 0) => x > b.x - pad && x < b.x + b.w + pad && y > b.y - pad && y < b.y + b.h + pad;
const boxesMeet = (a: Box, b: Box, pad = 0) => a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
/** The curve's control point, exactly as drawn: pushed sideways from the straight line (none when straight). */
const controlOf = (a: { x: number; y: number }, b: { x: number; y: number }, straight?: boolean) => {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  return straight ? { x: mx, y: my } : { x: mx - (b.y - a.y) * 0.25, y: my + (b.x - a.x) * 0.25 };
};
/** Points along the arrow as it's drawn (the quadratic curve, or the straight line). */
const arrowPoints = (a: { x: number; y: number }, b: { x: number; y: number }, straight?: boolean, n = 32) => {
  const c = controlOf(a, b, straight);
  return Array.from({ length: n - 1 }, (_, i) => {
    const t = (i + 1) / n;
    const u = 1 - t;
    return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
  });
};


/**
 * Put each label in open space near its target, scoring every spot against what's already placed: a label may never
 * sit on another label (or Home's About panel); its arrow should not pass under or near another label, nor end close
 * to one (it would seem to point at it); and the label should not sit on another arrow or on another note's target.
 * The best-scoring spot wins, so labels and arrows keep clear of each other wherever the page leaves room.
 */
function layout(marks: Mark[], blockedIn?: Box | Box[]): Placed[] {
  // Areas no label or arrow may cover: Home's About panel, the header's guide button, the "click to close" hint.
  const walls0: Box[] = blockedIn ? (Array.isArray(blockedIn) ? blockedIn : [blockedIn]) : [];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const out: Placed[] = [];
  const boxOf = (o: { x: number; y: number; h: number }): Box => ({ x: o.x, y: o.y, w: LABEL_W, h: o.h });

  // Every note's target first, so a label can keep off the others' targets too.
  const found: { mark: ShownMark; r: DOMRect }[] = [];
  const seen = new Set<Element>();
  for (const m of marks) {
    if (m.when && !m.when()) continue;
    const el = m.find();
    if (!el || seen.has(el)) continue;
    seen.add(el);
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > vh) continue;
    // The note as it reads now (a function reads the target's current state).
    found.push({ mark: { ...m, title: typeof m.title === 'function' ? m.title() : m.title, text: typeof m.text === 'function' ? m.text(el) : m.text }, r });
  }

  for (const { mark, r } of found) {
    const H = labelHeight(mark.title, mark.text);
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const big = r.width > 420 && r.height > 160;
    const towardRight = cx < vw / 2;
    // Candidate spots: the mark's own, inside a big area, then around the target at two distances, then nudged.
    const base = [
      ...(mark.at ? [mark.at(r)] : []),
      ...(big ? [{ x: cx - LABEL_W / 2 + (towardRight ? 80 : -80), y: cy - H / 2 }] : []),
      ...[OFFSET, OFFSET * 2].flatMap((d) => [
        { x: towardRight ? r.right + d : r.left - d - LABEL_W, y: cy - H / 2 },
        { x: cx - LABEL_W / 2, y: r.bottom + d * 0.7 },
        { x: cx - LABEL_W / 2, y: r.top - d * 0.7 - H },
        { x: towardRight ? r.left - d - LABEL_W : r.right + d, y: cy - H / 2 },
        { x: r.right + d * 0.6, y: r.bottom + d * 0.5 },
        { x: r.left - d * 0.6 - LABEL_W, y: r.bottom + d * 0.5 },
      ]),
    ];
    const fit = (p: { x: number; y: number }) => ({ x: Math.max(10, Math.min(vw - LABEL_W - 10, p.x)), y: Math.max(10, Math.min(vh - H - 10, p.y)) });
    const candidates = base.flatMap((c) => [0, 1, -1, 2, -2, 3].map((k) => fit({ x: c.x, y: c.y + k * (H / 2 + GAP) })));

    let best: { score: number; placed: Placed } | undefined;
    candidates.forEach((pos, order) => {
      const box = boxOf({ ...pos, h: H });
      // Never on another label, nor on the About panel.
      if (out.some((o) => boxesMeet(box, boxOf(o), GAP)) || walls0.some((b) => boxesMeet(box, b, GAP))) return;
      const base0 = arrowFor(mark, r, pos, H);
      // Spot-only costs: covering another note's target (small targets cost more; a large card by how much is covered).
      let spot = order * 0.5; // earlier (preferred) spots win ties
      // On its own target: fine inside a big card's open space, but a smaller strip (a bar, a row) would be hidden.
      if (!mark.inside && !(r.width > 420 && r.height > 160) && boxesMeet(box, { x: r.left, y: r.top, w: r.width, h: r.height }, 0)) spot += 1200;
      for (const f of found) {
        if (f.r === r) continue;
        const t = { x: f.r.left, y: f.r.top, w: f.r.width, h: f.r.height };
        const large = f.r.width > 420 && f.r.height > 160;
        // A small target is where another arrow will end, so keep a label NEAR away from it, not just off it.
        if (!boxesMeet(box, t, large ? 4 : NEAR)) continue;
        const ow = Math.max(0, Math.min(box.x + box.w, t.x + t.w) - Math.max(box.x, t.x));
        const oh = Math.max(0, Math.min(box.y + box.h, t.y + t.h) - Math.max(box.y, t.y));
        spot += large ? 150 + (300 * ow * oh) / (box.w * box.h) : 600;
      }
      for (const o of out) {
        // This label on another label's arrow (as drawn), or on its arrow's end.
        if (arrowPoints(o.from, o.to, o.straight).some((q) => inBox(box, q.x, q.y, GAP))) spot += 800;
        if (inBox(box, o.to.x, o.to.y, NEAR)) spot += 600;
      }
      // The arrow as it will be drawn — curved, or straight if that keeps it clearer.
      for (const straight of [false, true]) {
        const p: Placed = { ...base0, straight };
        const pts = arrowPoints(p.from, p.to, straight);
        let score = spot + (straight ? 2 : 0);
        // Under its own label (past the first points, which leave from the label's edge).
        if (pts.slice(3).some((q) => inBox(box, q.x, q.y, 2))) score += 1000;
        // Under or beside another label or the About panel, or ending near one.
        for (const ob of [...out.map(boxOf), ...walls0]) {
          if (pts.some((q) => inBox(ob, q.x, q.y, GAP))) score += 1000;
          if (inBox(ob, p.to.x, p.to.y, NEAR)) score += 600;
        }
        // Shorter arrows read better.
        score += Math.hypot(p.to.x - p.from.x, p.to.y - p.from.y) / 12;
        if (!best || score < best.score) best = { score, placed: p };
      }
    });
    // Nowhere free of other labels (a very crowded page): take the first spot below everything placed.
    const placed = best?.placed ?? arrowFor(mark, r, fit({ x: base[0].x, y: Math.max(...out.map((o) => o.y + o.h + GAP), base[0].y) }), H);
    out.push(placed);
  }

  // Safety net: an arrow that still runs under a label (its own, another, or the About panel) is drawn straight, and
  // stops just before anything still in its way.
  for (const p of out) {
    const own = boxOf(p);
    const walls = [...out.filter((o) => o !== p).map(boxOf), ...walls0];
    const hits = (q: { x: number; y: number }, i: number) => walls.some((b) => inBox(b, q.x, q.y, 12)) || (i > 3 && inBox(own, q.x, q.y, 2));
    if (!arrowPoints(p.from, p.to, p.straight).some(hits)) continue;
    p.straight = true;
    const steps = 60;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = p.from.x + (p.to.x - p.from.x) * t;
      const y = p.from.y + (p.to.y - p.from.y) * t;
      if (walls.some((b) => inBox(b, x, y, 12))) {
        const back = Math.max(0, (i - 1) / steps);
        p.to = { x: p.from.x + (p.to.x - p.from.x) * back, y: p.from.y + (p.to.y - p.from.y) * back };
        p.straight = true;
        break;
      }
    }
  }
  return out;
}

/** For tests: the layout, with targets given directly. */
export const layoutForTest = (targets: { title: string; text: string; rect: DOMRect }[], blocked?: Box) =>
  layout(
    targets.map((t) => ({ find: () => ({ getBoundingClientRect: () => t.rect }) as unknown as Element, title: t.title, text: t.text })),
    blocked
  );
/** For tests: the points an arrow is drawn through. */
export const arrowPointsForTest = arrowPoints;

/** A label at `pos` and its arrow to the target. */
function arrowFor(mark: ShownMark, r: DOMRect, pos: { x: number; y: number }, H: number): Placed {
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  {
    // The arrow starts at the label edge nearest the target and ends on the target's nearest edge.
    const LABEL_H = H;
    const lx = pos.x + LABEL_W / 2;
    const ly = pos.y + LABEL_H / 2;
    const inside = lx > r.left && lx < r.right && ly > r.top && ly < r.bottom;
    const to = inside
      ? { x: Math.min(r.right - 12, Math.max(r.left + 12, lx)), y: ly < cy ? r.top + 10 : r.bottom - 10 }
      : { x: Math.min(r.right - 6, Math.max(r.left + 6, lx)), y: Math.min(r.bottom - 6, Math.max(r.top + 6, ly)) };
    // Where a line from the label's middle toward the target leaves the label (4 px out), so an arrow never starts
    // inside its own note — even when the note overlaps its target.
    const exit = (tx: number, ty: number) => {
      const dx = tx - lx;
      const dy = ty - ly;
      const k = Math.min(dx ? (LABEL_W / 2 + 4) / Math.abs(dx) : Infinity, dy ? (LABEL_H / 2 + 4) / Math.abs(dy) : Infinity);
      return { x: lx + dx * k, y: ly + dy * k };
    };
    const from = exit(to.x, to.y);
    // A label right beside its target leaves only an arrowhead: aim further into the target (toward its middle,
    // staying inside it) so every arrow has a visible line.
    const MIN = 70;
    const inset = { l: r.left + 10, r: r.right - 10, t: r.top + 10, b: r.bottom - 10 };
    const len = Math.hypot(to.x - from.x, to.y - from.y);
    if (len < MIN) {
      const dx = cx - to.x;
      const dy = cy - to.y;
      const d = Math.hypot(dx, dy) || 1;
      const extra = Math.min(MIN - len, d);
      to.x = Math.min(inset.r, Math.max(inset.l, to.x + (dx / d) * extra));
      to.y = Math.min(inset.b, Math.max(inset.t, to.y + (dy / d) * extra));
      // Still short (a small target): start the line further from it instead, out of the label's far side.
      // The start follows the new end, still on the note's edge facing it. (If it's still short, it stays short: moving
      // its start elsewhere left it detached from the note, or under it.)
      Object.assign(from, exit(to.x, to.y));
    }
    // A label that names its arrow's ends.
    if (mark.point) {
      Object.assign(to, mark.point(r));
      Object.assign(from, exit(to.x, to.y));
    }
    if (mark.from) {
      const side = { left: { x: pos.x - 4, y: ly }, right: { x: pos.x + LABEL_W + 4, y: ly }, top: { x: lx, y: pos.y - 4 }, bottom: { x: lx, y: pos.y + LABEL_H + 4 } }[mark.from];
      Object.assign(from, side);
    }
    return { mark, r, x: pos.x, y: pos.y, h: H, from, to };
  }
}

/** The About panel's two shapes: wide (roles side by side) and tall (roles stacked), sized to show all of it. */
const ABOUT_WIDE = { w: 620, h: 176 };
const ABOUT_TALL = { w: 290, h: 380 };


/**
 * What the guide must never cover: the header's Hide guide button (so it can always be clicked).
 */
function keepClear(): Box[] {
  const out: Box[] = [];
  const t = document.querySelector('[data-tour-toggle]')?.getBoundingClientRect();
  if (t && t.width) out.push({ x: t.left - 8, y: t.top - 8, w: t.width + 16, h: t.height + 16 });
  return out;
}

/**
 * Where the About panel covers least of the page: every visible section (data-tour areas, the page's sections and
 * the sidebar's steps) counts by how much of it the panel would hide. Tried wide and tall across the screen; the
 * emptiest spot wins (a wide one on a tie, then the lower one).
 */
function aboutSpot(walls: Box[] = []): Box {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const important = [...document.querySelectorAll('[data-tour], main section, main aside')]
    .filter((el) => !el.closest('[data-guide-overlay]'))
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < vh)
    // Nested areas would count twice: keep the ones not inside another.
    .filter((r, _, all) => !all.some((o) => o !== r && o.left <= r.left && o.top <= r.top && o.right >= r.right && o.bottom >= r.bottom && (o.width > r.width || o.height > r.height)));
  const covered = (b: Box) =>
    important.reduce((sum, r) => sum + Math.max(0, Math.min(b.x + b.w, r.right) - Math.max(b.x, r.left)) * Math.max(0, Math.min(b.y + b.h, r.bottom) - Math.max(b.y, r.top)), 0);
  let best: { b: Box; score: number } | undefined;
  for (const [shape, bias] of [
    [ABOUT_WIDE, 0],
    [ABOUT_TALL, 0.02],
  ] as const) {
    const w = Math.min(shape.w, vw - 24);
    const h = Math.min(shape.h, vh - 24);
    for (let y = 12; y + h <= vh - 12; y += 20)
      for (let x = 12; x + w <= vw - 12; x += 30) {
        const b = { x, y, w, h };
        if (walls.some((o) => boxesMeet(b, o, GAP))) continue;
        // Share of the panel over the page's sections (lower is better), a small nudge toward wide, then lower down.
        const score = covered(b) / (w * h) + bias - y / vh / 1000;
        if (!best || score < best.score) best = { b, score };
      }
  }
  return best?.b ?? { x: 12, y: vh - ABOUT_WIDE.h - 12, w: Math.min(ABOUT_WIDE.w, vw - 24), h: ABOUT_WIDE.h };
}

/** Mount once (in the planning page frame): shows the current page's guide while open. */
export function PageGuide() {
  const { pathname } = useLocation();
  const on = useGuideOpen();
  const wf = useWorkflow();
  const marks = GUIDES[pathname];
  const [placed, setPlaced] = useState<Placed[]>([]);

  // Off by default: it opens only from the header's "How it works" button.

  // Leaving a page closes its guide.
  useEffect(
    () => () => {
      if (open) setGuideOpen(false, pathname);
    },
    [pathname]
  );

  const [about, setAbout] = useState<Box>();
  useLayoutEffect(() => {
    if (!on || !marks) return;
    const measure = () => {
      // Home: the About panel looks for the emptiest part of the screen — trying it wide (roles side by side) and tall
      // (roles stacked) at many spots — and goes where it covers least of the page's sections. Labels and arrows are
      // then placed around it.
      const walls = keepClear();
      let box: Box | undefined;
      if (pathname === '/planning') box = aboutSpot(walls);
      setAbout(box);
      const listed = [...marks, ...pageMarks(marks)];
      setPlaced(layout([...listed, ...optionMarks()], box ? [box, ...walls] : walls));
    };
    // Re-place whenever the page changes under the guide (a section expands or collapses, data arrives, a step's
    // panel appears or goes), at most once a frame. The guide's own overlay is ignored so drawing it doesn't loop.
    let frame = 0;
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(() => ((frame = 0), measure()));
    };
    measure();
    const late = window.setTimeout(measure, 400); // content that arrives a moment later
    const mo = new MutationObserver((list) => {
      if (list.some((m) => !(m.target instanceof Element && m.target.closest('[data-guide-overlay]')))) soon();
    });
    const main = document.querySelector('main') ?? document.body;
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-expanded', 'aria-selected', 'aria-pressed', 'open', 'hidden', 'class', 'style'] });
    const ro = new ResizeObserver(soon);
    ro.observe(main);
    window.addEventListener('resize', soon);
    document.addEventListener('scroll', soon, true);
    return () => {
      window.clearTimeout(late);
      if (frame) cancelAnimationFrame(frame);
      mo.disconnect();
      ro.disconnect();
      window.removeEventListener('resize', soon);
      document.removeEventListener('scroll', soon, true);
    };
  }, [on, marks, pathname]);

  useEffect(() => {
    if (!on) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setGuideOpen(false);
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [on]);

  if (!on || !marks) return null;

  const passThrough = (e: React.MouseEvent) => {
    const { clientX: x, clientY: y } = e;
    setGuideOpen(false);
    requestAnimationFrame(() => {
      const target = document.elementFromPoint(x, y) as HTMLElement | null;
      if (target?.closest('[data-tour-toggle]')) return;
      const clickable = target?.closest<HTMLElement>('a, button, input, select, textarea, [role="button"], summary') ?? target;
      clickable?.focus?.();
      clickable?.click();
    });
  };

  // Fixed colours set inline: the dark theme swaps Tailwind's white / black (white surfaces turn dark), which would
  // turn this overlay light and its text dark.
  // Notes: minimal — light grey card, thin dark-grey border, dark text. The About box: charcoal grey and Summit Ridge gold.
  const INK = '#F5F7FA';
  const LINE = '#F3F4F6';
  const NOTE = { bg: '#F3F4F6', border: '#4B5563', title: '#1F2937', text: '#374151' };
  const GOLD = '#F2B705';
  const CHARCOAL = 'rgba(38, 41, 46, 0.97)';
  return (
    <div role="dialog" aria-label="How this page works" data-guide-overlay className="fixed inset-0 z-[200] cursor-pointer select-none" onClick={passThrough}>
      {/* Light enough to keep reading the page; dark mode dims less (the page is dark already). Labels have their own backing. */}
      <div aria-hidden className="absolute inset-0" style={{ background: `rgba(6, 10, 18, ${document.documentElement.dataset.mode === 'dark' ? 0.32 : 0.45})` }} />
      <svg aria-hidden className="absolute inset-0 w-full h-full pointer-events-none">
        <defs>
          <marker id="guide-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 z" style={{ fill: LINE }} />
          </marker>
        </defs>
        {placed.map((p, i) => {
          // A gentle curve: the control point is pushed sideways from the straight line.
          const c = controlOf(p.from, p.to, p.straight);
          return (
            <g key={i}>
              <rect x={p.r.left - 3} y={p.r.top - 3} width={p.r.width + 6} height={p.r.height + 6} rx="10" style={{ fill: 'none', stroke: 'rgba(255,255,255,0.45)', strokeWidth: 1.5 }} />
              <path
                d={`M ${p.from.x} ${p.from.y} Q ${c.x} ${c.y} ${p.to.x} ${p.to.y}`}
                style={{ fill: 'none', stroke: LINE, strokeWidth: 2.2, strokeLinecap: 'round' }}
                markerEnd="url(#guide-head)"
              />
            </g>
          );
        })}
      </svg>
      {placed.map((p, i) => (
        <div
          key={i}
          className="absolute pointer-events-none rounded-lg px-2.5 py-1.5"
          // Light card on the dimmed page: stands out in light and dark mode alike.
          style={{ left: p.x, top: p.y, width: LABEL_W, minHeight: p.h, background: NOTE.bg, border: `1px solid ${NOTE.border}`, boxShadow: '0 2px 10px rgba(0,0,0,0.28)' }}
        >
          <p className="text-[13px] font-bold leading-tight" style={{ color: NOTE.title }}>
            {p.mark.title}
          </p>
          <p className="mt-0.5 text-[11.5px] leading-snug" style={{ color: NOTE.text }}>
            {p.mark.text}
          </p>
        </div>
      ))}
      {about && (
        <div
          // Charcoal and gold, apart from the light grey notes: the overview of the whole app, not a note about one control.
          className="absolute pointer-events-none rounded-lg overflow-hidden px-3 py-2"
          style={{ left: about.x, top: about.y, width: about.w, minHeight: about.h, background: CHARCOAL, border: `1.5px solid ${GOLD}`, color: INK }}
        >
          <p className="text-[13px] font-bold leading-tight" style={{ color: GOLD }}>
            What the Summit Ridge Budget Builder does
          </p>
          <p className="mt-0.5 text-[11.5px] leading-snug" style={{ color: INK }}>
            One shared place for the budget and plans. Planning leads collect the inputs (volume &amp; price, OpEx, depreciation) and build master plans from them and
            from history; profit center owners plan and submit theirs; leads review, sign off and export to SAP. Expense budgets for corporate cost centers
            skip the inputs and start from actuals.
          </p>
          {/* Side by side across the page; stacked when the panel is a narrow column. */}
          <div className={`mt-1.5 grid gap-1.5 ${about.w >= 500 ? 'grid-cols-3' : 'grid-cols-1'}`}>
            {PATHS.map((p) => {
              const mine = p.role === wf.role;
              return (
                <div key={p.role} className="rounded-md px-2 py-1" style={{ border: `1px solid ${mine ? GOLD : 'rgba(255,255,255,0.28)'}`, background: mine ? 'rgba(242,183,5,0.14)' : 'transparent' }}>
                  <p className="text-[11px] font-bold" style={{ color: GOLD }}>
                    {p.who}
                    {mine && <span style={{ color: INK }}> · you</span>}
                  </p>
                  <p className="text-[10.5px] leading-snug" style={{ color: INK }}>
                    {p.steps}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
