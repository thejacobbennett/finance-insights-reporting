import { useEffect, useState } from 'react';

import { cachedPerson, directoryError, lookupPerson, type PersonInfo } from '@/services/planning/resolvePerson';

/** A small spinner for a cell that is still loading. */
export function Spinner({ label = 'Loading' }: { label?: string }) {
  return <span role="status" aria-label={label} className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-gray-300 border-t-gray-600 align-middle" />;
}

/**
 * Directory details for a stored name: undefined while loading, null when not found / no directory. Starts from
 * what this browser already remembers, so known people show at once.
 */
export function usePersonInfo(upn: string): PersonInfo | null | undefined {
  const [p, setP] = useState<PersonInfo | null | undefined>(() => cachedPerson(upn));
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const known = cachedPerson(upn);
    setP(known);
    if (known !== undefined) return;
    // When the directory couldn't be read (not "nobody found"), ask again a few times: sign-in may still be finishing.
    const ask = (tries: number) =>
      void lookupPerson(upn).then((x) => {
        if (!live) return;
        setP(x);
        if (x === null && directoryError && tries > 0) timer = setTimeout(() => ask(tries - 1), 2500);
      });
    ask(4);
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [upn]);
  return p;
}

/**
 * Three table cells for a stored person: Name (from the Entra users table), Email, UPN. An older entry stored as an
 * email shows the person's real UPN, flagged, since the app matches people on the stored value.
 */
export function PersonCells({ stored, cellCls = 'py-1.5 pr-4' }: { stored: string; cellCls?: string }) {
  const p = usePersonInfo(stored);
  const s = stored.trim().toLowerCase();
  const wrongKey = !!p?.upn && p.upn !== s;
  return (
    <>
      <td className={`${cellCls} font-semibold text-ink`}>
        {p?.displayName ??
          (p === undefined ? (
            <Spinner label="Loading name" />
          ) : directoryError ? (
            <span className="text-muted font-normal" title={`The people directory couldn't be read: ${directoryError}`}>
              Directory unavailable
            </span>
          ) : (
            <span className="text-muted font-normal">Not in directory</span>
          ))}
      </td>
      <td className={`${cellCls} text-gray-700`}>{p === undefined ? <Spinner label="Loading email" /> : (p?.mail ?? '')}</td>
      <td className={`${cellCls} text-gray-700`}>
        {p?.upn ?? s}
        {wrongKey && (
          <span className="ml-1.5 rounded bg-[#FBEFC9] px-1.5 py-px text-[10.5px] font-semibold text-[#7A5600]" title={`Saved as ${s}, which isn't their sign-in name. Remove and re-add them so the app recognises them.`}>
            saved as email: re-add
          </span>
        )}
      </td>
    </>
  );
}

/** A person's name inline (email on hover); the stored name until / unless the directory answers. */
export function PersonName({ upn }: { upn: string }) {
  const p = usePersonInfo(upn);
  return <span title={p?.displayName ? p.mail || upn : undefined}>{p?.displayName || upn}</span>;
}

/**
 * A person shown by name with their email under it, whatever is stored (the sign-in name / UPN). Until the
 * directory answers, or when it can't be reached, it shows the stored name on its own.
 */
export function PersonLabel({ upn, className = '' }: { upn: string; className?: string }) {
  const [p, setP] = useState<PersonInfo | null>();
  useEffect(() => {
    let live = true;
    void lookupPerson(upn).then((x) => live && setP(x));
    return () => {
      live = false;
    };
  }, [upn]);
  const email = p?.mail || upn;
  if (!p?.displayName) return <span className={className}>{upn}</span>;
  return (
    <span className={`inline-grid leading-tight ${className}`} title={email !== upn.toLowerCase() ? `Signs in as ${upn}` : undefined}>
      <span>{p.displayName}</span>
      <span className="text-[11px] font-normal text-muted">{email}</span>
    </span>
  );
}
