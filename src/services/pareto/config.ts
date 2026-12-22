/**
 * Pareto pages: for each section, what can be analysed (a model measure, or the derived cash flow) and what it is
 * ranked by (company, profit-center levels, GL line …). Each measure is one of:
 * - flow: an income-statement figure for the Time Displayed window ending at the As Of period (…SelectedTime);
 * - balance: a balance at the As Of period;
 * - change: a balance's movement from the window's opening to its close (both read by their own query);
 * - volume: sales-order facts (volume, sales) summed over the window's periods;
 * - ledger: an income-statement account grouping summed from the ledger (FACT_SAP_PCA01) over the window's periods,
 *   rankable by any account level or GL account as well as by organisation;
 * A flow or balance measure with `byAccount` is that grouping's model measure: ranked by organisation it reads the
 * model measure, ranked by an account field it reads the grouping (see {@link rankedAs}).
 * - cash-line: the derived cash flow statement's lines (computed in the app, not queried);
 * - sales: an invoiced figure from the Legacy Sales Model (a separate model, its own connector) summed over the
 *   window's fiscal periods, with the Company and Profit Center slicers carried across by their shared values.
 * Amounts are ranked when positive; negative ones (e.g. a loss-making unit's EBITDA) are left out and noted.
 */
import { available, profile, salesModelName } from '@/profile';
import { nodeAcct, nodeFilter } from '@/services/analysis/dax';
import { LINE, type BaseKey } from '@/services/analysis/model';
import { nonPeriodArgs, scopeArgs, str, treatas, type Filters } from '@/services/financials/dax';
import type { TimeDisplayed } from '@/services/financials/dashboards';
import type { DaxModel } from '@/services/financials/runDax';
import { flowTerms, type AcctFilter, type LedgerSpec } from '@/services/staticEngine/ledgerSpec';
import { tagged } from '@/services/staticEngine/requests';

export type ParetoKind = 'flow' | 'balance' | 'change' | 'volume' | 'ledger' | 'cash-line' | 'sales';

export interface ParetoDim {
  key: string;
  label: string;
  /** Model column grouped by (unused for cash-line). */
  column: string;
  /**
   * A description column shown with the code (GL account: "Asphalt Sales (0003105110)"); several = the first
   * non-blank one (a sales-model profit center's name sits at a different level per branch).
   */
  labelColumn?: string | string[];
  /** The ranked items, plural ("profit centers"). */
  noun: string;
}

export interface ParetoMeasure {
  key: string;
  label: string;
  /** Option group in the picker. */
  group: string;
  kind: ParetoKind;
  /** DAX for the amount (for change: the balance read at each date). */
  expr: string;
  /** change: +1 = an increase is ranked (a build), −1 = a decrease is. cash-line: +1 sources, −1 uses. */
  sign?: 1 | -1;
  /** What the amount is, for sentences ("revenue", "unfavourable EBITDA variance"). */
  noun: string;
  format: 'money' | 'gal' | 'bbl' | 'ton' | 'count';
  /** Dimensions it can be ranked by (default: every one of the section's but `only` ones). */
  dims?: string[];
  /** Account filters (an account grouping), as SUMMARIZECOLUMNS filter arguments. */
  filters?: string[];
  /** The same filters for the static engine (staticEngine/ledgerSpec.ts); without them a filtered query replays fixtures. */
  acct?: AcctFilter[];
  /** The grouping's natural sign may be negative (costs, contra accounts): rank it the way its total points. */
  autoSign?: boolean;
  /**
   * The account grouping behind the measure, used when it is ranked by an account field (GL account, account
   * level): the amount comes from `expr` filtered to the grouping, ranked the way its total points.
   */
  byAccount?: { kind: 'ledger' | 'balance'; expr: string; filters: string[]; acct?: AcctFilter[] };
  /** One sentence on what to do with the result. */
  action: string;
  help: string;
}

export interface ParetoSection {
  key: 'income' | 'balance' | 'cash' | 'unit' | 'sales';
  title: string;
  measures: ParetoMeasure[];
  dims: ParetoDim[];
  /** Dimensions only offered where a measure names them (e.g. GL line). */
  only?: string[];
  /** Extra DAX filters on every query (Unit Economics: the SEG segment). */
  extra?: string[];
  scopeNote?: string;
  /** The model the section queries (default: the Financials model). */
  model?: DaxModel;
}

