import { authenticated, entity, int, one, text, uuid } from '@microsoft/rayfin-core';

import { Plan } from './Plan.js';

/**
 * The baseline of one plannable account (a hierarchy leaf), frozen when the
 * plan is created so later changes to actuals never move a plan's starting
 * point. Holds the 12 fiscal-period values as JSON in model sign (revenue
 * positive, costs negative; balance-sheet balances as the model reports them).
 */
@entity()
@authenticated('*')
export class PlanBaseline {
  @uuid() id!: string;
  @uuid() plan_id!: string;
  @one(() => Plan, { optional: true }) plan?: Plan;
  /** Stable account key, e.g. "rev:1REVSPEC", "cogs:0003206510", "bs:Current Assets". */
  @text({ max: 200 }) node!: string;
  @text({ max: 200 }) label!: string;
  @int() sort!: number;
  /** [p1..p12] baseline values. */
  @text({ max: 1000 }) valuesJson!: string;
}
