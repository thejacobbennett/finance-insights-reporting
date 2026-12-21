import { useState } from 'react';

import { PLANNING_HELP } from '@/components/help/planningDefinitions';
import { Btn, Busy, Notice, PlanningShell, StatusBadge } from '@/components/planning/ui';
import { usePlanning } from '@/hooks/PlanningContext';
import { markExported, useWorkflow } from '@/hooks/useWorkflow';
import { sapExport } from '@/services/planning/sapExport';

/** Placeholder for a step or setting whose screen isn't built yet: says what it will hold and where that lives today. */
export function PlaceholderPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <PlanningShell title={title} help={PLANNING_HELP}>
      <Notice title={`${title} — coming soon`}>{children}</Notice>
    </PlanningShell>
  );
}

/** SAP Export: each approved master of the active cycle as a CSV of its monthly company × profit center × GL values. */
export function SapExportPage() {
  const { store } = usePlanning();
  const wf = useWorkflow();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();

  const download = async (id: string, name: string, fy: number) => {
    setBusy(id);
    setError(undefined);
    try {
      const rows = await store.getDetail(id);
      const out = sapExport(rows);
      if (out.unallocated && !confirm(`${out.unallocated} row(s) in “${name}” have no profit center and will be exported with a blank one. Download anyway?`)) return;
      const blob = new Blob([out.csv], { type: 'text/csv' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${name.replace(/[^\w.-]+/g, '_')}_FY${fy}_SAP.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
      if (wf.cycle) markExported(wf.cycle.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <PlanningShell title="SAP Export" help={PLANNING_HELP}>
      {error && (
        <Notice title="The export failed" tone="error">
          {error}
        </Notice>
      )}
      {!wf.masters.length && <Notice title="No master plans in this cycle">Masters appear here once built and joined to the cycle.</Notice>}
      {wf.masters.length > 0 && (
        <section className="bg-white rounded-lg border border-line px-4 py-3 text-[12px]">
          <p className="mb-2 text-gray-600">
            Accounting’s upload layout: one row per profit center × GL account with descriptions, Jul–Jun in whole dollars, then TOTALS. Revenue is
            negative and expenses positive. Values are as spread when each master was last saved.
          </p>
          <table className="w-full">
            <tbody>
              {wf.masters.map((m) => (
                <tr key={m.id} className="border-b border-line/60">
                  <td className="py-1.5 pr-3 font-semibold text-ink">{m.name}</td>
                  <td className="py-1.5 pr-3">
                    <StatusBadge status={m.status} />
                  </td>
                  <td className="py-1.5 text-right">
                    {busy === m.id ? (
                      <Busy label="Reading the detail…" />
                    ) : (
                      <Btn
                        small
                        tone={m.status === 'approved' ? 'primary' : 'secondary'}
                        onClick={() => {
                          if (m.status !== 'approved' && !confirm(`“${m.name}” isn’t approved yet. Export it anyway?`)) return;
                          void download(m.id, m.name, m.fiscalYear);
                        }}
                      >
                        Generate SAP upload
                      </Btn>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </PlanningShell>
  );
}
