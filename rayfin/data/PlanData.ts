import { authenticated, entity, int, one, text, uuid } from '@microsoft/rayfin-core';

import { Plan } from './Plan.js';

/**
 * Large plan payloads stored as compressed JSON split into parts: the
 * per-unit baselines and results of a plan broken out by company or profit
 * center (thousands of unit × account series would otherwise be thousands of
 * rows). `name` identifies the payload ("units", "unitResults"); parts are
 * concatenated in `part` order.
 */
@entity()
@authenticated('*')
export class PlanData {
  @uuid() id!: string;
  @uuid() plan_id!: string;
  @one(() => Plan, { optional: true }) plan?: Plan;
  @text({ max: 60 }) name!: string;
  @int() part!: number;
  @text({ max: 4000 }) payload!: string;
}
