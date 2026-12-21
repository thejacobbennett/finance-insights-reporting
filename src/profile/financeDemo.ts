import logo from '@/assets/finance-demo-logo.svg';

import type { ModelProfile, SalesModelMapping } from './types';

/**
 * "Finance Demo" (s4-finance-demo repo, published to the Test Space workspace):
 * an obfuscated S/4-style copy of the ECC model. Same measures, helper and
 * field-parameter tables; differs in the fact grain (journal entry lines, with
 * budget and plan in their own fact tables) and in dimension column names.
 *
 * Hierarchy levels sit one deeper than ECC's and carry no node keys, so the
 * level text stands in for the key: ECC AccountL2Key "1REVENUES" = Level3Text
 * "Revenues", AccountL3Key "1OPERATING" = Level4Text "Operating Expenses".
 */
const IS = 'DIM_GLHier_IncStmt';
const BS = 'DIM_GLHier_BalSheet';
const PC = 'DIM_ProfitCenterHier';
const F = 'FACT_Financials';
const SS = 'FACT_SalesSummary';

/** ECC field parameters use "Parameter Fields" / "Parameter Order"; `label` is the display column when renamed. */
const fieldParam = (table: string, label?: string): Record<string, string> => ({
  [`${table}[Parameter Fields]`]: `${table}[${table} Fields]`,
  [`${table}[Parameter Order]`]: `${table}[${table} Order]`,
  ...(label ? { [`${table}[Parameter]`]: `${table}[${label}]` } : {}),
});

/**
 * "Sales Demo" (s4-sales-demo repo, published to Test Space): the S4 Sales Model on invented invoices that tie to
 * this model's ledger. Maps the Legacy Sales Model names the Sales section queries in.
 */
const SPC = 'DIM_ProfitCenterHier';
const MAT = 'DIM_Material';
const customer = (t: string) => ({
  [`${t}[cust_Code]`]: `${t}[CustomerCode]`,
  [`${t}[cust_Name]`]: `${t}[Customer]`,
  [`${t}[cust_City]`]: `${t}[CityName]`,
  [`${t}[cust_State]`]: `${t}[Region]`,
});
const salesDemo: SalesModelMapping = {
  modelName: 'Sales Demo model',
  tables: { DIM_ProfitCenterHierarchy: SPC, FACT_Sales_Order: 'FACT_Invoices', DATE_SalesDate: 'DATE_Sales' },
  columns: {
    'DIM_Company[Business Segment]': 'DIM_Company[BusinessSegment]',
    'DIM_Company[CompanyGroup]': 'DIM_Company[Company]',
    // Profit center leaves sit at level 4 or 5 here; "110001" is both the code and the Financials slicer's prefix.
    'DIM_ProfitCenterHierarchy[RPRCTR]': `${SPC}[ProfitCenter]`,
    'DIM_ProfitCenterHierarchy[ProfitCenterL2]': `${SPC}[Level2Text]`,
    'DIM_ProfitCenterHierarchy[ProfitCenterL3]': `${SPC}[Level3Text]`,
    'DIM_ProfitCenterHierarchy[ProfitCenterL4]': `${SPC}[Level4Text]`,
    'DIM_ProfitCenterHierarchy[ProfitCenterL5]': `${SPC}[Level5Text]`,
    'DIM_ProfitCenterHierarchy[ProfitCenterL6]': `${SPC}[Level5Text]`,
    ...customer('DIM_SoldToCustomer'),
    ...customer('DIM_ShipToCustomer'),
    'DIM_Plant[PLANT_CODE]': 'DIM_Plant[PlantCode]',
    'DIM_Plant[PLANT_NAME]': 'DIM_Plant[Plant]',
    'DIM_Plant[PLANT_REGION_NAME]': 'DIM_Plant[Region]',
    [`${MAT}[mtrl_material]`]: `${MAT}[MaterialCode]`,
    [`${MAT}[mtrl_Product_Name]`]: `${MAT}[Material]`,
    [`${MAT}[mtrl_Product_Group]`]: `${MAT}[ProductGroup]`,
    [`${MAT}[mtrl_Product_Class]`]: `${MAT}[Product Family]`,
    [`${MAT}[mtrl_prod_hier1]`]: `${MAT}[ProductHierarchyL1Desc]`,
    [`${MAT}[mtrl_Product_Type]`]: `${MAT}[ProductType]`,
    'FACT_Sales_Order[sales_Fiscal_Year_Period]': 'FACT_Invoices[FiscalYrPeriod]',
  },
  literals: { SEG: 'Industrial Materials' },
  rewrites: [
    [/\[Invoiced Sales \(USD\)\]/g, '[Invoiced Amt No Freight (USD)]'],
    // The fiscal period is text here ("2027004"): quote the numbers it's compared with.
    [/(FACT_Sales_Order\[sales_Fiscal_Year_Period\]\s*(?:<=|>=|<>|=|<|>)\s*)(\d{7})\b/g, '$1"$2"'],
  ],
  shimMeasures: { 'Invoiced QTY (ST)': { table: 'FACT_Invoices', expression: 'SUM(FACT_Invoices[InvoiceQuantity_ST])' } },
  missing: [`${MAT}[mtrl_grp2]`],
};

