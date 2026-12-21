import { authenticated, boolean, date, decimal, entity, text, uuid } from '@microsoft/rayfin-core';

/**
 * The products volume and price files use, and where they land in the ledger: each product's revenue GL
 * (and cost-of-sales GL, for a cost deck), its base unit of measure and gallons per unit (to compare with the
 * model's sales volume). Kept by planning leads on Planning › Volume & Price.
 */
@entity()
@authenticated('*')
export class ProductMap {
  @uuid() id!: string;
  @text({ max: 40 }) productCode!: string;
  @text({ max: 120 }) productName!: string;
  /** Product line, matching the profit-center L3 division where there is one ("AE Asphalt Division"). */
  @text({ max: 120, optional: true }) productLine?: string;
  /** DIM_SAP_HIERARCHY_1INCSTMT[RACCT]. */
  @text({ max: 20 }) revenueGl!: string;
  @text({ max: 20, optional: true }) cogsGl?: string;
  @text({ max: 10 }) baseUom!: string;
  @decimal({ precision: 18, scale: 6, optional: true }) galPerUom?: number;
  @boolean() active!: boolean;
  @text({ max: 200 }) updatedBy!: string;
  @date() updatedAt!: Date;
}
