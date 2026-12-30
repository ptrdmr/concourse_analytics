import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';
import config from '../config/daily_review.json' with { type: 'json' };

register(`data:text/javascript,${encodeURIComponent(`
  export function resolve(id, context, next) {
    return next(id === './review' ? './review.ts' : id, context);
  }
`)}`);
const { bowlingDays, bowlingPeriod, bowlingWeeks } = await import('../app/lib/bowling-activity.ts');
const { shift } = await import('../app/lib/review.ts');
const start = '2020-12-21', through = '2021-01-03';
const review = { start, through, generated: 'a', labels: { Bowling: 'Bowling' }, days: {} };
const raw = [];
for (let date = start; date <= through; date = shift(date, 1)) {
  review.days[date] = { net: 1350, groups: { Bowling: 1350 } };
  for (const [subdepartment, quantity, revenue] of [
    ['Game Bowling', 2, 5], ['Time Bowling', 91, 3], ['Rental Shoes', 4, 2],
    ['Online Lane Reservations', 1, 2], ['General Income', 1, 2], ['', 0, -0.5],
  ]) raw.push({ date, department: 'Bowling', subdepartment, quantity, revenue,
    name: subdepartment || '[Adjustments & Refunds]' });
  raw.push({ date, department: 'League Prize Fund', subdepartment: 'Game Bowling', quantity: 99, revenue: 999 });
}
const index = (rows = raw, stamp = 'a') => bowlingDays(review, rows, stamp, {}, config.bowling);
const total = days => bowlingPeriod(days, [start, through], config.bowling.laneHoursDivisor);

test('net includes other sales and refunds, activity uses configured quantities', () => {
  const { net, rows } = total(index());
  assert.equal(net, 14 * 1350);
  assert.equal(rows.reduce((sum, row) => sum + row.cents, 0), net);
  assert.deepEqual(rows.map(row => row.quantity), [28, 91 * 14 / 60, 56, 14, 0, 0]);
});

test('stale, missing and offsetting daily mismatches are withheld', () => {
  assert.equal(index(raw, 'b'), null);
  assert.equal(total(index(raw.filter(row => row.date !== start))), null);
  const rows = structuredClone(raw);
  rows[0].revenue++;
  rows.at(-2).revenue--;
  assert.equal(total(index(rows)), null);
  assert.equal(bowlingPeriod(index(), ['2020-12-20', start], 60), null);
});

test('published closure counts toward the period, absent review day does not', () => {
  const copy = structuredClone(review);
  const rows = raw.filter(row => row.date !== start);
  const compute = () => total(bowlingDays(copy, rows, 'a', {}, config.bowling));
  copy.days[start] = { net: 0, groups: { Bowling: 0 } };
  assert.equal(compute().net, 13 * 1350);
  delete copy.days[start];
  assert.equal(compute(), null);
});

test('ISO week 53 stays separate and incomplete weeks are omitted', () => {
  const days = index();
  assert.deepEqual(bowlingWeeks(days, through).byYearWeek[2020], [
    { week: 52, revenue: 94.5 }, { week: 53, revenue: 94.5 },
  ]);
  assert.equal(bowlingWeeks(days, '2021-01-02').byYearWeek[2020].length, 1);
  days.delete(start);
  assert.deepEqual(bowlingWeeks(days, through).byYearWeek[2020], [{ week: 53, revenue: 94.5 }]);
});
