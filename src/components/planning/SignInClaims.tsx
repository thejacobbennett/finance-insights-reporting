import { useState } from 'react';

import { usePlanList } from '@/hooks/PlanningContext';
import { usePlanningSetup } from '@/hooks/usePlanningSetup';
import { getRayfinClient } from '@/services/rayfinClient';

/** The middle part of a JWT, decoded (null when the value isn't one). */
function jwtClaims(v: unknown): Record<string, unknown> | null {
  if (typeof v !== 'string' || v.split('.').length !== 3) return null;
  try {
    const part = v.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(decodeURIComponent(escape(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '=')))));
  } catch {
    return null;
  }
}

/** Every JWT inside the session object (any depth), by where it was found. */
function tokensIn(o: unknown, path = 'session', out: { where: string; claims: Record<string, unknown> }[] = [], seen = new Set<unknown>()) {
  if (!o || typeof o !== 'object' || seen.has(o)) return out;
  seen.add(o);
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
    const c = jwtClaims(v);
    if (c) out.push({ where: `${path}.${k}`, claims: c });
    else if (v && typeof v === 'object') tokensIn(v, `${path}.${k}`, out, seen);
  }
  return out;
}

/** Hides token values: only claim names and short values are shown. */
const show = (v: unknown) => (typeof v === 'string' && v.length > 120 ? `${v.slice(0, 40)}… (${v.length} chars)` : JSON.stringify(v));

/**
 * For the app's owners, while setting up data access rules: what the signed-in session carries — the user the app
 * sees, and the claims in its sign-in token (email, role, …) — beside the sign-in name the app stores people by. The
 * rules can only compare those claims to a row's columns, so they must match.
 */
export function SignInClaims() {
  const setup = usePlanningSetup();
  const { user } = usePlanList();
  const [open, setOpen] = useState(false);
  if (!setup.isAppOwner) return null;
  let session: unknown;
  let error: string | undefined;
  try {
    session = (getRayfinClient() as unknown as { auth: { getSession: () => unknown } }).auth.getSession();
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const s = session as { user?: Record<string, unknown> } | undefined;
  const tokens = tokensIn(session);
  return (
    <section className="rounded-lg border border-dashed border-line bg-white p-3 text-[12px]">
      <button type="button" className="font-semibold text-ink underline" onClick={() => setOpen(!open)} aria-expanded={open}>
        Sign-in details (app owners: for setting up data access rules)
      </button>
      {open && (
        <div className="mt-2 grid gap-2 font-mono text-[11.5px]">
          {error && <p className="text-neg">{error}</p>}
          <p>
            <b>Stored as (the app’s sign-in name):</b> {user}
          </p>
          <div>
            <b>Session user:</b>
            <ul className="pl-4">
              {Object.entries(s?.user ?? {}).map(([k, v]) => (
                <li key={k}>
                  {k}: {show(v)}
                </li>
              ))}
            </ul>
          </div>
          {tokens.length ? (
            tokens.map((t) => (
              <div key={t.where}>
                <b>Token claims ({t.where}):</b>
                <ul className="pl-4">
                  {Object.entries(t.claims).map(([k, v]) => (
                    <li key={k}>
                      {k}: {show(v)}
                    </li>
                  ))}
                </ul>
              </div>
            ))
          ) : (
            <p className="text-muted">No sign-in token is readable from the session in the browser.</p>
          )}
        </div>
      )}
    </section>
  );
}
