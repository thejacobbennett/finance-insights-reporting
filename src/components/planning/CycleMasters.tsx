import { useEffect, useState } from 'react';

import { MasterPanel } from '@/components/planning/MasterPanel';
import { RebuildMaster } from '@/components/planning/RebuildMaster';
import { Btn, StatusBadge } from '@/components/planning/ui';
import { usePlanning } from '@/hooks/PlanningContext';
import { useWorkflow } from '@/hooks/useWorkflow';
import type { DriverSetRec } from '@/services/planning/drivers';
import { isReadOnly } from '@/services/planning/model';
import { newerDriverSet } from '@/services/planning/rebuild';

/**
 * The active cycle's masters on the Master Plans step, each with its roster (who plans which profit centers) and
 * sign-off. Assigning belongs here: My Profit Centers (the next step) needs the assignments. The same panel still
 * shows on Review & Approve. A master built before the latest Volume & Price can be rebuilt from it in place.
 */
export function CycleMasters() {
  const { store } = usePlanning();
  const wf = useWorkflow();
  const [open, setOpen] = useState<string>();
  const [sets, setSets] = useState<DriverSetRec[]>([]);
  const [rebuilding, setRebuilding] = useState<string>();
  const [result, setResult] = useState<Record<string, { ok: boolean; text: string }>>({});

  useEffect(() => {
    let live = true;
    store.listDriverSets().then(
      (s) => live && setSets(s),
      () => undefined
    );
    return () => {
      live = false;
    };
  }, [store]);

  if (!wf.cycle || !wf.masters.length) return null;
  // One master: open its roster straight away ('' = closed by the user).
  const isOpen = (id: string) => (open ?? (wf.masters.length === 1 ? wf.masters[0].id : '')) === id;
  return (
    <section id="cycle-masters" className="scroll-mt-4 bg-white rounded-lg border border-line px-4 py-3 text-[12px] grid gap-2">
      <p className="font-semibold text-ink">
        {wf.cycle.name}: master plans <span className="font-normal text-muted">· assign each one’s profit centers here before My Profit Centers</span>
      </p>
      {wf.masters.map((m) => {
        const newer = newerDriverSet(m, sets);
        const msg = result[m.id];
        return (
          <div key={m.id} className="border border-line rounded-md">
            <div className="flex flex-wrap items-center gap-2 px-3 py-1.5">
              <button type="button" aria-expanded={isOpen(m.id)} onClick={() => setOpen(isOpen(m.id) ? '' : m.id)} className="flex items-center gap-2 text-left hover:underline">
                <span aria-hidden>{isOpen(m.id) ? '▾' : '▸'}</span>
                <b className="text-ink">{m.name}</b>
              </button>
              <StatusBadge status={m.status} />
              <span className="text-muted">Volume &amp; Price: {m.settings.drivers?.setName ?? 'none (basis revenue)'}</span>
              <span className="ml-auto inline-flex items-center gap-2">
                {newer &&
                  (rebuilding === m.id ? (
                    <RebuildMaster
                      master={m}
                      set={newer}
                      onDone={(r) => {
                        setResult((x) => ({ ...x, [m.id]: r }));
                        setRebuilding(undefined);
                        wf.refresh();
                      }}
                    />
                  ) : (
                    <Btn
                      small
                      tone="primary"
                      disabled={!!rebuilding || isReadOnly(m)}
                      title={
                        isReadOnly(m)
                          ? 'Approved masters are read-only: make a new version to rebuild it.'
                          : `Lay “${newer.name}” (published ${newer.publishedAt.slice(0, 10)}) over this master. Assignments, submissions and applied changes are kept.`
                      }
                      onClick={() => {
                        if (!confirm(`Rebuild “${m.name}” from Volume & Price “${newer.name}”?\n\nRevenue on driver rows (and cost of sales, by the master's rule) is replaced for the open periods. Assignments, submissions, applied changes and sign-off are kept.`)) return;
                        setResult(({ [m.id]: _, ...rest }) => rest);
                        setRebuilding(m.id);
                      }}
                    >
                      Rebuild from latest Volume &amp; Price
                    </Btn>
                  ))}
                <span className="text-muted">Owners, roster and sign-off</span>
              </span>
            </div>
            {msg && <p className={`px-3 pb-1.5 ${msg.ok ? 'text-[#1F7A4D]' : 'text-neg'}`}>{msg.text}</p>}
            {isOpen(m.id) && (
              <div className="px-3 pb-3">
                <MasterPanel plan={m} />
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
