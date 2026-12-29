import { test } from 'node:test';
import assert from 'node:assert/strict';
import { singleSummarySegment, summaryMatrixRows, summaryRowKey } from '../src/pages/summary/summaryHierarchy.ts';

const segments = [{ 'Business Segment': 'Industrial Materials' }, { 'Business Segment': 'Corporate' }];
const companies = [
  { 'Business Segment': 'Industrial Materials', CompanyNameWithCode: 'Polymers (101)', a0: 42 },
  { 'Business Segment': 'Industrial Materials', CompanyNameWithCode: 'Additives (102)', a0: 21 },
  { 'Business Segment': 'Corporate', CompanyNameWithCode: 'Corporate Holdings (103)', a0: 5 },
  { 'Business Segment': 'Industrial Materials', CompanyNameWithCode: null },
];

test('one selected segment starts at sorted companies with complete chart filter paths', () => {
  const rows = summaryMatrixRows(segments, companies, singleSummarySegment('Industrial Materials'), new Set());
  assert.deepEqual(rows.map(({ path, leaf }) => ({ path, leaf })), [
    { path: ['Industrial Materials', 'Additives (102)'], leaf: true },
    { path: ['Industrial Materials', 'Polymers (101)'], leaf: true },
  ]);
  assert.equal(rows[1].row.a0, 42);
});

test('multiple segments start collapsed and expand only to company', () => {
  const single = singleSummarySegment('Corporate|Industrial Materials');
  assert.equal(single, null);
  assert.deepEqual(summaryMatrixRows(segments, companies, single, new Set()).map(r => [r.path, r.leaf]), [
    [['Corporate'], false],
    [['Industrial Materials'], false],
  ]);
  const expanded = new Set([summaryRowKey(['Industrial Materials']), summaryRowKey(['Industrial Materials', 'Polymers (101)'])]);
  assert.deepEqual(summaryMatrixRows(segments, companies, single, expanded).map(r => [r.path, r.leaf]), [
    [['Corporate'], false],
    [['Industrial Materials'], false],
    [['Industrial Materials', 'Additives (102)'], true],
    [['Industrial Materials', 'Polymers (101)'], true],
  ]);
});

test('no selected segment or missing company results does not create a phantom company', () => {
  assert.equal(singleSummarySegment(undefined), null);
  assert.equal(singleSummarySegment(''), null);
  assert.deepEqual(summaryMatrixRows(segments, [], 'Industrial Materials', new Set()), []);
});
