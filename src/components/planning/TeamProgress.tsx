import { useWorkflow } from '@/hooks/useWorkflow';
import { reminderMailto, teamProgress } from '@/services/planning/validation';
import { stepById } from '@/services/planning/workflow';

const when = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-CA') : '—');

/**
 * Team progress for the budget team and approvers: who is planning which profit centers, how far each person has got,
 * who is overdue, and a reminder email (opened in the user's own mail app) to everyone who still owes submissions.
 */
export function TeamProgress() {
  const wf = useWorkflow();
  if (!wf.cycle || !wf.loaded || wf.role !== 'admin') return null;
  const rows = teamProgress(wf.loaded.assignments, wf.loaded.contributions, wf.cycle.submitDue);
  if (!rows.length) return null;
  const owe = rows.filter((r) => r.owed > 0);
  const mail = reminderMailto(rows, wf.cycle.name, `${window.location.origin}${stepById('my-pcs').route}`);

  return (
    <section aria-label="Team progress" className="bg-white rounded-lg border border-line px-4 py-3 text-[12px] grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold text-ink">Team progress</p>
        <span className="text-muted">
          {rows.length} {rows.length === 1 ? 'person' : 'people'} · {owe.length ? `${owe.length} still to submit` : 'everyone has submitted'}
        </span>
        {mail && (
          <a href={mail} className="ml-auto h-7 px-2.5 rounded-md border border-gray-300 text-[11.5px] font-semibold inline-flex items-center hover:bg-soft" title="Opens a reminder in your mail app, addressed to everyone who still owes submissions">
            Email a reminder ({owe.length})
          </a>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full tabular-nums">
          <thead>
            <tr className="text-left text-[10.5px] uppercase tracking-[0.06em] text-muted border-b border-line">
              <th className="py-1 pr-3">Person</th>
              <th className="py-1 px-2 text-right">Assigned</th>
              <th className="py-1 px-2 text-right">Applied</th>
              <th className="py-1 px-2 text-right">Waiting review</th>
              <th className="py-1 px-2 text-right">Returned</th>
              <th className="py-1 px-2 text-right">Still owed</th>
              <th className="py-1 px-2">Due</th>
              <th className="py-1 pl-2">Last submitted</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.person} className="border-b border-line/60">
                <td className="py-1 pr-3">{r.person}</td>
                <td className="py-1 px-2 text-right">{r.assigned}</td>
                <td className="py-1 px-2 text-right">{r.applied || ''}</td>
                <td className="py-1 px-2 text-right">{r.waiting || ''}</td>
                <td className={`py-1 px-2 text-right ${r.returned ? 'text-[#8A5A00] font-semibold' : ''}`}>{r.returned || ''}</td>
                <td className={`py-1 px-2 text-right ${r.owed ? 'font-semibold text-ink' : 'text-[#1F7A4D]'}`}>{r.owed || '✓'}</td>
                <td className={`py-1 px-2 ${r.overdue ? 'text-neg font-semibold' : 'text-gray-600'}`}>{r.owed ? (r.due ? `${r.due}${r.overdue ? ' (overdue)' : ''}` : '—') : ''}</td>
                <td className="py-1 pl-2 text-gray-600">{when(r.lastSubmittedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
