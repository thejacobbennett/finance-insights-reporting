import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

import { useReport } from '@/hooks/ReportContext';
import { onStaticMiss, STATIC_DATA } from '@/services/staticData';

/**
 * The static build's note when the page asked for a selection that wasn't recorded (see staticData.ts), so its
 * empty visuals don't read as a fault. Cleared when the page or the filters change.
 */
export function StaticMissNotice() {
  const { filters, reset } = useReport();
  const { pathname } = useLocation();
  const [missed, setMissed] = useState(false);
  useEffect(() => setMissed(false), [pathname, filters]);
  useEffect(() => (STATIC_DATA ? onStaticMiss(() => setMissed(true)) : undefined), []);
  if (!missed) return null;
  return (
    <div role="status" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
      <span>
        <b>Not in this demo's recorded data.</b> This static copy holds every company together, each segment on its own,
        and the intercompany toggle. Other selections show empty visuals.
      </span>
      <button type="button" onClick={reset} className="font-semibold underline underline-offset-2 hover:text-amber-950">
        Back to all companies
      </button>
    </div>
  );
}
