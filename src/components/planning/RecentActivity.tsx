import { useWorkflow } from '@/hooks/useWorkflow';
import { recentActivity, type ActivityEvent } from '@/services/planning/validation';

const VERB: Record<ActivityEvent['what'], string> = { submitted: 'submitted', applied: 'applied', returned: 'returned', withdrawn: 'withdrew' };
const TONE: Record<ActivityEvent['what'], string> = { submitted: 'text-[#1F4E8A]', applied: 'text-[#1F7A4D]', returned: 'text-[#8A5A00]', withdrawn: 'text-gray-500' };

/** "1 Dec, 14:05" in the user's locale (today: just the time). */
function when(iso: string) {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Recent activity in the cycle — who submitted, applied, returned or withdrew which profit center — so collaborators see what moved. */
export function RecentActivity() {
  const wf = useWorkflow();
  if (!wf.loaded) return null;
  const events = recentActivity(wf.loaded.contributions);
  if (!events.length) return null;
  const master = (id: string) => wf.masters.find((m) => m.id === id)?.name ?? '';
  return (
    <section aria-label="Recent activity" className="bg-white rounded-lg border border-line px-4 py-3 text-[12px] grid gap-1.5">
      <p className="font-semibold text-ink">Recent activity</p>
      <ul className="grid gap-1">
        {events.map((e, i) => (
          <li key={`${e.at}${e.unit}${i}`} className="flex flex-wrap gap-x-2">
            <span className="w-[110px] shrink-0 text-muted tabular-nums">{when(e.at)}</span>
            <span className="min-w-0 flex-1">
              {e.who ? <b className="text-ink">{e.who}</b> : <span className="text-muted">Automatically</span>} <span className={TONE[e.what]}>{VERB[e.what]}</span> <b className="text-ink">{e.unit}</b>
              {master(e.planId) && <span className="text-muted"> · {master(e.planId)}</span>}
              {e.note && <span className="block text-gray-600 truncate" title={e.note}>“{e.note}”</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
