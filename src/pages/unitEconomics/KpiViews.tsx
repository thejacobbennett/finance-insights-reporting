import { useState, type ReactNode } from "react";

import { Head, td } from "@/components/analysis/ui";
import { Card, Delta } from "@/components/cfo/ui";
import {
  KPI,
  KPIS,
  peerStats,
  verdict,
  type KpiDef,
  type KpiGroup,
} from "@/services/unitEconomics/calc";
import { mm } from "@/services/analysis/format";

import { KpiByGroup } from "./Breakdown";
import {
  Caps,
  fmtKpi,
  fmtKpiDelta,
  Footnote,
  kpiCompare,
  Pill,
  type View,
} from "./shared";

const GROUP_COLOR: Record<KpiGroup, string> = {
  headline: "#1C1C1C",
  revenue: "#1F7A4D",
  cost: "#B42318",
};
const GROUP_TEXT: Record<KpiGroup, string> = {
  headline: "Headline KPI",
  revenue: "Revenue driver",
  cost: "Cost-to-serve driver",
};

/** The KPI tree: three headline numbers and the drivers under revenue and cost to serve; a click breaks a KPI down by the next drill level. */
export function KpiView({ v }: { v: View }) {
  const { d, L, labels, unit, u } = v;
  const [pick, setPick] = useState(KPI.profit.key);
  const e = d.scope[L];
  const p = d.scope[L - 1];
  const head = (def: KpiDef, color: string, icon: string) => (
    <button
      type="button"
      onClick={() => setPick(def.key)}
      aria-pressed={pick === def.key}
      className={`${color} text-white rounded-lg px-4 py-3 min-h-[118px] w-full text-left ${pick === def.key && v.next ? "ring-[3px] ring-brand ring-offset-1" : ""}`}
    >
      <p className="flex items-center gap-2 text-[14px] font-bold">
        <span aria-hidden className="text-[22px] leading-none">
          {icon}
        </span>
        {def.label(unit, v.d.profit)}
      </p>
      <p className="text-[34px] font-bold tabular-nums leading-tight mt-1">
        {fmtKpi(def, def.value(e, p), unit)}
      </p>
      <p className="text-[11.5px] opacity-90">
        {labels[L - 1]}: {fmtKpi(def, def.value(p, d.scope[L - 2]), unit)}
      </p>
    </button>
  );
  const drivers = (group: KpiGroup) => KPIS.filter((k) => k.group === group);
  return (
    <>
      <div className="grid gap-3 xl:grid-cols-[1fr_auto_1.5fr_auto_1fr] items-start">
        <section className="space-y-2 min-w-0">
          <Caps tone="good">Revenue</Caps>
          {head(KPIS[0], "bg-[#1F7A4D]", "$")}
          <Stem />
          {drivers("revenue").map((k) => (
            <Driver
              key={k.key}
              def={k}
              v={v}
              picked={pick === k.key}
              onPick={setPick}
            />
          ))}
        </section>
        <Op>−</Op>
        <section className="space-y-2 min-w-0">
          <Caps tone="bad">Cost to serve</Caps>
          {head(KPIS[1], "bg-neg", "⚖")}
          <Stem />
          <div className="grid gap-2 sm:grid-cols-2">
            {drivers("cost").map((k) => (
              <Driver
                key={k.key}
                def={k}
                v={v}
                picked={pick === k.key}
                onPick={setPick}
              />
            ))}
          </div>
        </section>
        <Op>=</Op>
        <section className="space-y-2 min-w-0">
          <Caps>Profit</Caps>
          {head(KPIS[2], "bg-ink", "◆")}
          <div className="bg-soft rounded-lg border border-line px-4 py-3 mt-[18px] text-[12px] leading-relaxed text-gray-700">
            <h4 className="text-[13px] font-bold text-ink mb-1">
              How the profit KPI works
            </h4>
            <p>
              {d.profit.label} per {u.singular} = revenue per {u.singular} −{" "}
              {d.profit.costText} per {u.singular}.
            </p>
            <p className="mt-1">
              <b className="text-[#1F7A4D]">Revenue drivers</b> move the first
              number; <b className="text-neg">cost-to-serve drivers</b> move the
              second.
            </p>
            <p className="mt-1 text-muted">
              Every {u.stepText} on any of the three is worth about{" "}
              {mm(u.step * e.volume)} a year on {labels[L]}’s volume.
            </p>
          </div>
        </section>
      </div>
      <Footnote>
        Values are {labels[L]}; the change is against {labels[L - 1]}, green
        when it is favourable. Customers are average monthly sold-to customers;
        invoices come from FACT_SALES_ORDER_SUMMARY. Definitions: the “?” panel.
        {v.next ? " Click a KPI to break it down below." : ""}
      </Footnote>
      <KpiByGroup v={v} def={KPI[pick]} />
    </>
  );
}

