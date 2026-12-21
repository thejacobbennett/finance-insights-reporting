import { authenticated, date, decimal, entity, int, one, set, text, uuid } from '@microsoft/rayfin-core';

import { Plan } from './Plan.js';

/**
 * One user input to a plan or scenario: a cell entry, a % or $ adjustment,
 * an annual target, a margin driver or a revert. Assumptions are replayed in
 * `seq` order over the baseline to produce the plan. Removing one stamps
 * `removedAt` instead of deleting it, so the audit trail is kept.
 */
@entity()
@authenticated('*')
export class PlanAssumption {
  @uuid() id!: string;
  @uuid() plan_id!: string;
  @one(() => Plan, { optional: true }) plan?: Plan;
  @int() seq!: number;
  @set('set', 'pct', 'delta', 'driver', 'revert') kind!: 'set' | 'pct' | 'delta' | 'driver' | 'revert';
  @text({ max: 200 }) node!: string;
  /** Fiscal periods (1-12) affected, JSON array. */
  @text({ max: 100 }) periodsJson!: string;
  /** "each": the value applies to every period; "total": it is a total over the periods, distributed. */
  @set('each', 'total') mode!: 'each' | 'total';
  /** Amount ($), fraction (0.1 = 10%) or ratio, by kind. */
  @decimal({ precision: 24, scale: 8 }) value!: number;
  @set('current', 'baseline', 'py') basis!: 'current' | 'baseline' | 'py';
  @text({ max: 40, optional: true }) monthMethod?: string;
  @text({ max: 1000, optional: true }) monthParamsJson?: string;
  @text({ max: 40, optional: true }) allocMethod?: string;
  @text({ max: 3000, optional: true }) allocWeightsJson?: string;
  @text({ max: 40, optional: true }) driver?: string;
  @text({ max: 300, optional: true }) label?: string;
  @text({ max: 1000, optional: true }) note?: string;
  @text({ max: 200 }) createdBy!: string;
  @date() createdAt!: Date;
  @date({ optional: true }) removedAt?: Date;
  @text({ max: 200, optional: true }) removedBy?: string;
}
