import { useEffect, useMemo, useState } from 'react';

import { Btn, Busy, inputCls } from '@/components/planning/ui';
import { useDax } from '@/hooks/useDax';
import { unitStatuses } from '@/services/planning/master';
import type { Assignment, Contribution, PlanCycleRec, PlanRecord } from '@/services/planning/model';
import {
  buildSignTree,
  canSign,
  emptySignState,
  loadSignState,
  returnSignOff,
  setSigners,
  SIGN_LEVEL_LABEL,
  signOff,
  signStatuses,
  signTreeQuery,
  type NodeStatus,
  type SignOffRec,
  type SignState,
} from '@/services/planning/signoff';
import type { PlanStore } from '@/services/planning/store';

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const day = (iso?: string) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');

function Chip({ s }: { s: NodeStatus }) {
  const [text, tone] = s.signed
    ? ['Signed off', 'bg-[#E1EEDF] text-[#2F5E3E]']
    : s.ready
      ? ['Ready to sign', 'bg-brand-soft text-[#6B5300]']
      : s.last?.action === 'returned'
        ? ['Returned', 'bg-[#FBEFC9] text-[#7A5600]']
        : ['Open', 'bg-soft text-gray-700'];
  return <span className={`whitespace-nowrap rounded-full px-2 py-px text-[10.5px] font-semibold ${tone}`}>{text}</span>;
}

/**
 * A master's roll-up sign-off: companies, company groups and the business segment its units roll up to, each with its
 * status, signers and Sign off / Return. Signing locks every unit beneath; returning (with a reason) unlocks it and
 * reopens the signed levels above.
 */
