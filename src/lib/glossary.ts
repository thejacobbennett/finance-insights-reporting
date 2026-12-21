/**
 * Standard definitions for the metrics named across the report, shown in the
 * "?" tooltip beside each label (see `MetricInfo`). Labels are matched loosely:
 * case, punctuation and period tags ("FY25", "CY", "PYTD"…) are ignored, so
 * "Expenses FY25", "FY25 Revenue" and "Revenue CY" all find their entry.
 */
export interface MetricDef {
  /** Display name in the tooltip heading. */
  term: string;
  definition: string;
  formula?: string;
  /** How this report's model derives it, where that differs from the textbook. */
  note?: string;
  /** Normalized labels (see `normalize`) or patterns that name this metric. */
  aliases: (string | RegExp)[];
}

export const GLOSSARY: MetricDef[] = [
  // --- Income statement ----------------------------------------------------
  {
    term: 'Revenue',
    definition: 'Income earned from selling goods and services in the period, before any costs are deducted.',
    formula: 'Sum of revenue accounts',
    aliases: ['revenue', 'revenues', 'sales', 'net sales', 'total revenue', 'act revenue'],
  },
  {
    term: 'Revenue growth',
    definition: 'How much revenue changed against the earlier period, as a percentage.',
    formula: '(Revenue this period − Revenue prior period) ÷ |Revenue prior period|',
    aliases: ['revenue growth', 'yoy growth'],
  },
  {
    term: 'Cost of sales',
    definition: 'Direct costs of producing the goods or services sold — materials, freight, direct labor and production overhead.',
    formula: 'Sum of cost of sales accounts',
    aliases: ['cost of sales', 'cost of goods sold', 'cogs', 'costs of sales'],
  },
  {
    term: 'Gross profit',
    definition: 'What is left of revenue after the direct cost of the goods and services sold; the earnings available to cover operating expenses.',
    formula: 'Revenue − Cost of sales',
    aliases: ['gross profit', 'gross margin', 'gross margin $', 'gm'],
  },
  {
    term: 'Gross margin %',
    definition: 'Gross profit as a share of revenue: how many cents of each revenue dollar remain after direct costs.',
    formula: 'Gross profit ÷ Revenue',
    aliases: ['margin %', 'gross margin %', 'gross margin pct', 'gross profit margin', 'gross profit %', 'gm %'],
  },
  {
    term: 'Operating expenses',
    definition: 'Costs of running the business that are not part of cost of sales, such as operations, selling and administration.',
    note: 'In the P&L lines, “Operating expenses” is the Operating category (1OPERATING); Marketing and G&A are shown separately.',
    aliases: ['operating expenses', 'opex', 'operating expense'],
  },
  {
    term: 'Expenses',
    definition: 'The operating cost base: operating, marketing and general & administrative expenses, shown as a positive cost.',
    formula: 'Operating + Marketing + G&A',
    note: 'Excludes cost of sales and depreciation & amortization.',
    aliases: ['expenses', 'total expenses', 'operating marketing g&a'],
  },
  {
    term: 'Marketing expenses',
    definition: 'Costs of promoting and selling products: advertising, sales staff, commissions and related spend.',
    aliases: ['marketing', 'marketing expenses', 'selling expenses'],
  },
  {
    term: 'General & administrative',
    definition: 'Overhead costs not tied to producing or selling — executive, finance, HR, IT, legal, office and similar.',
    aliases: ['g&a', 'general & admin', 'general & administrative', 'general and administrative', 'general & admin.'],
  },
  {
    term: 'EBITDA',
    definition: 'Earnings before interest, taxes, depreciation and amortization — a measure of operating profitability before financing, tax and non-cash asset charges.',
    formula: 'Gross profit − Operating − Marketing − G&A   (= Operating income + D&A)',
    aliases: ['ebitda'],
  },
  {
    term: 'EBITDA margin',
    definition: 'EBITDA as a share of revenue: operating profitability per revenue dollar.',
    formula: 'EBITDA ÷ Revenue',
    aliases: ['ebitda margin', 'ebitda %', 'ebitda margin %'],
  },
  {
    term: 'Depreciation & amortization',
    definition: 'Non-cash charges that spread the cost of fixed assets (depreciation) and intangible assets (amortization) over their useful lives.',
    aliases: ['d&a', 'depreciation & amortization', 'depreciation and amortization', 'depreciation'],
  },
  {
    term: 'Operating income',
    definition: 'Profit from core operations after all operating costs, including depreciation & amortization, but before other income, interest and taxes. Also called EBIT.',
    formula: 'EBITDA − D&A',
    aliases: ['operating income', 'ebit', 'operating profit'],
  },
  {
    term: 'Terminal contribution',
    definition: 'Summit Ridge’s operating-income subtotal: what the terminals and units contribute after their operating costs and depreciation & amortization.',
    formula: 'EBITDA − D&A',
    aliases: ['terminal contribution', 'tc'],
  },
  {
    term: 'Terminal contribution margin',
    definition: 'Terminal contribution as a share of revenue.',
    formula: 'Terminal contribution ÷ Revenue',
    aliases: ['terminal contrib. margin', 'terminal contribution margin', 'terminal contrib margin'],
  },
  {
    term: 'Other income (expense)',
    definition: 'Gains and losses outside core operations, such as asset sales, investment income and miscellaneous items.',
    aliases: ['other income', 'other income (expense)', 'other income expense', 'other income/(expense)'],
  },
  {
    term: 'Interest & financing',
    definition: 'The cost of borrowed funds: interest expense and other financing charges, net of interest income.',
    aliases: ['interest & financing', 'interest', 'interest expense', 'interest & other financing costs'],
  },
  {
    term: 'Net income before taxes',
    definition: 'Profit after all operating and non-operating items but before income taxes. Also called pre-tax income.',
    formula: 'Operating income + Other income (expense) − Interest & financing',
    aliases: ['net income before taxes', 'profit before tax', 'pre-tax income', 'income before taxes', 'nibt', 'pbt'],
  },
  {
    term: 'Income taxes',
    definition: 'Current and deferred income tax expense recognized for the period.',
    aliases: ['income taxes', 'provision for income taxes', 'taxes', 'tax'],
  },
  {
    term: 'Net income',
    definition: 'The bottom line: profit after every cost, including interest and taxes.',
    formula: 'Net income before taxes − Income taxes',
    aliases: ['net income', 'net income after taxes', 'net profit', 'ni', 'niat'],
  },
  {
    term: 'Net margin',
    definition: 'Net income as a share of revenue: the profit kept from each revenue dollar.',
    formula: 'Net income ÷ Revenue',
    aliases: ['net margin', 'net income margin', 'net margin %', 'net income margin %', 'net income %', 'net profit margin'],
  },
  {
    term: 'CAGR',
    definition: 'Compound annual growth rate: the steady yearly rate that would take a value from its first to its last year.',
    formula: '(Last ÷ First)^(1 ÷ years) − 1',
    note: 'Only defined when both endpoints are positive.',
    aliases: ['cagr', /^\d+ yr cagr$/],
  },
  {
    term: 'Expense per revenue $',
    definition: 'How many cents of operating expense it takes to earn each dollar of revenue. Lower is more efficient.',
    formula: 'Expenses ÷ Revenue',
    aliases: ['expense per revenue $', 'expense to revenue', 'expense ratio'],
  },
  {
    term: 'Expense per gross-margin $',
    definition: 'Operating expense carried by each dollar of gross margin. Above $1.00 the cost base consumes all the gross margin.',
    formula: 'Expenses ÷ Gross margin',
    aliases: ['expense per gross margin $'],
  },
  {
    term: 'Expense vs GM growth',
    definition: 'Whether costs are growing faster than gross margin. Positive means expenses are outgrowing the margin that pays for them.',
    formula: 'Expense CAGR − Gross margin CAGR',
    aliases: ['expense vs gm growth'],
  },
  {
    term: 'Share of scope expense',
    definition: 'This unit’s share of total expenses for everything in the current filters.',
    formula: 'Unit expenses ÷ Total expenses in scope',
    aliases: ['share of scope expense'],
  },
  {
    term: 'Years expense rose',
    definition: 'How many of the years compared saw expenses increase over the year before.',
    aliases: ['years expense rose'],
  },

  // --- Balance sheet -------------------------------------------------------
  {
    term: 'Cash',
    definition: 'Cash and cash equivalents on the balance sheet at the period end.',
    aliases: ['cash', 'cash & equivalents', 'cash and cash equivalents', 'closing cash', 'cash balance'],
  },
  {
    term: 'Opening cash',
    definition: 'The cash balance at the start of the window — the prior period’s closing balance.',
    aliases: ['opening cash'],
  },
  {
    term: 'Accounts receivable',
    definition: 'Amounts customers owe for goods and services already delivered and invoiced.',
    aliases: ['accounts receivable', 'receivables', 'a/r', 'ar', 'trade receivables'],
  },
  {
    term: 'Inventory',
    definition: 'Raw materials, work in progress and finished goods held for sale, at cost.',
    aliases: ['inventory', 'inventories'],
  },
  {
    term: 'Accounts payable',
    definition: 'Amounts owed to suppliers for goods and services received but not yet paid.',
    aliases: ['payables', 'accounts payable', 'a/p', 'ap', 'trade payables'],
  },
  {
    term: 'PP&E',
    definition: 'Property, plant and equipment: long-lived physical assets, net of accumulated depreciation.',
    aliases: ['pp&e', 'property plant & equipment', 'property plant and equipment', 'fixed assets'],
  },
  {
    term: 'Current assets',
    definition: 'Assets expected to turn into cash within a year: cash, receivables, inventory and other short-term assets.',
    aliases: ['current assets', 'total current assets'],
  },
  {
    term: 'Current liabilities',
    definition: 'Obligations due within a year: payables, accrued expenses, short-term debt and the current portion of long-term debt.',
    aliases: ['current liabilities', 'total current liabilities', 'other current liab.'],
  },
  {
    term: 'Total assets',
    definition: 'Everything the business owns or controls that has economic value.',
    formula: 'Total liabilities + Equity',
    aliases: ['total assets', 'assets', 'opening total assets', 'closing total assets'],
  },
  {
    term: 'Working capital',
    definition: 'Short-term liquidity: the current assets left after paying all current liabilities.',
    formula: 'Current assets − Current liabilities',
    aliases: ['working capital', 'net working capital'],
  },
  {
    term: 'Total debt',
    definition: 'Borrowings and other obligations owed to others.',
    note: 'In this model Total Debt is total liabilities, so it includes payables and accruals as well as borrowings.',
    aliases: ['total debt', 'debt'],
  },
  {
    term: 'Total liabilities',
    definition: 'Everything the business owes to others: payables, accruals, borrowings and other obligations, current and long-term.',
    formula: 'Total assets − Equity',
    aliases: ['total liabilities', 'liabilities'],
  },
  {
    term: 'Net debt',
    definition: 'Debt left after using all available cash to repay it. Negative means more cash than debt.',
    formula: 'Total debt − Cash',
    aliases: ['net debt', 'cash & net debt'],
  },
  {
    term: 'Equity',
    definition: 'The owners’ residual claim on the business: what remains after all liabilities are paid.',
    formula: 'Total assets − Total liabilities',
    aliases: ['equity', 'stockholders equity', 'shareholders equity', 'total equity', 'total stockholders equity'],
  },
  {
    term: 'Current ratio',
    definition: 'Ability to pay short-term obligations from short-term assets. Above 1.0× means current assets exceed current liabilities.',
    formula: 'Current assets ÷ Current liabilities',
    aliases: ['current ratio'],
  },
  {
    term: 'Quick ratio',
    definition: 'A stricter liquidity test than the current ratio: excludes inventory, which may be slow to turn into cash. Also called the acid-test ratio.',
    formula: '(Current assets − Inventory) ÷ Current liabilities',
    aliases: ['quick ratio', 'acid test ratio', 'current & quick ratio'],
  },
  {
    term: 'Cash ratio',
    definition: 'The strictest liquidity test: the share of current liabilities that cash alone could pay today.',
    formula: 'Cash ÷ Current liabilities',
    aliases: ['cash ratio'],
  },
  {
    term: 'Debt-to-equity',
    definition: 'Financial leverage: how much of the business is funded by creditors for each dollar funded by owners.',
    formula: 'Total debt ÷ Equity',
    aliases: ['d/e ratio', 'd/e', 'debt to equity', 'debt-to-equity', 'debt to equity ratio', 'debt-to-equity ratio'],
  },
  {
    term: 'Debt to assets',
    definition: 'The share of assets financed by debt rather than equity.',
    formula: 'Total debt ÷ Total assets',
    aliases: ['debt to assets', 'debt-to-assets', 'debt ratio'],
  },
  {
    term: 'Equity ratio',
    definition: 'The share of assets financed by owners’ equity; the complement of debt to assets.',
    formula: 'Equity ÷ Total assets',
    aliases: ['equity ratio'],
  },
  {
    term: 'DSO — Days sales outstanding',
    definition: 'Average number of days it takes to collect payment after a sale. Lower is better.',
    formula: 'Accounts receivable ÷ Revenue × Days in period',
    aliases: ['dso', 'days sales outstanding'],
  },
  {
    term: 'DIO — Days inventory outstanding',
    definition: 'Average number of days inventory is held before it is sold. Lower is better.',
    formula: 'Inventory ÷ Cost of sales × Days in period',
    aliases: ['dio', 'days inventory outstanding', 'days inventory'],
  },
  {
    term: 'DPO — Days payables outstanding',
    definition: 'Average number of days taken to pay suppliers. Higher holds on to cash longer.',
    formula: 'Accounts payable ÷ Cost of sales × Days in period',
    aliases: ['dpo', 'days payables outstanding', 'days payable outstanding'],
  },
  {
    term: 'Cash conversion cycle',
    definition: 'Days between paying suppliers and collecting from customers — how long cash is tied up in operations. Lower is better.',
    formula: 'DSO + DIO − DPO',
    aliases: ['cash conversion cycle', 'ccc'],
  },
  {
    term: 'Interest coverage',
    definition: 'How many times operating income covers interest and financing costs. Higher means debt service is safer.',
    formula: 'Operating income ÷ Interest & financing costs',
    aliases: ['interest coverage', 'interest coverage ratio', 'times interest earned'],
  },
  {
    term: 'Return on equity (ROE)',
    definition: 'Profit earned on the owners’ investment. The DuPont view splits it into profitability, asset efficiency and leverage.',
    formula: 'Net income ÷ Equity   = Net margin × Asset turnover × Financial leverage',
    note: 'Uses rolling-12-month net income and revenue with balances at each date.',
    aliases: ['roe', 'return on equity', 'roe movement', 'opening roe', 'closing roe'],
  },
  {
    term: 'Margin impact (ROE)',
    definition: 'The part of the change in ROE explained by the change in net margin, holding turnover and leverage at their opening levels.',
    formula: 'ΔNet margin × Opening turnover × Opening leverage',
    aliases: ['margin impact'],
  },
  {
    term: 'Turnover impact (ROE)',
    definition: 'The part of the change in ROE explained by asset turnover (revenue ÷ total assets), after the margin step.',
    formula: 'Closing margin × ΔAsset turnover × Opening leverage',
    aliases: ['turnover impact', 'asset turnover'],
  },
  {
    term: 'Leverage impact (ROE)',
    definition: 'The part of the change in ROE explained by financial leverage (total assets ÷ equity), after the margin and turnover steps.',
    formula: 'Closing margin × Closing turnover × ΔLeverage',
    aliases: ['leverage impact', 'financial leverage'],
  },

  // --- Cash flow -----------------------------------------------------------
  {
    term: 'Operating cash flow',
    definition: 'Cash generated by day-to-day operations: net income adjusted for non-cash items and changes in working capital.',
    formula: 'Net income + D&A ± Change in working capital',
    note: 'Derived from balance-sheet movements; the model has no cash flow statement.',
    aliases: ['operating cash flow', 'operating activities', 'cash from operations', 'ocf', 'cfo'],
  },
  {
    term: 'Investing cash flow',
    definition: 'Cash spent on or received from long-term assets — capital expenditure, acquisitions and asset sales.',
    formula: '−(Change in PP&E + D&A) − Change in investments & other',
    aliases: ['investing', 'investing activities', 'investing cash flow', 'cash from investing'],
  },
  {
    term: 'Financing cash flow',
    definition: 'Cash raised from or returned to lenders and owners — borrowing, repayments and distributions.',
    formula: 'Change in debt + Change in equity − Net income',
    aliases: ['financing', 'financing activities', 'financing cash flow', 'cash from financing'],
  },
  {
    term: 'Free cash flow',
    definition: 'Cash from operations left after investing to maintain and grow the asset base; what is available to repay debt or distribute.',
    formula: 'Operating cash flow + Capital expenditure (a negative outflow)',
    aliases: ['free cash flow', 'fcf', 'free cash flow & net debt'],
  },
  {
    term: 'Cash conversion',
    definition: 'How much of EBITDA turned into operating cash. Near or above 100% means profits are backed by cash.',
    formula: 'Operating cash flow ÷ EBITDA',
    aliases: ['cash conversion', 'cash conversion %'],
  },
  {
    term: 'OPEX coverage',
    definition: 'Months of operating expenses the current cash balance could fund with no new receipts.',
    formula: 'Cash ÷ Monthly operating expenses',
    aliases: ['opex coverage'],
  },
  {
    term: 'Liquidity position',
    definition: 'Current assets set against current liabilities: the cushion available to meet short-term obligations.',
    formula: 'Current assets vs Current liabilities',
    aliases: ['liquidity position'],
  },
];

