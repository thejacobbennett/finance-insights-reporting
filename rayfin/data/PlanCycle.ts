import { authenticated, date, entity, int, set, text, uuid } from '@microsoft/rayfin-core';

/**
 * A planning cycle: one budget or plan round (fiscal year, type, deadlines). Master plans join a cycle
 * (Plan.settingsJson master.cycleId), and its status board follows every unit of those masters.
 *
 * Read-only to signed-in users: changes go through the saveCycle / deleteCycle server functions (leads only).
 */
@entity()
@authenticated('read')
export class PlanCycle {
  @uuid() id!: string;
  @text({ max: 120 }) name!: string;
  @set('budget', 'forecast') kind!: 'budget' | 'forecast';
  @int() fiscalYear!: number;
  @set('open', 'closed') status!: 'open' | 'closed';
  /** Deadlines: volume and price uploads, profit-center submissions, company sign-off, final approval. */
  @date({ optional: true }) driverDue?: Date;
  @date({ optional: true }) submitDue?: Date;
  @date({ optional: true }) signoffDue?: Date;
  @date({ optional: true }) approveDue?: Date;
  /** Default basis wording for the cycle ("FY2026 actuals", "Act + Plan through P03"), shown to planners. */
  @text({ max: 200, optional: true }) basisNote?: string;
  @text({ max: 1000, optional: true }) note?: string;
  /** What part of the business the cycle covers, as JSON (LeadScope in src/services/planning/leadScope.ts). Blank = everything. */
  @text({ max: 4000, optional: true }) scope?: string;
  /** What the cycle plans: blank = the full P&L; "expense" = operating expenses only (corporate cost centers), no inputs. */
  @text({ max: 20, optional: true }) content?: string;
  @text({ max: 200 }) createdBy!: string;
  @date() createdAt!: Date;
  @text({ max: 200 }) updatedBy!: string;
  @date() updatedAt!: Date;
}
