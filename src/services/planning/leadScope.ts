/**
 * What a planning lead leads. A lead with no scope leads everything: cycles, Volume & Price, roles and every plan.
 * A scoped lead (a segment, company group, company or profit centers) makes, manages, approves and signs off only
 * the plans inside their scope; cycles, Volume & Price, roles and other leads stay with leads of everything.
 *
 * The scope is chosen top-down (segment → company group → company → profit center) and stored with the companies
 * (DIM_COMPANY[CompanyNameWithCode]) and profit centers (DIM_SAP_HIERARCHY_PCDEMO[ProfitCenter]) it resolved to at
 * the time, so checking a plan needs no model query.
 *
 * A plan is inside the scope when it names its companies (or profit centers) and every one is in the scope. A plan
 * over all companies, or one scoped by a hierarchy level rather than a list, is for leads of everything.
 */
import type { PlanRecord } from './model';

export type ScopeLevel = 'segment' | 'group' | 'company' | 'pc';
export const SCOPE_LEVEL_LABEL: Record<ScopeLevel, string> = { segment: 'Segment', group: 'Company group', company: 'Company', pc: 'Profit centers' };

export interface LeadScope {
  level: ScopeLevel;
  /** What was picked at that level (the segment, group, company, or profit center names). */
  values: string[];
  /** Companies inside it (CompanyNameWithCode). */
  companies: string[];
  /** Profit center level only: the profit centers (ProfitCenter names). */
  profitCenters?: string[];
}

export function parseLeadScope(v: unknown): LeadScope | undefined {
  if (typeof v !== 'string' || !v.trim()) return undefined;
  try {
    const s = JSON.parse(v) as LeadScope;
    return s && Array.isArray(s.values) && Array.isArray(s.companies) ? s : undefined;
  } catch {
    return undefined;
  }
}

/** "Emulsion profit centers (3)", "SEG", "Summit Ridge Asphalt & Emulsions (165)". */
export function scopeLabel(s: LeadScope | undefined): string {
  if (!s) return 'all';
  const first = s.values[0] ?? '';
  return s.values.length > 1 ? `${first} +${s.values.length - 1}` : first;
}

/** Whether a plan is inside a lead's scope (no scope: every plan). */
export function planInScope(scope: LeadScope | undefined, plan: Pick<PlanRecord, 'scope'>): boolean {
  if (!scope) return true;
  const ps = plan.scope;
  const companies = new Set(scope.companies);
  if (scope.level === 'pc') {
    const pcs = new Set(scope.profitCenters ?? []);
    return ps.profitCenters.length > 0 && ps.profitCenters.every((p) => pcs.has(p)) && ps.companies.every((c) => companies.has(c));
  }
  return ps.companies.length > 0 && ps.companies.every((c) => companies.has(c)) && !ps.companyScope?.columns.length;
}

/**
 * Whether two coverages share any of the business (no scope = everything, so it overlaps anything). Companies must
 * meet; when both are profit-center scopes, their profit centers must meet too.
 */
export function scopesOverlap(a: LeadScope | undefined, b: LeadScope | undefined): boolean {
  if (!a || !b) return true;
  const ca = new Set(a.companies);
  if (!b.companies.some((c) => ca.has(c))) return false;
  if (a.level === 'pc' && b.level === 'pc') {
    const pa = new Set(a.profitCenters ?? []);
    return (b.profitCenters ?? []).some((p) => pa.has(p));
  }
  return true;
}

/** One company row of the picker (DIM_COMPANY). */
export interface CompanyRow {
  segment: string;
  group: string;
  company: string;
}

/** The scope a pick resolves to. */
export function resolveScope(level: ScopeLevel, values: string[], rows: CompanyRow[], company?: string): LeadScope {
  const companies =
    level === 'segment'
      ? rows.filter((r) => values.includes(r.segment)).map((r) => r.company)
      : level === 'group'
        ? rows.filter((r) => values.includes(r.group)).map((r) => r.company)
        : level === 'company'
          ? values
          : company
            ? [company]
            : [];
  return { level, values, companies: [...new Set(companies)].sort(), ...(level === 'pc' ? { profitCenters: values } : {}) };
}
