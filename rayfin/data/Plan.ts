import { authenticated, boolean, date, decimal, entity, int, set, text, uuid } from '@microsoft/rayfin-core';

/**
 * A budget, forecast or scenario. Its baseline (PlanBaseline) and the user's
 * assumptions (PlanAssumption) are the persisted inputs; results are
 * recalculated from them and also written to PlanResult on every save.
 *
 * Plans are shared planning documents: every signed-in user of the app can
 * read and edit them (the app itself is limited to the Fabric workspace).
 * Approved plans are locked in the app; a change needs a new version.
 */
@entity()
@authenticated('*')
export class Plan {
  @uuid() id!: string;
  @text({ max: 120 }) name!: string;
  @text({ max: 1000, optional: true }) description?: string;
  @set('budget', 'forecast', 'scenario') kind!: 'budget' | 'forecast' | 'scenario';
  @set('draft', 'submitted', 'approved', 'archived') status!: 'draft' | 'submitted' | 'approved' | 'archived';
  /** Fiscal year planned, e.g. 2027 (FY2027 = July 2026 to June 2027). */
  @int() fiscalYear!: number;
  /** First and last fiscal period (1-12) of the planning horizon. */
  @int() startPeriod!: number;
  @int() endPeriod!: number;
  @set('pnl', 'bs', 'both') statement!: 'pnl' | 'bs' | 'both';
  @set('line', 'account') granularity!: 'line' | 'account';
  /** Company / profit-center filters (JSON of the report's Filters scope). */
  @text({ max: 4000 }) scopeJson!: string;
  @text({ max: 400 }) scopeLabel!: string;
  @set('prior-year', 'multi-year', 'trailing', 'existing-plan', 'actual-plan', 'blank')
  baselineMethod!: 'prior-year' | 'multi-year' | 'trailing' | 'existing-plan' | 'actual-plan' | 'blank';
  @text({ max: 1000, optional: true }) baselineParams?: string;
  /** Actual + Plan: fiscal periods 1..actualsThrough show actuals (read-only). 0 = none. */
  @int() actualsThrough!: number;
  /** Plan this one was copied, versioned or scenario-built from. */
  @uuid({ optional: true }) sourcePlanId?: string;
  /** Root plan of a version family, and this plan's number in it. */
  @uuid() familyId!: string;
  @int() version!: number;
  /** Balance-sheet relationships and other plan settings (JSON). */
  @text({ max: 2000, optional: true }) settingsJson?: string;
  /** Planned full-year net income, kept for lists (recomputed on save). */
  @decimal({ precision: 24, scale: 2, optional: true }) netIncome?: number;
  @boolean() locked!: boolean;
  @text({ max: 200 }) createdBy!: string;
  @date() createdAt!: Date;
  @text({ max: 200 }) updatedBy!: string;
  @date() updatedAt!: Date;
}
