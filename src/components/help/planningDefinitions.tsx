import type { HelpSectionDef, PageHelp } from '@/components/help/SourceDefinitions';
import { BASELINE_METHODS } from '@/services/planning/baseline';
import { DETAIL_SPREADS } from '@/services/planning/detail';
import { ALLOC_METHODS, MONTH_METHODS } from '@/services/planning/distribute';
import { profile } from '@/profile';

const STORAGE: HelpSectionDef = {
  title: 'Where plans live',
  intro: (
    <>
      Actuals are read from the <b>{profile.modelName}</b> and are never written. Plans, baselines, assumptions, results and the audit
      trail are stored in the app&apos;s own <b>Fabric SQL database</b> (Rayfin data service): tables Plans, PlanBaselines, PlanAssumptions,
      PlanResults, PlanAudits and PlanDetails (all in dbo). On the local development server they are kept in the browser instead.
    </>
  ),
  items: [
    ['Inputs', 'The frozen baseline (per account, 12 periods) and the ordered list of assumptions. Removing an assumption stamps it as removed; it stays in the audit trail.'],
    ['Results', 'Recalculated from the inputs on every change; written to PlanResult on save for comparisons and downstream reporting.'],
    [
      'Company × profit center × GL detail',
      'Every save also writes the plan at its submission grain to PlanDetails: one row per company code, profit center and GL account (ID and description), with P01–P12 (period 013 folded into P12) and the total, in the plan’s signs. The view dbo.vPlanDetailByPeriod turns it into one row per period, with amountSap in SAP’s signs. Each plan value is spread to the rows beneath it by “Spread to profit center & GL by”; the rows always add up to the plan. A row with no history anywhere to spread by is kept whole as one “(unallocated)” row.',
    ],
    ['Versions', 'Approved and archived plans are read-only. “New version” copies the plan (same family, version + 1); the earlier version is unchanged.'],
  ],
};

const RULES: HelpSectionDef = {
  title: 'How assumptions combine',
  items: [
    ['Override', 'A value entered on an account. It is kept when anything above it changes.'],
    ['Target', 'A value entered on a line or grouping. It is shared among the accounts beneath it by the allocation method; accounts with their own override keep it and the rest absorb the difference.'],
    ['Unresolved difference', 'When every account under a target is explicitly set, the target can’t be met. The difference is reported under Validation — explicit values are never silently overwritten.'],
    ['Order', 'Assumptions are replayed in the order entered. A % or $ change applies to the value at that point (current plan, baseline or prior year, as chosen).'],
    ['Precedence', 'A driver and an explicit target on the same line, or two drivers on the same line, conflict: the most recent wins, and the conflict is listed until one is removed.'],
    ['Totals', 'An amount entered in a quarter or year column is a total over its open periods, distributed by the monthly distribution method. With actuals in the period, the open periods make up the difference.'],
    ['Actual + Plan', 'Periods through the cutoff show closed actuals and are read-only; assumptions on them have no effect (noted under Validation). Advancing the cutoff replaces planned periods with actuals; the source plan is unchanged.'],
    ['Rounding', 'Amounts are rounded to the cent; the residual goes to the largest share so months add up to quarters and the year exactly.'],
  ],
};

const METHODS: HelpSectionDef = {
  title: 'Methods',
  items: [
    ...BASELINE_METHODS.map((m) => [`Baseline · ${m.label}`, m.help] as [string, string]),
    ...MONTH_METHODS.map((m) => [`Months · ${m.label}`, m.help] as [string, string]),
    ...ALLOC_METHODS.map((m) => [`Allocation · ${m.label}`, m.help] as [string, string]),
    ...DETAIL_SPREADS.map((m) => [`Profit center & GL spread · ${m.label}`, m.help] as [string, string]),
  ],
};

