import { authenticated, decimal, entity, one, set, text, uuid } from '@microsoft/rayfin-core';

import { DriverUpload } from './DriverUpload.js';

/**
 * One row of a price deck: company × product × unit of measure × price type, price per unit by fiscal period.
 * A blank profit center applies to the whole company; a filled one overrides it for that profit center.
 */
@entity()
@authenticated('*')
export class DriverPrice {
  @uuid() id!: string;
  @uuid() upload_id!: string;
  @one(() => DriverUpload, { optional: true }) upload?: DriverUpload;
  @text({ max: 10 }) companyCode!: string;
  @text({ max: 20, optional: true }) profitCenter?: string;
  @text({ max: 40 }) productCode!: string;
  @text({ max: 10 }) uom!: string;
  /** SELL = net selling price; COST = unit cost, which can drive cost of sales. */
  @set('SELL', 'COST') priceType!: 'SELL' | 'COST';
  @text({ max: 3 }) currency!: string;
  @decimal({ precision: 24, scale: 6, optional: true }) p01?: number;
  @decimal({ precision: 24, scale: 6, optional: true }) p02?: number;
  @decimal({ precision: 24, scale: 6, optional: true }) p03?: number;
  @decimal({ precision: 24, scale: 6, optional: true }) p04?: number;
  @decimal({ precision: 24, scale: 6, optional: true }) p05?: number;
  @decimal({ precision: 24, scale: 6, optional: true }) p06?: number;
  @decimal({ precision: 24, scale: 6, optional: true }) p07?: number;
  @decimal({ precision: 24, scale: 6, optional: true }) p08?: number;
  @decimal({ precision: 24, scale: 6, optional: true }) p09?: number;
  @decimal({ precision: 24, scale: 6, optional: true }) p10?: number;
  @decimal({ precision: 24, scale: 6, optional: true }) p11?: number;
  @decimal({ precision: 24, scale: 6, optional: true }) p12?: number;
}
