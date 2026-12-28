import { test } from 'node:test';
import assert from 'node:assert/strict';
import { singleSummarySegment, summaryMatrixRows, summaryRowKey } from '../src/pages/summary/summaryHierarchy.ts';

const segments = [{ 'Business Segment': 'Industrial Materials' }, { 'Business Segment': 'Corporate' }];
const groups = [
  { 'Business Segment': 'Industrial Materials', CompanyGroup: 'Polymers', a0: 42 },
  { 'Business Segment': 'Industrial Materials', CompanyGroup: 'Additives', a0: 21 },
  { 'Business Segment': 'Corporate', CompanyGroup: 'Corporate Holdings', a0: 5 },
  { 'Business Segment': 'Industrial Materials', CompanyGroup: null },
];

test('one selected segment starts at sorted company groups with complete chart filter paths', () => {
  const rows = summaryMatrixRows(segments, groups, singleSummarySegment('Industrial Materials'), new Set());
  assert.deepEqual(rows.map(({ path, leaf }) => ({ path, leaf })), [
    { path: ['Industrial Materials', 'Additives'], leaf: true },
    { path: ['Industrial Materials', 'Polymers'], leaf: true },
  ]);
  assert.equal(rows[1].row.a0, 42);
});

test('multiple segments start collapsed and expand only to company group', () => {
  const single = singleSummarySegment('Corporate|Industrial Materials');
  assert.equal(single, null);
  assert.deepEqual(summaryMatrixRows(segments, groups, single, new Set()).map(r => [r.path, r.leaf]), [
    [['Corporate'], false],
    [['Industrial Materials'], false],
  ]);
  const expanded = new Set([summaryRowKey(['Industrial Materials']), summaryRowKey(['Industrial Materials', 'Polymers'])]);
  assert.deepEqual(summaryMatrixRows(segments, groups, single, expanded).map(r => [r.path, r.leaf]), [
    [['Corporate'], false],
    [['Industrial Materials'], false],
    [['Industrial Materials', 'Additives'], true],
    [['Industrial Materials', 'Polymers'], true],
  ]);
});

test('no selected segment or missing group results does not create a phantom group', () => {
  assert.equal(singleSummarySegment(undefined), null);
  assert.equal(singleSummarySegment(''), null);
  assert.deepEqual(summaryMatrixRows(segments, [], 'Industrial Materials', new Set()), []);
});
