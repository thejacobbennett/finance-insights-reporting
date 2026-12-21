import { Rich } from '@/components/analysis/ui';
import { SEGMENT_NAME } from '@/services/unitEconomics/model';
import { findings } from '@/services/unitEconomics/narrative';

import { Footnote, type View } from './shared';

const HEAD = { ink: 'bg-ink', blue: 'bg-[#2E6F9E]', red: 'bg-[#C0504D]' } as const;

/** Key findings in three columns, each pointing at the tab behind it. */
export function FindingsView({ v, onOpen }: { v: View; onOpen: (tab: string) => void }) {
  const cols = findings(v);
  return (
    <>
      <div className="grid gap-3 lg:grid-cols-3">
        {cols.map((c) => (
          <section key={c.title} className="bg-white rounded-lg border border-line overflow-hidden min-w-0">
            <h3 className={`${HEAD[c.tone]} text-white text-[14px] font-bold px-4 py-3`}>{c.title}</h3>
            <ol className="px-4 py-3 space-y-4">
              {c.items.map((f, i) => (
                <li key={f.text} className="grid grid-cols-[1.5rem_1fr] gap-2">
                  <span className="w-5 h-5 rounded-full bg-brand text-ink text-[11px] font-bold grid place-items-center">{i + 1}</span>
                  <div>
                    <p className="text-[12.5px] leading-relaxed text-gray-800">
                      <Rich text={f.text} />
                    </p>
                    <button type="button" onClick={() => onOpen(f.tab)} className="text-[11px] text-muted hover:text-ink hover:underline mt-1">
                      {f.tab} ›
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
      <div className="rounded-lg bg-brand-soft border border-[#EBD27A] px-4 py-3 text-[12px] text-gray-800 leading-relaxed">
        <b>Measurement:</b> the KPIs on this page come from the profit-center P&L (FACT_SAP_PCA01) and the sales order summary (volume, invoices, customer counts) — {SEGMENT_NAME} only
        for now. Delivery-level measures in the briefing (per delivery, per driver-hour, per truck-day), customer retention, automatic-delivery share and safety & claims need data the model doesn’t hold.
      </div>
      <Footnote>Findings are rule-based on the figures shown in the other tabs, for the current filters, unit and years.</Footnote>
    </>
  );
}
