import { useEffect, useMemo, useRef, useState } from 'react';

import { Btn, Busy, inputCls } from '@/components/planning/ui';
import type { NewAssumption } from '@/hooks/usePlanWorkspace';
import { useDax } from '@/hooks/useDax';
import { companyMapQuery, glMapQuery, profitCenterMapQuery, toMaps, unitOf } from '@/services/planning/detail';
import { glLeafOf, loadDriverSet } from '@/services/planning/driverData';
import { marriedKey, VOLUME_TOLERANCE, volumeDeltas, type Married } from '@/services/planning/drivers';
import { money } from '@/services/planning/format';
import type { Series } from '@/services/planning/history';
import { VOLUME_DATA, type AcceptedVolumes } from '@/services/planning/master';
import type { PlanBundle, VolumeEdit } from '@/services/planning/model';
import type { PlanStore } from '@/services/planning/store';
import type { Tree } from '@/services/planning/structure';

const sum = (s: readonly number[]) => s.reduce((a, b) => a + b, 0);
const P = Array.from({ length: 12 }, (_, i) => i);
const qty = (v: number) => Math.round(v).toLocaleString('en-US');
const price = (v: number | null) => (v === null ? '—' : v >= 100 ? `$${v.toFixed(0)}` : `$${v.toFixed(2)}`);

export interface VolumeOutcome {
  /** Revenue and cost-of-sales changes, as assumptions on the unit (no unit prefix). */
  extra: NewAssumption[];
  edits: VolumeEdit[];
  /** Rows whose full-year volume moved more than the tolerance: a note is required. */
  overTolerance: string[];
  notes: string[];
}

/**
 * A profit-center owner's driver volume for one unit of a master built on volume × price. Volume is editable for open
 * periods; the deck's price is shown and locked. The change becomes revenue (volume change × price) and cost of sales
 * (by the plan's rule) on the unit, which the page calculates and submits with the person's other changes.
 */
