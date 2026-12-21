import { authenticated, decimal, entity, one, text, uuid } from '@microsoft/rayfin-core';

import { Plan } from './Plan.js';

/**
 * A plan at its submission grain: one row per company × profit center × GL
 * account, with the twelve fiscal periods as columns (period 013 is folded
 * into P12, as everywhere in planning). Rewritten on every save. Amounts use
 * the plan's signs: revenue and income positive, costs negative (SAP posts
 * the opposite). The view dbo.vPlanDetailByPeriod (scripts/sql/) turns each
 * row into one row per period.
 *
 * The plan is edited at account-group level (or per unit when broken out);
 * each value is spread to the rows below it by the plan's "Spread to profit
 * center & GL by" setting, so the rows of a plan add up to its results.
 */
@entity()
@authenticated('*')
export class PlanDetail {
  @uuid() id!: string;
  @uuid() plan_id!: string;
  @one(() => Plan, { optional: true }) plan?: Plan;
  /** DIM_COMPANY[COMPANY_CODE] and COMPANY_NAME. */
  @text({ max: 10 }) companyCode!: string;
  @text({ max: 120 }) companyName!: string;
  /** DIM_SAP_HIERARCHY_PCDEMO[RPRCTR] and its ProfitCenter text ("P13600 CR Administrative"). */
  @text({ max: 20 }) profitCenter!: string;
  @text({ max: 120 }) profitCenterName!: string;
  /** DIM_SAP_HIERARCHY_1INCSTMT[RACCT] (GL account ID) and MaxHierLevelValue (its description). */
  @text({ max: 20 }) glAccount!: string;
  @text({ max: 120 }) glDescription!: string;
  /** The plan row the amounts were spread from (e.g. "opex:1OPERRENT"). */
  @text({ max: 200 }) node!: string;
  @decimal({ precision: 24, scale: 2 }) p01!: number;
  @decimal({ precision: 24, scale: 2 }) p02!: number;
  @decimal({ precision: 24, scale: 2 }) p03!: number;
  @decimal({ precision: 24, scale: 2 }) p04!: number;
  @decimal({ precision: 24, scale: 2 }) p05!: number;
  @decimal({ precision: 24, scale: 2 }) p06!: number;
  @decimal({ precision: 24, scale: 2 }) p07!: number;
  @decimal({ precision: 24, scale: 2 }) p08!: number;
  @decimal({ precision: 24, scale: 2 }) p09!: number;
  @decimal({ precision: 24, scale: 2 }) p10!: number;
  @decimal({ precision: 24, scale: 2 }) p11!: number;
  @decimal({ precision: 24, scale: 2 }) p12!: number;
  @decimal({ precision: 24, scale: 2 }) total!: number;
}
