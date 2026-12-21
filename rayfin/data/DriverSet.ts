import { authenticated, date, decimal, entity, int, set, text, uuid } from '@microsoft/rayfin-core';

/**
 * A published volume × price pair: a basis option in the Budget Builder ("Revenue from drivers"). Published from
 * Planning › Volume & Price once its must-fix exceptions are cleared; it points at the exact uploads it married.
 */
@entity()
@authenticated('*')
export class DriverSet {
  @uuid() id!: string;
  @text({ max: 160 }) name!: string;
  @int() fiscalYear!: number;
  @uuid() volumeUploadId!: string;
  @uuid() priceUploadId!: string;
  /** Full-year driver revenue and (with a cost deck) cost of sales, for lists. */
  @decimal({ precision: 24, scale: 2 }) revenue!: number;
  @decimal({ precision: 24, scale: 2, optional: true }) cost?: number;
  @int() rowCount!: number;
  @set('published', 'withdrawn') status!: 'published' | 'withdrawn';
  @text({ max: 1000, optional: true }) note?: string;
  @text({ max: 200 }) publishedBy!: string;
  @date() publishedAt!: Date;
}