function Stem() {
  return <span aria-hidden className="block mx-auto w-px h-4 bg-gray-400" />;
}

function Op({ children }: { children: ReactNode }) {
  return (
    <span className="hidden xl:grid place-items-center text-[28px] font-bold text-ink pt-16">
      {children}
    </span>
  );
}

function Driver({
  def,
  v,
  picked,
  onPick,
}: {
  def: KpiDef;
  v: View;
  picked: boolean;
  onPick: (key: string) => void;
}) {
  const { d, L, labels, unit } = v;
  const now = def.value(d.scope[L], d.scope[L - 1]);
  const prev = L > 0 ? def.value(d.scope[L - 1], d.scope[L - 2]) : null;
  const c = kpiCompare(def, `vs ${labels[L - 1]}`, now, prev, unit);
  return (
    <button
      type="button"
      onClick={() => onPick(def.key)}
      aria-pressed={picked}
      className={`flex items-center gap-2.5 bg-soft rounded-lg px-3 py-2 min-w-0 w-full text-left hover:bg-brand-soft ${picked && v.next ? "ring-2 ring-brand" : ""}`}
    >
      <span
        aria-hidden
        className="shrink-0 w-7 h-7 rounded-full grid place-items-center text-white text-[11px] font-bold"
        style={{ background: GROUP_COLOR[def.group] }}
      >
        {def.format === "pct"
          ? "%"
          : def.format === "dollars"
            ? "$"
            : def.format === "volume"
              ? "▲"
              : "¢"}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-bold text-ink leading-tight">
          {def.label(unit, v.d.profit)}
        </p>
        <p className="flex flex-wrap items-baseline gap-x-2 text-[11px]">
          <b className="text-[14px] tabular-nums">{fmtKpi(def, now, unit)}</b>
          <Delta v={c.v} good={c.good} text={c.text} />
          <span className="text-muted">{c.label}</span>
        </p>
      </div>
    </button>
  );
}

