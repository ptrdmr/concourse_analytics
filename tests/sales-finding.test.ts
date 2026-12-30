import assert from 'node:assert/strict';
import test from 'node:test';
import { categoryNames, coverage, movements, salesLink, validSpan } from '../app/lib/sales-finding.ts';
import { drivers, reconcile, type Span } from '../app/lib/review.ts';

const period: Span = ['2026-01-01', '2026-01-02'];
const comparison: Span = ['2025-01-01', '2025-01-02'];

test('item changes reconcile across refunds, new items and dropped items', () => {
  const rows = movements([
    { name: 'A', revenue: 30.55 }, { name: 'A', revenue: -0.3 }, { name: 'B', revenue: 1.01 },
  ], [{ name: 'C', revenue: 12.35 }, { name: 'A', revenue: 10 }]);
  const total = { name: 'Sales', now: 3126, then: 2235 };
  const evidence = { period, comparison, source: 'POS', kind: 'contribution', coverage: 'complete' } as const;
  assert.equal(reconcile(rows, total), true);
  assert.deepEqual(drivers(rows, total, evidence).map(d => d.row.name), ['A', 'C']);
  assert.deepEqual(drivers(rows, { ...total, then: 2236 }, evidence), []);
  assert.deepEqual(drivers(rows, total, { ...evidence, coverage: 'partial' }), []);
});

test('source gaps are not filled by duplicate days, leap days validate', () => {
  const source = [...period, comparison[0], comparison[0]].map(date => ({ date }));
  assert.deepEqual(coverage(source, period, comparison), [
    { actual: 2, expected: 2, complete: true }, { actual: 1, expected: 2, complete: false },
  ]);
  assert.equal(validSpan(['2025-02-29', '2025-03-01']), false);
  assert.equal(validSpan(['2024-02-29', '2024-03-01']), true);
  assert.equal(validSpan([period[1], period[0]]), false);
});

test('Explorer to Compare and back preserves A minus B, filters and encoded categories', () => {
  const query = new URLSearchParams({
    dept: 'Food,Bar', q: 'Mac & cheese', cats: ['A,B', '20% off'].map(encodeURIComponent).join(','), gran: 'month',
  });
  const compare = new URL(salesLink('compare', query.toString(), period, comparison), 'https://local.test');
  assert.equal(compare.searchParams.get('aFrom'), period[0]);
  assert.equal(compare.searchParams.get('bFrom'), comparison[0]);
  const back = new URL(salesLink('explorer', compare.search, period, comparison), compare);
  for (const [key, value] of query) assert.equal(back.searchParams.get(key), value);
  assert.equal(back.searchParams.get('to'), period[1]);
  assert.equal(back.searchParams.get('bTo'), comparison[1]);
  assert.deepEqual(categoryNames(back.searchParams.get('cats')), ['A,B', '20% off']);
  assert.deepEqual(categoryNames('50%'), ['50%']);
});
