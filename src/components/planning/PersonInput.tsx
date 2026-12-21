import { useEffect, useId, useRef, useState } from 'react';

import { inputCls } from '@/components/planning/ui';
import { directoryError, searchPeople, warmPeople, type PersonHit } from '@/services/planning/resolvePerson';

/** How many matches the picker lists (scrollable); past this it asks for more letters. */
const LIMIT = 100;

const initials = (name: string) =>
  name
    .replace(/,.*$/, '')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

/** One labelled line of a person card. */
function Field({ label, value }: { label: string; value?: string }) {
  if (!value) return null;
  return (
    <>
      <dt className="text-[10px] font-semibold uppercase tracking-[0.06em] text-muted pt-px">{label}</dt>
      <dd className="min-w-0 truncate text-[11.5px] text-gray-800" title={value}>
        {value}
      </dd>
    </>
  );
}

/** A person as a name tag: initials, name and title, then labelled company, department, email and sign-in name. */
export function PersonCard({ h }: { h: PersonHit }) {
  const name = h.displayName || h.upn;
  return (
    <div className="flex gap-3">
      <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink text-[12px] font-bold text-white">
        {initials(name) || '?'}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-bold leading-tight text-ink">{name}</p>
        {h.jobTitle && <p className="truncate text-[11.5px] italic leading-snug text-gray-600">{h.jobTitle}</p>}
        <dl className="mt-1 grid grid-cols-[78px_1fr] gap-x-2 gap-y-0.5">
          <Field label="Company" value={h.company} />
          <Field label="Department" value={h.department} />
          <Field label="Email" value={h.mail} />
          <Field label="Sign-in (UPN)" value={h.upn} />
        </dl>
      </div>
    </div>
  );
}

/**
 * A text box for a person, with Outlook / Teams-style suggestions from the directory as you type (name, email or
 * sign-in name). Picking a suggestion fills in the person's sign-in name (UPN). Typing a full address without
 * picking still works: callers resolve it with resolvePerson when they save. With no directory access the box
 * is a plain text box.
 */
export function PersonInput({
  value,
  onChange,
  placeholder = 'Name or email',
  ariaLabel,
  className = 'w-64',
  known = [],
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  ariaLabel: string;
  className?: string;
  /** People already in the app (sign-in names): suggested too, and on their own when the directory can't be reached. */
  known?: string[];
}) {
  const [hits, setHits] = useState<PersonHit[]>([]);
  const [full, setFull] = useState(false);
  // The search in flight, and the last text the directory answered for (so "no matches" only shows once it has).
  const [searching, setSearching] = useState(false);
  const [answered, setAnswered] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const picked = useRef<string | undefined>(undefined);
  const listId = useId();
  // Keep the highlighted person in view while arrowing through a long list.
  useEffect(() => {
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, listId]);

  useEffect(() => {
    const q = value.trim();
    if (q.length < 2 || q === picked.current) {
      setSearching(false);
      return setHits([]);
    }
    let live = true;
    setSearching(true);
    const low = q.toLowerCase();
    // Known people whose sign-in name, or any word of it (j.bennett → bennett), starts with the text.
    const local: PersonHit[] = [...new Set(known.map((k) => k.toLowerCase()))]
      .filter((k) => k.startsWith(low) || k.split(/[@._-]/).some((w) => w.startsWith(low)))
      .slice(0, 8)
      .map((upn) => ({ upn }));
    setHits(local);
    const t = setTimeout(
      () =>
        void searchPeople(q, LIMIT).then((h) => {
          if (!live) return;
          const seen = new Set(h.map((x) => x.upn));
          setFull(h.length >= LIMIT);
          setHits([...h, ...local.filter((x) => !seen.has(x.upn))]);
          setActive(0);
          setSearching(false);
          setAnswered(q);
        }),
      250
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const choose = (h: PersonHit) => {
    picked.current = h.upn;
    onChange(h.upn);
    setHits([]);
    setOpen(false);
  };
  const q = value.trim();
  const typing = q.length >= 2 && q !== picked.current;
  // Open while there are matches, while searching (a spinner, so a slow first search doesn't read as "nobody"), and
  // once the directory has answered with nobody.
  const show = open && typing && (hits.length > 0 || searching || answered === q);
  const status = searching
    ? 'searching'
    : hits.length
      ? full
        ? `First ${LIMIT} matches — keep typing to narrow`
        : `${hits.length} ${hits.length === 1 ? 'match' : 'matches'}`
      : directoryError
        ? 'unreachable'
        : `No one matches “${q}”`;

  return (
    <span className="relative inline-block">
      <input
        value={value}
        onChange={(e) => (onChange(e.target.value), setOpen(true))}
        onFocus={() => {
          setOpen(true);
          warmPeople();
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!show) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((i) => Math.min(i + 1, hits.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === 'Enter' || e.key === 'Tab') {
            if (e.key === 'Enter') e.preventDefault();
            choose(hits[active]);
          } else if (e.key === 'Escape') setOpen(false);
        }}
        placeholder={placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-expanded={show}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        className={`${inputCls} ${className}`}
      />
      {show && (
        <ul
          id={listId}
          role="listbox"
          className="absolute left-0 top-full z-50 mt-1 w-[380px] max-h-[420px] overflow-auto rounded-lg border border-line bg-white p-1 shadow-lg text-[12px] divide-y divide-line/60"
        >
          <li role="status" className="sticky top-0 z-10 flex items-center gap-2 bg-white px-3 py-1.5 text-[11px] font-semibold text-muted">
            {status === 'searching' ? (
              <>
                <span aria-hidden className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-gray-300 border-t-gray-600" />
                Searching the directory…{hits.length ? ` (${hits.length} so far)` : ''}
              </>
            ) : status === 'unreachable' ? (
              <span className="text-[#9B2C2C]" title={directoryError}>
                The directory couldn’t be reached — try again in a moment
              </span>
            ) : (
              status
            )}
          </li>
          {hits.map((h, i) => (
            <li
              key={h.upn}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => (e.preventDefault(), choose(h))}
              onMouseEnter={() => setActive(i)}
              className={`cursor-pointer rounded-md px-3 py-2 ${i === active ? 'bg-soft' : ''}`}
            >
              <PersonCard h={h} />
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
