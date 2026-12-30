import { register } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

// Resolve Next's extensionless TS imports and bundled JSON under Node's strip-types runner.
register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(id, context, next) {
    if (id === './review' || id === './review-period') id += '.ts';
    if (id === '@/lib/departments') id = './departments.ts';
    if (id.endsWith('.json')) return {...await next(id, context), importAttributes: {type:'json'}};
    return next(id, context);
  }
`)}`);
const { managerRange, monthRange, refundAmount } = await import('../app/lib/manager-review.ts');
const { rollupEmployee, intersectPeriod } = await import('../app/lib/employee-metrics.ts');

test('review dates validate and intersect one selected calendar month at a time', () => {
  const read = q => managerRange(new URLSearchParams(q));
  assert.equal(read('from=2026-02-29&to=2026-03-01'), null);
  assert.equal(read('from=2024-03-01&to=2024-02-29'), null);
  assert.equal(read('from=2024-03-01'), null);
  const span = read('from=2024-01-30&to=2024-03-01&refunds=1');
  assert.deepEqual(monthRange('2024-01', span), ['2024-01-30', '2024-01-31']);
  assert.deepEqual(monthRange('2024-02', span), ['2024-02-01', '2024-02-29']);
  assert.deepEqual(monthRange('2024-03', span), ['2024-03-01', '2024-03-01']);
  assert.equal(monthRange('2024-04', span), null);
});

test('only exact Refund tickets count, at absolute ticket total', () => {
  for (const type of ['Adjustment', 'Sale', 'refund']) {
    assert.equal(refundAmount({ type, total: -5, items: [{ itemType: 'Adjustment' }] }), null);
  }
  for (const total of [-5, 0, 5]) assert.equal(refundAmount({ type: 'Refund', total }), Math.abs(total));
});

test('review sales stay scoped and hourly metrics use only overlapping linked days', () => {
  const day = { tickets: 1, gratuity: 0, serviceChargeVip: 0, serviceChargeParty: 0,
    serviceChargeOther: 0, hours: 2, laborCost: 0, scheduledShifts: 0, lateMinutes: 0, noShow: 0 };
  const profile = { sevenShiftsUserId: 1, topItems: [], deptMix: {}, days: {
    '2026-11-29': { ...day, sales: 1000 }, '2026-11-30': { ...day, sales: 30 },
    '2026-12-01': { ...day, sales: 20 },
  } };
  const pos = ['2026-11-29', '2026-12-01'];
  const scope = intersectPeriod('2026-11-30', '2026-12-04', ...pos);
  const labor = ['2026-12-01', '2026-12-02'];
  const result = rollupEmployee(profile, scope, pos, labor);
  assert.equal(result.sales, 50);
  assert.equal(result.hours, 2);
  assert.equal(result.salesPerHour, 10);
  assert.equal(rollupEmployee({...profile, sevenShiftsUserId: null}, scope, pos, labor).hours, 0);
  assert.equal(rollupEmployee(profile, 'all', pos, labor).sales, 1050);
});
