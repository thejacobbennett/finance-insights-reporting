import type { AgentTarget } from './mcp';

/**
 * The published Fabric data agent ("ECC Financials Agent") that answers the
 * Insights requests. It lives in CentralBI_DEV beside the app; its data source
 * is the ECC Financials Model in MasterSemanticModel_LEGACY_PROD. Plain
 * constants so the dev proxy can read them too.
 */
export const DATA_AGENT: AgentTarget = {
  workspaceId: '00000000-0000-0000-0000-000000000000',
  dataAgentId: '00000000-0000-0000-0000-000000000000',
};

/** Token scope for the data agent's MCP endpoint (used by the dev proxy's az token). */
export const FABRIC_SCOPE = 'https://api.fabric.microsoft.com/.default';

/**
 * The permissions the browser requests by name. Not `.default`: once a user has
 * consented, `.default` never prompts for permissions added to the app later,
 * so tokens would silently keep the old, narrower set. The agent queries the
 * semantic model with the user's token, hence the read permissions.
 */
export const FABRIC_SCOPES = [
  'DataAgent.Execute.All',
  'Item.Execute.All',
  'Item.Read.All',
  'Workspace.Read.All',
  'SemanticModel.Read.All',
  'SemanticModel.Execute.All',
  'Dataset.Read.All',
].map((s) => `https://api.fabric.microsoft.com/${s}`);

/**
 * Entra app registration "ECC Financial Insights - Insights": a public SPA
 * client (no secret) with delegated Power BI Service permissions
 * DataAgent.Execute.All and Item.Execute.All, plus read access to semantic
 * models (the agent queries the model as the user). Its redirect URI is the
 * deployed app's /auth-redirect.html. Client IDs aren't secrets; VITE_INSIGHTS_CLIENT_ID
 * overrides it, e.g. for another environment.
 */
export const INSIGHTS_CLIENT_ID = '00000000-0000-0000-0000-000000000000';
export const TENANT_ID = '00000000-0000-0000-0000-000000000000';
