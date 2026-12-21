/**
 * The signed-in person's first name for greetings ("Good morning, Jacob").
 *
 * The Rayfin session carries no name (id, email and role only), and the email's local part ("jbennett") isn't a
 * name. So the name comes from Microsoft Graph: `GET /me?$select=givenName,displayName`, with a token for
 * `User.Read` from the app's Entra registration ("ECC Financial Insights - Insights", see insights/config.ts),
 * acquired without any UI — the cached MSAL account if there is one, else `ssoSilent` with the email as login hint.
 *
 * Needs on the app registration (see docs/entra-greeting-changes.md): the delegated Microsoft Graph permission
 * User.Read, and each app origin's /auth-redirect.html as an SPA redirect URI. Any failure (no Entra session in the
 * browser, third-party cookies blocked in the Fabric frame, permission not granted) gives null: the greeting then
 * has no name. The answer is kept for the browser session, so it's one lookup per session.
 */
import { getMsal } from '@/services/insights/msal';

const GRAPH_SCOPES = ['User.Read'];
const CACHE_KEY = 'ui.firstName';

/** First name from Graph fields: givenName, else the display name's first word ("Bennett, Jacob" → "Jacob"). */
export function firstNameFrom(me: { givenName?: string | null; displayName?: string | null }): string | null {
  const given = me.givenName?.trim();
  if (given) return given.split(/\s+/)[0];
  const display = me.displayName?.trim();
  if (!display) return null;
  // "Last, First" (a common Entra display format) → First.
  const m = /^[^,]+,\s*(\S+)/.exec(display);
  return m ? m[1] : display.split(/\s+/)[0];
}

async function graphToken(loginHint: string | undefined): Promise<string | null> {
  const app = await getMsal();
  const all = app.getAllAccounts();
  const account = all.find((a) => !loginHint || a.username.toLowerCase() === loginHint.toLowerCase()) ?? all[0];
  try {
    if (account) return (await app.acquireTokenSilent({ scopes: GRAPH_SCOPES, account })).accessToken;
  } catch {
    /* fall through to ssoSilent */
  }
  try {
    return (await app.ssoSilent({ scopes: GRAPH_SCOPES, ...(loginHint ? { loginHint } : {}) })).accessToken;
  } catch {
    return null;
  }
}

/** A JWT's claims (no signature check: only read for display). */
function jwtClaims(token: string | undefined | null): Record<string, unknown> | null {
  const part = token?.split('.')[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    return JSON.parse(decodeURIComponent(escape(atob(b64)))) as Record<string, unknown>;
  } catch {
    return null;
  }
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** A first name from token claims: given_name, else name ("Bennett, Jacob" / "Jacob Bennett"). Not an email or UPN. */
export function nameFromClaims(c: Record<string, unknown> | null | undefined): string | null {
  if (!c) return null;
  const name = str(c.name);
  return firstNameFrom({ givenName: str(c.given_name), displayName: name && !name.includes('@') ? name : null });
}

/** Without any request: the Rayfin session token's claims, then a cached Microsoft sign-in's ID token. */
async function nameWithoutRequest(loginHint: string | undefined): Promise<string | null> {
  try {
    const { getRayfinClient } = await import('@/services/rayfinClient');
    const fromRayfin = nameFromClaims(jwtClaims((getRayfinClient().auth.getSession() as { accessToken?: string }).accessToken));
    if (fromRayfin) return fromRayfin;
  } catch {
    /* no session */
  }
  try {
    const app = await getMsal();
    const all = app.getAllAccounts();
    const a = all.find((x) => !loginHint || x.username.toLowerCase() === loginHint.toLowerCase()) ?? all[0];
    if (a) return nameFromClaims({ ...(a.idTokenClaims ?? {}), name: a.name });
    // A silent sign-in for the basic profile only (openid / profile): its ID token carries the name. Needs no
    // permission beyond sign-in — just this app's /auth-redirect.html registered as a redirect URI.
    const r = await app.ssoSilent({ scopes: ['openid', 'profile'], ...(loginHint ? { loginHint } : {}) });
    return nameFromClaims({ ...(r.idTokenClaims ?? {}), name: r.account?.name });
  } catch {
    /* MSAL unavailable, or no Entra session / redirect URI not registered */
  }
  return null;
}

let pending: Promise<string | null> | undefined;

/** The first name from Entra, or null. One Graph call per browser session. */
export function entraFirstName(loginHint?: string): Promise<string | null> {
  try {
    const hit = sessionStorage.getItem(CACHE_KEY);
    if (hit) return Promise.resolve(hit);
  } catch {
    /* storage blocked: just look it up */
  }
  pending ??= (async () => {
    const quick = await nameWithoutRequest(loginHint);
    if (quick) return quick;
    const token = await graphToken(loginHint);
    if (!token) return null;
    const r = await fetch('https://graph.microsoft.com/v1.0/me?$select=givenName,displayName', { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) return null;
    return firstNameFrom(await r.json());
  })()
    .catch(() => null)
    .then((name) => {
      try {
        // Only a name is remembered: a miss is tried again on the next load (e.g. once Entra is set up).
        if (name) sessionStorage.setItem(CACHE_KEY, name);
      } catch {
        /* ignore */
      }
      return name;
    });
  return pending;
}
