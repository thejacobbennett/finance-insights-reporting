import { useEffect, useMemo, useRef, useState } from 'react';

import { Btn, Busy } from '@/components/planning/ui';
import { usePlanList } from '@/hooks/PlanningContext';
import { useDax } from '@/hooks/useDax';
import { usePlanningHistory } from '@/hooks/usePlanningHistory';
import { useWorkflow } from '@/hooks/useWorkflow';
import type { CycleLoad, LoadKind } from '@/services/planning/loads';
import { companyMapQuery, glMapQuery, profitCenterMapQuery, toMaps } from '@/services/planning/detail';
import { money } from '@/services/planning/format';
import type { PlanBundle, PlanCycleRec, PlanRecord } from '@/services/planning/model';
import { applyCycleLoad } from '@/services/planning/rebuild';

/** Lays a cycle load (depreciation, OpEx) over one master once the master, the maps and its history are loaded. */
export function ApplyLoad({
  kind,
  master,
  load,
  cycleId,
  onDone,
}: {
  kind: LoadKind;
  master: PlanRecord;
  load: CycleLoad;
  cycleId: string;
  onDone: (msg: { ok: boolean; text: string }) => void;
}) {
  const { store, user, refresh } = usePlanList();
  const [bundle, setBundle] = useState<PlanBundle>();
  const [step, setStep] = useState('Loading the master…');
  const started = useRef(false);

  useEffect(() => {
    let live = true;
    store.getPlan(master.id).then(
      (b) => live && setBundle(b),
      (e) => live && onDone({ ok: false, text: e instanceof Error ? e.message : String(e) })
    );
    return () => {
      live = false;
    };
  }, [store, master.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const glQ = useDax(glMapQuery());
  const coQ = useDax(companyMapQuery());
  const pcQ = useDax(profitCenterMapQuery());
  const maps = useMemo(() => (glQ.rows && coQ.rows && pcQ.rows ? toMaps(coQ.rows, pcQ.rows, glQ.rows) : undefined), [glQ.rows, coQ.rows, pcQ.rows]);
  const hist = usePlanningHistory(bundle ? bundle.plan.scope : null, bundle?.plan.fiscalYear, 'pnl', bundle?.plan.granularity ?? 'account', bundle?.plan.settings.groupBy);
  const daxError = glQ.error ?? coQ.error ?? pcQ.error ?? hist.error;

  useEffect(() => {
    if (daxError) onDone({ ok: false, text: daxError.message });
  }, [daxError]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (started.current || !bundle || !maps || !hist.history || (bundle.plan.settings.groupBy && !hist.byUnit)) return;
    started.current = true;
    applyCycleLoad({ kind, store, user, bundle, load, cycleId, maps, h: hist.history, byUnit: hist.byUnit, progress: setStep }).then(
      async (r) => {
        await refresh();
        onDone({ ok: true, text: `“${master.name}”: ${kind === 'opex' ? 'OpEx' : 'depreciation'} ${money(r.placed)} applied. Full-year net income ${money(r.ni)}. ${r.notes.join(' ')}` });
      },
      (e) => onDone({ ok: false, text: e instanceof Error ? e.message : String(e) })
    );
  }, [bundle, maps, hist.history, hist.byUnit]); // eslint-disable-line react-hooks/exhaustive-deps

  return <Busy label={bundle && !hist.history ? `Reading ${master.name}’s history from the model…` : step} />;
}

const BASIS_TEXT: Record<LoadKind, string> = { depreciation: 'Uses the basis D&A', opex: 'Uses the basis OpEx' };

/** The cycle's masters with an Apply button each: lays the load over one master at a time. */
export function ApplyToMasters({ kind, load, cycle, children }: { kind: LoadKind; load: CycleLoad; cycle: PlanCycleRec; children: React.ReactNode }) {
  const wf = useWorkflow();
  const [applying, setApplying] = useState<string>();
  const [msgs, setMsgs] = useState<{ ok: boolean; text: string }[]>([]);
  return (
    <section className="bg-white rounded-lg border border-line px-4 py-3 text-[12px]">
      <p className="mb-2 font-semibold text-ink">Apply to master plans</p>
      <p className="mb-2 text-gray-600">{children}</p>
      {msgs.map((m, i) => (
        <p key={i} className={m.ok ? 'text-green-800' : 'text-red-700'}>
          {m.text}
        </p>
      ))}
      <table className="w-full">
        <tbody>
          {wf.masters.map((m) => {
            const used = m.settings[kind];
            const current = used?.cycleId === cycle.id && used.loadedAt === load.loadedAt;
            return (
              <tr key={m.id} className="border-b border-line/60">
                <td className="py-1.5 pr-3 font-semibold text-ink">{m.name}</td>
                <td className="py-1.5 pr-3 text-gray-600">{current ? 'Uses this load' : used ? 'Uses an earlier load' : BASIS_TEXT[kind]}</td>
                <td className="py-1.5 text-right">
                  {applying === m.id ? (
                    <ApplyLoad
                      kind={kind}
                      master={m}
                      load={load}
                      cycleId={cycle.id}
                      onDone={(msg) => {
                        setApplying(undefined);
                        setMsgs((l) => [...l, msg]);
                      }}
                    />
                  ) : (
                    <Btn small tone={current ? 'secondary' : 'primary'} disabled={!!applying || m.status === 'approved' || cycle.status === 'closed'} onClick={() => setApplying(m.id)}>
                      {current ? 'Apply again' : 'Apply'}
                    </Btn>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!wf.masters.length && <p>No master plans in this cycle yet.</p>}
    </section>
  );
}