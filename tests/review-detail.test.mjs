import { register } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

// Node's strip-types runner needs the extension that Next resolves automatically.
register(`data:text/javascript,${encodeURIComponent(`
  export function resolve(id, context, next) {
    return next(id === './review' ? './review.ts' : id, context);
  }
`)}`);
const { verifiedEntries, detailRows, drillQuery, evidenceLinks } = await import('../app/lib/review-detail.ts');
const { reconcile, drivers } = await import('../app/lib/review.ts');

const now = '2026-12-18', then = '2025-12-18';
const props = {
  group: 'Cafe', comparable: true, period: [now, now], comparison: [then, then],
  parent: { name: 'Cafe', now: 999, then: 600 },
  review: {
    generated: 'batch', start: then, through: now,
    labels: { Kitchen: 'Cafe', Counter: 'Cafe', Prize: 'Cafe', Lanes: 'Bowling' },
    days: { [now]: { groups: { Cafe: 999 } }, [then]: { groups: { Cafe: 600 } } },
  },
};
const tx = (date, revenue, department = 'Kitchen', name = 'Fries') =>
  ({ date, revenue, department, name, category: 'Food' });
const raw = [
  tx(now, 10), tx(now, 0.29, 'Counter'), tx(now, -0.30, 'Kitchen', '[Adjustments & Refunds]'),
  tx(then, 6), tx(now, 100, 'Prize'), tx(now, 1, 'Lanes'),
];
const verify = (p = props, rows = raw, generated = 'batch') =>
  verifiedEntries(p, rows, generated, { Prize: 'held' });

test('checks both exports, parent and daily evidence before drilling', () => {
  assert.equal(verify(props, []), null);
  assert.equal(verify(props, raw, 'old'), null);
  assert.equal(verify(props, raw.slice(1)), null);
  assert.equal(verify({ ...props, parent: { ...props.parent, then: 599 } }), null);
  const yesterday = '2026-12-17';
  const review = { ...props.review, days: {
    ...props.review.days, [yesterday]: { groups: { Cafe: 0 } },
  } };
  assert.equal(verify({ ...props, review, period: [yesterday, now] },
    [...raw, tx(yesterday, 1), tx(now, -1)]), null);
});

test('maps revenue departments, separates signed adjustments, ties out each level', () => {
  const { entries, departments } = verify();
  assert.deepEqual(departments, ['Kitchen', 'Counter']);
  const categories = detailRows(entries, props, null, null);
  assert.ok(reconcile(categories, props.parent));
  assert.deepEqual(drivers(categories, props.parent, { kind: 'contribution', coverage: 'complete' })
    .map(({ row }) => [row.name, row.now - row.then]), [['Food', 429], ['[Adjustments & Refunds]', -30]]);
  const items = detailRows(entries, props, 'Food', null);
  assert.ok(reconcile(items, categories[0]));
  const days = detailRows(entries, props, 'Food', 'Fries');
  assert.ok(reconcile(days, items[0]));
  assert.deepEqual(days, [{ name: now, date: now, prior: then, now: 1029, then: 600 }]);
});

test('no comparison does not consume prior transactions or label a prior date', () => {
  const current = { ...props, comparable: false };
  const { entries } = verify(current);
  assert.ok(entries.every(e => e.side === 'now'));
  assert.equal(detailRows(entries, current, 'Food', 'Fries')[0].prior, undefined);
});

test('keeps a prior-only leap day without shifting March', () => {
  const period = ['2025-02-01', '2025-03-31'], comparison = ['2024-02-01', '2024-03-31'];
  const entries = ['2024-02-29', '2024-03-01', '2025-03-01'].map(date => ({
    tx: tx(date, 1), side: date.startsWith('2025') ? 'now' : 'then', cents: 100, category: 'Food',
  }));
  const days = detailRows(entries, { period, comparison, comparable: true }, 'Food', 'Fries');
  assert.equal(days.length, 2);
  assert.equal(days[0].date, undefined);
  assert.equal(days[0].prior, '2024-02-29');
  assert.equal(days[1].date, '2025-03-01');
  assert.equal(days[1].prior, '2024-03-01');
});

test('drill URLs preserve review filters, clear descendants and encode Explorer filters', () => {
  const query = drillQuery('group=Cafe&kind=Week&day=old&item=old', ['A, B & C']);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(query)),
    { group: 'Cafe', kind: 'Week', category: 'A, B & C' });
  const links = evidenceLinks(now, ['Kitchen', 'Counter'], 'A, B & C', 'Fries + sauce', 'adjustment');
  const params = new URL(links.explorer, 'http://localhost').searchParams;
  assert.equal(decodeURIComponent(params.get('cats')), 'A, B & C');
  assert.equal(params.get('q'), 'Fries + sauce');
  assert.equal(links.dayparts, `/dayparts?from=${now}&to=${now}&dept=Kitchen%2CCounter`);
});
