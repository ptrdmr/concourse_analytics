import { register } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';

// Node's strip-types runner needs the extension that Next resolves automatically.
register(`data:text/javascript,${encodeURIComponent(`
  export function resolve(id, context, next) {
    return next(id === './review' ? './review.ts' : id, context);
  }
`)}`);
const { latestDay, adjacent, readPeriod, periodQuery } = await import('../app/lib/review-period.ts');
const review = { start: '2023-01-01', through: '2026-12-17' };
const read = query => readPeriod(review, new URLSearchParams(query), review.through);

test('LA cutoff respects DST and verified data ceiling', () => {
  const latest = time => latestDay(review, new Date(time));
  assert.equal(latest('2026-03-08T10:59Z'), '2026-03-06');
  assert.equal(latest('2026-03-08T11:00Z'), '2026-03-07');
  assert.equal(latest('2026-11-01T11:59Z'), '2026-10-30');
  assert.equal(latest('2026-11-01T12:00Z'), '2026-10-31');
  assert.equal(latest('2026-12-25T12:00Z'), review.through);
});

test('invalid or inconsistent deep links fall back to latest completed day', () => {
  for (const query of [
    'from=2026-12-01', 'kind=Day&from=2026-02-30&to=2026-02-30',
    'kind=Week&from=2026-12-10&to=2026-12-16', 'kind=Bad',
    'from=2026-12-17&to=2026-12-14', 'from=2022-12-01&to=2022-12-02',
    'from=2026-12-17&to=2026-12-18', 'prior=false',
  ]) assert.deepEqual(read(query), read(''));
});

test('complete periods, to-date windows and custom navigation', () => {
  assert.deepEqual(read('kind=Quarter').period, ['2026-07-01', '2026-09-30']);
  assert.deepEqual(read('kind=Week').period, ['2026-12-07', '2026-12-13']);
  assert.deepEqual(read('kind=WTD').period, ['2026-12-14', '2026-12-17']);
  assert.deepEqual(adjacent('MTD', ['2024-03-01', '2024-03-31'], -1), ['2024-02-01', '2024-02-29']);
  const custom = read('from=2024-02-29&to=2024-03-01');
  assert.deepEqual(custom.comparison, ['2024-02-27', '2024-02-28']);
  assert.deepEqual(adjacent(custom.kind, custom.period, 1), ['2024-03-02', '2024-03-03']);
});

test('comparison override round trips without stale drill-downs', () => {
  const query = periodQuery('?group=a&category=b&item=c&day=d&keep=y', 'Day', read('').period, true);
  assert.equal(query, '?keep=y&kind=Day&from=2026-12-17&to=2026-12-17&prior=1');
  assert.deepEqual(read(query).comparison, ['2026-12-16', '2026-12-16']);
  assert.deepEqual(read('').comparison, ['2025-12-18', '2025-12-18']);
});
