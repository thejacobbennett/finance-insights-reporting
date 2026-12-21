import { Fragment, useMemo } from "react";

import { Head, td } from "@/components/analysis/ui";
import { Card } from "@/components/cfo/ui";
import { RankBars } from "@/components/unitEconomics/charts";
import { mm, pf } from "@/services/analysis/format";
import {
  costPerUnit,
  peerValue,
  perUnitOf,
  profitPerUnit,
  revPerUnit,
  type KpiDef,
  type Lever,
} from "@/services/unitEconomics/calc";
import {
  contributions,
  DRILL_LEVEL,
  groupsOf,
  memberLabel,
  present,
  type DrillLevel,
  type DrillStep,
  type Group,
} from "@/services/unitEconomics/drill";
import {
  compact,
  perUnit,
  perUnitDelta,
} from "@/services/unitEconomics/format";
import { linesOf, type CostKey } from "@/services/unitEconomics/model";

import { fmtKpi, Footnote, type View } from "./shared";

/** The drill path above every tab: where the page is, the way back up, and what the breakdowns split by. */
export function DrillBar({
  root,
  path,
  next,
  onJump,
}: {
  root: string;
  path: DrillStep[];
  next: DrillLevel | null;
  onJump: (depth: number) => void;
}) {
  return (
    <nav
      aria-label="Drill path"
      className="flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-lg border border-line bg-white px-3 py-2 text-[11.5px]"
    >
      <span className="font-bold text-ink mr-1">Drill</span>
      {[root, ...path.map((s) => memberLabel(s.level, s.value))].map((p, i) => (
        <Fragment key={`${i}-${p}`}>
          {i > 0 && <span className="text-gray-400">›</span>}
          {i < path.length ? (
            <button
              type="button"
              onClick={() => onJump(i)}
              className="underline decoration-dotted underline-offset-2 text-gray-700 hover:text-ink"
            >
              {p}
            </button>
          ) : (
            <span className="font-semibold text-ink">{p}</span>
          )}
        </Fragment>
      ))}
      <span className="ml-auto text-gray-500">
        {next
          ? `Breakdowns by ${DRILL_LEVEL[next].label.toLowerCase()}: click a name to drill down.`
          : "A single plant: its profile is on the Profit Centers tab."}
      </span>
      {path.length > 0 && (
        <button
          type="button"
          onClick={() => onJump(path.length - 1)}
          className="rounded border border-line px-2 py-0.5 font-semibold text-ink hover:bg-soft"
        >
          Up a level
        </button>
      )}
    </nav>
  );
}

/** The node's members at the breakdown level (none for a single plant). */
export function useGroups(v: View): Group[] {
  return useMemo(() => (v.next ? groupsOf(v.d, v.next) : []), [v.d, v.next]);
}

const drillStep = (g: Group): DrillStep => ({ level: g.level, value: g.key });

/** A member's name as a drill button. */
function Name({ g, v }: { g: Group; v: View }) {
  return (
    <button
      type="button"
      onClick={() => v.onDrill(drillStep(g))}
      className="text-left font-semibold underline decoration-dotted underline-offset-2 hover:text-[#1D6FA5]"
      title={`Drill into ${g.label}`}
    >
      {g.label}
    </button>
  );
}

const name = "px-3 py-[5px] text-left whitespace-nowrap";
/** Share of the node's volume a member needs to be named in a headline. */
const MIN_SHARE = 0.02;
/** The cost lines the plants run themselves. */
const RUN_LINES: CostKey[] = ["people", "plant", "contract", "office"];
const plants = (g: Group) =>
  g.level === "pc" ? "" : ` · ${g.pcs} plant${g.pcs === 1 ? "" : "s"}`;
const better = (x: number | null, ref: number | null, up: boolean) =>
  x === null || ref === null || Math.abs(x - ref) < 1e-9
    ? ""
    : x > ref === up
      ? "text-[#1F7A4D]"
      : "text-neg";

// ---------------------------------------------------------------------------
// Summary: where the profit per unit comes from
// ---------------------------------------------------------------------------

