import { useEffect, useMemo, useRef, useState } from 'react';

import { PersonInput } from '@/components/planning/PersonInput';
import { Btn, inputCls } from '@/components/planning/ui';
import { toCsv } from '@/services/planning/drivers';
import { resolveNote, resolvePerson } from '@/services/planning/resolvePerson';
import { assignUnits, copyRoster, mailtoOf, reminders, teamsOf, parseRoster, rosterAssignments, statusCounts, UNIT_STATE_LABEL, unitStatuses, type UnitState, type UnitStatus } from '@/services/planning/master';
import { ROLE_LABEL, type Assignment, type AssignmentRole, type Contribution, type PlanCycleRec, type PlanRecord } from '@/services/planning/model';

const day = (iso?: string) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');

const STATE_TONE: Record<UnitState, string> = {
  unassigned: 'bg-[#F6E2E2] text-[#9B2C2C]',
  'not-started': 'bg-soft text-gray-700',
  submitted: 'bg-brand-soft text-[#6B5300]',
  applied: 'bg-[#E1EEDF] text-[#2F5E3E]',
  returned: 'bg-[#FBEFC9] text-[#7A5600]',
};

export function StateChip({ s }: { s: Pick<UnitStatus, 'state' | 'overdue'> }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <span className={`rounded-full px-2 py-px text-[10.5px] font-semibold ${STATE_TONE[s.state]}`}>{UNIT_STATE_LABEL[s.state]}</span>
      {s.overdue && <span className="rounded-full px-2 py-px text-[10.5px] font-semibold bg-[#F6E2E2] text-[#9B2C2C]">Overdue</span>}
    </span>
  );
}

/** Counts across a master's units, as a row of small figures. */
export function StatusSummary({ list }: { list: UnitStatus[] }) {
  const c = statusCounts(list);
  const cell = (label: string, v: number, tone = '') => (
    <span className="inline-flex flex-col min-w-[64px]">
      <span className={`text-[16px] font-semibold tabular-nums leading-tight ${tone}`}>{v}</span>
      <span className="text-[10.5px] text-muted">{label}</span>
    </span>
  );
  return (
    <div className="flex flex-wrap gap-x-5 gap-y-1">
      {cell('units', c.total)}
      {cell('no owner', c.unassigned, c.unassigned ? 'text-[#9B2C2C]' : '')}
      {cell('not submitted', c['not-started'])}
      {cell('waiting for review', c.submitted, c.submitted ? 'text-[#6B5300]' : '')}
      {cell('returned', c.returned)}
      {cell('accepted', c.applied, 'text-[#2F5E3E]')}
      {cell('overdue', c.overdue, c.overdue ? 'text-[#9B2C2C]' : '')}
    </div>
  );
}

type Show = 'all' | 'attention' | UnitState;
const SHOW: { value: Show; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'attention', label: 'Needs attention' },
  { value: 'unassigned', label: 'No owner' },
  { value: 'submitted', label: 'Waiting' },
  { value: 'applied', label: 'Accepted' },
];

/**
 * A master's roster and status board: every unit with its owners, backups, reviewers, due date and where its
 * submission stands. Owners (and planning leads) assign several units at once, import a roster file, copy another
 * master's roster, and take people off units.
 */
