/**
 * Model queries as another person, for "View as": the Power BI REST executeQueries API with `impersonatedUserName`,
 * so the semantic model's row-level security applies as it would for them.
 *
 * The Rayfin connector can't impersonate, so while viewing as someone the app calls Power BI directly with a token
 * from the existing Entra app ("ECC Financial Insights - Insights", see services/insights/config.ts; its
 * Power BI Service permission Dataset.Read.All). Power BI only allows impersonation to people with write permission
 * on the model (e.g. its owner); anyone else gets a clear error. Local dev goes through the dev proxy instead.
 */
import type { SemanticModelQueryResult } from '@microsoft/rayfin-connector-fabric-semanticmodel';

import { getMsal } from '@/services/insights/msal';

/** The models behind the connectors (rayfin/rayfin.yml). */
const TARGETS: Record<'financials' | 'sales', { workspaceId: string; itemId: string }> = {
  financials: { workspaceId: '00000000-0000-0000-0000-000000000000', itemId: '00000000-0000-0000-0000-000000000000' },
  sales: { workspaceId: '00000000-0000-0000-0000-000000000000', itemId: '00000000-0000-0000-0000-000000000000' },
};

const SCOPES = ['https://analysis.windows.net/powerbi/api/Dataset.Read.All'];

/** Thrown when a Power BI token needs a sign-in click (the banner offers it). */
export class NeedsSignIn extends Error {}

async function token(interactive: boolean, loginHint?: string): Promise<string> {
  const app = await getMsal();
  const all = app.getAllAccounts();
  const account = all.find((a) => !loginHint || a.username.toLowerCase() === loginHint.toLowerCase()) ?? all[0];
  if (!interactive) {
    try {
      if (account) return (await app.acquireTokenSilent({ scopes: SCOPES, account })).accessToken;
      return (await app.ssoSilent({ scopes: SCOPES, ...(loginHint ? { loginHint } : {}) })).accessToken;
    } catch {
      throw new NeedsSignIn('Sign in to Power BI to see their data.');
    }
  }
  return (await app.acquireTokenPopup({ scopes: SCOPES, ...(account ? { account } : loginHint ? { loginHint } : {}) })).accessToken;
}

/** One click: sign in so the impersonated queries can run (call from a button). */
export async function signInForViewAs(loginHint?: string): Promise<void> {
  await token(true, loginHint);
}

type Row = Record<string, unknown>;
/** executeQueries' object rows → the connector's column-aligned shape (as dev/daxDevProxy.ts does). */
function normalise(rows: Row[]) {
  const names: string[] = [];
  for (const r of rows) for (const k of Object.keys(r)) if (!names.includes(k)) names.push(k);
  return { columns: names.map((name) => ({ name })), rows: rows.map((r) => names.map((n) => (r[n] === undefined ? null : r[n]))) };
}

/** Runs a DAX query as `user`, under the model's row-level security for them. */
export async function executeAs(query: string, model: 'financials' | 'sales', user: string, loginHint?: string): Promise<SemanticModelQueryResult> {
  if (import.meta.env.DEV) {
    const res = await fetch('/__dev/dax', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, model, impersonatedUserName: user }) });
    return (await res.json()) as SemanticModelQueryResult;
  }
  const t = TARGETS[model];
  const r = await fetch(`https://api.powerbi.com/v1.0/myorg/groups/${t.workspaceId}/datasets/${t.itemId}/executeQueries`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await token(false, loginHint)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ queries: [{ query }], serializerSettings: { includeNulls: true }, impersonatedUserName: user }),
  });
  const body = (await r.json().catch(() => ({}))) as {
    results?: { tables: { rows: Row[] }[] }[];
    error?: { code?: string; message?: string; 'pbi.error'?: { details?: { detail?: { value?: string } }[] } };
  };
  if (!r.ok || body.error) {
    const detail = body.error?.['pbi.error']?.details?.map((d) => d.detail?.value).filter(Boolean).join(' — ');
    const denied = r.status === 401 || r.status === 403;
    return {
      status: 'error',
      requestId: r.headers.get('requestid') ?? '',
      error: {
        category: denied ? 'api' : 'query',
        message:
          body.error?.code === 'RLSNotAuthorizedForModel'
            ? `${user} can't see any of this model's data: they aren't in any of its security roles.`
            : denied
              ? `Can't show ${user}'s data: previewing someone else's row-level security needs write permission on the model (${detail || body.error?.message || `HTTP ${r.status}`}).`
              : detail || body.error?.message || `Power BI returned HTTP ${r.status}`,
        code: body.error?.code,
      },
    } as SemanticModelQueryResult;
  }
  return { status: 'success', requestId: r.headers.get('requestid') ?? '', table: normalise(body.results?.[0]?.tables[0]?.rows ?? []) } as SemanticModelQueryResult;
}
