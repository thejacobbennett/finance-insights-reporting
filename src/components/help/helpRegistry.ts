import type { PageHelp } from '@/components/help/SourceDefinitions';
import {
  BUILDER_HELP,
  CONSOLIDATED_HELP,
  CONTRIBUTE_HELP,
  CYCLES_HELP,
  DRIVERS_HELP,
  PLANNING_HELP,
  SUBMITTED_HELP,
} from '@/components/help/planningDefinitions';

/**
 * Each page's "Sources & definitions" (where its figures come from, how each is calculated), shown in its
 * Documentation entry. The Budget Builder's pages are listed here; every other page records its own as it opens
 * (ReportLayout calls rememberHelp), so its entry shows them once the page has been visited.
 */
const BY_ROUTE: Record<string, PageHelp> = {
  '/planning': PLANNING_HELP,
  '/planning/cycles': CYCLES_HELP,
  '/planning/drivers': DRIVERS_HELP,
  '/planning/sales-projections': PLANNING_HELP,
  '/planning/volume-projection': PLANNING_HELP,
  '/planning/price-projection': PLANNING_HELP,
  '/planning/opex': PLANNING_HELP,
  '/planning/opex-submissions': PLANNING_HELP,
  '/planning/budget-lines': CONTRIBUTE_HELP,
  '/planning/opex-lines': PLANNING_HELP,
  '/planning/depreciation': PLANNING_HELP,
  '/planning/builder': BUILDER_HELP,
  '/planning/contribute': CONTRIBUTE_HELP,
  '/planning/submitted': SUBMITTED_HELP,
  '/planning/consolidated': CONSOLIDATED_HELP,
  '/planning/sap-export': PLANNING_HELP,
  '/planning/regions': PLANNING_HELP,
  '/planning/guide': PLANNING_HELP,
};

const seen = new Map<string, PageHelp>();

/** A page records its definitions as it opens (the Documentation page itself is skipped). */
export function rememberHelp(path: string, help: PageHelp) {
  if (!path.startsWith('/docs')) seen.set(path, help);
}

/** The definitions for a page's route, if known. */
export const helpFor = (route: string | undefined): PageHelp | undefined => (route ? (BY_ROUTE[route] ?? seen.get(route)) : undefined);
