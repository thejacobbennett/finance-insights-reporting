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
    // Floating, so it never takes a slot in a page's own layout.
    <div
      role="status"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 max-w-[min(720px,calc(100vw-2rem))] flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900 shadow-lg"
    >
      <span>
        <b>Not in this demo's recorded data.</b> This static copy holds each page as it opens, with every company or any
        one segment, company group, company or profit center, and the intercompany toggle. Other combinations show
        empty visuals.
      </span>
      <button type="button" onClick={reset} className="font-semibold underline underline-offset-2 hover:text-amber-950">
        Back to all companies
      </button>
    </div>
  );
}