/** Volume reporting's business segment as page text (queries filter on the canonical "SEG"). */
const SEG = profile.volumeSegment.name;
const PC = 'DIM_SAP_HIERARCHY_PCDEMO';
const IS = 'DIM_SAP_HIERARCHY_1INCSTMT';
const BS = 'DIM_SAP_HIERARCHY_7BALSHEET';
/** Organisation fields, top down: segment › company group › company, then the profit center hierarchy. */
const ORG: ParetoDim[] = [
  { key: 'segment', label: 'Segment', column: 'DIM_COMPANY[Business Segment]', noun: 'segments' },
  { key: 'group', label: 'Company Group', column: 'DIM_COMPANY[CompanyGroup]', noun: 'company groups' },
  { key: 'company', label: 'Company', column: 'DIM_COMPANY[CompanyNameWithCode]', noun: 'companies' },
  { key: 'pcl2', label: 'Profit Center Group', column: `${PC}[ProfitCenterL2]`, noun: 'profit center groups' },
  { key: 'pc', label: 'Profit Center', column: `${PC}[ProfitCenter]`, noun: 'profit centers' },
];
/** Income-statement account fields (the account hierarchy behind P&L / Expense Analysis, down to GL account). */
const IS_ACCOUNTS: ParetoDim[] = [
  { key: 'acctL3', label: 'Account L3', column: `${IS}[AccountL3]`, noun: 'level 3 accounts' },
  { key: 'acctL4', label: 'Account L4', column: `${IS}[AccountL4]`, noun: 'level 4 accounts' },
  { key: 'gl', label: 'GL Account', column: `${IS}[RACCT]`, labelColumn: `${IS}[MaxHierLevelValue]`, noun: 'GL accounts' },
];
/** Balance-sheet statement fields (the Balance Sheet matrix's rows, down to GL account). */
const BS_ACCOUNTS: ParetoDim[] = [
  { key: 'bsL3', label: 'Statement Line (L3)', column: `${BS}[FinStmtLevel3]`, noun: 'statement lines' },
  { key: 'bsL4', label: 'Level 4', column: `${BS}[FinStmtLevel4]`, noun: 'level 4 lines' },
  { key: 'bsL5', label: 'Level 5', column: `${BS}[FinStmtLevel5]`, noun: 'level 5 lines' },
  { key: 'gl', label: 'GL Account', column: `${BS}[RACCT]`, labelColumn: `${BS}[MaxHierLevelValue]`, noun: 'GL accounts' },
];
const CF_LINE: ParetoDim = { key: 'cfline', label: 'Cash Flow Line', column: '', noun: 'cash flow lines' };

const orgKeys = ORG.map((d) => d.key);
const isAll = [...IS_ACCOUNTS.map((d) => d.key), ...orgKeys];
const bsAll = [...BS_ACCOUNTS.map((d) => d.key), ...orgKeys];

/** Income-statement account groupings, summed from the ledger. */
const LEDGER = '-SUM(FACT_SAP_PCA01[ACTUAL])';
const LEDGER_HELP = 'Summed from the ledger (FACT_SAP_PCA01, actuals) over the Time Displayed window, for the account node the P&L Analysis uses for this line.';
/** A P&L Analysis line's account node, as a grouping filter. */
const lineFilter = (k: BaseKey) => [nodeFilter(LINE[k].node!)];
const lineAcct = (k: BaseKey) => [nodeAcct(LINE[k].node!)];
const ledgerGrouping = (filters: string[], acct?: AcctFilter[]) => ({ kind: 'ledger' as const, expr: LEDGER, filters, acct });
/** An account grouping with no model measure of its own: ranked from the ledger by any organisation or account field. */
const ledgerMeasure = (key: string, group: string, label: string, filters: string[], noun: string, action: string, acct?: AcctFilter[]): ParetoMeasure => ({
  key: `acct:${key}`,
  group,
  label,
  kind: 'ledger',
  expr: LEDGER,
  filters,
  acct,
  autoSign: true,
  noun,
  format: 'money',
  dims: isAll,
  action,
  help: LEDGER_HELP,
});
const COST_ACTION = 'Focus cost work on the top items: a small cut there outweighs eliminating the long tail.';

/** Balance-sheet account groupings (the matrix's Level 2 and Level 3 lines), ranked by any statement or organisation field. */
const bsGroup = (level: 2 | 3, value: string): ParetoMeasure => ({
  key: `bs${level}:${value}`,
  group: level === 2 ? 'Position' : 'Statement lines (rank by account or GL)',
  label: value,
  kind: 'balance',
  expr: '[Act (Balance Sheet)]',
  filters: [treatas([value], `${BS}[FinStmtLevel${level}]`)],
  autoSign: true,
  noun: value.toLowerCase(),
  format: 'money',
  dims: bsAll,
  action: 'The top few accounts and units hold most of the balance: start reviews, reconciliations and reduction plans there.',
  help: `[Act (Balance Sheet)] at the As Of period, for ${value}.`,
});
const BS_GROUPS: ParetoMeasure[] = [
  // Assets is Total Assets' grouping (its byAccount); the other sides sit with it under Position.
  ...['Liabilities', "Stockholders' Equity"].map((v) => bsGroup(2, v)),
  ...['Current Assets', 'Property, Plant & Equipment', 'Investments', 'Other Assets', 'Current Liabilities', 'Long-Term Debt', 'Other Liabilities'].map((v) => bsGroup(3, v)),
];