/** Submitting and the Submitted Budgets & Plans tab. */
const SUBMITTING: HelpSectionDef = {
  title: 'Saving and submitting',
  items: [
    ['Save', 'Save budget / Save plan stores it in the app’s database with every change you made to the basis. Until then it exists only on your screen.'],
    ['Submit', 'After saving, Submit marks it as submitted (who and when are recorded). Changing it later: save, then submit again.'],
    ['Submitted Budgets & Plans', 'Lists what has been submitted — name, Budget or Plan, fiscal year, scope, net income, who submitted it and when. Open a row for its full-year income statement, the changes it was built with, its company × profit center × GL detail (row count, a check that it ties to net income, Download CSV) and its history. “Saved, not submitted” shows drafts, which can be submitted or deleted there (deleting asks you to type the name and removes everything stored with the plan); a submitted one is returned to draft first.'],
  ],
};

/** Master plans: owners, assignments, submissions. */
const MASTER: HelpSectionDef = {
  title: 'Master plans',
  items: [
    [
      'Master plan',
      'A broken-out budget or plan (by profit center or company) owned centrally. Its company totals are always the sum of its units, so a change to one profit center moves them. Planning leads make one: when submitting it (Submit as master, in the Budget Builder or on Submitted Budgets & Plans), or later from its row there. The lead becomes its first owner.',
    ],
    ['Owners', 'One or more named people. Owners edit the master in the Budget Builder; owners and planning leads manage its roster and settings and review submissions.'],
    [
      'Cycle',
      'A master can join a planning cycle (Planning › Planning Cycles): the cycle’s submission date is every unit’s default due date, and the cycle’s status board follows the master.',
    ],
    [
      'Roster',
      'Every unit with its owner(s), backup(s), reviewer(s), due date and status (no owner, not submitted, waiting for review, returned, accepted; overdue when past due and not in). Select units (or every unit shown) and assign them to an email in one go; import a roster CSV (unit or profit_center or company_code, role, email, due_date); copy another master’s roster for the units both have; download it. ✕ takes a person off a unit.',
    ],
    [
      'Roles',
      'Owner: plans and submits the units (on My Profit Centers). Backup: may do the same. Reviewer: accepts or returns that unit’s submissions (as do the master’s owners and planning leads).',
    ],
    [
      'Submissions',
      'A contributor changes their profit center in the same grid as the Budget Builder and submits, with a note. Each submission records who, when, what changed and the effect on net income.',
    ],
    [
      'Review or auto-apply',
      'Per master: by default owners Accept or Return each submission; with auto-apply on, a submission changes the master as soon as it is sent. Accepting turns the changes into master assumptions on that profit center, recalculates it, rebuilds the company totals and rewrites that profit center’s company × profit center × GL rows.',
    ],
    [
      'Submit as is',
      'When a profit center needs no change, its owner submits it as is: it counts as submitted (and, once accepted, done) without changing the master.',
    ],
    [
      'Driver volume',
      'On a master built with Revenue from drivers, owners and leads can let assigned people change their units’ volume (Owners may change driver volume). My Profit Centers then shows each product’s volume by period with the deck’s price, locked. Revenue moves by the volume change × price; cost of sales follows the plan’s rule (the unit’s own gross margin %, a set gross margin %, the cost deck, or no change). A product whose full-year volume moves more than ±25% needs a note. Reviewers see the volume before and after; accepting keeps the new volume for that unit.',
    ],
    [
      'Reminders',
      'Remind (on the roster) drafts one message per person with units still to submit — their units and due dates, and a link to My Profit Centers — as an Outlook email or a Teams chat. Nothing is sent until they send it; Copy all messages gives the whole set for a scheduled flow.',
    ],
    [
      'Security',
      'Who may do what (leads, owners, reviewers, signers, assignments) is enforced by the app; the data service only knows signed-in users, so anyone with access to the app could change rows directly through its data API. Every submission and sign-off carries the person’s identity, and the sign-off history can’t be edited (the data service refuses changes to it). Access to the app itself is the Fabric workspace’s: limit it to an Entra group there. A master that is approved or archived takes no more submissions.',
    ],
  ],
};

