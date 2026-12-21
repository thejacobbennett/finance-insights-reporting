import { authenticated, date, entity, one, text, uuid } from '@microsoft/rayfin-core';

import { Plan } from './Plan.js';

/**
 * Plan-level history: created, saved, status changed, actuals advanced,
 * versioned. The app never edits entries; it deletes them only together with
 * their whole (draft) plan.
 */
@entity()
// Access: anyone signed in reads (and deletes with a draft plan); an entry can only be written as yourself — its
// actor must be the signed-in person's email (how the app stores people). Never edited.
@authenticated(['read', 'delete'])
@authenticated('create', { policy: (claims, item) => claims.email.eq(item.actor) })
export class PlanAudit {
  @uuid() id!: string;
  @uuid() plan_id!: string;
  @one(() => Plan, { optional: true }) plan?: Plan;
  @text({ max: 60 }) action!: string;
  @text({ max: 1000, optional: true }) detail?: string;
  @text({ max: 200 }) actor!: string;
  @date() at!: Date;
}