export function Roster({
  plan,
  units,
  level,
  assignments,
  contributions,
  cycle,
  editable,
  user,
  otherMasters,
  loadAssignments,
  onSave,
  onDelete,
}: {
  plan: PlanRecord;
  units: string[];
  level: string;
  assignments: Assignment[];
  contributions: Contribution[];
  cycle?: PlanCycleRec;
  editable: boolean;
  user: string;
  otherMasters: PlanRecord[];
  loadAssignments: (planId: string) => Promise<Assignment[]>;
  onSave: (list: Assignment[], what: string) => void;
  onDelete: (ids: string[], updates: Assignment[], what: string) => void;
}) {
  const [show, setShow] = useState<Show>('all');
  const [find, setFind] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AssignmentRole>('owner');
  const [due, setDue] = useState('');
  const [importMsg, setImportMsg] = useState<string[]>();
  const [copyFrom, setCopyFrom] = useState('');
  const file = useRef<HTMLInputElement>(null);

  const statuses = useMemo(() => unitStatuses(units, assignments, contributions, cycle), [units, assignments, contributions, cycle]);
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = statuses.filter(
    (s) =>
      (show === 'all' || (show === 'attention' ? s.overdue || s.state === 'unassigned' || s.state === 'submitted' || s.state === 'returned' : s.state === show)) &&
      words.every((w) => `${s.unit} ${s.owners.join(' ')} ${s.backups.join(' ')} ${s.reviewers.join(' ')}`.toLowerCase().includes(w))
  );
  useEffect(() => setPicked(new Set()), [plan.id]);
  const allShown = shown.length > 0 && shown.every((s) => picked.has(s.unit));
  const valid = /^\S+@\S+$/.test(email.trim()) && picked.size > 0;

  const [note, setNote] = useState<string>();
  // Stored as the sign-in name (UPN), looked up from whatever address was typed.
  const assign = async () => {
    const r = await resolvePerson(email);
    setNote(resolveNote(email, r));
    const a = assignUnits(assignments, plan.id, r.upn, role, [...picked], due || undefined, user);
    onSave([a], `${ROLE_LABEL[role]} ${a.userEmail}: ${picked.size} ${level}${picked.size === 1 ? '' : 's'}`);
    setPicked(new Set());
    setEmail('');
  };

  /** Takes one person off one unit (their assignment shrinks, or goes when it was the last unit). */
  const takeOff = (who: string, r: AssignmentRole, unit: string) => {
    const a = assignments.find((x) => x.userEmail === who && (x.role ?? 'owner') === r && x.units.includes(unit));
    if (!a) return;
    const rest = a.units.filter((u) => u !== unit);
    onDelete(rest.length ? [] : [a.id], rest.length ? [{ ...a, units: rest, assignedBy: user, assignedAt: new Date().toISOString() }] : [], `${ROLE_LABEL[r]} ${who} off ${unit}`);
  };

  const importFile = async (f: File) => {
    const text = await f.text();
    const companyOf = (u: string) => /\((\d+)\)$/.exec(u)?.[1];
    const r = parseRoster(text, units, companyOf);
    // Each distinct address in the file → the person's sign-in name (UPN).
    const upn = new Map<string, string>();
    for (const e of new Set(r.lines.map((l) => l.email))) upn.set(e, (await resolvePerson(e)).upn);
    const lines = r.lines.map((l) => ({ ...l, email: upn.get(l.email) ?? l.email }));
    const list = rosterAssignments(lines, assignments, plan.id, user);
    setImportMsg([
      `${r.lines.length} line${r.lines.length === 1 ? '' : 's'} read from ${f.name}; ${list.length} assignment${list.length === 1 ? '' : 's'} saved.`,
      ...r.errors.slice(0, 12),
      ...(r.errors.length > 12 ? [`…and ${r.errors.length - 12} more.`] : []),
    ]);
    if (list.length) onSave(list, `Roster imported from ${f.name}: ${r.lines.length} line(s)`);
  };

  const copy = async () => {
    const from = otherMasters.find((p) => p.id === copyFrom);
    if (!from) return;
    const list = copyRoster(await loadAssignments(from.id), units, assignments, plan.id, user);
    setImportMsg([
      list.length
        ? `Copied ${list.length} assignment${list.length === 1 ? '' : 's'} from “${from.name}” (units this master shares with it).`
        : `“${from.name}” has no assignments on units this master shares.`,
    ]);
    if (list.length) onSave(list, `Roster copied from “${from.name}”`);
  };

  const download = () => {
    const rows: unknown[][] = [['unit', 'role', 'email', 'due_date', 'status', 'overdue']];
    for (const s of statuses) {
      const people: [AssignmentRole, string][] = [
        ...s.owners.map((e) => ['owner', e] as [AssignmentRole, string]),
        ...s.backups.map((e) => ['backup', e] as [AssignmentRole, string]),
        ...s.reviewers.map((e) => ['reviewer', e] as [AssignmentRole, string]),
      ];
      if (!people.length) rows.push([s.unit, '', '', s.due?.slice(0, 10) ?? '', UNIT_STATE_LABEL[s.state], s.overdue ? 'yes' : '']);
      for (const [r, e] of people) rows.push([s.unit, r, e, s.due?.slice(0, 10) ?? '', UNIT_STATE_LABEL[s.state], s.overdue ? 'yes' : '']);
    }
    const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${plan.name.replace(/[^\w-]+/g, '_')}-roster.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const person = (who: string, r: AssignmentRole, unit: string) => (
    <span key={`${r}${who}`} className="inline-flex items-center gap-1 rounded-full border border-line bg-white px-2 py-px text-[10.5px]">
      {who}
      {editable && (
        <button type="button" aria-label={`Take ${who} off ${unit}`} className="text-muted hover:text-neg" onClick={() => takeOff(who, r, unit)}>
          ✕
        </button>
      )}
    </span>
  );

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-ink">
          Roster and status{' '}
          <span className="font-normal text-muted">
            · {units.length.toLocaleString()} {level}s{cycle ? ` · cycle “${cycle.name}”, due ${day(cycle.submitDue)}` : ''}
          </span>
        </p>
        <span className="flex flex-wrap items-center gap-1.5">
          <Btn small onClick={download} title="Every unit with its people, due date and status, as a CSV">
            Download roster
          </Btn>
          {editable && (
            <>
              <input
                ref={file}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => (e.target.files?.[0] && void importFile(e.target.files[0]), (e.target.value = ''))}
              />
              <Btn small onClick={() => file.current?.click()} title="CSV with unit or profit_center (or company_code), role, email, due_date">
                Import roster CSV
              </Btn>
              {otherMasters.length > 0 && (
                <span className="inline-flex items-center gap-1">
                  <select value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)} aria-label="Copy the roster of another master" className={`${inputCls} max-w-[220px]`}>
                    <option value="">Copy roster from…</option>
                    {otherMasters.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} · FY{p.fiscalYear}
                      </option>
                    ))}
                  </select>
                  <Btn small disabled={!copyFrom} onClick={() => void copy()}>
                    Copy
                  </Btn>
                </span>
              )}
            </>
          )}
        </span>
      </div>
      <StatusSummary list={statuses} />
      {editable && <Reminders plan={plan} statuses={statuses} />}
      {note && <p className="text-[11.5px] text-gray-700">{note}</p>}
      {importMsg && (
        <div className="rounded border border-line bg-soft px-2.5 py-1.5 text-[11.5px] text-gray-700">
          {importMsg.map((m, i) => (
            <p key={i} className={i ? 'text-[#9B2C2C]' : ''}>
              {m}
            </p>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <span role="group" aria-label="Show units" className="inline-flex rounded border border-gray-300 overflow-hidden">
          {SHOW.map((o) => (
            <button
              key={o.value}
              type="button"
              aria-pressed={show === o.value}
              onClick={() => setShow(o.value)}
              className={`px-2 py-0.5 text-[11px] ${show === o.value ? 'bg-ink text-white font-semibold' : 'bg-white text-gray-700 hover:bg-soft'}`}
            >
              {o.label}
            </button>
          ))}
        </span>
        <input
          value={find}
          onChange={(e) => setFind(e.target.value)}
          placeholder={`Find ${level}s or people`}
          aria-label={`Find ${level}s or people`}
          className={`${inputCls} w-60`}
        />
        <span className="text-[11px] text-muted">
          {shown.length.toLocaleString()} shown
          {picked.size ? ` · ${picked.size} selected` : ''}
        </span>
      </div>
      {editable && picked.size > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-brand bg-brand-soft/60 px-2.5 py-1.5">
          <span className="text-[11.5px] font-semibold">
            Assign {picked.size} {level}
            {picked.size === 1 ? '' : 's'} to
          </span>
          <PersonInput value={email} onChange={setEmail} ariaLabel="Email" />
          <label className="text-[11.5px]">
            as{' '}
            <select value={role} onChange={(e) => setRole(e.target.value as AssignmentRole)} className={inputCls} aria-label="Role">
              <option value="owner">Owner (plans and submits)</option>
              <option value="backup">Backup (can submit)</option>
              <option value="reviewer">Reviewer (accepts or returns)</option>
            </select>
          </label>
          <label className="text-[11.5px]">
            due <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={inputCls} aria-label="Due date (optional)" />
          </label>
          <Btn small tone="primary" disabled={!valid} onClick={() => void assign()}>
            Assign
          </Btn>
          <Btn small onClick={() => setPicked(new Set())}>
            Clear
          </Btn>
        </div>
      )}
      <div className="max-h-[420px] overflow-auto rounded border border-line">
        <table className="w-full text-[11.5px]" data-pin="off">
          <thead className="sticky top-0 bg-soft">
            <tr className="text-left text-[10.5px] uppercase tracking-wide text-muted">
              {editable && (
                <th className="px-2 py-1 w-6">
                  <input
                    type="checkbox"
                    aria-label="Select every unit shown"
                    checked={allShown}
                    onChange={() => setPicked(allShown ? new Set() : new Set([...picked, ...shown.map((s) => s.unit)]))}
                  />
                </th>
              )}
              <th className="px-2 py-1">{level}</th>
              <th className="px-2 py-1">Owner</th>
              <th className="px-2 py-1">Backup</th>
              <th className="px-2 py-1">Reviewer</th>
              <th className="px-2 py-1">Due</th>
              <th className="px-2 py-1">Status</th>
            </tr>
          </thead>
          <tbody>
            {shown.slice(0, 500).map((s) => (
              <tr key={s.unit} className={`border-t border-line/70 align-top ${picked.has(s.unit) ? 'bg-brand-soft/40' : ''}`}>
                {editable && (
                  <td className="px-2 py-1">
                    <input
                      type="checkbox"
                      aria-label={`Select ${s.unit}`}
                      checked={picked.has(s.unit)}
                      onChange={() => setPicked((p) => (p.has(s.unit) ? new Set([...p].filter((x) => x !== s.unit)) : new Set([...p, s.unit])))}
                    />
                  </td>
                )}
                <td className="px-2 py-1 font-semibold text-ink">{s.unit}</td>
                <td className="px-2 py-1">
                  <span className="flex flex-wrap gap-1">{s.owners.length ? s.owners.map((o) => person(o, 'owner', s.unit)) : <span className="text-[#9B2C2C]">none</span>}</span>
                </td>
                <td className="px-2 py-1">
                  <span className="flex flex-wrap gap-1">{s.backups.map((o) => person(o, 'backup', s.unit))}</span>
                </td>
                <td className="px-2 py-1">
                  <span className="flex flex-wrap gap-1">
                    {s.reviewers.length ? s.reviewers.map((o) => person(o, 'reviewer', s.unit)) : <span className="text-muted">master owners</span>}
                  </span>
                </td>
                <td className={`px-2 py-1 whitespace-nowrap tabular-nums ${s.overdue ? 'text-[#9B2C2C] font-semibold' : ''}`}>{day(s.due)}</td>
                <td className="px-2 py-1">
                  <StateChip s={s} />
                  {s.last && <span className="block text-[10.5px] text-muted">{s.last.submittedBy}</span>}
                </td>
              </tr>
            ))}
            {!shown.length && (
              <tr>
                <td colSpan={7} className="px-2 py-3 text-center text-muted">
                  No {level}s match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {shown.length > 500 && <p className="text-[11px] text-muted">Showing the first 500; narrow the list with Find.</p>}
    </div>
  );
}

/**
 * Drafts reminders for people with units still to submit: one message per person, sent from Outlook or Teams (the
 * app has no mail service of its own). Copy all puts every message on the clipboard for a scheduled flow or a
 * mail merge.
 */
function Reminders({ plan, statuses }: { plan: PlanRecord; statuses: UnitStatus[] }) {
  const [open, setOpen] = useState(false);
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/planning/contribute`;
  const list = useMemo(() => reminders(statuses, plan, link, onlyOverdue), [statuses, plan, link, onlyOverdue]);
  const all = reminders(statuses, plan, link);
  if (!all.length) return null;
  const copyAll = async () => {
    const text = list.map((r) => `To: ${r.email}\nSubject: ${r.subject}\n\n${r.body}`).join('\n\n----------\n\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: the per-person links still work */
    }
  };
  return (
    <div className="text-[11.5px] text-gray-700">
      <button type="button" className="underline decoration-dotted" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        Remind {all.length} {all.length === 1 ? 'person' : 'people'} with profit centers still to submit
      </button>
      {open && (
        <div className="mt-1 grid gap-1 rounded border border-line bg-soft px-2.5 py-2">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5">
              <input type="checkbox" checked={onlyOverdue} onChange={(e) => setOnlyOverdue(e.target.checked)} />
              Only overdue
            </label>
            <Btn small onClick={() => void copyAll()} disabled={!list.length}>
              {copied ? 'Copied' : 'Copy all messages'}
            </Btn>
            <span className="text-muted">Each link opens a drafted message; nothing is sent until you send it.</span>
          </div>
          {!list.length && <p className="text-muted">Nobody is overdue.</p>}
          <table className="w-full">
            <tbody>
              {list.map((r) => (
                <tr key={r.email} className="border-t border-line/70 align-top">
                  <td className="py-1 pr-3">
                    {r.email}
                    {r.overdue && <span className="ml-1.5 rounded-full px-2 py-px text-[10.5px] font-semibold bg-[#F6E2E2] text-[#9B2C2C]">Overdue</span>}
                  </td>
                  <td className="py-1 pr-3" title={r.units.join('\n')}>
                    {r.units.length} unit{r.units.length === 1 ? '' : 's'}
                    {r.due ? ` · due ${day(r.due)}` : ''}
                  </td>
                  <td className="py-1 text-right whitespace-nowrap">
                    <a href={mailtoOf(r)} className="underline">
                      Email
                    </a>
                    <a href={teamsOf(r)} target="_blank" rel="noreferrer" className="ml-3 underline">
                      Teams
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
