import { authenticated, date, entity, one, set, text, uuid } from '@microsoft/rayfin-core';

import { Plan } from './Plan.js';

/**
 * Who may plan which units (profit centers, or companies) of a master plan. Set by the master's owners; one row
 * per person per master. Contributors see and submit only these units; every submission records who sent it, and
 * owners review them.
 *
 * Read-only to signed-in users: changes go through the saveAssignment / deleteAssignment server functions, which
 * allow leads and the master plan's owners.
 */
@entity()
@authenticated('read')
export class PlanAssignment {
  @uuid() id!: string;
  @uuid() plan_id!: string;
  @one(() => Plan, { optional: true }) plan?: Plan;
  /** Lower-case email (the signed-in user's name in the app). */
  @text({ max: 200 }) userEmail!: string;
  /** JSON array of unit keys of the master's break-out (e.g. "P13600 CR Administrative"). */
  @text({ max: 4000 }) unitsJson!: string;
  /** owner: plans and submits the units; backup: may do the same; reviewer: accepts or returns them. Blank = owner. */
  @set({ optional: true }, 'owner', 'backup', 'reviewer') role?: 'owner' | 'backup' | 'reviewer';
  /** When the units are due (else the cycle's submission date). */
  @date({ optional: true }) dueDate?: Date;
  @text({ max: 200 }) assignedBy!: string;
  @date() assignedAt!: Date;
}
