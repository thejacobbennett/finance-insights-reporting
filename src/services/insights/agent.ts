/**
 * Sends an Insights request to the Fabric data agent as the signed-in user,
 * so the semantic model's row-level security applies to anything it queries.
 *
 * - Local dev: through the Vite dev proxy (`/__dev/agent`, developer's az login).
 * - Deployed: a Fabric API token from the "ECC Financial Insights - Insights"
 *   Entra app registration (see config.ts); the Rayfin session cannot mint
 *   Fabric API tokens.
 *   - Top-level window: MSAL's popup flow directly (msal.ts).
 *   - Inside the Fabric portal's iframe: the browser partitions the frame's
 *     storage and severs the popup's link at the Microsoft login page, so MSAL
 *     can't finish there. Instead a same-origin top-level sign-in window
 *     (auth-broker.html) signs in and posts the token back.
 */
import { DATA_AGENT } from './config';
import { askDataAgent } from './mcp';
import { BROKER_MESSAGE, clearSignIn, clientId, explainSignIn, getMsal, popupToken, silentToken, type FabricToken } from './msal';

export class InsightsSetupError extends Error {}

/** False when the deployed app has no app registration configured for Insights. */
export const insightsConfigured = import.meta.env.DEV || !!clientId;

/** Inside the Fabric portal the app runs in a cross-origin iframe. */
const embedded = (() => {
  try {
    return window.top !== window.self;
  } catch {
    return true;
  }
})();

/** Token handed over by the broker window, kept in memory (the frame's storage is partitioned). */
let brokered: FabricToken | undefined;
const fresh = (t?: FabricToken) => !!t && t.expiresOn - Date.now() > 5 * 60_000;

/**
 * Loads MSAL ahead of the first click (called when the Insights panel opens),
 * so a top-level sign-in popup opens within the click's user gesture.
 */
export function warmInsights(): void {
  if (!import.meta.env.DEV && clientId && !embedded) void getMsal().catch(() => undefined);
}

/** Forgets the Insights sign-in so the next request signs in again (troubleshooting). */
export async function resetInsightsSignIn(): Promise<void> {
  brokered = undefined;
  needsInteraction = true;
  if (import.meta.env.DEV || !clientId || embedded) return;
  await clearSignIn();
}

/**
 * Embedded: open the broker window (synchronously, inside the click) and wait
 * for its token. It closes itself once signed in; closing it early cancels.
 */
function brokerToken(loginHint?: string): Promise<FabricToken> {
  const url = `/auth-broker.html${loginHint ? `?hint=${encodeURIComponent(loginHint)}` : ''}`;
  const win = window.open(url, 'eccInsightsSignIn', 'popup,width=480,height=600');
  if (!win) return Promise.reject(new Error('The sign-in window was blocked. Allow pop-ups for this site, then try again.'));
  return new Promise((resolve, reject) => {
    const done = () => {
      window.removeEventListener('message', onMessage);
      clearInterval(poll);
      clearTimeout(timer);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== win || e.data?.type !== BROKER_MESSAGE) return;
      done();
      resolve(e.data.token as FabricToken);
    };
    window.addEventListener('message', onMessage);
    // Reliable here: the broker is same-origin and never navigates away.
    const poll = setInterval(() => {
      if (win.closed) {
        done();
        reject(new Error('The sign-in window was closed before sign-in finished. Click the action again to retry.'));
      }
    }, 500);
    const timer = setTimeout(() => {
      done();
      reject(new Error('Sign-in timed out. Click the action again to retry.'));
    }, 5 * 60_000);
  });
}

/** Set when a silent attempt needs interaction, so the next click goes straight to the popup. */
let needsInteraction = false;

async function fabricToken(loginHint?: string): Promise<string> {
  if (!clientId) throw new InsightsSetupError('Insights needs an Entra app registration: set VITE_INSIGHTS_CLIENT_ID and redeploy.');
  if (embedded) {
    // No await before window.open, so the click still counts as a user gesture.
    if (fresh(brokered) && !needsInteraction) return brokered!.accessToken;
    brokered = await brokerToken(loginHint);
    needsInteraction = false;
    return brokered.accessToken;
  }
  try {
    if (!needsInteraction) {
      const token = await silentToken(loginHint);
      if (token) return token.accessToken;
    }
    // First use on this browser, consent needed, or renewal: one popup, from the click.
    const token = await popupToken(loginHint);
    needsInteraction = false;
    return token.accessToken;
  } catch (e) {
    needsInteraction = true;
    throw explainSignIn(e, 'top-level window');
  }
}

/** The agent's markdown answer. */
export async function askInsights(question: string, opts: { signal?: AbortSignal; loginHint?: string } = {}): Promise<string> {
  if (import.meta.env.DEV) {
    const res = await fetch('/__dev/agent', {
      method: 'POST',
      signal: opts.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question }),
    });
    const body = (await res.json()) as { answer?: string; error?: string };
    if (!res.ok || body.error) throw new Error(body.error ?? `Dev proxy returned HTTP ${res.status}`);
    return body.answer ?? '';
  }
  const token = await fabricToken(opts.loginHint);
  try {
    return await askDataAgent(DATA_AGENT, token, question, opts.signal);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/HTTP 40[13]/.test(msg)) {
      brokered = undefined;
      throw new Error(`Fabric refused the request (${msg.match(/HTTP 40\d/)![0]}). You need at least Read access to the ECC Financials Agent and the ECC Financials Model.`);
    }
    throw e;
  }
}
