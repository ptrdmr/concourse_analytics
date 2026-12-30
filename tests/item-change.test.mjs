import assert from 'node:assert/strict';
import test from 'node:test';
import { changeFromTallies, measuredChange, tallyRows } from '../app/lib/item-change.ts';

const period = ['2026-12-15', '2026-12-15'];
const comparison = ['2025-12-16', '2025-12-16'];
const base = {
  name: 'Fries', category: 'Food', nowCents: 2000, thenCents: 1200,
  nowQty: 10, thenQty: 8, period, comparison, comparable: true,
};

test('units and realized rate cents sum to the observed revenue delta', () => {
  const split = measuredChange(base);
  assert.equal(split.ok, true);
  if (!split.ok) return;
  assert.equal(split.delta, 800);
  assert.equal(split.volume, 300);
  assert.equal(split.rate, 500);
  assert.equal(split.volume + split.rate, split.delta);
  assert.equal(split.thenRate, 150);
  assert.equal(split.nowRate, 200);
});

test('residual cents stay with realized rate when the prior rate is not whole cents', () => {
  const split = measuredChange({ ...base, nowCents: 1000, thenCents: 1000, nowQty: 3, thenQty: 3 });
  assert.equal(split.ok, true);
  if (!split.ok) return;
  const moved = measuredChange({ ...base, nowCents: 1400, thenCents: 1000, nowQty: 4, thenQty: 3 });
  assert.equal(moved.ok, true);
  if (!moved.ok) return;
  assert.equal(moved.volume + moved.rate, 400);
  assert.equal(moved.volume, Math.round((4 - 3) * 1000 / 3));
});

test('suppresses deductions, unknown names, zero baseline, unmatched periods and fractional units', () => {
  assert.equal(measuredChange({ ...base, name: '[Adjustments & Refunds]' }).reason, 'deductions');
  assert.equal(measuredChange({ ...base, name: '' }).reason, 'unknown');
  assert.equal(measuredChange({ ...base, thenQty: 0 }).reason, 'zero-baseline');
  assert.equal(measuredChange({ ...base, nowQty: 0, nowCents: 0 }).reason, 'zero-baseline');
  assert.equal(measuredChange({ ...base, comparable: false }).reason, 'unmatched-periods');
  assert.equal(measuredChange({
    ...base, period: ['2026-12-15', '2026-12-16'],
  }).reason, 'unmatched-periods');
  assert.equal(measuredChange({ ...base, matched: false }).reason, 'unmatched-periods');
  assert.equal(measuredChange({ ...base, nowQty: 1.5 }).reason, 'fractional-units');
  assert.equal(measuredChange({ ...base, thenQty: -2 }).reason, 'fractional-units');
});

test('tallies keep signed cents and flag unreliable quantities', () => {
  const now = tallyRows([
    { name: 'Fries', quantity: 2, revenue: 6.5, category: 'Food' },
    { name: 'Fries', quantity: 1, revenue: -0.5, category: 'Food' },
    { name: 'Soda', quantity: 4, revenue: 8, category: 'Drinks' },
  ], 'Fries');
  assert.equal(now.cents, 600);
  assert.equal(now.quantity, 3);
  const then = tallyRows([{ name: 'Fries', quantity: 2, cents: 400, category: 'Food' }], 'Fries');
  const split = changeFromTallies(now, then, { period, comparison, comparable: true });
  assert.equal(split.ok, true);
  if (!split.ok) return;
  assert.equal(split.volume + split.rate, 200);
  const fractional = tallyRows([{ name: 'Lane', quantity: 1.25, cents: 500 }], 'Lane');
  assert.equal(changeFromTallies(fractional, then, {
    period, comparison, comparable: true, name: 'Lane',
  }).reason, 'fractional-units');
});
