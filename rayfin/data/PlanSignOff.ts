import { authenticated, date, entity, one, set, text, uuid } from '@microsoft/rayfin-core';

import { Plan } from './Plan.js';

/**
 * Roll-up sign-off history of a master plan: one row per action on a company, company group or business segment
 * (signed off, or returned with a reason). The latest row per node is its state; returning a node also returns the
 * signed nodes above it. The data service lets the app add and read rows but never change one, so the history
 * can't be rewritten; rows are deleted only together with their whole plan.
 */
@entity()
@authenticated(['create', 'read', 'delete'])
export class PlanSignOff {
  @uuid() id!: string;
  @uuid() plan_id!: string;
  @one(() => Plan, { optional: true }) plan?: Plan;
  /** "company:<CompanyNameWithCode>", "group:<CompanyGroup>" or "segment:<Business Segment>". */
  @text({ max: 300 }) node!: string;
  @set('company', 'group', 'segment') level!: 'company' | 'group' | 'segment';
  @set('signed', 'returned') action!: 'signed' | 'returned';
  /** Why it was returned, or a note with the sign-off (required when signing with units still open). */
  @text({ max: 1000, optional: true }) note?: string;
  @text({ max: 200 }) actor!: string;
  @date() at!: Date;
}
