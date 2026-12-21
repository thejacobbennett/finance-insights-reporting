/**
 * A model profile adapts the app to one semantic model.
 *
 * The app writes every DAX query in one canonical vocabulary — the table,
 * column and measure names of the ECC Financials Model — and reads
 * result columns by those names. A profile translates a query into its own
 * model's names on the way out, and the result columns back on the way in
 * (see translate.ts). The ECC profile is the identity.
 *
 * To fit the app to a new model: copy financeDemo.ts, map each canonical name
 * the model spells differently, and run `npm run profile:check -- <profile>`.
 */

/** Feature areas a profile can switch off when its model lacks the data behind them. */
export type FeatureKey =
  | 'unitEconomics'
  | 'cashFlow'
  | 'planning'
  | 'drivers'
  | 'insights'
  | 'explore'
  | 'closeStatus'
  /** Sales section: the Legacy Sales Model (a second connector; ECC only). */
  | 'sales'
  /** P&L matrix → accounting documents → journal entry lines (needs a document-grain fact). */
  | 'documentDrill'
  /** "Eliminate intercompany" slicer (needs FACT_SAP_PCA01[Intercompany], a trading-partner flag on ledger lines). */
  | 'intercompany';

/** How a translated result column's values map back to canonical values. */
export type ValueKind = 'number' | 'reverseLiteral';

export interface ColumnMap {
  /** Target `Table[Column]` in the profile's model. */
  to: string;
  /** Convert result values back: to numbers, or through the reverse of `literals`. */
  value?: ValueKind;
}

/** A measure the model lacks, defined in the query (DEFINE MEASURE) whenever the query references it. */
export interface ShimMeasure {
  /** Host table for the DEFINE MEASURE (any table of the target model). */
  table: string;
  /** DAX in the *target* model's names. */
  expression: string;
}

/**
 * How canonical DAX maps onto one semantic model. The profile itself maps the Financials model; `sales` maps the
 * second model behind the Sales section, whose canonical vocabulary is the Legacy Sales Model's.
 */
export interface ModelMapping {
  /**
   * Canonical table → target table, for references the column map doesn't
   * cover (bare table refs, unmapped columns, query-scoped measures).
   */
  tables: Record<string, string>;
  /** Canonical `Table[Column]` → target column (a different table is fine). */
  columns: Record<string, string | ColumnMap>;
  /** Canonical string literal → target literal, e.g. hierarchy node keys and slicer values. */
  literals: Record<string, string>;
  /** Whole-expression rewrites applied first, in canonical names (for type or shape differences, renamed measures). */
  rewrites: [RegExp, string | ((match: string, ...groups: string[]) => string)][];
  shimMeasures: Record<string, ShimMeasure>;
  /**
   * Canonical tables, `Table[Column]`s and `[Measure]`s this model has no
   * equivalent for. Fields built on them are hidden (see `available`).
   */
  missing: string[];
}

export interface SalesModelMapping extends ModelMapping {
  /** The sales model's display name, for page text ("Legacy Sales Model"). */
  modelName: string;
}

export interface ModelProfile extends ModelMapping {
  /** `VITE_MODEL_PROFILE` value that selects this profile. */
  id: string;
  /** Full app title: home page, browser tab, exports ("Summit Ridge Financial Insights"). */
  appName: string;
  /** Product line of the sidebar brand ("Financial Insights"); `orgName` sits under it. */
  productName: string;
  /** Short organisation name used in labels ("Summit Ridge", "Summit Ridge"). */
  orgName: string;
  /** The semantic model's display name, for help text. */
  modelName: string;
  /** Where the model lives, for help text ("workspace MasterSemanticModel_LEGACY_PROD"). */
  modelLocation: string;
  /** Logo image URL (an imported asset). */
  logo: string;
  /**
   * First fiscal year the model holds. Year lists the app builds itself (the five-year analysis window, older
   * planning bases) start no earlier. Unset: no limit.
   */
  firstFiscalYear?: number;
  /**
   * The business segment volume reporting (Unit Economics, Sales) covers, as page text, with a company in it to
   * suggest. Queries filter on the canonical "SEG"; `literals` maps it to this model's segment.
   */
  volumeSegment: { name: string; example: string };
  /** The second model behind the Sales section (with the `sales` feature). */
  sales?: SalesModelMapping;
  /**
   * Where the Sales Pareto reads: 'invoices' (default) ranks customers, materials and plants in the sales model;
   * 'summary' ranks companies and profit centers of every business from the Financials model's sales summary
   * (FACT_SALES_ORDER_SUMMARY), for a model whose sales detail lives there.
   */
  salesParetoSource?: 'invoices' | 'summary';
  /** Features this model can't support; everything else is on. */
  disabled: FeatureKey[];
  /** Features beyond the canonical model that this model supports. */
  enabled: FeatureKey[];
}