/** Roll-up sign-off. */
const SIGNOFF: HelpSectionDef = {
  title: 'Sign-off (company → group → segment)',
  items: [
    [
      'Chain',
      'A master’s units roll up to the companies they post under, those to company groups and business segments (from the model, over the plan year and the two before). A company is signed off once every unit under it is accepted or has no owner; a group once all its companies are; the segment once all its groups are. Units with no postings are checked at the segment.',
    ],
    ['Signers', 'Per level, named people may sign (and return) it and every level beneath it. Planning leads and the master’s owners always can. Owners and leads name signers.'],
    [
      'Locks',
      'Signing a level locks every unit beneath it: no submissions are taken or accepted there, and changes to them — or to the master’s totals — can’t be saved in the Budget Builder.',
    ],
    ['Sign off anyway', 'A level that isn’t ready (units still open) can be signed off with a note saying why, e.g. a profit center with nothing to plan.'],
    ['Return', 'Returning a signed level needs a reason. It unlocks its units and reopens the signed levels above it; the history keeps every sign-off and return.'],
    ['Approve', 'Once every level is signed off the master is ready for a planning lead to approve and lock (approving earlier asks for confirmation).'],
  ],
};

/** Consolidated view. */
const CONSOLIDATED: HelpSectionDef = {
  title: 'Consolidated view',
  items: [
    ['What it adds up', 'Pick a cycle; its masters are ticked to start with. Tick or untick any budget or plan of the same year and type. Each one’s saved results are summed; subtotals and margins are recalculated on the sum.'],
    ['Overlaps', 'Plans covering the same company would count it twice: the page warns and names them.'],
    ['Read-only', 'Nothing is saved; change the plans themselves.'],
  ],
};

/** Planning leads and cycles. */
const CYCLES: HelpSectionDef = {
  title: 'Planning leads and cycles',
  items: [
    [
      'Planning leads',
      'The people who make budgets and plans masters, manage any master’s roster, approve and lock submitted plans (and reopen them), run cycles, keep the product map and publish volume × price driver sets. Leads add and remove each other; while there are none, anyone can make themselves the first.',
    ],
    [
      'Cycle',
      'One budget or plan round: name, Budget or Plan, fiscal year, the starting basis planners should use, and dates — volume & price loaded, profit centers submit (every unit’s default due date), company sign-off, final approval.',
    ],
    ['Status board', 'For each master in the cycle: units, no owner, not submitted, waiting for review, returned, accepted, overdue, the units needing attention, and how far its sign-off has got.'],
    [
      'Approve',
      'Leads approve a submitted budget or plan on Submitted Budgets & Plans: it is locked (read-only; a change needs a new version) and a master takes no more submissions. Reopen unlocks it as a draft; the audit records who and when.',
    ],
  ],
};

