import {
  resolveRayfinConfig,
  type RayfinRuntimeConfig,
} from '@microsoft/rayfin-client';
import { ConnectorsRayfinClient } from '@microsoft/rayfin-client/experimental';
import type { FunctionsSchema } from '@microsoft/rayfin-client';
import { fabricSemanticModel } from '@microsoft/rayfin-connector-fabric-semanticmodel';

import { connectorConfig as financialsConfig } from '../../rayfin/connectors/financials/schema';
import { connectorConfig as salesConfig } from '../../rayfin/connectors/sales/schema';
import { connectorConfig as peopleConfig } from '../../rayfin/connectors/people/schema';
import type { AppConnectorsSchema } from '../../rayfin/connectors/schema';
import type { AppSchema } from '../../rayfin/data/schema';

type AppClient = ConnectorsRayfinClient<
  AppSchema,
  FunctionsSchema,
  AppConnectorsSchema
>;

export interface RayfinClientConfig {
  baseUrl: string;
  publishableKey: string;
  /** True when the API URL points at localhost. Exposed via {@link isLocalBackend}. */
  localDev: boolean;
  /** Absolute same-origin URL for local Functions calls when the Vite adapter is active. */
  functionsBaseUrl?: string;
  /** Fabric coordinates fallback for local dev, where no runtime config is emitted. */
  runtimeConfig?: RayfinRuntimeConfig;
}

let client: AppClient | null = null;
let localDev = false;

export async function initRayfinClient(
  config: RayfinClientConfig
): Promise<AppClient> {
  if (client) {
    throw new Error('Rayfin client is already initialized.');
  }
  const resolved = await resolveRayfinConfig({
    apiUrl: config.baseUrl,
    publishableKey: config.publishableKey,
    ...config.runtimeConfig,
  });
  client = new ConnectorsRayfinClient<
    AppSchema,
    FunctionsSchema,
    AppConnectorsSchema
  >(
    {
      // resolved.baseUrl/publishableKey are always set: config.baseUrl/publishableKey
      // are non-optional defaults, so the resolve step can only overlay on top of them.
      baseUrl: resolved.baseUrl!,
      publishableKey: resolved.publishableKey!,
      authStorage: true,
      functionsBaseUrl: config.functionsBaseUrl,
      runtimeConfig: resolved.runtimeConfig,
      connectors: { financials: financialsConfig, sales: salesConfig, people: peopleConfig },
    },
    // Category B runtime: decodes the Arrow response from executeQuery.
    // Every fabric-semanticmodel connector needs one, or its replies come back undecoded ({}).
    { financials: fabricSemanticModel(), sales: fabricSemanticModel(), people: fabricSemanticModel() }
  );
  localDev = config.localDev;
  return client;
}

export function getRayfinClient(): AppClient {
  if (!client) {
    throw new Error(
      'Rayfin client not initialized. Call bootstrapAuth() first.'
    );
  }
  return client;
}

/** True when the app was bootstrapped against a localhost backend. */
export function isLocalBackend(): boolean {
  return localDev;
}
