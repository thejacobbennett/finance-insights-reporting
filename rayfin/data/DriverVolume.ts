import { authenticated, decimal, entity, one, text, uuid } from '@microsoft/rayfin-core';

import { DriverUpload } from './DriverUpload.js';

/** One row of a volume file: company × profit center × product × unit of measure, quantity by fiscal period. */
@entity()
@authenticated('*')
export class DriverVolume {
  @uuid() id!: string;
  @uuid() upload_id!: string;
  @one(() => DriverUpload, { optional: true }) upload?: DriverUpload;
  @text({ max: 10 }) companyCode!: string;
  /** DIM_SAP_HIERARCHY_PCDEMO[RPRCTR]. */
  @text({ max: 20 }) profitCenter!: string;
  @text({ max: 40 }) productCode!: string;
  @text({ max: 10 }) uom!: string;
  @text({ max: 60, optional: true }) customerSegment?: string;
  @text({ max: 400, optional: true }) comment?: string;
  @decimal({ precision: 24, scale: 4 }) p01!: number;
  @decimal({ precision: 24, scale: 4 }) p02!: number;
  @decimal({ precision: 24, scale: 4 }) p03!: number;
  @decimal({ precision: 24, scale: 4 }) p04!: number;
  @decimal({ precision: 24, scale: 4 }) p05!: number;
  @decimal({ precision: 24, scale: 4 }) p06!: number;
  @decimal({ precision: 24, scale: 4 }) p07!: number;
  @decimal({ precision: 24, scale: 4 }) p08!: number;
  @decimal({ precision: 24, scale: 4 }) p09!: number;
  @decimal({ precision: 24, scale: 4 }) p10!: number;
  @decimal({ precision: 24, scale: 4 }) p11!: number;
  @decimal({ precision: 24, scale: 4 }) p12!: number;
}