/** Every KPI: latest year, prior year, the profit centers' median and best quartile, the verdict, and what a move is worth. */
export function ScorecardView({ v }: { v: View }) {
  const { d, L, labels, unit } = v;
  const [pick, setPick] = useState(KPI.profit.key);
  const e = d.scope[L];
  const rows = KPIS.map((def) => {
    const now = def.value(e, d.scope[L - 1]);
    const prev = L > 0 ? def.value(d.scope[L - 1], d.scope[L - 2]) : null;
    const s = peerStats(def, d.peers);
    const ver = def.noPeers ? null : verdict(def, now, s);
    const move = def.move?.(e, unit) ?? null;
    return { def, now, prev, s, ver, move };
  });
  const behind = rows.filter(
    (r) => r.def.group !== "headline" && r.ver === "Behind",
  ).length;
  const drivers = rows.filter(
    (r) => r.def.group !== "headline" && !r.def.noPeers,
  ).length;
  const head = rows
    .slice(0, 3)
    .map(
      (r, i) =>
        `${["revenue", d.profit.costText, d.profit.text][i]} ${r.ver ? r.ver.toLowerCase() : "–"}`,
    );
  return (
    <>
      <Card
        title={`Scorecard: ${head.join(", ")}; ${behind} of ${drivers} drivers behind the profit-center median`}
        note={`${labels[L]} vs ${labels[L - 1]} and vs the ${d.peers.length} profit centers`}
      >
        <div className="overflow-x-auto">
          <table className="min-w-full border-collapse text-[12.5px] tabular-nums text-ink">
            <Head
              first="KPI"
              cells={[
                labels[L],
                `vs ${labels[L - 1]}`,
                "PC median",
                "Best quartile",
                "Gap",
                "Verdict",
                "Value",
              ]}
            />
            <tbody>
              {rows.map((r, i) => {
                const gap =
                  r.now !== null && r.s.best !== null ? r.now - r.s.best : null;
                const ch =
                  r.now !== null && r.prev !== null ? r.now - r.prev : null;
                const good = (x: number | null) =>
                  x === null || Math.abs(x) < 1e-9
                    ? ""
                    : x > 0 === r.def.up
                      ? "text-[#1F7A4D]"
                      : "text-neg";
                return (
                  <tr
                    key={r.def.key}
                    className={`border-t ${i === 3 ? "border-ink border-t-2" : "border-line/60"} ${pick === r.def.key && v.next ? "bg-brand/40" : r.def.group === "headline" ? "bg-brand-soft/60" : ""}`}
                  >
                    <td className="px-3 py-[6px] text-left font-semibold min-w-[12rem]">
                      <span
                        aria-hidden
                        className="inline-block w-3 h-3 rounded-full mr-2 align-middle"
                        style={{ background: GROUP_COLOR[r.def.group] }}
                      />
                      {v.next ? (
                        <button
                          type="button"
                          onClick={() => setPick(r.def.key)}
                          aria-pressed={pick === r.def.key}
                          className="text-left underline decoration-dotted underline-offset-2 hover:text-[#1D6FA5]"
                        >
                          {r.def.label(unit, v.d.profit)}
                        </button>
                      ) : (
                        r.def.label(unit, v.d.profit)
                      )}
                    </td>
                    <td className={`${td} font-bold`}>
                      {fmtKpi(r.def, r.now, unit)}
                    </td>
                    <td
                      className={`${td} ${good(ch)}`}
                      title={`${labels[L - 1]}: ${fmtKpi(r.def, r.prev, unit)}`}
                    >
                      {fmtKpiDelta(r.def, ch, unit)}
                    </td>
                    <td className={td}>
                      {r.def.noPeers ? "–" : fmtKpi(r.def, r.s.median, unit)}
                    </td>
                    <td className={td}>
                      {r.def.noPeers ? "–" : fmtKpi(r.def, r.s.best, unit)}
                    </td>
                    <td className={`${td} ${r.def.noPeers ? "" : good(gap)}`}>
                      {r.def.noPeers ? "–" : fmtKpiDelta(r.def, gap, unit)}
                    </td>
                    <td className="px-2.5 py-[5px] text-center">
                      {r.def.noPeers ? (
                        <Pill text="Set by corporate" tone="none" />
                      ) : r.ver ? (
                        <Pill
                          text={r.ver}
                          tone={
                            r.ver === "Ahead"
                              ? "good"
                              : r.ver === "Behind"
                                ? "bad"
                                : "mid"
                          }
                        />
                      ) : (
                        "–"
                      )}
                    </td>
                    <td className="px-2.5 py-[5px] text-left text-[#1D6FA5] font-semibold leading-tight">
                      {r.move ? (
                        <>
                          <span className="block text-[10.5px] font-normal text-muted">
                            {r.move.step}
                          </span>
                          ${(r.move.value / 1e6).toFixed(2)}M
                        </>
                      ) : (
                        "–"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[10.5px] text-muted mt-2">
          {(Object.keys(GROUP_TEXT) as KpiGroup[]).map((g) => (
            <span key={g} className="inline-flex items-center gap-1.5">
              <span
                className="w-3 h-3 rounded-full"
                style={{ background: GROUP_COLOR[g] }}
              />
              {GROUP_TEXT[g]}
            </span>
          ))}
          <span className="ml-auto">
            PC = profit center. Gap = our value minus the best quartile. Value =
            what a one-step improvement is worth on {labels[L]}’s base.
          </span>
        </p>
        <Footnote>
          The comparison group is the profit centers themselves (
          {v.pcFiltered
            ? "every profit center of the companies selected"
            : "every profit center in scope"}{" "}
          that sold volume in {labels[L]}): Ahead = at or better than the best
          quartile (top 25%), In line = better than the median, Behind = worse
          than the median. A profit center’s best may still trail the industry;
          no outside benchmark is used.
          {v.next ? " Click a KPI to break it down below." : ""}
        </Footnote>
      </Card>
      <KpiByGroup v={v} def={KPI[pick]} />
    </>
  );
}
