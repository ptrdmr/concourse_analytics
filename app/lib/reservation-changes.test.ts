import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, compareAsOf, paceTotals, paymentsForMonth, type PacePayment } from './booking-pace.ts';
import { largestTypeChange, paceChanges, paceMonths } from './reservation-changes.ts';

function payment(paid: string, overrides: Partial<PacePayment> = {}): PacePayment {
  return {
    paid, event: `${paid.slice(0, 4)}-03-12`, amount: 10.42, isFirstPayment: true, type: 'Party',
    party: null, accountId: null, eventConflict: false, txnId: paid, group: null, eventSource: 'test',
    status: 'booked', ...overrides,
  };
}

test('matches the leap-year fixture in test_business_review.py including repeat payments', () => {
  const rows = [
    payment('2024-02-27'), payment('2024-02-28', { isFirstPayment: false }),
    payment('2024-02-20', { status: 'cancelled' }), payment('2023-02-27'), payment('2023-02-28'),
  ];
  const through = '2024-02-28';
  const { next } = paceMonths(rows, through);
  assert.equal(next, '2024-03');
  const cutoff = compareAsOf(through, next, 2023);
  assert.equal(cutoff, '2023-02-27');
  const current = paymentsForMonth(rows, next, through);
  const prior = paymentsForMonth(rows, '2023-03', cutoff);
  assert.deepEqual(paceTotals(current), { events: 1, dollars: 20.84 });
  assert.deepEqual(paceTotals(prior), { events: 1, dollars: 10.42 });
  assert.deepEqual(paceChanges(current, prior, addDays(through, -6), addDays(cutoff, -6)), {
    parties: undefined, cents: { type: 'Party', current: 2084, previous: 1042 },
    recent: { parties: 1, cents: 2084 }, previousRecent: { parties: 1, cents: 1042 },
  });
});

test('unobserved months differ from observed months with no eligible deposits', () => {
  const rows = [payment('2023-02-20', { status: 'cancelled' }), payment('2024-02-20', { event: null })];
  const { next, observed, choices } = paceMonths(rows, '2024-12-31');
  assert.equal(next, '2025-01');
  assert.deepEqual(choices, ['2023-03', '2025-01']);
  assert.equal(observed.has('2024-03'), false);
  assert.equal(observed.has('2023-03'), true);
  assert.equal(paymentsForMonth(rows, '2023-03', '2023-02-28').length, 0);
});

test('types may disappear; count and deposit changes need not have the same leader', () => {
  assert.deepEqual(largestTypeChange({ A: 2 }, { A: 1, B: 5 }), { type: 'B', current: 0, previous: 5 });
  const changes = paceChanges([
    payment('2024-02-21', { type: 'School', amount: 100, isFirstPayment: false }),
    payment('2024-02-22'),
  ], [], '2024-02-22', '2023-02-21');
  assert.equal(changes.parties?.type, 'Party');
  assert.equal(changes.cents?.type, 'School');
  assert.deepEqual(changes.recent, { parties: 1, cents: 1042 });
});
