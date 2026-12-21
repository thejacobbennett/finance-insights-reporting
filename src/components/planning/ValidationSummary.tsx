import { useEffect, useState } from 'react';

import { Btn, Busy } from '@/components/planning/ui';
import { usePlanning } from '@/hooks/PlanningContext';
import { useWorkflow } from '@/hooks/useWorkflow';
import { runDax } from '@/services/financials/runDax';
import { money } from '@/services/planning/format';
import type { Series } from '@/services/planning/history';
import { bareColumn, ORG_LEVEL } from '@/services/planning/org';
import { activePcQuery, missingProfitCenters, missingSubmissions, outliers, type MissingPc, t12mByUnit, t12mRevenueQuery, VALIDATION_ACK, type Outlier, type ValidationAck } from '@/services/planning/validation';
import { OUTLIER } from '@/services/planning/workflow';

const KIND_TEXT: Record<Outlier['kind'], string> = {
  high: `more than ${OUTLIER.high}× the trailing 12 months`,
  low: `less than 1/${Math.round(1 / OUTLIER.low)} of the trailing 12 months`,
  'order-of-magnitude': 'an order-of-magnitude jump',
};

/**
 * Validation summary for the active cycle's masters: profit centers with no submission, and profit centers whose
 * full-year plan revenue is far from their trailing 12 months' actual revenue (thresholds: workflow.ts OUTLIER).
 */
