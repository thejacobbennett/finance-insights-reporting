import { authenticated, entity, int, one, text, uuid } from '@microsoft/rayfin-core';

import { Plan } from './Plan.js';

/**
 * Large payloads stored as compressed JSON split into parts, in `part` order. With a plan: that plan's per-unit
 * baselines, results and settings ("units", "unitResults", …). Without one: a planning cycle's or the app's data, keyed
 * `c:<owner id>:<name>` (OpEx and depreciation loads, the OpEx template, the profit center org map).
 *
 * Replaces PlanData and CycleData: the SDK pluralizes "…Data" as "…Data" (data is already plural) while the deployed
 * GraphQL API names their collections differently, so neither could be read or written. "PlanPayload" has one plural.
 */
@entity()
@authenticated('*')
export class PlanPayload {
  @uuid() id!: string;
  @uuid() plan_id!: string;
  @one(() => Plan, { optional: true }) plan?: Plan;
  @text({ max: 60 }) name!: string;
  @int() part!: number;
  @text({ max: 4000 }) payload!: string;
}
