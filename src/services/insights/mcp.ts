/**
 * Minimal MCP (streamable HTTP) client for a published Fabric data agent.
 *
 * The data agent is Fabric's Copilot-backed Q&A over the semantic model; once
 * published it is an MCP server exposing one tool that takes a question. The
 * protocol needs a handshake (`initialize`, `notifications/initialized`),
 * `tools/list` to discover the tool, then `tools/call`. Plain `fetch`, so the
 * same code runs in the browser and in the dev proxy (Node).
 */

export interface AgentTarget {
  workspaceId: string;
  dataAgentId: string;
}

export const agentUrl = (t: AgentTarget) =>
  `https://api.fabric.microsoft.com/v1/mcp/workspaces/${t.workspaceId}/dataagents/${t.dataAgentId}/agent`;

interface RpcResponse {
  id?: number;
  result?: {
    tools?: { name: string; inputSchema: { properties: Record<string, unknown> } }[];
    content?: { type: string; text?: string }[];
    isError?: boolean;
  };
  error?: { message: string };
}

/** Asks the data agent one question under the bearer token's identity; returns its answer text. */
export async function askDataAgent(target: AgentTarget, token: string, question: string, signal?: AbortSignal): Promise<string> {
  const url = agentUrl(target);
  let session: string | undefined;
  let id = 0;

  async function rpc(method: string, params: unknown, notify = false): Promise<RpcResponse | undefined> {
    const body = notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: ++id, method, params };
    const res = await fetch(url, {
      method: 'POST',
      signal,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(session ? { 'mcp-session-id': session } : {}),
      },
      body: JSON.stringify(body),
    });
    session = res.headers.get('mcp-session-id') ?? session;
    const text = await res.text();
    if (!res.ok) throw new Error(`Data agent returned HTTP ${res.status}${text ? `: ${text.slice(0, 300)}` : ''}`);
    if (notify) return undefined;
    // Streamable HTTP may answer as JSON or as an SSE stream of JSON-RPC messages.
    if ((res.headers.get('content-type') ?? '').includes('event-stream')) {
      const messages = text
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => JSON.parse(l.slice(5)) as RpcResponse);
      return messages.find((m) => m.id === id) ?? messages[messages.length - 1];
    }
    return JSON.parse(text) as RpcResponse;
  }

  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'ecc-financial-insights', version: '1.0.0' } });
  await rpc('notifications/initialized', {}, true);
  const tools = await rpc('tools/list', {});
  const tool = tools?.result?.tools?.[0];
  if (!tool) throw new Error('The data agent exposes no tool — is it published?');
  // The question argument's name comes from the schema (currently "userQuestion").
  const arg = Object.keys(tool.inputSchema.properties)[0];
  const result = await rpc('tools/call', { name: tool.name, arguments: { [arg]: question } });
  if (result?.error) throw new Error(result.error.message);
  const answer = (result?.result?.content ?? [])
    .filter((c) => c.type === 'text' && c.text)
    .map((c) => c.text)
    .join('\n\n');
  if (result?.result?.isError) throw new Error(answer || 'The data agent reported an error.');
  return answer;
}
