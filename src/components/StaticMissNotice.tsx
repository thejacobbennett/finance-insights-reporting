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
      className="fixed bottom-4 inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-50 sm:w-max sm:max-w-lg flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[6px] border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900 shadow-lg"
    >
      <span>
        <b>Some results are unavailable for this selection.</b> This demo does not have a recorded result for every query.
      </span>
      <button type="button" onClick={() => { setMissed(false); reset(); }} className="font-semibold underline underline-offset-2 hover:text-amber-950">
        Reset filters
      </button>
      <button type="button" aria-label="Dismiss data notice" onClick={() => setMissed(false)} className="ml-auto text-[18px] leading-none" title="Dismiss">×</button>
    </div>
  );
}
