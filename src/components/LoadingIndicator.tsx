/**
 * The "still loading" marker shown in the corner of every visual (matrix,
 * KPI cards, charts, slicers, filter text) while its values haven't returned.
 */
export function LoadingIndicator({ tone = 'dark', label = 'Loading…' }: { tone?: 'dark' | 'light'; label?: string }) {
  return (
    <span
      role="status"
      aria-label="Loading values"
      className={`inline-flex items-center gap-1 font-normal text-[11px] ${tone === 'light' ? 'text-white/80' : 'text-gray-500'}`}
    >
      <span
        aria-hidden
        className={`w-3 h-3 rounded-full border-2 border-t-[#FFCD00] animate-spin ${
          tone === 'light' ? 'border-white/30' : 'border-gray-300'
        }`}
      />
      {label}
    </span>
  );
}