export function ProfitByGroup({ v }: { v: View }) {
  const { d, L, labels, unit, u } = v;
  const groups = useGroups(v);
  if (!v.next || !groups.length) return null;
  const P = d.profit;
  const node = d.scope[L];
  const rows = present(groups, L).sort((a, b) => b.e[L].profit - a.e[L].profit);
  // The headline names members with a real share of the volume (a tiny plant's per-unit figure swings widely).
  const ranked = rows
    .filter((g) => g.e[L].volume >= node.volume * MIN_SHARE)
    .sort(
      (a, b) => (profitPerUnit(b.e[L]) ?? 0) - (profitPerUnit(a.e[L]) ?? 0),
    );
  const lvl = DRILL_LEVEL[v.next];
  const fmt = (x: number | null) => perUnit(x, unit);
  const title =
    ranked.length > 1
      ? `By ${lvl.label.toLowerCase()}: ${ranked[0].label} earns the most ${P.text} per ${u.singular} (${fmt(profitPerUnit(ranked[0].e[L]))}), ${ranked[ranked.length - 1].label} the least (${fmt(profitPerUnit(ranked[ranked.length - 1].e[L]))})`
      : `${P.label} per ${u.singular} by ${lvl.label.toLowerCase()}`;
  return (
    <Card title={title} note={`${labels[L]} · click a name to drill`}>
      <div className="overflow-x-auto">
        <table className="min-w-full border-collapse text-[12.5px] tabular-nums text-ink">
          <Head
            first={lvl.label}
            cells={[
              `${u.plural[0].toUpperCase()}${u.plural.slice(1)}`,
              "Share",
              `Revenue / ${u.abbr}`,
              `${P.costLabel} / ${u.abbr}`,
              `${P.label} / ${u.abbr}`,
              `vs ${labels[L - 1]}`,
              `${P.label}`,
              "Margin",
            ]}
          />
          <tbody>
            {rows.map((g) => {
              const e = g.e[L];
              const now = profitPerUnit(e);
              const prev = g.e[L - 1] ? profitPerUnit(g.e[L - 1]) : null;
              return (
                <tr
                  key={g.key}
                  className="border-t border-line/60 hover:bg-soft"
                >
                  <td className={name}>
                    <Name g={g} v={v} />
                    <span className="text-[10.5px] text-muted">
                      {plants(g)}
                    </span>
                  </td>
                  <td className={td}>{compact(e.volume)}</td>
                  <td className={td}>
                    {pf(node.volume > 0 ? e.volume / node.volume : null, 0)}
                  </td>
                  <td className={td}>{fmt(revPerUnit(e))}</td>
                  <td className={td}>{fmt(costPerUnit(e))}</td>
                  <td
                    className={`${td} font-bold ${better(now, profitPerUnit(node), true)}`}
                  >
                    {fmt(now)}
                  </td>
                  <td className={`${td} ${better(now, prev, true)}`}>
                    {now !== null && prev !== null
                      ? perUnitDelta(now - prev, unit)
                      : "–"}
                  </td>
                  <td className={td}>{mm(e.profit)}</td>
                  <td className={td}>
                    {pf(e.rev > 0 ? e.profit / e.rev : null)}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-ink font-bold">
              <td className={name}>All shown</td>
              <td className={td}>{compact(node.volume)}</td>
              <td className={td}>100%</td>
              <td className={td}>{fmt(revPerUnit(node))}</td>
              <td className={td}>{fmt(costPerUnit(node))}</td>
              <td className={td}>{fmt(profitPerUnit(node))}</td>
              <td className={td}>
                {(() => {
                  const a = profitPerUnit(d.scope[L - 1]);
                  const b = profitPerUnit(node);
                  return a !== null && b !== null
                    ? perUnitDelta(b - a, unit)
                    : "–";
                })()}
              </td>
              <td className={td}>{mm(node.profit)}</td>
              <td className={td}>
                {pf(node.rev > 0 ? node.profit / node.rev : null)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <Footnote>
        {lvl.label === "Division"
          ? "Divisions are level 3 of the Summit Ridge PC Standard Hierarchy: for Summit Ridge Asphalt & Emulsions the product lines (asphalt, polymer, emulsion). The model has no product dimension, so this is as close to product as volume goes. "
          : ""}
        Green / red: {P.text} per {u.singular} above / below the node’s{" "}
        {fmt(profitPerUnit(node))}, and the change against {labels[L - 1]}.
        Sorted by {P.text}.
      </Footnote>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Performance: what moved the profit per unit, member by member (rate and mix)
// ---------------------------------------------------------------------------

export function MixTable({ v, a, b }: { v: View; a: number; b: number }) {
  const { d, labels, unit, u } = v;
  const groups = useGroups(v);
  if (!v.next || !groups.length) return null;
  const P = d.profit;
  const rows = contributions(groups, a, b).sort(
    (x, y) => Math.abs(y.total) - Math.abs(x.total),
  );
  if (!rows.length) return null;
  const lvl = DRILL_LEVEL[v.next];
  const fmt = (x: number | null) => perUnit(x, unit);
  const dlt = (x: number) => perUnitDelta(x, unit);
  const sum = (k: "rate" | "mix" | "total") =>
    rows.reduce((s, r) => s + r[k], 0);
  const max = Math.max(...rows.map((r) => Math.abs(r.total)), 1e-9);
  const top = rows[0];
  const mixTotal = sum("mix");
  const title = `What moved it, by ${lvl.label.toLowerCase()}: ${top.group.label} ${dlt(top.total)} a ${u.singular}${
    Math.abs(mixTotal) >= Math.abs(sum("total")) * 0.25 &&
    Math.abs(mixTotal) > 0.0005
      ? `; mix (which ${lvl.plural} sell more) ${dlt(mixTotal)}`
      : ""
  }`;
  const share = (g: Group, i: number) => {
    const V = groups.reduce((s, x) => s + x.e[i].volume, 0);
    return V > 0 ? g.e[i].volume / V : null;
  };
  return (
    <Card
      title={title}
      note={`${labels[a]} → ${labels[b]} · click a name to drill`}
    >
      <div className="overflow-x-auto">
        <table className="min-w-full border-collapse text-[12.5px] tabular-nums text-ink">
          <Head
            first={lvl.label}
            cells={[
              `${P.label} / ${u.abbr}, ${labels[a]}`,
              labels[b],
              "Share of volume",
              "Own performance",
              "Mix",
              `Effect on the ${u.singular}`,
            ]}
          />
          <tbody>
            {rows.map((r) => {
              const pa =
                r.group.e[a].volume > 0 ? profitPerUnit(r.group.e[a]) : null;
              const pb =
                r.group.e[b].volume > 0 ? profitPerUnit(r.group.e[b]) : null;
              return (
                <tr
                  key={r.group.key}
                  className="border-t border-line/60 hover:bg-soft"
                >
                  <td className={name}>
                    {r.group.e[d.years.length - 1].pcs > 0 ? (
                      <Name g={r.group} v={v} />
                    ) : (
                      <span className="font-semibold">{r.group.label}</span>
                    )}
                  </td>
                  <td className={td}>
                    {pa === null
                      ? r.group.e[a].pcs
                        ? "no volume"
                        : "not yet"
                      : fmt(pa)}
                  </td>
                  <td className={td}>
                    {pb === null
                      ? r.group.e[b].pcs
                        ? "no volume"
                        : "gone"
                      : fmt(pb)}
                  </td>
                  <td className={td}>
                    {pf(share(r.group, a), 0)} → {pf(share(r.group, b), 0)}
                  </td>
                  <td
                    className={`${td} ${r.rate > 0.00005 ? "text-[#1F7A4D]" : r.rate < -0.00005 ? "text-neg" : ""}`}
                  >
                    {dlt(r.rate)}
                  </td>
                  <td
                    className={`${td} ${r.mix > 0.00005 ? "text-[#1F7A4D]" : r.mix < -0.00005 ? "text-neg" : ""}`}
                  >
                    {dlt(r.mix)}
                  </td>
                  <td className="px-2.5 py-[5px]">
                    <span className="flex items-center justify-end gap-2">
                      <span className="relative inline-block w-[90px] h-3">
                        <span
                          aria-hidden
                          className="absolute left-1/2 top-[-2px] bottom-[-2px] border-l border-gray-400"
                        />
                        <span
                          className="absolute top-0 h-3 rounded-sm"
                          style={{
                            left:
                              r.total >= 0
                                ? "50%"
                                : `${50 - (Math.abs(r.total) / max) * 50}%`,
                            width: `${(Math.abs(r.total) / max) * 50}%`,
                            background: r.total >= 0 ? "#3A7D44" : "#C0504D",
                          }}
                        />
                      </span>
                      <b className="w-14 text-right">{dlt(r.total)}</b>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-ink font-bold">
              <td className={name}>All shown</td>
              <td className={td}>{fmt(profitPerUnit(d.scope[a]))}</td>
              <td className={td}>{fmt(profitPerUnit(d.scope[b]))}</td>
              <td className={td}>100%</td>
              <td className={td}>{dlt(sum("rate"))}</td>
              <td className={td}>{dlt(sum("mix"))}</td>
              <td className="px-2.5 py-[5px] text-right">
                {dlt(sum("total"))}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <Footnote>
        The node’s change in {P.text} per {u.singular} split by{" "}
        {lvl.label.toLowerCase()}, adding up to the total.{" "}
        <b>Own performance</b>: the member’s own {P.text} per {u.singular}{" "}
        moving (price, product cost and running costs), weighted by its share of{" "}
        {labels[b]}’s {u.plural}. <b>Mix</b>: its share of volume growing or
        shrinking, against the node’s {labels[a]} average: more volume in an
        above-average member lifts the total even when no member improves. A
        member that starts or stops selling is all mix.
      </Footnote>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Cost to serve: each cost line per unit, member by member
// ---------------------------------------------------------------------------

export function CostByGroup({ v }: { v: View }) {
  const { d, L, labels, unit, u } = v;
  const groups = useGroups(v);
  if (!v.next || !groups.length) return null;
  const P = d.profit;
  const node = d.scope[L];
  const lines = linesOf(P);
  const rows = present(groups, L)
    .filter((g) => g.e[L].volume > 0)
    .sort((a, b) => b.e[L].volume - a.e[L].volume);
  const lvl = DRILL_LEVEL[v.next];
  const fmt = (x: number | null) => perUnit(x, unit);
  // Shade a cell 10% or more off the node's own figure for the line (and at least a cent / 10¢ a unit).
  const tint = (x: number | null, ref: number | null) => {
    if (
      x === null ||
      ref === null ||
      Math.abs(x - ref) < (u.cents ? 0.01 : 0.1) ||
      Math.abs(x - ref) < Math.abs(ref) * 0.1
    )
      return "";
    return x > ref ? "bg-[#FBE9E7] text-neg" : "bg-[#E6EEF8] text-[#1D4E79]";
  };
  // The running-cost line whose spread across members costs the most against the node's figure (cost of
  // sales is mostly product; corporate sets management fees), and its highest member with a real share.
  const worst = lines
    .filter((c) => RUN_LINES.includes(c.key))
    .map((c) => ({
      c,
      over: rows.reduce((s, g) => {
        const x = perUnitOf(g.e[L], g.e[L].cost[c.key]) ?? 0;
        const ref = perUnitOf(node, node.cost[c.key]) ?? 0;
        return s + Math.max(0, x - ref) * g.e[L].volume;
      }, 0),
    }))
    .sort((a, b) => b.over - a.over)[0];
  const worstMember = worst
    ? rows
        .filter((g) => g.e[L].volume >= node.volume * MIN_SHARE)
        .sort(
          (a, b) =>
            (perUnitOf(b.e[L], b.e[L].cost[worst.c.key]) ?? 0) -
            (perUnitOf(a.e[L], a.e[L].cost[worst.c.key]) ?? 0),
        )[0]
    : undefined;
  const worstGap =
    worst && worstMember
      ? (perUnitOf(worstMember.e[L], worstMember.e[L].cost[worst.c.key]) ?? 0) -
        (perUnitOf(node, node.cost[worst.c.key]) ?? 0)
      : 0;
  return (
    <Card
      title={
        worst && worstMember && worstGap >= (u.cents ? 0.01 : 0.1)
          ? `By ${lvl.label.toLowerCase()}: ${worst.c.label.toLowerCase()} varies the most; ${worstMember.label} runs highest at ${fmt(perUnitOf(worstMember.e[L], worstMember.e[L].cost[worst.c.key]))} a ${u.singular}`
          : `${P.costLabel} per ${u.singular} by ${lvl.label.toLowerCase()}`
      }
      note={`${labels[L]} · click a name to drill`}
    >
      <div className="overflow-x-auto">
        <table className="min-w-full border-collapse text-[12px] tabular-nums text-ink">
          <Head
            first={lvl.label}
            cells={[
              `${u.plural[0].toUpperCase()}${u.plural.slice(1)}`,
              ...lines.map((c) => c.label),
              `${P.costLabel} / ${u.abbr}`,
              `${P.label} / ${u.abbr}`,
            ]}
          />
          <tbody>
            {rows.map((g) => {
              const e = g.e[L];
              return (
                <tr
                  key={g.key}
                  className="border-t border-line/60 hover:bg-soft"
                >
                  <td className={name}>
                    <Name g={g} v={v} />
                    <span className="text-[10.5px] text-muted">
                      {plants(g)}
                    </span>
                  </td>
                  <td className={td}>{compact(e.volume)}</td>
                  {lines.map((c) => {
                    const x = perUnitOf(e, e.cost[c.key]);
                    return (
                      <td
                        key={c.key}
                        className={`${td} ${tint(x, perUnitOf(node, node.cost[c.key]))}`}
                      >
                        {fmt(x)}
                      </td>
                    );
                  })}
                  <td
                    className={`${td} font-bold ${tint(costPerUnit(e), costPerUnit(node))}`}
                  >
                    {fmt(costPerUnit(e))}
                  </td>
                  <td
                    className={`${td} font-bold ${better(profitPerUnit(e), profitPerUnit(node), true)}`}
                  >
                    {fmt(profitPerUnit(e))}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-ink font-bold">
              <td className={name}>All shown</td>
              <td className={td}>{compact(node.volume)}</td>
              {lines.map((c) => (
                <td key={c.key} className={td}>
                  {fmt(perUnitOf(node, node.cost[c.key]))}
                </td>
              ))}
              <td className={td}>{fmt(costPerUnit(node))}</td>
              <td className={td}>{fmt(profitPerUnit(node))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <Footnote>
        Each line ÷ the member’s own {u.plural}, {labels[L]}. Red: 10% or more
        above the node’s figure for the line; blue: 10% or more below. Cost of
        sales differences are mostly product (polymer against asphalt); a member
        with none of a line usually has that cost booked on a sibling profit
        center. Sorted by volume.
      </Footnote>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// KPIs and Scorecard: one KPI, member by member
// ---------------------------------------------------------------------------

export function KpiByGroup({ v, def }: { v: View; def: KpiDef }) {
  const { d, L, labels, unit } = v;
  const groups = useGroups(v);
  if (!v.next || !groups.length) return null;
  const lvl = DRILL_LEVEL[v.next];
  // As in the peer figures, a member carrying none of a cost line (booked on a sibling profit center) isn't compared.
  const all = present(groups, L);
  const rows = all
    .map((g) => ({ g, x: peerValue(def, { e: g.e[L], prev: g.e[L - 1] }) }))
    .filter((r): r is { g: Group; x: number } => r.x !== null)
    .sort((a, b) => (def.up ? b.x - a.x : a.x - b.x));
  const none = all.length - rows.length;
  const node = def.value(d.scope[L], d.scope[L - 1]);
  const label = def.label(unit, d.profit);
  const fmt = (x: number) => fmtKpi(def, x, unit);
  const named = rows.filter(
    (r) => r.g.e[L].volume >= d.scope[L].volume * MIN_SHARE,
  );
  return (
    <Card
      title={
        named.length > 1
          ? `${label} by ${lvl.label.toLowerCase()}: ${named[0].g.label} best at ${fmt(named[0].x)}, ${named[named.length - 1].g.label} ${fmt(named[named.length - 1].x)}`
          : `${label} by ${lvl.label.toLowerCase()}`
      }
      note={`${labels[L]} · click a name to drill`}
    >
      {rows.length === 0 ? (
        <p className="text-[12px] text-gray-600 p-2">
          No {lvl.label.toLowerCase()} in this node carries this line.
        </p>
      ) : (
        <RankBars
          first={lvl.label}
          labels={rows.map((r) => r.g.label)}
          onPick={(i) => v.onDrill(drillStep(rows[i].g))}
          columns={[
            {
              title: label,
              values: rows.map((r) => r.x),
              format: fmt,
              reference:
                node !== null ? { value: node, label: "All shown" } : undefined,
              colors: rows.map((r) =>
                node === null
                  ? "#A5A5A5"
                  : (def.up ? r.x >= node : r.x <= node)
                    ? "#2E6F9E"
                    : "#C0504D",
              ),
            },
            {
              title: `${v.u.plural[0].toUpperCase()}${v.u.plural.slice(1)}`,
              values: rows.map((r) => r.g.e[L].volume),
              format: (x) => compact(x),
              colors: rows.map(() => "#B3B2AC"),
            },
          ]}
        />
      )}
      <Footnote>
        Blue: better than the node as a whole (dashed line), red: worse.{" "}
        {def.formula}.
        {none > 0 &&
          ` ${none} of ${all.length} ${lvl.plural} carry none of this line and are left out: their ${lvl.key === "pc" ? "site’s " : ""}cost is booked on another profit center.`}
      </Footnote>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Opportunity: where the cost gaps sit
// ---------------------------------------------------------------------------

export function OpportunityByGroup({
  v,
  levers,
}: {
  v: View;
  levers: Lever[];
}) {
  const { d, L, u } = v;
  const groups = useGroups(v);
  if (!v.next || !groups.length) return null;
  const of = DRILL_LEVEL[v.next].of;
  const last = d.years[L];
  const member = new Map(
    d.rows.filter((r) => r.year === last).map((r) => [r.pc, of(r)]),
  );
  const shown = levers.filter((l) => l.value > 0);
  const value = (g: Group, l: Lever) =>
    [...l.byPc].reduce(
      (s, [pc, x]) => s + (member.get(pc) === g.key ? x : 0),
      0,
    );
  const rows = present(groups, L)
    .map((g) => ({ g, by: shown.map((l) => value(g, l)) }))
    .map((r) => ({ ...r, total: r.by.reduce((s, x) => s + x, 0) }))
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total);
  if (!rows.length) return null;
  const lvl = DRILL_LEVEL[v.next];
  const all = rows.reduce((s, r) => s + r.total, 0);
  const max = Math.max(...rows.map((r) => r.total), 1);
  return (
    <Card
      title={`Where the gaps sit, by ${lvl.label.toLowerCase()}: ${rows[0].g.label} holds ${mm(rows[0].total)} (${pf(rows[0].total / all, 0)})`}
      note="click a name to drill"
    >
      <div className="overflow-x-auto">
        <table className="min-w-full border-collapse text-[12.5px] tabular-nums text-ink">
          <Head
            first={lvl.label}
            cells={[
              ...shown.map((l) => l.label),
              "Value / yr",
              `Per ${u.singular}`,
            ]}
          />
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.g.key}
                className="border-t border-line/60 hover:bg-soft"
              >
                <td className={name}>
                  <Name g={r.g} v={v} />
                  <span className="text-[10.5px] text-muted">
                    {plants(r.g)}
                  </span>
                </td>
                {r.by.map((x, i) => (
                  <td key={shown[i].key} className={td}>
                    {x > 0 ? mm(x) : "–"}
                  </td>
                ))}
                <td className="px-2.5 py-[5px]">
                  <span className="flex items-center justify-end gap-2">
                    <span
                      className="inline-block h-3 rounded-sm bg-[#2E6F9E]"
                      style={{ width: `${(r.total / max) * 50}px` }}
                    />
                    <b className="w-16 text-right">{mm(r.total)}</b>
                  </span>
                </td>
                <td className={td}>
                  {perUnit(
                    r.g.e[L].volume > 0 ? r.total / r.g.e[L].volume : null,
                    v.unit,
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Footnote>
        The same gaps as above, added up by where the plants sit: a member’s
        value is its plants’ gaps to the peer threshold × their {u.plural}. Per{" "}
        {u.singular} = that value ÷ the member’s own {u.plural}.
      </Footnote>
    </Card>
  );
}
