/**
 * The model profile this build targets, chosen by VITE_MODEL_PROFILE (default
 * "ecc"). See types.ts for what a profile is.
 */
import { financeDemo } from './financeDemo';
import { createTranslator } from './translate';
import type { FeatureKey, ModelMapping, ModelProfile } from './types';

import { appVariant, variantHasRoute, variantNames } from './variant';

export const PROFILES: Record<string, ModelProfile> = { 'finance-demo': financeDemo };

const requested = (import.meta.env.VITE_MODEL_PROFILE as string | undefined) || 'finance-demo';
if (!PROFILES[requested]) throw new Error(`Unknown VITE_MODEL_PROFILE "${requested}" (known: ${Object.keys(PROFILES).join(', ')})`);

/** The model profile, titled for this build's app variant (see variant.ts). */
export const profile: ModelProfile = { ...PROFILES[requested], ...variantNames(appVariant, PROFILES[requested].orgName) };
export const translator = createTranslator(profile);
/** The Sales section's model: the profile's `sales` mapping, else the canonical Legacy Sales Model (identity). */
const salesMapping: ModelMapping = profile.sales ?? { tables: {}, columns: {}, literals: {}, rewrites: [], shimMeasures: {}, missing: [] };
export const salesTranslator = createTranslator(salesMapping);
export const salesModelName = profile.sales?.modelName ?? 'Legacy Sales Model';

/** Canonical-model features are on unless the profile disables them; extras only when it enables them. */
const EXTRAS: FeatureKey[] = ['documentDrill', 'sales', 'intercompany'];
export const hasFeature = (f: FeatureKey) =>
  EXTRAS.includes(f) ? profile.enabled.includes(f) : !profile.disabled.includes(f);

/** Whether the model holds fiscal year `y` (see ModelProfile.firstFiscalYear). */
export const hasYear = (y: number) => !profile.firstFiscalYear || y >= profile.firstFiscalYear;

/** Route prefixes that belong to a feature area. */
const FEATURE_ROUTES: [FeatureKey, string][] = [
  ['documentDrill', '/pnl/detail'],
  ['unitEconomics', '/analysis/unit-economics'],
  ['drivers', '/planning/drivers'],
  ['planning', '/planning'],
  ['cashFlow', '/cf'],
  ['cashFlow', '/cfo/cash-flow'],
  ['cashFlow', '/cfo/liquidity'],
  ['explore', '/explore'],
  ['closeStatus', '/close-status'],
  ['sales', '/sales'],
];

/** Whether a route is part of this build: its app variant has it and its feature area isn't switched off. */
export const routeEnabled = (path: string) =>
  variantHasRoute(appVariant, path) &&
  FEATURE_ROUTES.every(([f, prefix]) => hasFeature(f) || !(path === prefix || path.startsWith(`${prefix}/`)));

/**
 * False when DAX text references anything the model's mapping lists as `missing` (a table, Table[Column] or
 * [Measure]): the profile's for the Financials model, its `sales` mapping's for the Sales section's model.
 */
export function available(dax: string, model: 'financials' | 'sales' = 'financials'): boolean {
  const text = dax.toLowerCase();
  return !(model === 'sales' ? salesMapping : profile).missing.some((m) => {
    const ref = m.toLowerCase();
    return ref.includes('[') ? text.includes(ref) : new RegExp(`(^|[^\\w'])'?${ref}'?(\\[|\\b)`).test(text);
  });
}

export type { FeatureKey, ModelMapping, ModelProfile } from './types';
export { appVariant, type AppVariant } from './variant';