export function SignOffPanel({
  plan,
  units,
  assignments,
  contributions,
  cycle,
  store,
  user,
  isLead,
  manage,
  onChanged,
}: {
  plan: PlanRecord;
  units: string[];
  assignments: Assignment[];
  contributions: Contribution[];
  cycle?: PlanCycleRec;
  store: PlanStore;
  user: string;
  isLead: boolean;
  /** Owners and leads: may name signers. */
  manage: boolean;
  onChanged: () => void;
}) {
  const q = useDax(signTreeQuery(plan));
  const [recs, setRecs] = useState<SignOffRec[]>();
  const [state, setState] = useState<SignState>(emptySignState());
  const [reload, setReload] = useState(0);
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  const [showHistory, setShowHistory] = useState(false);
  const [editing, setEditing] = useState<string>();
  const [signerText, setSignerText] = useState('');

  useEffect(() => {
    let live = true;
    Promise.all([store.listSignOffs(plan.id), loadSignState(store, plan.id)]).then(
      ([r, s]) => live && (setRecs(r), setState(s)),
      (e) => live && setError(e instanceof Error ? e.message : String(e))
    );
    return () => {
      live = false;
    };
  }, [store, plan.id, reload]);

  const tree = useMemo(() => (q.rows && plan.settings.groupBy ? buildSignTree(q.rows, units, plan.settings.groupBy) : undefined), [q.rows, units, plan.settings.groupBy]);
  const unitList = useMemo(() => unitStatuses(units, assignments, contributions, cycle), [units, assignments, contributions, cycle]);
  const status = useMemo(() => (tree && recs ? signStatuses(tree, recs, unitList) : undefined), [tree, recs, unitList]);
  const frozen = plan.locked || plan.status === 'approved' || plan.status === 'archived';

  const run = async (label: string, fn: () => Promise<void>) => {
    setError(undefined);
    setStep(label);
    try {
      await fn();
      setReload((n) => n + 1);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStep(undefined);
    }
  };

  if (q.error) return <p className="text-neg">The company list for sign-off couldn't be read from the model: {q.error.message}</p>;
  if (!tree || !status) return <Busy label="Loading the sign-off chain…" />;

  const signed = new Set([...status.values()].filter((s) => s.signed).map((s) => s.node.key));
  const sign = (s: NodeStatus) => {
    let note: string | undefined;
    if (!s.ready) {
      const n = prompt(`${s.node.label} still has ${s.waiting.length} open item(s):\n${s.waiting.slice(0, 8).join('\n')}${s.waiting.length > 8 ? '\n…' : ''}\n\nSign it off anyway? Say why:`);
      if (n === null) return;
      note = n;
    } else {
      const n = prompt(`Sign off ${SIGN_LEVEL_LABEL[s.node.level].toLowerCase()} ${s.node.label}? Its ${s.node.units.length} unit(s) lock until it is returned. Optional note:`, '');
      if (n === null) return;
      note = n;
    }
    void run('Signing off…', () => signOff(store, user, plan, tree, s, note));
  };
  const back = (s: NodeStatus) => {
    const reason = prompt(`Return ${s.node.label}? Its units unlock${s.node.parent && signed.has(s.node.parent) ? ', and the signed levels above it reopen' : ''}. Reason (required):`);
    if (reason === null) return;
    void run('Returning…', () => returnSignOff(store, user, plan, tree, s.node.key, reason, signed));
  };

  const rows: { s: NodeStatus; depth: number }[] = [];
  const walk = (key: string, depth: number) => {
    const s = status.get(key)!;
    rows.push({ s, depth });
    s.node.children.forEach((c) => walk(c, depth + 1));
  };
  tree.roots.forEach((r) => walk(r, 0));
  const top = tree.roots.map((r) => status.get(r)!);
  const done = top.length > 0 && top.every((s) => s.signed);

  return (
    <div className="grid gap-1.5">
      <p className="font-semibold text-ink">
        Sign-off{' '}
        <span className="font-normal text-muted">
          · company → group → segment. Signing locks every unit beneath it.
          {cycle?.signoffDue ? ` Company sign-off due ${day(cycle.signoffDue)}.` : ''}
        </span>
      </p>
      {done && <p className="text-[#2F5E3E]">Every level is signed off: the master is ready for a planning lead to approve.</p>}
      {tree.orphans.length > 0 && (
        <p className="text-[11px] text-muted">
          {tree.orphans.length} unit{tree.orphans.length === 1 ? '' : 's'} with no postings in the model ({tree.orphans.slice(0, 3).join(', ')}
          {tree.orphans.length > 3 ? '…' : ''}) are checked at the segment level.
        </p>
      )}
      {step && <Busy label={step} />}
      {error && <p className="text-neg">{error}</p>}
      <table className="w-full">
        <thead>
          <tr className="text-left text-[10.5px] uppercase tracking-[0.06em] text-muted border-b border-line">
            <th className="py-1 pr-3">Level</th>
            <th className="py-1 pr-3 text-right">Units accepted</th>
            <th className="py-1 pr-3">Status</th>
            <th className="py-1 pr-3">Signers</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map(({ s, depth }) => {
            const k = s.node.key;
            const mine = canSign(plan, user, isLead, state, tree, k);
            const parentSigned = !!s.node.parent && signed.has(s.node.parent);
            return (
              <tr key={k} className="border-b border-line/70 align-top">
                <td className="py-1 pr-3" style={{ paddingLeft: depth * 16 }}>
                  <span className="text-[10.5px] text-muted">{SIGN_LEVEL_LABEL[s.node.level]}</span>
                  <span className="block font-semibold text-ink">{s.node.label}</span>
                  {!s.signed && s.waiting.length > 0 && (
                    <span className="block text-[11px] text-gray-600" title={s.waiting.join('\n')}>
                      Waiting on {s.waiting.slice(0, 2).join('; ')}
                      {s.waiting.length > 2 ? ` and ${s.waiting.length - 2} more` : ''}
                    </span>
                  )}
                </td>
                <td className="py-1 pr-3 text-right tabular-nums whitespace-nowrap">
                  {s.accepted} / {s.node.units.length}
                  {s.open > 0 && <span className="block text-[10.5px] text-muted">{s.open} open</span>}
                </td>
                <td className="py-1 pr-3">
                  <Chip s={s} />
                  {s.last && (
                    <span className="block text-[10.5px] text-muted" title={s.last.note}>
                      {s.last.action === 'signed' ? 'by' : 'returned by'} {s.last.actor} · {when(s.last.at)}
                    </span>
                  )}
                </td>
                <td className="py-1 pr-3 text-gray-700">
                  {editing === k ? (
                    <span className="inline-flex items-center gap-1">
                      <input value={signerText} onChange={(e) => setSignerText(e.target.value)} placeholder="emails, comma-separated" aria-label={`Signers for ${s.node.label}`} className={`${inputCls} w-64`} />
                      <Btn
                        small
                        tone="primary"
                        onClick={() => {
                          const list = signerText.split(/[,;\s]+/).filter((e) => /^\S+@\S+$/.test(e));
                          setEditing(undefined);
                          void run('Saving signers…', () => setSigners(store, user, plan, s.node, list));
                        }}
                      >
                        Save
                      </Btn>
                      <Btn small onClick={() => setEditing(undefined)}>
                        Cancel
                      </Btn>
                    </span>
                  ) : (
                    <span className="inline-flex flex-wrap items-center gap-1">
                      {(state.signers[k] ?? []).join(', ') || <span className="text-muted">Owners and leads</span>}
                      {manage && !step && (
                        <button type="button" className="text-[11px] underline decoration-dotted text-gray-600" onClick={() => (setEditing(k), setSignerText((state.signers[k] ?? []).join(', ')))}>
                          edit
                        </button>
                      )}
                    </span>
                  )}
                </td>
                <td className="py-1 text-right whitespace-nowrap">
                  {!frozen && mine && !step && (
                    <span className="inline-flex gap-1.5">
                      {s.signed ? (
                        <Btn small onClick={() => back(s)} title="Unlock it (and reopen the signed levels above) with a reason">
                          Return
                        </Btn>
                      ) : (
                        <Btn
                          small
                          tone={s.ready ? 'primary' : 'secondary'}
                          onClick={() => sign(s)}
                          disabled={parentSigned}
                          title={s.ready ? 'Sign it off: its units lock' : `Not ready (${s.waiting.length} open): signing anyway needs a note`}
                        >
                          {s.ready ? 'Sign off' : 'Sign off anyway'}
                        </Btn>
                      )}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {recs && recs.length > 0 && (
        <div>
          <button type="button" className="text-[11px] underline decoration-dotted text-gray-600" onClick={() => setShowHistory((v) => !v)} aria-expanded={showHistory}>
            {showHistory ? 'Hide' : 'Show'} sign-off history ({recs.length})
          </button>
          {showHistory && (
            <ol className="mt-1 grid gap-0.5 text-[11.5px] text-gray-700">
              {[...recs].reverse().map((r) => (
                <li key={r.id}>
                  <span className="text-muted">{when(r.at)}</span> · {r.actor} {r.action === 'signed' ? 'signed off' : 'returned'} {SIGN_LEVEL_LABEL[r.level].toLowerCase()}{' '}
                  <b>{r.node.replace(/^\w+:/, '')}</b>
                  {r.note ? `: ${r.note}` : ''}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
