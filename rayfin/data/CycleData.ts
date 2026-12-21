import { authenticated, entity, int, text, uuid } from '@microsoft/rayfin-core';

/**
 * Large payloads that belong to a planning cycle or to the app rather than to one plan (no Plan relation): the
 * cycle's depreciation and OpEx loads, the OpEx template, and the profit center org mapping. Compressed JSON in
 * parts, like PlanData; `owner_id` is the cycle's id (or a fixed id for app-wide data).
 */
@entity()
@authenticated('*')
export class CycleData {
  @uuid() id!: string;
  @uuid() owner_id!: string;
  @text({ max: 60 }) name!: string;
  @int() part!: number;
  @text({ max: 4000 }) payload!: string;
}