/** Period and comparison tags that wrap a metric name in a label, e.g. "FY25", "CY", "PYTD". */
const PERIOD_TAG = /^(fy\s?\d{2,4}|\d{4}|cy|py|ly|pytd|pyqtd|ytd|qtd|mtd|r12|prior r12|act|actual|bgt|budget|pln|plan)$/;

/** Lowercase, plain-word form of a label for matching. */
export function normalize(label: string): string {
  const words = label
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9&%$/.]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  // Strip period tags from both ends: "FY25 Revenue", "Expenses FY25", "Net Income Prior R12".
  while (words.length > 1 && PERIOD_TAG.test(words[0])) words.shift();
  for (;;) {
    if (words.length > 2 && PERIOD_TAG.test(words.slice(-2).join(' '))) words.splice(-2);
    else if (words.length > 1 && PERIOD_TAG.test(words[words.length - 1])) words.pop();
    else break;
  }
  return words.join(' ');
}

const EXACT = new Map<string, MetricDef>();
const PATTERNS: [RegExp, MetricDef][] = [];
for (const def of GLOSSARY)
  for (const a of def.aliases) {
    if (typeof a === 'string') EXACT.set(normalize(a), def);
    else PATTERNS.push([a, def]);
  }

/** The glossary entry a label names, if any. */
export function findMetric(label: string): MetricDef | undefined {
  const key = normalize(label);
  if (!key) return undefined;
  return EXACT.get(key) ?? PATTERNS.find(([re]) => re.test(key))?.[1];
}
