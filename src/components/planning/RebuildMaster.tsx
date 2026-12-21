import { useEffect, useMemo, useRef, useState } from 'react';

import { Busy } from '@/components/planning/ui';
import { usePlanList } from '@/hooks/PlanningContext';
import { useDax } from '@/hooks/useDax';
import { usePlanningHistory } from '@/hooks/usePlanningHistory';
import { companyMapQuery, glMapQuery, profitCenterMapQuery, toMaps } from '@/services/planning/detail';
import { loadDriverSet } from '@/services/planning/driverData';
import type { DriverSetRec, Married } from '@/services/planning/drivers';
import { money } from '@/services/planning/format';
import type { PlanBundle, PlanRecord } from '@/services/planning/model';
import { rebuildFromDrivers } from '@/services/planning/rebuild';

/**
 * Runs a master's rebuild from a newer Volume & Price once everything it needs is loaded: the stored master, the
 * driver rows, the GL / company / profit center maps and the master's history (for the recalculation).
 */
export function RebuildMaster({ master, set, onDone }: { master: PlanRecord; set: DriverSetRec; onDone: (msg: { ok: boolean; text: string }) => void }) {
  const { store, user, refresh } = usePlanList();
  const [bundle, setBundle] = useState<PlanBundle>();
  const [rows, setRows] = useState<Married[]>();
  const [step, setStep] = useState('Loading the master and the new Volume & Price…');
  const started = useRef(false);

  useEffect(() => {
    let live = true;
    Promise.all([store.getPlan(master.id), loadDriverSet(store, set.id)]).then(
      ([b, d]) => live && (setBundle(b), setRows(d.result.rows)),
      (e) => live && onDone({ ok: false, text: e instanceof Error ? e.message : String(e) })
    );
    return () => {
      live = false;
    };
  }, [store, master.id, set.id]); // eslint-disable-line react-hooks/exhaustive-deps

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
    if (started.current || !bundle || !rows || !maps || !hist.history || (bundle.plan.settings.groupBy && !hist.byUnit)) return;
    started.current = true;
    rebuildFromDrivers({ store, user, bundle, set, rows, maps, h: hist.history, byUnit: hist.byUnit, progress: setStep }).then(
      async (r) => {
        await refresh();
        onDone({ ok: true, text: `Rebuilt “${master.name}” from “${set.name}”. Full-year net income ${money(r.ni)}. ${r.notes.join(' ')}` });
      },
      (e) => onDone({ ok: false, text: e instanceof Error ? e.message : String(e) })
    );
  }, [bundle, rows, maps, hist.history, hist.byUnit]); // eslint-disable-line react-hooks/exhaustive-deps

  return <Busy label={bundle && !hist.history ? `Reading ${master.name}’s history from the model…` : step} />;
}
