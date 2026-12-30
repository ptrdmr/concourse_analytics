import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, drivers, reconcile, bounds } from '../app/lib/review.ts';
const rows = [
  { name: 'A', now: 20000, then: 30000 },
  { name: 'B', now: 11000, then: 1000 },
];
const total = { name: 'Net', now: 31000, then: 31000 };
const evidence = {
  kind: 'contribution',
  coverage: 'complete',
  period: ['2026-12-17', '2026-12-17'],
  comparison: ['2025-12-18', '2025-12-18'],
  source: 'POS',
};
test('offsets survive a flat total; unsupported findings are withheld', () => {
  assert.equal(drivers(rows, total, evidence).length, 2);
  assert.equal(drivers(rows, { ...total, now: 31001 }, evidence).length, 0);
  const adjustment = { name: 'Refund', now: -1, then: 0 };
  assert.equal(reconcile([...rows, adjustment, adjustment], { ...total, now: 30999 }), false);
  for (const change of [{ kind: 'association' }, { kind: 'hypothesis' }, { coverage: 'partial' }]) {
    const falls = rows.map((r) => ({ ...r, now: 0 }));
    assert.deepEqual(drivers(falls, { ...total, now: 0 }, { ...evidence, ...change }), []);
  }
});
test('email windows, week 53, leap month and custom', () => {
  assert.deepEqual(compare('Day', evidence.period), evidence.comparison);
  assert.deepEqual(compare('Week', bounds('Week', '2020-12-31')), ['2019-12-23', '2019-12-29']);
  assert.deepEqual(compare('Month', bounds('Month', '2024-02-12')), ['2023-02-01', '2023-02-28']);
  assert.deepEqual(compare('Custom', ['2024-02-29', '2024-03-01']), ['2024-02-27', '2024-02-28']);
});
