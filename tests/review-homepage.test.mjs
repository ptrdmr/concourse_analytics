import { register } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';

// Node's strip-types runner needs the extension that Next resolves automatically.
register(`data:text/javascript,${encodeURIComponent(`
  export function resolve(id, context, next) {
    return next(id === './review' ? './review.ts' : id, context);
  }
`)}`);
const {
  adjustmentExplorer, collectionHref, departmentActions, evidenceLinks, laborRatio,
  managerHref, materialDrivers, paceHref,
} = await import('../app/lib/review-detail.ts');
const { periodQuery } = await import('../app/lib/review-period.ts');

const period = ['2026-12-15', '2026-12-15'];
const comparison = ['2025-12-16', '2025-12-16'];
const evidence = {
  kind: 'contribution', coverage: 'complete', source: 'POS', period, comparison,
};

test('homepage report links keep dates, comparison and bowling period query', () => {
  const bowling = `/bowling${periodQuery('', 'Day', period, true)}`;
  assert.equal(bowling, '/bowling?kind=Day&from=2026-12-15&to=2026-12-15&prior=1');
  const leagues = new URL(collectionHref('/leagues', period, comparison, 'Day', true), 'http://localhost');
  assert.equal(leagues.searchParams.get('from'), period[0]);
  assert.equal(leagues.searchParams.get('to'), period[1]);
  assert.equal(leagues.searchParams.get('bFrom'), comparison[0]);
  assert.equal(leagues.searchParams.get('bTo'), comparison[1]);
  const payments = new URL(collectionHref('/payments', period, comparison), 'http://localhost');
  assert.equal(payments.searchParams.get('mode'), 'range');
  assert.equal(payments.searchParams.get('bFrom'), comparison[0]);
  assert.equal(managerHref('/employees', period), '/employees?from=2026-12-15&to=2026-12-15');
  assert.equal(managerHref('/tickets', period, { refunds: '1' }),
    '/tickets?from=2026-12-15&to=2026-12-15&refunds=1');
  const explorer = new URL(adjustmentExplorer(period, comparison, true, '[Adjustments & Refunds]'),
    'http://localhost');
  assert.equal(explorer.searchParams.get('q'), '[Adjustments & Refunds]');
  assert.equal(explorer.searchParams.get('bTo'), comparison[1]);
  assert.equal(paceHref('2026-12'), '/reservations?view=pace&month=2026-12');
});

test('department context actions send dates to Time of Day, Specials and Holidays', () => {
  const cafe = departmentActions('Cafe', ['Food'], period, comparison, true);
  assert.deepEqual(cafe.map(action => action.label), ['Time of Day', 'Specials', 'Holidays']);
  assert.equal(cafe[0].href, '/dayparts?from=2026-12-15&to=2026-12-15&dept=Food');
  assert.match(cafe[1].href, /bFrom=2025-12-16/);
  assert.equal(cafe[2].href, '/holidays?dept=Food');
  assert.deepEqual(departmentActions('Leagues', ['League Fees', 'League Lineage'], period, comparison, true)
    .map(action => action.label), ['Time of Day']);
  assert.deepEqual(departmentActions('Bowling', ['Bowling'], period, comparison, true)
    .map(action => action.label), ['Time of Day', 'Holidays']);
});

test('paired Explorer links carry the comparison date', () => {
  const links = evidenceLinks(period[0], ['Food'], 'Food', 'Fries', '[Adjustments & Refunds]', comparison[0]);
  const params = new URL(links.explorer, 'http://localhost').searchParams;
  assert.equal(params.get('from'), period[0]);
  assert.equal(params.get('bFrom'), comparison[0]);
  assert.equal(params.get('bTo'), comparison[0]);
  const unpaired = evidenceLinks(period[0], ['Food'], 'Food', 'Fries', '[Adjustments & Refunds]');
  assert.equal(new URL(unpaired.explorer, 'http://localhost').searchParams.get('bFrom'), null);
});

test('What changed skips a tiny offset in favor of a material contribution', () => {
  const rows = [
    { name: 'Cafe', now: 10000, then: 20000 },
    { name: 'Bar', now: 20100, then: 20000 },
    { name: 'Bowling', now: 15000, then: 20000 },
  ];
  const parent = { name: 'Net sales', now: 45100, then: 60000 };
  assert.deepEqual(materialDrivers(rows, parent, evidence).map(({ row }) => row.name),
    ['Cafe', 'Bowling']);
  const offset = [
    { name: 'Cafe', now: 10000, then: 20000 },
    { name: 'Bar', now: 28000, then: 20000 },
  ];
  assert.deepEqual(materialDrivers(offset, { name: 'Net sales', now: 38000, then: 40000 }, evidence)
    .map(({ row }) => row.name), ['Cafe', 'Bar']);
});

test('labor share compares only matching coverage', () => {
  const full = { covered: 7, days: 7, labor: 2800, pct: 28 };
  const prior = { covered: 7, days: 7, labor: 2500, pct: 25 };
  assert.deepEqual(laborRatio(full, prior), {
    ok: true, points: 3, nowPct: 28, thenPct: 25, cost: 300,
  });
  assert.match(laborRatio({ ...full, covered: 5 }, prior).reason, /5\/7 days this period and 7\/7/);
  assert.match(laborRatio(full, null).reason, /Comparison unavailable/);
  assert.match(laborRatio({ ...full, pct: null }, prior).reason, /matched sales are zero/);
});
