import { register } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(id, context, next) {
    if ((id.startsWith('./') || id.startsWith('../')) && !/\\.(ts|js|json|mjs)$/.test(id)) id += '.ts';
    return next(id, context);
  }
`)}`);

const { rollupEmployee, weekdayHours } = await import('../app/lib/employee-metrics.ts');
const { explainTimedPeak } = await import('../app/lib/intraday.ts');
const { NOT_A_FORECAST, snapshotNotice } = await import('../app/lib/booking-pace.ts');

const blank = {
  tickets: 1, gratuity: 0, serviceChargeVip: 0, serviceChargeParty: 0,
  serviceChargeOther: 0, hours: 0, laborCost: 0, scheduledShifts: 0, lateMinutes: 0, noShow: 0,
};

function profile(days, deptMix, topItems) {
  return { sevenShiftsUserId: null, deptMix, topItems, days };
}

test('a partial window does not reuse all-time mix or truncated item rankings', () => {
  const person = profile({
    '2026-06-01': { ...blank, sales: 10, topItems: [{ name: 'Soup', revenue: 10 }] },
    '2026-07-01': { ...blank, sales: 90 },
  }, { Cafe: 100 }, [{ name: 'Nachos', revenue: 90 }]);
  const windowed = rollupEmployee(person, ['2026-06-01', '2026-06-30'], ['2026-01-01', '2026-07-31'], ['', '']);
  assert.equal(windowed.sales, 10);
  assert.equal(windowed.salesMixScope, 'history');
  assert.deepEqual(windowed.deptMix, {});
  assert.equal(windowed.topItemsScope, 'history');
  assert.deepEqual(windowed.topItems, []);
});

test('daily department and item sales match the selected dates and nothing outside them', () => {
  const person = profile({
    '2026-06-01': { ...blank, sales: 10, deptMix: { Cafe: 10 }, itemSales: { Soup: 10 } },
    '2026-06-02': { ...blank, sales: 5, deptMix: { Bar: 5 }, itemSales: { Beer: 5 } },
    '2026-07-01': { ...blank, sales: 100, deptMix: { Cafe: 100 }, itemSales: { Nachos: 100 } },
  }, { Cafe: 110, Bar: 5 }, [{ name: 'Nachos', revenue: 100 }]);
  const windowed = rollupEmployee(person, ['2026-06-01', '2026-06-30'], ['2026-01-01', '2026-07-31'], ['', '']);
  assert.equal(windowed.salesMixScope, 'window');
  assert.deepEqual(windowed.deptMix, { Cafe: 10, Bar: 5 });
  assert.equal(windowed.topItemsScope, 'window');
  assert.deepEqual(windowed.topItems.map(item => item.name), ['Soup', 'Beer']);
});

test('all-time mix is the window only when every recorded sale is inside it and the totals agree', () => {
  const person = profile({
    '2026-06-01': { ...blank, sales: 60 },
  }, { Cafe: 60 }, [{ name: 'Nachos', revenue: 40 }]);
  const matched = rollupEmployee(person, ['2026-06-01', '2026-06-30'], ['2026-01-01', '2026-06-30'], ['', '']);
  assert.equal(matched.salesMixScope, 'window');
  assert.equal(matched.deptMix.Cafe, 60);
  assert.equal(matched.topItems[0].name, 'Nachos');

  const disagree = profile({
    '2026-06-01': { ...blank, sales: 10, deptMix: { Cafe: 4 } },
    '2026-07-01': { ...blank, sales: 50 },
  }, { Cafe: 100 }, []);
  const rejected = rollupEmployee(disagree, ['2026-06-01', '2026-06-01'], ['2026-01-01', '2026-07-31'], ['', '']);
  assert.equal(rejected.salesMixScope, 'history');
  assert.deepEqual(rejected.deptMix, {});
});

test('hours stay on the weekday they were worked', () => {
  const hours = weekdayHours({
    '2026-06-01': { ...blank, sales: 0, hours: 8, tickets: 40 },
  }, '2026-06-01', '2026-06-07');
  assert.deepEqual(hours, [0, 8, 0, 0, 0, 0, 0]);
});

test('peak staffing is quoted only when coverage matches the same clock time', () => {
  const series = [{
    dayOfWeek: 5,
    dayLabel: 'Fri',
    color: '#000',
    slots: [
      { slot: 10, label: '5:00 AM', quantity: 1, revenue: 10, transactions: 1, avgQuantity: 1, avgRevenue: 10 },
      { slot: 36, label: '6:00 PM', quantity: 4, revenue: 80, transactions: 2, avgQuantity: 4, avgRevenue: 80 },
    ],
  }];
  const matched = explainTimedPeak({
    series, metric: 'revenue', labor: [{ slot: 36, avgHeadcount: 12.5, avgCost: 240 }],
    laborRecordedDays: 4, laborExpectedDays: 4, singleClock: true,
  });
  assert.match(matched.peak, /6:00 PM/);
  assert.match(matched.staffing, /12\.5 people/);
  assert.match(matched.staffing, /Coverage matches timed sales/);
  assert.match(matched.staffing, /not an allocation/);

  const split = explainTimedPeak({
    series, metric: 'revenue', labor: [], laborRecordedDays: 2, laborExpectedDays: 4, singleClock: true,
  });
  assert.match(split.staffing, /does not match/);
  assert.match(split.staffing, /not allocated/);
  assert.doesNotMatch(split.staffing, /people/);

  const manyDays = explainTimedPeak({
    series: [...series, { ...series[0], dayLabel: 'Sat', slots: series[0].slots.map(slot => ({ ...slot, avgRevenue: 1 })) }],
    metric: 'revenue', labor: [{ slot: 36, avgHeadcount: 9, avgCost: 100 }],
    laborRecordedDays: 4, laborExpectedDays: 4, singleClock: false,
  });
  assert.match(manyDays.peak, /Fri 6:00 PM/);
  assert.match(manyDays.staffing, /one weekday or one date/);
  assert.doesNotMatch(manyDays.staffing, /9\.0 people/);
});

test('booking demand is labeled and a saved or old snapshot is flagged', () => {
  assert.match(NOT_A_FORECAST, /Not a forecast/);
  assert.match(NOT_A_FORECAST, /first deposits/);
  assert.match(NOT_A_FORECAST, /projected demand/);
  assert.match(NOT_A_FORECAST, /confirmed attendance/);

  const current = snapshotNotice({
    dbStatus: 'live', dbAsOf: '2026-12-17T18:00:00', paymentsThrough: '2026-12-17', today: '2026-12-18',
  });
  assert.equal(current.stale, false);
  assert.doesNotMatch(current.text, /Stale snapshot/);

  const saved = snapshotNotice({
    dbStatus: 'snapshot', dbAsOf: '2026-12-10T18:00:00', paymentsThrough: '2026-12-17', today: '2026-12-18',
  });
  assert.equal(saved.stale, true);
  assert.match(saved.text, /^Stale snapshot\./);
  assert.match(saved.text, /Saved booking snapshot/);
  assert.match(saved.text, /predate the payment cutoff/);
});
