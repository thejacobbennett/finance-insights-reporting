import type { FinancialsSchema } from './financials/schema.js';
import type { SalesSchema } from './sales/schema.js';
import type { PeopleSchema } from './people/schema.js';

/**
 * Every connector declared in rayfin.yml, keyed by its `name`.
 * The key must match rayfin.yml, the client `connectors` option, and the
 * runtime map in src/services/rayfinClient.ts.
 */
export type AppConnectorsSchema = {
  financials: FinancialsSchema;
  sales: SalesSchema;
  people: PeopleSchema;
};
