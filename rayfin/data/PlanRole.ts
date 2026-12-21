import { authenticated, date, entity, set, text, uuid } from '@microsoft/rayfin-core';

/**
 * Planning roles. "lead": may make a budget or plan a master (when they submit it, or later), approve and lock
 * plans, run planning cycles and publish volume × price drivers. Leads add and remove each other; while there are
 * none, the first person to open Planning Cycles can make themselves one. "sales" / "operations" / "approver": the
 * person's path through the guided Budget Builder workflow (Volume & Price vs OpEx Files; Review & Approve). A person
 * has at most one row; a lead row wins.
 *
 * Read-only to signed-in users: changes go through the saveRole / deleteRole server functions (rayfin/functions),
 * which check the caller is a lead (or that there are no leads yet and they're adding themselves).
 */
@entity()
@authenticated('read')
export class PlanRole {
  @uuid() id!: string;
  /** Lower-case email (the signed-in user's name in the app). */
  @text({ max: 200 }) userEmail!: string;
  @set('lead', 'sales', 'operations', 'approver') role!: 'lead' | 'sales' | 'operations' | 'approver';
  @text({ max: 200 }) addedBy!: string;
  @date() addedAt!: Date;
  /** Leads only: what they lead, as JSON (LeadScope in src/services/planning/leadScope.ts). Blank = everything. */
  @text({ max: 4000, optional: true }) scope?: string;
}
