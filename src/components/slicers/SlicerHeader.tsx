import type { ReactNode } from 'react';

import { LoadingIndicator } from '@/components/LoadingIndicator';

/** Small-caps slicer label with the Summit Ridge-yellow bar, and an optional note on the right (e.g. "1 selected"). */
export function SlicerHeader({ children, loading, note }: { children: ReactNode; loading?: boolean; note?: ReactNode }) {
  return (
    <h2 className="flex items-center gap-2 border-l-[3px] border-brand pl-2 text-[10.5px] font-bold uppercase tracking-[0.08em] text-ink leading-5">
      <span className="whitespace-nowrap">{children}</span>
      {loading && <LoadingIndicator label="" />}
      {note && <span className="ml-auto pl-2 text-[10.5px] font-semibold normal-case tracking-normal text-muted whitespace-nowrap">{note}</span>}
    </h2>
  );
}