/** Legacy Sales Model tables (no relationship to the Financials model; DIM_Company's columns match by value). */
const SPC = 'DIM_ProfitCenterHierarchy';
const MAT = 'DIM_Material';
const SHIP = 'DIM_ShipToCustomer';
const SALES_PERIOD = 'FACT_Sales_Order[sales_Fiscal_Year_Period]';
const ALL_SALES_DIMS: ParetoDim[] = [
  { key: 'company', label: 'Company', column: 'DIM_Company[CompanyNameWithCode]', noun: 'companies' },
  { key: 'pcl2', label: 'Profit Center Group', column: `${SPC}[ProfitCenterL2]`, noun: 'profit center groups' },
  { key: 'pc', label: 'Profit Center', column: `${SPC}[RPRCTR]`, labelColumn: [`${SPC}[ProfitCenterL6]`, `${SPC}[ProfitCenterL5]`, `${SPC}[ProfitCenterL4]`], noun: 'profit centers' },
  { key: 'soldTo', label: 'Customer (Sold-To)', column: 'DIM_SoldToCustomer[cust_Code]', labelColumn: 'DIM_SoldToCustomer[cust_Name]', noun: 'customers' },
  { key: 'shipTo', label: 'Ship-To', column: `${SHIP}[cust_Code]`, labelColumn: `${SHIP}[cust_Name]`, noun: 'ship-to locations' },
  // City with its state: "HOUSTON (TX)", so same-named cities in different states stay apart.
  { key: 'shipCity', label: 'Ship-To City', column: `${SHIP}[cust_State]`, labelColumn: `${SHIP}[cust_City]`, noun: 'ship-to cities' },
  { key: 'shipState', label: 'Ship-To State', column: `${SHIP}[cust_State]`, noun: 'ship-to states' },
  { key: 'plant', label: 'Plant', column: 'DIM_Plant[PLANT_CODE]', labelColumn: 'DIM_Plant[PLANT_NAME]', noun: 'plants' },
  { key: 'plantState', label: 'Plant State', column: 'DIM_Plant[PLANT_REGION_NAME]', noun: 'plant states' },
  { key: 'material', label: 'Material', column: `${MAT}[mtrl_material]`, labelColumn: `${MAT}[mtrl_Product_Name]`, noun: 'materials' },
  { key: 'product', label: 'Product Name', column: `${MAT}[mtrl_Product_Name]`, noun: 'products' },
  { key: 'productGroup', label: 'Product Group', column: `${MAT}[mtrl_Product_Group]`, noun: 'product groups' },
  { key: 'productClass', label: 'Product Class', column: `${MAT}[mtrl_Product_Class]`, noun: 'product classes' },
  { key: 'productLine', label: 'Product Hierarchy', column: `${MAT}[mtrl_prod_hier1]`, noun: 'product lines' },
  { key: 'productType', label: 'Material Type', column: `${MAT}[mtrl_Product_Type]`, noun: 'material types' },
  { key: 'matGroup', label: 'Material Group', column: `${MAT}[mtrl_grp2]`, noun: 'material groups' },
  { key: 'day', label: 'Sales Day', column: 'DATE_SalesDate[DayName]', noun: 'days of the week' },
];
/** The fields the profile's sales model has (some Legacy Sales Model columns have no equivalent elsewhere). */
const SALES_DIMS = ALL_SALES_DIMS.filter((d) => available([d.column, ...[d.labelColumn ?? []].flat()].join(' '), 'sales'));
const salesMeasure = (key: string, group: string, label: string, measure: string, noun: string, format: ParetoMeasure['format'], action: string): ParetoMeasure => ({
  key,
  group,
  label,
  kind: 'sales',
  expr: `[${measure}]`,
  noun,
  format,
  action,
  help: `[${measure}] from the ${salesModelName}, over the Time Displayed window's fiscal periods (FACT_Sales_Order[sales_Fiscal_Year_Period]).`,
});

/**
 * The Company and Profit Center slicers as Legacy Sales Model filters. Company columns share names and values
 * with the Financials model's; profit centers share their L2 / L3 names, and a leaf ("P13600 CR Administrative")
 * is matched by its code (RPRCTR).
 */
export function salesScopeArgs(f: Filters): string[] {
  const args = scopeArgs({ companies: f.companies, companyScope: f.companyScope, profitCenters: [], profitCenterScope: undefined });
  const code = (pc: string) => pc.split(' ')[0];
  const COLS: Record<string, string> = { ProfitCenterL2: `${SPC}[ProfitCenterL2]`, ProfitCenterL3: `${SPC}[ProfitCenterL3]`, ProfitCenter: `${SPC}[RPRCTR]` };
  const scope = f.profitCenterScope;
  if (scope) {
    if (!scope.columns.length) return args;
    const names = scope.columns.map((c) => c.replace(/^.*\[|\]$/g, ''));
    const tuples = scope.tuples.map((t) => t.map((v, i) => (names[i] === 'ProfitCenter' ? code(v) : v)));
    const cols = names.map((n) => COLS[n]);
    args.push(cols.length === 1 ? treatas(tuples.map((t) => t[0]), cols[0]) : `TREATAS({${tuples.map((t) => `(${t.map(str).join(', ')})`).join(', ')}}, ${cols.join(', ')})`);
  } else if (f.profitCenters.length) args.push(treatas(f.profitCenters.map(code), COLS.ProfitCenter));
  return args;
}

