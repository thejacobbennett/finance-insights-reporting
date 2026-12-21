import { authenticated, entity, one, text, uuid } from '@microsoft/rayfin-core';

import { Plan } from './Plan.js';

/**
 * Calculated output of a plan for one statement row (account, line, subtotal
 * or margin), written on every save. Derived data: the inputs are the
 * baseline and assumptions. Kept so comparisons and downstream reporting
 * (OneLake / Power BI over this database) can read results directly.
 */
@entity()
@authenticated('*')
export class PlanResult {
  @uuid() id!: string;
  @uuid() plan_id!: string;
  @one(() => Plan, { optional: true }) plan?: Plan;
  @text({ max: 200 }) node!: string;
  @text({ max: 200 }) label!: string;
  /** [p1..p12] values; ratio rows hold fractions. */
  @text({ max: 1000 }) valuesJson!: string;
}
