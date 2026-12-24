/** Separate, versioned synthetic finance lab; never reads the public reporting fixtures. */
export const SCOPES = ['All', 'North', 'South'] as const;
export type Scope = typeof SCOPES[number];
export const BASELINE: Record<Scope, { revenue: number; cost: number }> = {
  All: { revenue: 3050, cost: 1742 },
  North: { revenue: 1425, cost: 821 },
  South: { revenue: 1625, cost: 921 },
};
export function calculateSensitivity(scope: Scope, revenueChange: number, costChange: number) {
  const base = BASELINE[scope];
  const revenue = base.revenue * (1 + revenueChange / 100);
  const cost = base.cost * (1 + costChange / 100);
  const grossProfit = revenue - cost;
  const grossMargin = revenue === 0 ? null : grossProfit / revenue * 100;
  const baselineMargin = (base.revenue - base.cost) / base.revenue * 100;
  return { revenue, cost, grossProfit, grossMargin, marginDelta: grossMargin === null ? null : grossMargin - baselineMargin };
}