export const PARETO_SECTIONS: Record<ParetoSection['key'], ParetoSection> = {
  income: {
    key: 'income',
    title: 'Income Statement Pareto',
    dims: [...ORG, ...IS_ACCOUNTS],
    only: IS_ACCOUNTS.map((d) => d.key),
    measures: [
      { key: 'rev', group: 'Results', label: 'Revenue', kind: 'flow', expr: '[Act Revenue SelectedTime]', dims: isAll, byAccount: ledgerGrouping(lineFilter('rev'), lineAcct('rev')), noun: 'revenue', format: 'money', action: 'Protect the top contributors first (pricing, volume, service); the long tail moves revenue little.', help: '[Act Revenue SelectedTime]' },
      { key: 'gp', group: 'Results', label: 'Gross Profit', kind: 'flow', expr: '[Act Gross Profit SelectedTime]', noun: 'gross profit', format: 'money', action: 'Margin work pays off most at the top few; units with negative gross profit are left out and noted.', help: '[Act Gross Profit SelectedTime]' },
      { key: 'ebitda', group: 'Results', label: 'EBITDA', kind: 'flow', expr: '[Act EBITDA SelectedTime]', noun: 'EBITDA', format: 'money', action: 'The earnings base rests on the top few; units with negative EBITDA are left out and noted.', help: '[Act EBITDA SelectedTime]' },
      { key: 'oi', group: 'Results', label: 'Operating Income', kind: 'flow', expr: '[Act Operating Income SelectedTime]', noun: 'operating income', format: 'money', action: 'Operating income rests on the top few; units with an operating loss are left out and noted.', help: '[Act Operating Income SelectedTime]' },
      { key: 'ni', group: 'Results', label: 'Net Income', kind: 'flow', expr: '[Act Net Income SelectedTime]', noun: 'net income', format: 'money', action: 'Profit rests on the top few; loss-making units are left out and noted.', help: '[Act Net Income SelectedTime]' },
      { key: 'exp', group: 'Costs', label: 'Expenses (before taxes & interest)', kind: 'flow', expr: '[Act Expenses Before Taxes & Interest SelectedTime]', noun: 'expenses', format: 'money', dims: isAll, byAccount: ledgerGrouping([treatas(['Expenses'], `${IS}[FinStmtLevel2]`)], [{ col: 'FinStmtLevel2', keys: ['Expenses'] }]), action: 'Focus cost work on the top items: a small cut there outweighs eliminating the long tail.', help: '[Act Expenses Before Taxes & Interest SelectedTime]: operating, marketing, G&A and D&A.' },
      { key: 'opex', group: 'Costs', label: 'Operating Expense', kind: 'flow', expr: '[Act Operating Expense SelectedTime]', noun: 'operating expense', format: 'money', dims: isAll, byAccount: ledgerGrouping(lineFilter('opex'), lineAcct('opex')), action: 'Focus cost work on the top items: a small cut there outweighs eliminating the long tail.', help: '[Act Operating Expense SelectedTime]' },
      ledgerMeasure('mkt', 'Costs', 'Marketing Expenses', lineFilter('mkt'), 'marketing expenses', COST_ACTION, lineAcct('mkt')),
      ledgerMeasure('ga', 'Costs', 'General & Administrative', lineFilter('ga'), 'general & administrative expenses', COST_ACTION, lineAcct('ga')),
      ledgerMeasure('da', 'Costs', 'Depreciation & Amortization', lineFilter('da'), 'depreciation & amortization', 'The asset base behind the top few drives most of the charge.', lineAcct('da')),
      ledgerMeasure('opexAll', 'Costs', 'All Operating Expenses (operating + marketing + G&A)', [treatas(['1OPERATING', '1MARKETING', '1GENADMIN'], `${IS}[AccountL3Key]`)], 'operating expenses', COST_ACTION, [{ col: 'AccountL3Key', keys: ['1OPERATING', '1MARKETING', '1GENADMIN'] }]),
      { key: 'cogs', group: 'Costs', label: 'Cost of Sales', kind: 'flow', expr: '[Act COGS SelectedTime]', dims: isAll, byAccount: ledgerGrouping(lineFilter('cogs'), lineAcct('cogs')), noun: 'cost of sales', format: 'money', action: 'Purchasing and freight work pays off most at the top few.', help: '[Act COGS SelectedTime]' },
      ledgerMeasure('other', 'Other Income & Taxes', 'Other Income (Expense)', lineFilter('other'), 'other income (expense)', 'A few items usually explain most of other income; check they are recurring.', lineAcct('other')),
      ledgerMeasure('int', 'Other Income & Taxes', 'Interest & Financing', lineFilter('int'), 'interest & financing costs', 'Refinancing and repayment at the top few move interest most.', lineAcct('int')),
      ledgerMeasure('tax', 'Other Income & Taxes', 'Provision for Income Taxes', lineFilter('tax'), 'income taxes', 'Tax planning reaches most of the charge through the top few.', lineAcct('tax')),
      { key: 'vEbitdaB', group: 'Variances (unfavourable only)', label: 'EBITDA short of budget', kind: 'flow', expr: '[Bgt EBITDA SelectedTime] - [Act EBITDA SelectedTime]', noun: 'EBITDA shortfall to budget', format: 'money', action: 'Lead the commentary with the top drivers; explaining the rest line by line takes time without changing the story.', help: '[Bgt EBITDA SelectedTime] − [Act EBITDA SelectedTime]; units ahead of budget are left out.' },
      { key: 'vEbitdaP', group: 'Variances (unfavourable only)', label: 'EBITDA short of plan', kind: 'flow', expr: '[Pln EBITDA SelectedTime] - [Act EBITDA SelectedTime]', noun: 'EBITDA shortfall to plan', format: 'money', action: 'Lead the commentary with the top drivers; explaining the rest line by line takes time without changing the story.', help: '[Pln EBITDA SelectedTime] − [Act EBITDA SelectedTime]; units ahead of plan are left out.' },
      { key: 'vRevB', group: 'Variances (unfavourable only)', label: 'Revenue short of budget', kind: 'flow', expr: '[Bgt Revenue SelectedTime] - [Act Revenue SelectedTime]', noun: 'revenue shortfall to budget', format: 'money', action: 'Start the volume and price review with the top few.', help: '[Bgt Revenue SelectedTime] − [Act Revenue SelectedTime]; units ahead of budget are left out.' },
      { key: 'vOpexB', group: 'Variances (unfavourable only)', label: 'Operating expense over budget', kind: 'flow', expr: '[Act Operating Expense SelectedTime] - [Bgt Operating Expense SelectedTime]', noun: 'operating expense over budget', format: 'money', dims: [...orgKeys, 'acctL4'], action: 'Ask the top few for the reason and the fix; the rest are noise.', help: '[Act Operating Expense SelectedTime] − [Bgt Operating Expense SelectedTime]; items under budget are left out.' },
    ],
  },
  balance: {
    key: 'balance',
    title: 'Balance Sheet Pareto',
    dims: [...ORG, ...BS_ACCOUNTS],
    only: BS_ACCOUNTS.map((d) => d.key),
    scopeNote: 'The model holds balances by company and profit center — not by customer, vendor or ageing bucket.',
    measures: [
      { key: 'ar', group: 'Working capital', label: 'Receivables', kind: 'balance', expr: '[Accounts Receivable]', noun: 'receivables', format: 'money', action: 'Put senior collectors and escalation on the top balances and automate reminders for the long tail; this is also where to test the allowance for doubtful accounts.', help: '[Accounts Receivable] at the As Of period.' },
      { key: 'inv', group: 'Working capital', label: 'Inventory', kind: 'balance', expr: '[Inventory]', noun: 'inventory', format: 'money', action: 'Start stock reviews (slow-moving product, reorder points) at the top sites; the long tail ties up little cash.', help: '[Inventory] at the As Of period.' },
      { key: 'ap', group: 'Working capital', label: 'Payables', kind: 'balance', expr: '[Accounts Payable]', noun: 'payables', format: 'money', action: 'Payment-term negotiations reach most of the balance through the top few.', help: '[Accounts Payable] at the As Of period.' },
      { key: 'ta', group: 'Position', label: 'Total Assets', kind: 'balance', expr: '[Total Assets]', dims: bsAll, byAccount: { kind: 'balance', expr: '[Act (Balance Sheet)]', filters: [treatas(['Assets'], `${BS}[FinStmtLevel2]`)] }, noun: 'total assets', format: 'money', action: 'Returns on the asset base are decided at the top few.', help: '[Total Assets] at the As Of period.' },
      { key: 'debt', group: 'Position', label: 'Total Debt', kind: 'balance', expr: '[Total Debt]', noun: 'debt', format: 'money', action: 'Refinancing and repayment plans start with the top few.', help: '[Total Debt] at the As Of period.' },
      ...BS_GROUPS,
    ],
  },
  cash: {
    key: 'cash',
    title: 'Cash Flow Pareto',
    dims: [...ORG, CF_LINE],
    only: ['cfline'],
    scopeNote: 'Derived from the balance sheet (indirect method). The model has no payee or vendor detail.',
    measures: [
      { key: 'uses', group: 'Cash flow statement', label: 'Uses of cash', kind: 'cash-line', expr: '', sign: -1, noun: 'cash used', format: 'money', dims: ['cfline'], action: 'The levers behind the top uses: capital-project timing, the working-capital build, payment terms and distributions.', help: 'Each line of the derived cash flow that used cash in the window.' },
      { key: 'sources', group: 'Cash flow statement', label: 'Sources of cash', kind: 'cash-line', expr: '', sign: 1, noun: 'cash generated', format: 'money', dims: ['cfline'], action: 'Check the top sources are repeatable (earnings) rather than one-off (a working-capital release, new debt).', help: 'Each line of the derived cash flow that brought cash in.' },
      { key: 'wc', group: 'Working capital by unit', label: 'Working capital build', kind: 'change', expr: '[Accounts Receivable] + [Inventory] - [Accounts Payable]', sign: 1, noun: 'cash absorbed by working capital', format: 'money', action: 'Collections, stock and payment terms at the top few release the most cash.', help: 'Increase in receivables + inventory − payables from the window’s opening to its close; units that released cash are left out.' },
      { key: 'arUp', group: 'Working capital by unit', label: 'Receivables build', kind: 'change', expr: '[Accounts Receivable]', sign: 1, noun: 'receivables build', format: 'money', action: 'Chase collections at the top few first.', help: 'Increase in [Accounts Receivable] over the window.' },
      { key: 'invUp', group: 'Working capital by unit', label: 'Inventory build', kind: 'change', expr: '[Inventory]', sign: 1, noun: 'inventory build', format: 'money', action: 'Review stock levels at the top few first.', help: 'Increase in [Inventory] over the window.' },
      { key: 'apDown', group: 'Working capital by unit', label: 'Payables paid down', kind: 'change', expr: '[Accounts Payable]', sign: -1, noun: 'payables paid down', format: 'money', action: 'Payment timing at the top few moves cash most.', help: 'Decrease in [Accounts Payable] over the window.' },
    ],
  },
  unit: {
    key: 'unit',
    title: 'Unit Economics Pareto',
    dims: [
      { key: 'pc', label: 'Plant', column: `${PC}[ProfitCenter]`, noun: 'plants' },
      { key: 'rollup', label: 'Rollup', column: `${PC}[ProfitCenterL4]`, noun: 'rollups' },
      { key: 'division', label: 'Division', column: `${PC}[ProfitCenterL3]`, noun: 'divisions' },
      { key: 'company', label: 'Company', column: 'DIM_COMPANY[CompanyNameWithCode]', noun: 'companies' },
    ],
    extra: [treatas(['SEG'], 'DIM_COMPANY[Business Segment]')],
    scopeNote: `${SEG} segment, like Unit Economics. Volume and sales come from sales orders; revenue and EBITDA from the ledger.`,
    measures: [
      { key: 'gal', group: 'Volume', label: 'Volume (gallons)', kind: 'volume', expr: 'SUM(FACT_SALES_ORDER_SUMMARY[Total QTY Gallons])', noun: 'volume', format: 'gal', action: 'Volume risk and service effort concentrate in the top few sites.', help: 'FACT_SALES_ORDER_SUMMARY[Total QTY Gallons] over the window.' },
      { key: 'bbl', group: 'Volume', label: 'Volume (barrels)', kind: 'volume', expr: 'SUM(FACT_SALES_ORDER_SUMMARY[Total QTY Barrels])', noun: 'volume', format: 'bbl', action: 'Volume risk and service effort concentrate in the top few sites.', help: 'FACT_SALES_ORDER_SUMMARY[Total QTY Barrels] over the window.' },
      { key: 'ton', group: 'Volume', label: 'Volume (short tons)', kind: 'volume', expr: 'SUM(FACT_SALES_ORDER_SUMMARY[Total QTY Short Ton])', noun: 'volume', format: 'ton', action: 'Volume risk and service effort concentrate in the top few sites.', help: 'FACT_SALES_ORDER_SUMMARY[Total QTY Short Ton] over the window.' },
      { key: 'sales', group: 'Sales orders', label: 'Sales (no freight)', kind: 'volume', expr: 'SUM(FACT_SALES_ORDER_SUMMARY[Total Sales No Freight Amt])', noun: 'sales', format: 'money', action: 'Commercial attention pays off most at the top few.', help: 'FACT_SALES_ORDER_SUMMARY[Total Sales No Freight Amt] over the window.' },
      { key: 'thru', group: 'Sales orders', label: 'Throughput cost', kind: 'volume', expr: 'SUM(FACT_SALES_ORDER_SUMMARY[Total Thruput Cost])', noun: 'throughput cost', format: 'money', action: 'Throughput contracts at the top few are worth renegotiating first.', help: 'FACT_SALES_ORDER_SUMMARY[Total Thruput Cost] over the window.' },
      { key: 'rev', group: 'Ledger', label: 'Revenue', kind: 'flow', expr: '[Act Revenue SelectedTime]', noun: 'revenue', format: 'money', action: 'Protect the top contributors first; the long tail moves revenue little.', help: '[Act Revenue SelectedTime]' },
      { key: 'ebitda', group: 'Ledger', label: 'EBITDA', kind: 'flow', expr: '[Act EBITDA SelectedTime]', noun: 'EBITDA', format: 'money', action: 'The earnings base rests on the top few sites; loss-making ones are left out and noted.', help: '[Act EBITDA SelectedTime]' },
    ],
  },
  sales: profile.salesParetoSource === 'summary' ? {
    key: 'sales',
    title: 'Sales Pareto',
    dims: ORG,
    scopeNote: 'Every business · sales summary (invoiced), by fiscal period',
    measures: [
      { key: 'sales', group: 'Invoiced', label: 'Sales (no freight)', kind: 'volume', expr: 'SUM(FACT_SALES_ORDER_SUMMARY[Total Sales No Freight Amt])', noun: 'sales', format: 'money', action: 'Protect the top businesses first (pricing, supply, service); the long tail moves sales little.', help: 'FACT_SALES_ORDER_SUMMARY[Total Sales No Freight Amt] over the window.' },
      { key: 'thru', group: 'Invoiced', label: 'Throughput cost', kind: 'volume', expr: 'SUM(FACT_SALES_ORDER_SUMMARY[Total Thruput Cost])', noun: 'throughput cost', format: 'money', action: 'Throughput contracts at the top few are worth renegotiating first.', help: 'FACT_SALES_ORDER_SUMMARY[Total Thruput Cost] over the window.' },
      { key: 'gal', group: 'Volume', label: 'Volume (gallons)', kind: 'volume', expr: 'SUM(FACT_SALES_ORDER_SUMMARY[Total QTY Gallons])', noun: 'volume', format: 'gal', action: 'Volume risk and service effort concentrate in the top few.', help: 'FACT_SALES_ORDER_SUMMARY[Total QTY Gallons] over the window.' },
      { key: 'bbl', group: 'Volume', label: 'Volume (barrels)', kind: 'volume', expr: 'SUM(FACT_SALES_ORDER_SUMMARY[Total QTY Barrels])', noun: 'volume', format: 'bbl', action: 'Volume risk and service effort concentrate in the top few.', help: 'FACT_SALES_ORDER_SUMMARY[Total QTY Barrels] over the window.' },
      { key: 'ton', group: 'Volume', label: 'Volume (short tons)', kind: 'volume', expr: 'SUM(FACT_SALES_ORDER_SUMMARY[Total QTY Short Ton])', noun: 'volume', format: 'ton', action: 'Volume risk and service effort concentrate in the top few.', help: 'FACT_SALES_ORDER_SUMMARY[Total QTY Short Ton] over the window.' },
      { key: 'invoices', group: 'Activity', label: 'Invoices', kind: 'volume', expr: 'SUM(FACT_SALES_ORDER_SUMMARY[Invoice Count])', noun: 'invoices', format: 'count', action: 'Billing and service workload concentrate in the top few.', help: 'FACT_SALES_ORDER_SUMMARY[Invoice Count] over the window.' },
    ],
  } : {
    key: 'sales',
    title: 'Sales Pareto',
    model: 'sales',
    dims: SALES_DIMS,
    extra: [treatas(['SEG'], 'DIM_Company[Business Segment]')],
    scopeNote: `${SEG} only · ${salesModelName} (invoiced), by fiscal period`,
    measures: [
      salesMeasure('sales', 'Invoiced', 'Sales', 'Invoiced Sales (USD)', 'sales', 'money', 'Protect the top customers, lanes and products first (pricing, supply, service); the long tail moves sales little.'),
      salesMeasure('margin', 'Invoiced', 'Margin', 'Invoiced Margin (USD)', 'margin', 'money', 'Margin rests on the top few; items sold below cost are left out and noted.'),
      salesMeasure('cogs', 'Invoiced', 'COGS', 'Invoiced COGS (USD)', 'COGS', 'money', 'Purchasing and production cost work pays off most at the top few.'),
      salesMeasure('freight', 'Invoiced', 'Freight', 'Invoiced Freight (USD)', 'freight', 'money', 'Freight lanes and carriers at the top few are where rate work pays off.'),
      salesMeasure('gal', 'Volume', 'Volume (gallons)', 'Invoiced QTY (GAL)', 'volume', 'gal', 'Volume risk and service effort concentrate in the top few.'),
      salesMeasure('bbl', 'Volume', 'Volume (barrels)', 'Invoiced QTY (BBL)', 'volume', 'bbl', 'Volume risk and service effort concentrate in the top few.'),
      salesMeasure('ton', 'Volume', 'Volume (short tons)', 'Invoiced QTY (ST)', 'volume', 'ton', 'Volume risk and service effort concentrate in the top few.'),
    ],
  },
};