/** Volume × price drivers. */
const DRIVERS: HelpSectionDef = {
  title: 'Volume × price drivers',
  items: [
    [
      'Files',
      'Two standard CSV files per fiscal year, months across as fiscal periods p01–p12. Volume projection: fiscal_year, version_name, company_code, profit_center (SAP RPRCTR), product_code, uom, p01–p12 quantities, optional customer_segment and comment. Price deck: fiscal_year, deck_name, company_code, optional profit_center (blank = the company’s price), product_code, uom, price_type (SELL, or COST for a unit cost), currency (USD), p01–p12 price per unit. Templates are on the Uploads tab.',
    ],
    [
      'Checks on upload',
      'One version and the right year per file; known, active products in their own unit of measure; no duplicate rows; quantities and prices are numbers, 0 or more. A file with problems lists them by line and isn’t saved. The same version name again replaces the earlier upload.',
    ],
    ['Product map', 'Each product’s revenue GL (and cost-of-sales GL for a cost deck), unit of measure and gallons per unit. Kept by planning leads; the model names each GL.'],
    [
      'Marry-up',
      'Each volume row takes its profit center’s own price row, else the company’s. Revenue = volume × sell price; with COST rows, cost of sales = volume × cost. Customer segments are summed.',
    ],
    [
      'Exceptions',
      'Must fix (blocks publishing): volume with no price, a product not in the map, a company or profit center the model doesn’t know. Check: a profit center’s volume more than ±25% or its revenue per gallon more than ±20% from last year (volume converted to gallons with the product map, against the model’s sales volume), periods with no cost price. Info: rows using the company price, price rows with no volume.',
    ],
    [
      'Bridge',
      'Last year’s revenue on the same GLs and profit centers → volume (change in gallons at last year’s revenue per gallon) → price & mix → driver revenue. The model has volume by profit center, not by product.',
    ],
    [
      'Publish',
      'A planning lead publishes a clean pair as a driver set; the Budget Builder then offers it for that fiscal year. Withdrawing one stops it being offered; plans already built on it keep their numbers.',
    ],
    [
      'In the Budget Builder',
      'Revenue from drivers (under Basis) lays the set over any basis: each revenue row with driver volume becomes volume × price (closed actual periods keep their actuals); other revenue rows and every other line keep the basis. Cost of sales: keep the basis gross margin % (each unit, period by period), set one gross margin %, volume × the cost deck, or leave it at the basis. It is part of the basis, so % changes are measured against it. On save, those rows are spread to company × profit center × GL by the drivers’ own mix.',
    ],
  ],
};

export const CYCLES_HELP: PageHelp = { page: 'Planning · Planning Cycles', sections: [CYCLES, MASTER, SIGNOFF] };
export const CONSOLIDATED_HELP: PageHelp = { page: 'Planning · Consolidated View', sections: [CONSOLIDATED, SIGNOFF] };
export const DRIVERS_HELP: PageHelp = { page: 'Planning · Volume & Price', sections: [DRIVERS, CYCLES] };

export const CONTRIBUTE_HELP: PageHelp = { page: 'Planning · My Profit Centers', sections: [MASTER, SIGNOFF, SUBMITTING] };

export const PLANNING_HELP: PageHelp = { page: 'Planning · Guide', sections: [SUBMITTING, STORAGE] };
export const SUBMITTED_HELP: PageHelp = { page: 'Planning · Submitted Budgets & Plans', sections: [SUBMITTING, MASTER, SIGNOFF, CYCLES, STORAGE] };

