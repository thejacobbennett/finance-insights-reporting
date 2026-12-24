import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BASELINE, SCOPES, calculateSensitivity } from '../src/lib/analyticalEvidence.ts';

const expected = JSON.parse(readFileSync(new URL('../docs/analytical-evidence/defensibility_results.json', import.meta.url), 'utf8'));
const rounded = number => number.toFixed(2);
test('lab scope totals match the independently generated ledger results', () => {
  for (const scope of SCOPES) {
    const actual = calculateSensitivity(scope, 0, 0);
    const row = expected.breakdown[scope];
    assert.equal(rounded(actual.revenue), row.revenue);
    assert.equal(rounded(actual.cost), row.cost);
    assert.equal(rounded(actual.grossProfit), row.gross_profit);
    assert.equal(rounded(actual.grossMargin), row.gross_margin_pct);
  }
  assert.equal(BASELINE.North.revenue + BASELINE.South.revenue, BASELINE.All.revenue);
  assert.equal(BASELINE.North.cost + BASELINE.South.cost, BASELINE.All.cost);
});
test('published sensitivity scenarios reproduce margin and percentage-point change', () => {
  for (const row of expected.scenarios) {
    const actual = calculateSensitivity('All', row.revenue_change_pct, row.cost_change_pct);
    assert.equal(rounded(actual.revenue), row.revenue);
    assert.equal(rounded(actual.cost), row.cost);
    assert.equal(rounded(actual.grossProfit), row.gross_profit);
    assert.equal(rounded(actual.grossMargin), row.gross_margin_pct);
    assert.equal(rounded(actual.marginDelta), row.margin_delta_pp);
  }
});
test('zero denominator does not fabricate margin or change', () => {
  assert.equal(calculateSensitivity('All', -100, 0).grossMargin, null);
  assert.equal(calculateSensitivity('All', -100, 0).marginDelta, null);
});