export const financeDemo: ModelProfile = {
  id: 'finance-demo',
  appName: 'Finance Demo',
  productName: 'Finance Demo',
  orgName: 'Summit Ridge Holdings',
  modelName: 'Finance Demo model',
  modelLocation: 'workspace Test Space',
  logo,
  // The demo data (and its date table) start in FY2024.
  firstFiscalYear: 2024,
  // Industrial Materials (polymers, resin additives, adhesives, sealants) is the bulk, gallon-measured business, like SEG.
  volumeSegment: { name: 'Industrial Materials', example: 'Summit Ridge Polymers Inc.' },
  tables: {
    FACT_SAP_PCA01: F,
    FACT_SALES_ORDER_SUMMARY: SS,
    DIM_SAP_HIERARCHY_1INCSTMT: IS,
    DIM_SAP_HIERARCHY_7BALSHEET: BS,
    DIM_SAP_HIERARCHY_PCDEMO: PC,
  },
  columns: {
    // Ledger: actuals are the journal entry lines; budget and plan are separate facts.
    'FACT_SAP_PCA01[ACTUAL]': `${F}[AmountInCompanyCodeCurrency]`,
    'FACT_SAP_PCA01[BUDGET]': 'FACT_Budget[BudgetAmountInCompanyCodeCurrency]',
    'FACT_SAP_PCA01[PLAN]': 'FACT_Plan[PlannedAmountInCompanyCodeCurrency]',
    'FACT_SAP_PCA01[FISCPER]': { to: `${F}[FiscalYearPeriod]`, value: 'number' },
    'FACT_SAP_PCA01[Closed Flag]': `${F}[ClosedFlag]`,
    'FACT_SAP_PCA01[RBUKRS]': `${F}[CompanyCode]`,
    'FACT_SAP_PCA01[RPRCTR]': `${F}[ProfitCenterCode]`,
    'FACT_SAP_PCA01[RACCT]': `${F}[GLAccountCode]`,

    // Fiscal period number (1–12, 13) is FiscalPeriodNum here.
    'DATE_FISCALPERIOD[PeriodNum]': 'DATE_FISCALPERIOD[FiscalPeriodNum]',
    'DATE_FISCALPERIOD_TRENDS[PeriodNum]': 'DATE_FISCALPERIOD_TRENDS[FiscalPeriodNum]',

    'DIM_COMPANY[Business Segment]': 'DIM_Company[BusinessSegment]',
    'DIM_COMPANY[COMPANY_CODE]': 'DIM_Company[CompanyCode]',
    'DIM_COMPANY[COMPANY_NAME]': 'DIM_Company[Company]',

    'DIM_SAP_HIERARCHY_PCDEMO[RPRCTR]': `${PC}[ProfitCenterCode]`,
    'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenter]': `${PC}[ProfitCenterFull]`,
    'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL2]': `${PC}[Level2Text]`,
    'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL3]': `${PC}[Level3Text]`,
    'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL4]': `${PC}[Level4Text]`,
    'DIM_SAP_HIERARCHY_PCDEMO[ProfitCenterL5]': `${PC}[Level5Text]`,

    // Keys first: a result column shared by a key and its name reads back as both.
    'DIM_SAP_HIERARCHY_1INCSTMT[RACCT]': `${IS}[GLAccount]`,
    'DIM_SAP_HIERARCHY_1INCSTMT[RACCTSort]': `${IS}[GLAccount]`,
    'DIM_SAP_HIERARCHY_1INCSTMT[AccountL2Key]': { to: `${IS}[Level3Text]`, value: 'reverseLiteral' },
    'DIM_SAP_HIERARCHY_1INCSTMT[AccountL2]': `${IS}[Level3Text]`,
    'DIM_SAP_HIERARCHY_1INCSTMT[AccountL3Key]': { to: `${IS}[Level4Text]`, value: 'reverseLiteral' },
    'DIM_SAP_HIERARCHY_1INCSTMT[AccountL3]': `${IS}[Level4Text]`,
    'DIM_SAP_HIERARCHY_1INCSTMT[AccountL4Key]': { to: `${IS}[Level5Text]`, value: 'reverseLiteral' },
    'DIM_SAP_HIERARCHY_1INCSTMT[AccountL4]': `${IS}[Level5Text]`,
    'DIM_SAP_HIERARCHY_1INCSTMT[AccountL5Key]': { to: `${IS}[Level6Text]`, value: 'reverseLiteral' },
    'DIM_SAP_HIERARCHY_1INCSTMT[AccountL5]': `${IS}[Level6Text]`,

    'DIM_SAP_HIERARCHY_7BALSHEET[RACCT]': `${BS}[GLAccount]`,
    'DIM_SAP_HIERARCHY_7BALSHEET[RACCTSort]': `${BS}[GLAccount]`,

    // Sales order summary: the S4 invoice summary (company x profit center x fiscal period), from the Sales Demo's invoices.
    'FACT_SALES_ORDER_SUMMARY[Total QTY Gallons]': `${SS}[TotalInvoiceQuantity_GAL]`,
    'FACT_SALES_ORDER_SUMMARY[Total QTY Barrels]': `${SS}[TotalInvoiceQuantity_BBL]`,
    'FACT_SALES_ORDER_SUMMARY[Total QTY Short Ton]': `${SS}[TotalInvoiceQuantity_ST]`,
    'FACT_SALES_ORDER_SUMMARY[Total Sales No Freight Amt]': `${SS}[TotalInvoiceAmountNoFreight_USD]`,
    'FACT_SALES_ORDER_SUMMARY[Total Thruput Cost]': `${SS}[TotalThruCost_USD]`,
    'FACT_SALES_ORDER_SUMMARY[Invoice Count]': `${SS}[InvoiceCount]`,
    'FACT_SALES_ORDER_SUMMARY[Sold To Customer Count]': `${SS}[SoldToCustomerCount]`,
    'FACT_SALES_ORDER_SUMMARY[Ship To Customer Count]': `${SS}[ShipToCustomerCount]`,
    'FACT_SALES_ORDER_SUMMARY[sales_Fiscal_Year_Period]': `${SS}[FiscalYrPeriod]`,

    // Field parameters keep Power BI's default "<table> Fields / Order" column names here.
    ...fieldParam('zParameter_IncomeStmtMeasures'),
    ...fieldParam('zParameter_IncomeStmtDimensions'),
    ...fieldParam('zParameter_IncomeStmtDimensions_Level2'),
    ...fieldParam('zParameter_BalSheetMeasures', 'zParameter_BalSheetMeasures'),
  },
  literals: {
    // Income-statement hierarchy node keys → level text.
    '1REVENUES': 'Revenues',
    '1COSTS': 'Cost of Sales',
    '1EXPENSES': 'Expenses',
    '1OPERATING': 'Operating Expenses',
    '1MARKETING': 'Marketing Expenses',
    '1GENADMIN': 'General & Administrative',
    '1DEPRAMORT': 'Depreciation & Amortization',
    '1INTEREST': 'Interest & Other Financing Costs',
    '1OTHINCOME': 'Other Income',
    '1PROVTAXES': 'Provision for Income Taxes',
    // Level 4 expense groups (Unit Economics' cost-to-serve lines) → the demo's expense categories. Groups with no
    // counterpart match nothing, and what's left of Operating + Marketing + G&A falls to "Office, insurance, other".
    '1OPERSAL': 'Salaries & Wages',
    '1OPEREMP': 'Employee Benefits',
    '1MKTSAL': 'Selling Salaries',
    '1ADMSAL': 'Administrative Salaries',
    '1OPERRENT': 'Facilities',
    '1ADMCONT': 'Professional Fees',
    '1ADMMGMT': 'Corporate Allocations',
    // Volume reporting's segment.
    SEG: 'Industrial Materials',
    // Legend toggle (zHelper_ToggleActiveImages[Stage]).
    'Only Show Closed Periods in Actuals': 'Only Show Closed Periods',
  },
  rewrites: [
    // Closed Flag is text "0"/"1" in ECC, a whole number here.
    [/(FACT_SAP_PCA01\[Closed Flag\]\s*(?:=|<>)\s*)"([01])"/g, '$1$2'],
    [/(FACT_SAP_PCA01\[Closed Flag\]\s+IN\s*)\{\s*"0"\s*,\s*"1"\s*\}/g, '$1{0, 1}'],
    // FISCPER is a number in ECC, text ("2027003") here: quote the literals it's compared with.
    [/(FACT_SAP_PCA01\[FISCPER\]\s*(?:<=|>=|<>|=|<|>)\s*)(\d{7})\b/g, '$1"$2"'],
    [
      /TREATAS\(\{([\d,\s]+)\},(\s*FACT_SAP_PCA01\[FISCPER\])/g,
      (_m, list, col) => `TREATAS({${list.split(',').map((v) => `"${v.trim()}"`).join(', ')}},${col}`,
    ],
    // A FISCPER max read back as a number.
    [/MAX\(FACT_SAP_PCA01\[FISCPER\]\)/g, 'IF(ISBLANK(MAX(FACT_SAP_PCA01[FISCPER])), BLANK(), VALUE(MAX(FACT_SAP_PCA01[FISCPER])))'],
    // Every FACT_Financials row is an actual (budget and plan live in their own tables).
    [/FACT_SAP_PCA01\[ActPlanStatus\]\s*=\s*"Actual"/g, 'NOT ISBLANK(FACT_SAP_PCA01[Closed Flag])'],
  ],
  shimMeasures: {},
  missing: [
    // No EAE plant & region mapping, and the S4 invoice summary has no thru-fee revenue.
    'DIM_EAE_HIER_FIN',
    'FACT_SALES_ORDER_SUMMARY[Total Sales Thru Fee]',
    // Budget and plan are separate facts, so there's no actual/plan status on a ledger line.
    'FACT_SAP_PCA01[ActPlanStatus]',
  ],
  disabled: ['drivers', 'insights'],
  enabled: ['documentDrill', 'sales', 'intercompany'],
  sales: salesDemo,
  // The Sales Pareto ranks the Finance Demo's FACT_SalesSummary (every business has volume), not the Sales Demo model.
  salesParetoSource: 'summary',
};
