/**
 * MSAL setup shared by the app (top-level) and the sign-in broker window
 * (auth-broker.html, used when the app is embedded in the Fabric portal).
 * Always runs in a top-level window, where MSAL's popup flow and cache work.
 */
import type { AccountInfo, PublicClientApplication } from '@azure/msal-browser';

import { FABRIC_SCOPES, INSIGHTS_CLIENT_ID, TENANT_ID } from './config';

/** postMessage type the sign-in broker window uses to hand a token to the app. */
export const BROKER_MESSAGE = 'ecc-insights-token';

export const clientId = (import.meta.env.VITE_INSIGHTS_CLIENT_ID as string | undefined) || INSIGHTS_CLIENT_ID;
const tenantId = (import.meta.env.VITE_FABRIC_TENANT_ID as string | undefined) || TENANT_ID;

let msal: Promise<PublicClientApplication> | undefined;

/** MSAL loads on first use only, keeping it out of the main bundle. */
export function getMsal(): Promise<PublicClientApplication> {
  if (msal) return msal;
  msal = import('@azure/msal-browser').then(async ({ PublicClientApplication }) => {
    const app = new PublicClientApplication({
      auth: {
        clientId,
        authority: `https://login.microsoftonline.com/${tenantId}`,
        // Finishes the popup sign-in (MSAL redirect bridge), see auth-redirect.html.
        redirectUri: `${window.location.origin}/auth-redirect.html`,
      },
      cache: { cacheLocation: 'localStorage' },
    });
    await app.initialize();
    return app;
  });
  msal.catch(() => (msal = undefined));
  return msal;
}

/**
 * Bump when the app registration's permissions change: a cached token only
 * carries the permissions consented at the time, so every user signs in once
 * more to consent to the new set.
 *   1 — DataAgent.Execute.All, Item.Execute.All
 *   2 — + SemanticModel.Read.All / Execute.All, Dataset.Read.All, Item.Read.All, Workspace.Read.All
 *       (the agent queries the semantic model on the user's behalf)
 *   3 — same set, requested by name with a forced consent screen (v2 used
 *       `.default`, which never re-prompts, so v2 consents stayed narrow)
 */
const CONSENT_VERSION = '3';
const CONSENT_KEY = 'ecc.insights.consentVersion';

export function consentCurrent(): boolean {
  try {
    return localStorage.getItem(CONSENT_KEY) === CONSENT_VERSION;
  } catch {
    return false;
  }
}

function markConsented() {
  try {
    localStorage.setItem(CONSENT_KEY, CONSENT_VERSION);
  } catch {
    /* storage blocked: the user just signs in again next session */
  }
}

export interface FabricToken {
  accessToken: string;
  /** Epoch ms. */
  expiresOn: number;
}

function pick(app: PublicClientApplication, loginHint?: string): AccountInfo | undefined {
  const all = app.getAllAccounts();
  return all.find((a) => !loginHint || a.username.toLowerCase() === loginHint.toLowerCase()) ?? all[0];
}

const toToken = (r: { accessToken: string; expiresOn: Date | null }): FabricToken => ({
  accessToken: r.accessToken,
  expiresOn: r.expiresOn ? r.expiresOn.getTime() : Date.now() + 30 * 60_000,
});

/** A cached token without any UI, or null when the user must sign in (or consent) interactively. */
export async function silentToken(loginHint?: string): Promise<FabricToken | null> {
  if (!consentCurrent()) return null;
  const app = await getMsal();
  const account = pick(app, loginHint);
  if (!account) return null;
  try {
    return toToken(await app.acquireTokenSilent({ scopes: FABRIC_SCOPES, account }));
  } catch (e) {
    const { InteractionRequiredAuthError } = await import('@azure/msal-browser');
    if (e instanceof InteractionRequiredAuthError) return null;
    throw e;
  }
}

/** Interactive sign-in popup; call from a click (MSAL must already be loaded, see getMsal). */
export async function popupToken(loginHint?: string): Promise<FabricToken> {
  const app = await getMsal();
  const account = pick(app, loginHint);
  const result = await app.acquireTokenPopup({
    scopes: FABRIC_SCOPES,
    loginHint,
    ...(account ? { account } : {}),
    // Once per consent version: show the consent screen so newly added permissions are granted.
    ...(consentCurrent() ? {} : { prompt: 'consent' }),
  });
  markConsented();
  return toToken(result);
}

/** Forgets the Insights sign-in so the next request signs in again. */
export async function clearSignIn(): Promise<void> {
  try {
    localStorage.removeItem(CONSENT_KEY);
  } catch {
    /* ignore */
  }
  const app = await getMsal();
  await app.clearCache();
}

/** Plain-language messages for sign-in failures users can fix themselves, with MSAL's codes for tracing. */
export function explainSignIn(e: unknown, where: string): Error {
  const err = e as { errorCode?: string; subError?: string; errorMessage?: string; correlationId?: string };
  const code = err?.errorCode ?? '';
  const msg = e instanceof Error ? e.message : String(e);
  const detail = [code && `code ${code}`, err?.subError && `sub-error ${err.subError}`, err?.correlationId && `correlation ${err.correlationId}`, where]
    .filter(Boolean)
    .join(' · ');
  console.error('[insights] sign-in failed', e);
  if (code === 'popup_window_error' || code === 'empty_window_error')
    return new Error(`The sign-in popup was blocked. Allow pop-ups for this site, then try again. (${detail})`);
  if (/AADSTS65001|AADSTS90094|AADSTS90008|consent|admin approval/i.test(msg))
    return new Error(
      `Your organization requires an administrator to approve the "ECC Financial Insights - Insights" app for Fabric access. Ask your Entra admin to grant consent, then retry. (${detail}: ${err?.errorMessage ?? msg})`
    );
  if (code === 'user_cancelled') return new Error(`The sign-in window closed before it finished. (${detail})`);
  return new Error(`${msg} (${detail})`);
}