/** The measure as ranked by `d`: its account grouping (`byAccount`) for an account field, else itself. */
export function rankedAs(section: ParetoSection, m: ParetoMeasure, d: ParetoDim): ParetoMeasure {
  if (!m.byAccount || !section.only?.includes(d.key)) return m;
  const { kind, expr, filters, acct } = m.byAccount;
  return { ...m, kind, expr, filters, acct, autoSign: true, help: kind === 'ledger' ? LEDGER_HELP : `${expr} at the As Of period, for the grouping.` };
}

/** The dimensions a measure can be ranked by. */
export function dimsFor(section: ParetoSection, m: ParetoMeasure): ParetoDim[] {
  const allowed = m.dims ?? section.dims.filter((d) => !section.only?.includes(d.key)).map((d) => d.key);
  return section.dims.filter((d) => allowed.includes(d.key));
}

const PERIOD = 'DATE_FISCALPERIOD[YearMonthDefaultAll]';
const summarize = (args: string[]) => `EVALUATE SUMMARIZECOLUMNS(\n  ${args.join(',\n  ')}\n)`;

/** The query for one measure and dimension (one balance date for change measures: run it for the opening and the close). */
export function paretoQuery(
  m: ParetoMeasure,
  d: ParetoDim,
  f: Filters,
  extra: string[],
  ctx: { label: string; time: TimeDisplayed; window?: { openKey: number; closeKey: number } }
): string | null {
  const scope = m.kind === 'sales' ? salesScopeArgs(f) : nonPeriodArgs(f);
  const base = [d.column, ...labelColumns(d), ...scope, ...extra, ...(m.filters ?? [])];
  // The static engine reads the volume segment as its only extra filter (Unit Economics' SEG).
  const segment = extra.length === 0 ? undefined : extra.length === 1 && extra[0] === PCR_FILTER ? 'SEG' : null;
  switch (m.kind) {
    case 'sales':
      if (!ctx.window) return null;
      return summarize([...base, `FILTER(ALL(${SALES_PERIOD}), ${SALES_PERIOD} > ${ctx.window.openKey} && ${SALES_PERIOD} <= ${ctx.window.closeKey})`, `"v", ${m.expr}`]);
    case 'flow': {
      const dax = summarize([...base, treatas([ctx.label], PERIOD), treatas([ctx.time], 'zHelper_TimeSelection[Description2]'), `"v", ${m.expr}`]);
      const terms = flowTerms(m.expr);
      return terms && segment !== null && !m.filters?.length && !labelColumns(d).length && FLOW_DIMS.has(d.column)
        ? tagged(dax, { kind: 'paretoFlow', f, label: ctx.label, time: ctx.time, dims: [d.column], segment, terms })
        : dax;
    }
    case 'balance':
    case 'change':
      return summarize([...base, treatas([ctx.label], PERIOD), `"v", ${m.expr}`]);
    case 'volume':
    case 'ledger': {
      if (!ctx.window) return null;
      const p = 'DATE_FISCALPERIOD[FiscalYearPeriod]';
      const dax = summarize([...base, `FILTER(ALL(${p}), VALUE(${p}) > ${ctx.window.openKey} && VALUE(${p}) <= ${ctx.window.closeKey})`, `"v", ${m.expr}`]);
      const spec = ledgerSpec(m, d, f, segment, ctx.window);
      return spec ? tagged(dax, { kind: 'ledger', spec }) : dax;
    }
    default:
      return null;
  }
}

