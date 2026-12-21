import { authenticated, date, entity, int, set, text, uuid } from '@microsoft/rayfin-core';

/**
 * One uploaded volume or price file (a named version). Its rows are DriverVolume / DriverPrice. Uploading the
 * same version name again marks the earlier upload "replaced"; driver sets keep pointing at the upload they used.
 */
@entity()
@authenticated('*')
export class DriverUpload {
  @uuid() id!: string;
  @set('volume', 'price') kind!: 'volume' | 'price';
  @int() fiscalYear!: number;
  @text({ max: 120 }) versionName!: string;
  @text({ max: 200 }) fileName!: string;
  @int() rowCount!: number;
  @set('current', 'replaced') status!: 'current' | 'replaced';
  /** Company codes in the file, comma-separated. */
  @text({ max: 400 }) companies!: string;
  @text({ max: 200 }) uploadedBy!: string;
  @date() uploadedAt!: Date;
}
