import type { ReactNode } from 'react';

import { LoadingIndicator } from '@/components/LoadingIndicator';
import { LegendToggles } from '@/components/ScopeBar';

/**
 * The Financial Summary / Analyzer page heading: the title ("ISL Financial Summary"), the As Of period and
 * window ("FY 2027 Period 3 YTD"), its calendar dates, the page's buttons and the legend toggles.
 */
export function SummaryHeading({
  title,
  subtitle,
  dates,
  compared,
  loading,
  children,
}: {
  /** Omitted when the page's top bar already carries the title and period (Financial Summary). */
  title?: string;
  subtitle?: string;
  dates?: string;
  /** The comparison window, when the page compares with another one (e.g. prior year). */
  compared?: string;
  loading?: boolean;
  children?: ReactNode;
}) {
  return (
    <header className="bg-white rounded-lg border border-line px-4 py-3 flex flex-wrap items-start gap-x-6 gap-y-2">
      {(title || subtitle || dates || compared) && <div className="min-w-0 flex-1 space-y-0.5">
        {title && <h2 className="text-[22px] font-semibold text-ink leading-tight flex items-center gap-2">
          {title}
          {loading && <LoadingIndicator label="" />}
        </h2>}
        {subtitle && <p className="text-[15px] font-semibold text-ink">{subtitle}</p>}
        {dates && <p className="text-[12.5px] text-gray-600">{dates}</p>}
        {compared && (
          <p className="inline-block mt-1 rounded bg-soft border border-line px-2 py-0.5 text-[12px] text-gray-700">
            <b className="text-ink">Compared with</b> {compared}
          </p>
        )}
      </div>}
      {children}
      <LegendToggles />
    </header>
  );
}
