import { authenticated, date, decimal, entity, int, one, set, text, uuid } from '@microsoft/rayfin-core';

import { Plan } from './Plan.js';

/**
 * A contributor's numbers for one unit of a master plan. The changes themselves (assumptions added on the unit,
 * master assumptions removed) are kept compressed in PlanData as "contrib:<id>". Submitted ones wait for an
 * owner (or apply at once when the master is set to auto-apply); applied ones have become master assumptions.
 */
@entity()
// Access (data layer, not just the screens): anyone signed in reads, and updates the status (leads and reviewers
// accept / return / restore); only the person named as the submitter can create a submission (their sign-in email,
// which is also how the app stores people).
@authenticated(['read', 'update', 'delete'])
@authenticated('create', { policy: (claims, item) => claims.email.eq(item.submittedBy) })
export class PlanContribution {
  @uuid() id!: string;
  @uuid() plan_id!: string;
  @one(() => Plan, { optional: true }) plan?: Plan;
  @text({ max: 200 }) unit!: string;
  @set('submitted', 'applied', 'returned', 'withdrawn') status!: 'submitted' | 'applied' | 'returned' | 'withdrawn';
  @int() changeCount!: number;
  /** The unit's full-year net income in the master before and with these changes. */
  @decimal({ precision: 24, scale: 2, optional: true }) niBefore?: number;
  @decimal({ precision: 24, scale: 2, optional: true }) niAfter?: number;
  @text({ max: 1000, optional: true }) note?: string;
  @text({ max: 200 }) submittedBy!: string;
  @date() submittedAt!: Date;
  @text({ max: 200, optional: true }) reviewedBy?: string;
  @date({ optional: true }) reviewedAt?: Date;
  @text({ max: 1000, optional: true }) reviewNote?: string;
}