export function ValidationSummary() {
  const { store, user } = usePlanning();
  const wf = useWorkflow();
  const [marking, setMarking] = useState(false);
  const [found, setFound] = useState<{ master: string; list: Outlier[] }[]>();
  const [error, setError] = useState<string>();
  const [uncovered, setUncovered] = useState<MissingPc[]>();
  const key = `${wf.masters.map((m) => `${m.id}@${m.updatedAt}`).join(',')}|${wf.lastClosed}`;

  useEffect(() => {
    if (!wf.lastClosed || !wf.masters.length) return;
    let live = true;
    setFound(undefined);
    Promise.all(
      wf.masters
        .filter((m) => m.settings.groupBy)
        .map(async (m) => {
          const [units, rows] = await Promise.all([
            store.getData<Record<string, Record<string, Series>>>(m.id, 'unitResults'),
            runDax(t12mRevenueQuery(m.scope, ORG_LEVEL[m.settings.groupBy!].column, wf.lastClosed!)),
          ]);
          const plan = new Map(Object.entries(units ?? {}).map(([u, r]) => [u, (r.rev ?? []).reduce((a, b) => a + b, 0)]));
          return { master: m.name, list: outliers(plan, t12mByUnit(rows, bareColumn(m.settings.groupBy!))) };
        })
    ).then(
      (r) => live && setFound(r),
      (e) => live && setError(e instanceof Error ? e.message : String(e))
    );
    // Active profit centers of the masters' companies that no master covers.
    setUncovered(undefined);
    Promise.all([
      Promise.all(wf.masters.map((m) => runDax(activePcQuery(wf.lastClosed!, m.scope, true)))),
      Promise.all(wf.masters.map((m) => runDax(activePcQuery(wf.lastClosed!, m.scope)))),
    ]).then(
      ([active, covered]) => live && setUncovered(missingProfitCenters(active, covered)),
      (e) => live && setError(e instanceof Error ? e.message : String(e))
    );
    return () => {
      live = false;
    };
  }, [key, store]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!wf.cycle || !wf.masters.length) return null;
  const missing = wf.loaded ? missingSubmissions(wf.loaded.assignments, wf.loaded.contributions) : undefined;
  const name = (id: string) => wf.masters.find((m) => m.id === id)?.name ?? id;
  const flagged = found?.flatMap((f) => f.list.map((o) => ({ ...o, master: f.master }))) ?? [];
  const reviewed = !!wf.facts && wf.facts.masters.length > 0 && wf.facts.masters.every((m) => m.validated);
  /** Marks every master of the cycle reviewed (kept on each master; resets when it changes). */
  const markReviewed = async (missingN: number, outliersN: number) => {
    setMarking(true);
    try {
      const ack: ValidationAck = { by: user, at: new Date().toISOString(), missing: missingN, outliers: outliersN };
      for (const m of wf.masters) await store.saveData(m.id, VALIDATION_ACK, ack);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setMarking(false);
    }
  };

  return (
    <section id="validation" aria-label="Validation summary" className="scroll-mt-4 bg-white rounded-lg border border-line px-4 py-3 text-[12px] grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold text-ink">
          Validation summary <span className="font-normal text-muted">· {wf.cycle.name}</span>
        </p>
        {wf.role === 'admin' && (
          <span className="ml-auto inline-flex items-center gap-2">
            {reviewed ? (
              <span className="text-[#1F7A4D] font-semibold">✓ Reviewed since the last change</span>
            ) : (
              <Btn
                small
                tone="primary"
                disabled={!found || !missing || !uncovered || marking}
                title="Records that you've checked these lists. It resets when a master changes (a submission is applied, or it's saved)."
                onClick={() => void markReviewed(missing?.length ?? 0, flagged.length + (uncovered?.length ?? 0))}
              >
                {marking ? 'Saving…' : 'Mark reviewed'}
              </Btn>
            )}
          </span>
        )}
      </div>
      <div className="grid md:grid-cols-2 gap-4">
        <div>
          <p className="font-semibold text-gray-700">Profit centers with no submission {missing && `(${missing.length})`}</p>
          {!missing ? (
            <Busy label="Loading…" />
          ) : !missing.length ? (
            <p className="text-[#1F7A4D]">Every assigned profit center has submitted.</p>
          ) : (
            <ul className="max-h-48 overflow-y-auto text-gray-700">
              {missing.map((m) => (
                <li key={`${m.planId}|${m.unit}`}>
                  {m.unit} <span className="text-muted">· {name(m.planId)} · {m.people.join(', ')}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <p className="font-semibold text-gray-700" title={`Thresholds (workflow.ts OUTLIER): > ${OUTLIER.high}×, < 1/${Math.round(1 / OUTLIER.low)}, ≥ ${OUTLIER.orderOfMagnitude}× either way`}>
            Revenue outliers vs trailing 12 months {found && `(${flagged.length})`}
          </p>
          {error ? (
            <p className="text-neg">Couldn’t check: {error}</p>
          ) : !found ? (
            <Busy label="Comparing with the trailing 12 months…" />
          ) : !flagged.length ? (
            <p className="text-[#1F7A4D]">No profit center is outside the thresholds.</p>
          ) : (
            <ul className="max-h-48 overflow-y-auto text-gray-700">
              {flagged.map((o) => (
                <li key={`${o.master}|${o.unit}`}>
                  <b className={o.kind === 'order-of-magnitude' ? 'text-neg' : 'text-[#8A5A00]'}>{o.unit}</b> <span className="text-muted">· {o.master}</span>: plan {money(o.plan)} vs{' '}
                  {money(o.t12m)} — {KIND_TEXT[o.kind]}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="md:col-span-2">
          <p className="font-semibold text-gray-700" title="Profit centers with closed postings in the trailing 12 months, in the masters' companies, that no master's scope includes.">
            Active profit centers in no master {uncovered && `(${uncovered.length})`}
          </p>
          {error ? null : !uncovered ? (
            <Busy label="Checking every active profit center is budgeted…" />
          ) : !uncovered.length ? (
            <p className="text-[#1F7A4D]">Every profit center with activity in the last 12 months is in a master.</p>
          ) : (
            <ul className="max-h-48 overflow-y-auto text-gray-700">
              {uncovered.map((p) => (
                <li key={`${p.companyCode}|${p.profitCenter}`}>
                  <b className="text-neg">{p.profitCenter}</b> {p.name} <span className="text-muted">· company {p.companyCode}</span> — {p.postings.toLocaleString()} postings
                  {Math.abs(p.t12mRevenue) >= 0.5 && `, revenue ${money(p.t12mRevenue)}`} in the last 12 months
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