const PCR_FILTER = treatas(['SEG'], 'DIM_COMPANY[Business Segment]');
/** Fields the static engine ranks a flow measure by (organisation, account level 4; no description columns). */
const FLOW_DIMS = new Set([...ORG.map((x) => x.column), `${PC}[ProfitCenterL3]`, `${PC}[ProfitCenterL4]`, `${IS}[AccountL4]`]);

/** A volume or ledger measure as the static engine's ledger query, when it can read it (else undefined: fixtures). */
function ledgerSpec(m: ParetoMeasure, d: ParetoDim, f: Filters, segment: string | null | undefined, w: { openKey: number; closeKey: number }): LedgerSpec | undefined {
  if (segment === null || (m.filters?.length && !m.acct)) return undefined;
  const sales = /^SUM\(FACT_SALES_ORDER_SUMMARY\[(.+)\]\)$/.exec(m.expr);
  if (m.kind === 'volume' && !sales) return undefined;
  if (m.kind === 'ledger' && m.expr !== LEDGER) return undefined;
  return {
    groupBy: [d.column, ...labelColumns(d)],
    scope: f,
    periods: { open: w.openKey, close: w.closeKey },
    segment,
    acct: m.acct,
    measures: [sales ? { as: 'v', src: 'sales', col: sales[1] } : { as: 'v', src: 'ledger' }],
  };
}

/** A query row's item name: the dimension's column (bare name in results). */
export const itemName = (d: ParetoDim, row: Record<string, unknown>) => {
  const bare = (c: string) => c.replace(/^.*\[|\]$/g, '');
  const blank = (v: unknown) => v === null || v === undefined || v === '';
  const v = row[bare(d.column)];
  const code = blank(v) ? '(none)' : String(v);
  const desc = labelColumns(d).map((c) => row[bare(c)]).find((x) => !blank(x));
  return desc ? `${String(desc)} (${code})` : code;
};

/** The dimension's description column(s), as a list. */
const labelColumns = (d: ParetoDim) => (Array.isArray(d.labelColumn) ? d.labelColumn : d.labelColumn ? [d.labelColumn] : []);
