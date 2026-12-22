/**
 * The app variant this build is, chosen by VITE_APP_VARIANT (default "full").
 *
 * The same code ships as more than one Fabric App. A variant decides which pages a build has; the model
 * profile (index.ts) decides which model it reads. Layout, chrome and page code are shared, so the apps
 * look and behave the same and differ only in the sections they offer.
 *
 * - full:      every page (the original combined app).
 * - reporting: everything except Planning.
 * - planning:  Planning only, plus the landing page and documentation.
 * - lean:      a trimmed reporting app: one page per question (LEAN_ROUTES), with the overlapping pages
 *              (Financial Analyzer, CFO Insights, the dashboards, extra Balance Sheet and Cash Flow views,
 *              most Paretos, Self-Service) left out, and P&L and Expense Analysis cut to their core sections.
 */
export type AppVariant = 'full' | 'reporting' | 'planning' | 'lean';

export const VARIANTS: readonly AppVariant[] = ['full', 'reporting', 'planning', 'lean'];

/** Routes every variant keeps: the landing page and documentation. */
const SHARED = ['/', '/docs'];
const PLANNING = '/planning';

/** The lean variant's pages (exact routes; the journal drill-through under /pnl/detail is kept whole). */
const LEAN_ROUTES = new Set([
  '/scorecard', '/cfo/summary',
  '/pnl', '/cfo/income-statement', '/pnl/summary', '/analysis/pnl', '/analysis/expense', '/pnl/pareto',
  '/analysis/unit-economics', '/analysis/unit-economics/performance', '/analysis/unit-economics/cost-to-serve',
  '/analysis/unit-economics/kpis', '/analysis/unit-economics/scorecard', '/analysis/unit-economics/profit-centers',
  '/analysis/unit-economics/opportunity', '/analysis/unit-economics/findings', '/analysis/unit-economics/pareto',
  '/bs', '/cfo/balance-sheet', '/cfo/balance-sheet/composition', '/cfo/balance-sheet/roe',
  '/cf', '/cfo/cash-flow',
  '/sales/pareto',
]);
const LEAN_PREFIXES = ['/pnl/detail'];

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

export function parseVariant(raw: string | undefined): AppVariant {
  const v = (raw || 'full') as AppVariant;
  if (!VARIANTS.includes(v)) throw new Error(`Unknown VITE_APP_VARIANT "${raw}" (known: ${VARIANTS.join(', ')})`);
  return v;
}

/** Whether `variant` includes `path` (before the model profile's feature switches are applied). */
export function variantHasRoute(variant: AppVariant, path: string): boolean {
  if (variant === 'full') return true;
  if (path === '/' || SHARED.slice(1).some((p) => under(path, p))) return true;
  if (variant === 'lean') return LEAN_ROUTES.has(path) || LEAN_PREFIXES.some((p) => under(path, p));
  return variant === 'planning' ? under(path, PLANNING) : !under(path, PLANNING);
}

/** Title overrides for a variant; undefined keeps the profile's own names. */
export function variantNames(variant: AppVariant, orgName: string): { appName: string; productName: string } | undefined {
  if (variant !== 'planning') return undefined;
  return { appName: `${orgName} Budget Builder`, productName: `${orgName} Budget Builder` };
}

export const appVariant: AppVariant = parseVariant(import.meta.env.VITE_APP_VARIANT as string | undefined);
