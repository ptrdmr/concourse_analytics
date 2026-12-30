import { register } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';

register(`data:text/javascript,${encodeURIComponent(`
  export function resolve(id, context, next) {
    return next(['./review','./sales-finding','./leagues'].includes(id) ? id + '.ts' : id, context);
  }
`)}`);
const { collectionPeriod, collectionBack, leagueChanges, tenderChanges } =
  await import('../app/lib/collection-review.ts');
const now = '2026-12-17', then = '2025-12-18';
const query = new URLSearchParams();
const day = collectionPeriod([now, now], query);

test('defaults, overrides and invalid dates', () => {
  assert.deepEqual(day.comparison, [then, then]);
  const span = ['2026-03-01', '2026-03-03'];
  assert.deepEqual(collectionPeriod(span, query).comparison, ['2026-02-26', '2026-02-28']);
  assert.deepEqual(collectionPeriod(span, new URLSearchParams(`bFrom=${then}&bTo=${now}`)).comparison, [then, now]);
  assert.equal(collectionPeriod(span, new URLSearchParams('bFrom=2026-02-30')), null);
  assert.equal(collectionPeriod([now, then], query), null);
  assert.equal(collectionBack(new URLSearchParams({ back: '/?kind=Week' }), span), '/?kind=Week');
  assert.equal(collectionBack(new URLSearchParams({ back: '//external' }), span), '/?from=2026-03-01&to=2026-03-03');
});

test('tender names reconcile in cents including offsets and missing names, never missing days', () => {
  const data = [{ date: now, name: 'Cash', amount: 0.29 }, { date: then, name: 'Card', amount: 1 }];
  const result = tenderChanges(data, day);
  assert.deepEqual(result.parent, { name: 'Total tender', now: 29, then: 100 });
  assert.deepEqual(result.leads.map(x => x.row.name), ['Card', 'Cash']);
  assert.equal(tenderChanges(data.slice(1), day), null);
  assert.equal(tenderChanges(data, { ...day, period: ['2026-12-16', now] }), null);
});

test('held and unsplit fees are not house revenue; absent league records suppress changes', () => {
  const data = { dataThrough: now, combined: [{ date: then, revenue: 5 }], split: [
    { date: now, kind: 'prizeFund', revenue: 2 },
    { date: now, kind: 'prizeFundGeneral', revenue: 1 },
    { date: now, kind: 'leaguePayment', revenue: 4 },
    { date: now, kind: 'preSplit', revenue: 7 },
  ] };
  const result = leagueChanges(data, day);
  assert.deepEqual(result.parent, { name: 'Total collected', now: 1400, then: 500 });
  assert.deepEqual(result.rows.map(r => [r.name, r.now]), [
    ['Lineage / house', 400], ['Prize fund (held)', 300], ['Combined fees (before split)', 700],
  ]);
  assert.equal(leagueChanges({ ...data, combined: [] }, day), null);
  assert.equal(leagueChanges({ ...data, dataThrough: then }, day), null);
  assert.equal(leagueChanges({ ...data, split: [{ date: now, kind: 'unknown', revenue: 2 }] }, day), null);
});
