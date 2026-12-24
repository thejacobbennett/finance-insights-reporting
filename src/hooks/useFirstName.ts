import { useEffect, useState } from 'react';

import { useAuth } from '@/hooks/AuthContext';
import { STATIC_AUTH } from '@/services/staticData';
import { cachedPerson, lookupPerson } from '@/services/planning/resolvePerson';
import { entraFirstName, firstNameFrom } from '@/services/userName';

/**
 * The signed-in person's first name for greetings; undefined until known or when it can't be read. Never the
 * email's local part. From the People directory model (Gold entra.users, by sign-in name — remembered in the browser,
 * so usually instant), else Microsoft Graph / the sign-in token (services/userName.ts). On the local dev server (no
 * Entra sign-in) it stays undefined.
 */
export function useFirstName(): string | undefined {
  const { user } = useAuth();
  // The static demo's fixed viewer is not a directory account. Do not request people fixtures or Graph.
  const upn = STATIC_AUTH ? '' : user?.email ?? '';
  const [name, setName] = useState<string | undefined>(() => {
    const known = upn ? cachedPerson(upn) : undefined;
    return known?.displayName ? (firstNameFrom({ displayName: known.displayName }) ?? undefined) : undefined;
  });
  useEffect(() => {
    if (!upn || /localhost|127\.0\.0\.1/.test(window.location.hostname)) return;
    let live = true;
    void (async () => {
      const p = await lookupPerson(upn).catch(() => null);
      const fromDirectory = p?.displayName ? firstNameFrom({ displayName: p.displayName }) : null;
      const n = fromDirectory ?? (await entraFirstName(upn));
      if (live && n) setName(n);
    })();
    return () => {
      live = false;
    };
  }, [upn]);
  return name;
}

/** "Good morning / afternoon / evening" by the clock on this computer (its own time zone). */
export function greetingAt(d = new Date()): string {
  const h = d.getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** The greeting, kept current while the page stays open (checked every 5 minutes). */
export function useGreeting(): string {
  const [g, setG] = useState(() => greetingAt());
  useEffect(() => {
    const t = window.setInterval(() => setG(greetingAt()), 5 * 60_000);
    return () => window.clearInterval(t);
  }, []);
  return g;
}