export const BUILDER_HELP: PageHelp = {
  page: 'Planning · Budget Builder',
  sections: [
    {
      title: 'How the Budget Builder works',
      items: [
        [
          'Building',
          'Budget = next fiscal year’s budget; Plan = a re-plan of the current fiscal year (or a plan for next year). Every label on the page follows the choice. The page opens on the current year’s Plan while the model’s Plan for this year still equals its Budget (it hasn’t been re-planned); once they differ anywhere, it opens on next year’s Budget.',
        ],
        ['Year', 'A Budget is for next fiscal year only; a Plan is for the current or next year.'],
        ['Basis', 'What the budget or plan starts from (its baseline): this year’s Actual + model Plan, the model Budget or Plan, last full year’s or an earlier year’s actuals, or a 2- to 5-year average of fully closed years. Open the Basis list for what each one contains. A Plan for the current year on Actual + Plan locks the closed periods.'],
        ['Closed periods only', 'Actuals in the basis and in-view columns come from closed periods only (through the model’s “Prior Period”); the period in progress is never mixed in.'],
        ['Actual + Plan / Budget columns', 'Closed periods are actuals (shaded), the rest the model series. ▲ / ▼ mark actuals over / under the model Plan or Budget for those periods, green when favourable and red when not; hover a cell for the amounts.'],
        ['In view', 'Other series shown beside the budget or plan as full-year columns, without changing the basis; “＋ Past year or average…” adds earlier years’ actuals or multi-year averages. A calculated column is any series × (1 + %), plus $ adders on chosen rows. “Use ▸ Budget / Plan” makes that column the starting point: every line’s full year is set to it and distributed to accounts by the “Distribute to accounts by” choice.'],
        ['Sparklines and Chart', 'Sparklines beside each row draw its basis (orange, dashed) and budget / plan (blue) by period. Chart opens a pop-out line chart of the budget / plan, its basis and the In view series (last full year and 3-year average when none are in view): net income until you click a row name, or any subtotal from its list. By month / Cumulative switches both to running year-to-date totals, ending at each series’ full-year total.'],
        ['Typing in a cell', 'Click a white cell, then click it again (or press Enter, or double-click) to edit its value. Keep the number and add +250k, -100k, *1.05 or +5%, or type a new one (30m sets it); the line under the cell shows the result first. With a cell selected, typing + * or / starts from its value; a digit or - starts a new number. +=250k / -=250k add or subtract.'],
        ['Adjustment strip', 'Click a row name, then type under a period in the yellow strip under the headers: % mode for ups and downs against the basis, $ mode for adders (+ or −). The first entry on a row asks whether it applies to that period or all periods, and how to distribute it to the accounts below.'],
        ['Fill right', 'In the strip, the → beside an entry (or Shift+Enter) applies it to that month and every later open month — one change, each month taking the full entry.'],
        ['YTD check', 'With a row selected, the strip shows its closed months’ actual against the model’s own Plan (or Budget) for the same months, ahead or behind. “Land on Plan” adds the gap, spread evenly, to the open months (one change; Undo removes it). Not shown for broken-out plans.'],
        ['Reopening', 'Open on Submitted Budgets & Plans reopens a saved budget or plan here. A master plan is read-only unless you are one of its owners.'],
        [
          'Revenue from drivers',
          'Under Basis, for a fiscal year with a published volume × price driver set (Planning › Volume & Price): revenue rows take volume × price by company, profit center and revenue GL, on top of the basis; cost of sales keeps the basis gross margin %, takes a gross margin % you set, uses the cost deck, or stays at the basis. Needs Detail: accounts when broken out. Out-of-scope driver rows are left out (noted).',
        ],
        [
          'Submit as master',
          'Planning leads: a broken-out budget or plan can be submitted as a master plan (optionally in a cycle); its units are then assigned on Submitted Budgets & Plans.',
        ],
        [
          'Distribute to accounts by',
          'How a change on a line or group is shared among its GL accounts: basis proportions (default), same period last year, prior full-year mix, 3-year average, current plan mix, or Equal (the same dollar amount to every account).',
        ],
        [
          'Spread to profit center & GL by',
          'How each saved value is shared among the company × profit center × GL rows stored with the plan (PlanDetails): basis proportions (default — the basis method run at that grain, so an unchanged plan reproduces its basis row for row and +5% is +5% on every row), same period last year, prior full-year mix, 3-year average, or Equal. Closed months of an Actual + Plan basis follow the actuals.',
        ],
        [
          'Margins',
          'Gross margin %, EBITDA margin % and Operating margin % (purple) accept a margin. You choose to back into the cost line (kept as a rule) or into revenue (set once).',
        ],
        ['Locked', 'Gross margin, EBITDA, Operating income, Net income before taxes and Net income are calculated and cannot be typed over.'],
        ['Columns', 'In the column headers, + breaks an in-view column out by period; “By period” puts every in-view value beside the budget or plan under each period.'],
        ['Saving and submitting', 'Nothing is stored until Save budget / Save plan. Then Submit marks it as submitted; it is listed, with its numbers and changes, on Submitted Budgets & Plans.'],
      ],
    },
    RULES,
    METHODS,
    SUBMITTING,
    DRIVERS,
    STORAGE,
  ],
};