export function VolumePanel({
  master,
  unit,
  tree,
  store,
  readOnly,
  onChange,
  editableThrough = 12,
}: {
  master: PlanBundle;
  unit: string;
  tree: Tree | undefined;
  store: PlanStore;
  readOnly: boolean;
  onChange: (o: VolumeOutcome) => void;
  /** Last period (1–12) that may change; a revision allows only the next few months. */
  editableThrough?: number;
}) {
  const plan = master.plan;
  const drivers = plan.settings.drivers!;
  const groupBy = plan.settings.groupBy!;
  const glQ = useDax(glMapQuery());
  const coQ = useDax(companyMapQuery());
  const pcQ = useDax(profitCenterMapQuery());
  const [rows, setRows] = useState<Married[]>();
  const [accepted, setAccepted] = useState<Record<string, Series>>({});
  const [error, setError] = useState<string>();
  const [edits, setEdits] = useState<Record<string, Series>>({});

  useEffect(() => {
    let live = true;
    Promise.all([loadDriverSet(store, drivers.setId), store.getData<AcceptedVolumes>(plan.id, VOLUME_DATA)]).then(
      ([s, v]) => live && (setRows(s.result.rows), setAccepted(v?.[unit] ?? {})),
      (e) => live && setError(e instanceof Error ? e.message : String(e))
    );
    return () => {
      live = false;
    };
  }, [store, drivers.setId, plan.id, unit]);

  const maps = useMemo(() => (glQ.rows && coQ.rows && pcQ.rows ? toMaps(coQ.rows, pcQ.rows, glQ.rows) : undefined), [glQ.rows, coQ.rows, pcQ.rows]);

  // The unit's driver rows, at the volume the master has accepted for it so far.
  const mine = useMemo(() => {
    if (!rows || !maps) return undefined;
    return rows
      .filter((r) => unitOf(groupBy, { company: r.companyCode, pc: r.profitCenter, gl: '' }, maps) === unit)
      .map((r) => {
        const v = accepted[marriedKey(r)];
        return v ? { ...r, volume: v, revenue: v.map((q, i) => q * (r.price[i] ?? 0)) } : r;
      })
      .sort((a, b) => a.profitCenter.localeCompare(b.profitCenter) || a.productCode.localeCompare(b.productCode));
  }, [rows, maps, groupBy, unit, accepted]);

  const cut = plan.actualsThrough;
  // The unit's rows by name: the tree object is rebuilt on every recalculation (including the one this panel causes).
  const nodeList = tree ? [...tree.nodes.keys()].join('\n') : '';
  const nodes = useMemo(() => (nodeList ? new Set(nodeList.split('\n')) : undefined), [nodeList]);
  const outcome = useMemo<VolumeOutcome | undefined>(() => {
    if (!mine || !maps) return undefined;
    const changed = mine.filter((r) => edits[marriedKey(r)] && edits[marriedKey(r)].some((v, i) => Math.abs(v - r.volume[i]) > 1e-9));
    const values = new Map(Object.entries(master.units?.baseline[unit] ?? {}));
    const { deltas, skipped } = volumeDeltas(
      changed.map((row) => ({ row, after: edits[marriedKey(row)] })),
      glLeafOf(maps, plan.granularity),
      drivers.cogs,
      values,
      cut
    );
    const notes = skipped.length ? [`${skipped.join(', ')}: no revenue row in this plan, so the change isn't counted.`] : [];
    const extra: NewAssumption[] = [];
    for (const [node, s] of deltas) {
      if (nodes && !nodes.has(node)) {
        notes.push(`${node}: not a row of this profit center's plan; its change isn't counted.`);
        continue;
      }
      s.forEach((v, i) => {
        if (Math.abs(v) >= 0.005) extra.push({ kind: 'delta', node, periods: [i + 1], mode: 'each', value: v, basis: 'current', label: 'Driver volume' });
      });
    }
    const edited: VolumeEdit[] = changed.map((r) => ({
      key: marriedKey(r),
      label: `${r.profitCenter} · ${r.productName}`,
      uom: r.uom,
      before: r.volume,
      after: edits[marriedKey(r)],
    }));
    const overTolerance = edited.filter((e) => sum(e.before) > 0 && Math.abs(sum(e.after) / sum(e.before) - 1) > VOLUME_TOLERANCE).map((e) => e.label);
    return { extra, edits: edited, overTolerance, notes };
  }, [mine, maps, edits, master.units, unit, plan.granularity, drivers.cogs, cut, nodes]);

  const sent = useRef('');
  useEffect(() => {
    if (!outcome) return;
    const key = JSON.stringify(outcome);
    if (key === sent.current) return;
    sent.current = key;
    onChange(outcome);
  }, [outcome]); // eslint-disable-line react-hooks/exhaustive-deps

  const err = error ?? glQ.error?.message ?? coQ.error?.message ?? pcQ.error?.message;
  if (err) return <p className="text-neg text-[12px]">The driver volume couldn't be loaded: {err}</p>;
  if (!mine) return <Busy label="Loading driver volume…" />;
  if (!mine.length) return null;

  const set = (r: Married, i: number, text: string) => {
    const v = Number(text.replace(/,/g, ''));
    if (!Number.isFinite(v) || v < 0) return;
    const k = marriedKey(r);
    setEdits((e) => {
      const next = [...(e[k] ?? r.volume)];
      next[i] = v;
      return { ...e, [k]: next };
    });
  };
  const revChange = outcome ? sum(outcome.edits.flatMap((e) => e.after.map((v, i) => (v - e.before[i]) * (mine.find((r) => marriedKey(r) === e.key)?.price[i] ?? 0)))) : 0;

  return (
    <section className="min-w-0 bg-white rounded-lg border border-line px-3 py-2.5 text-[12px]">
      <div className="flex flex-wrap items-center gap-2 mb-1.5">
        <span className="font-semibold text-ink">Driver volume</span>
        <span className="text-muted">
          From {drivers.setName}. Change volume in open periods; the price is the deck’s and stays locked. Revenue moves by the change × price, cost of sales{' '}
          {drivers.cogs.method === 'hold'
            ? 'keeps this profit center’s gross margin %'
            : drivers.cogs.method === 'gm'
              ? `at a ${(drivers.cogs.pct * 100).toFixed(1)}% gross margin`
              : drivers.cogs.method === 'cost'
                ? 'by the change × the deck’s cost price'
                : 'doesn’t change'}
          .
        </span>
        <span className="ml-auto inline-flex items-center gap-2">
          {outcome && outcome.edits.length > 0 && (
            <span className="text-gray-700">
              Revenue {revChange >= 0 ? '+' : '−'}
              {money(Math.abs(revChange))}
            </span>
          )}
          <Btn small onClick={() => setEdits({})} disabled={!Object.keys(edits).length || readOnly}>
            Reset volume
          </Btn>
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full tabular-nums">
          <thead>
            <tr className="text-[10.5px] uppercase tracking-[0.06em] text-muted border-b border-line">
              <th className="py-1 pr-2 text-left">Product</th>
              {P.map((i) => (
                <th key={i} className="py-1 px-1 text-right">
                  P{String(i + 1).padStart(2, '0')}
                </th>
              ))}
              <th className="py-1 pl-2 text-right">FY</th>
            </tr>
          </thead>
          <tbody>
            {mine.map((r) => {
              const k = marriedKey(r);
              const now = edits[k] ?? r.volume;
              const change = sum(r.volume) ? sum(now) / sum(r.volume) - 1 : 0;
              const over = Math.abs(change) > VOLUME_TOLERANCE;
              return (
                <tr key={k} className="border-b border-line/70 align-top">
                  <td className="py-1 pr-2 whitespace-nowrap">
                    <span className="font-semibold text-ink">{r.productName}</span>
                    <span className="block text-[10.5px] text-muted">
                      {r.profitCenter} · {r.uom} · price
                    </span>
                  </td>
                  {P.map((i) => (
                    <td key={i} className="py-1 px-1 text-right">
                      {i < cut || i >= editableThrough || readOnly ? (
                        <span className={i < cut ? 'text-muted' : ''}>{qty(now[i])}</span>
                      ) : (
                        <input
                          key={`${k}-${i}-${now[i]}`}
                          defaultValue={qty(now[i])}
                          onBlur={(e) => set(r, i, e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                          aria-label={`${r.productName} ${r.profitCenter} P${i + 1} volume`}
                          className={`${inputCls} w-[62px] text-right px-1 py-0.5 ${now[i] !== r.volume[i] ? 'bg-[#FFF8DB] font-semibold' : ''}`}
                        />
                      )}
                      <span className="block text-[10.5px] text-muted" title="Price from the deck (locked)">
                        {price(r.price[i])}
                      </span>
                    </td>
                  ))}
                  <td className="py-1 pl-2 text-right whitespace-nowrap">
                    <b>{qty(sum(now))}</b>
                    {now !== r.volume && Math.abs(change) > 1e-9 && (
                      <span className={`block text-[10.5px] ${over ? 'text-neg font-semibold' : 'text-gray-600'}`} title={over ? `More than ±${VOLUME_TOLERANCE * 100}%: say why in the note` : undefined}>
                        {change >= 0 ? '+' : '−'}
                        {Math.abs(change * 100).toFixed(1)}%
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {outcome?.notes.map((n) => (
        <p key={n} className="mt-1 text-[11px] text-[#8A5A00]">
          {n}
        </p>
      ))}
    </section>
  );
}
