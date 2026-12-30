import { register } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';

register(`data:text/javascript,${encodeURIComponent(`
  export function resolve(id, context, next) {
    return next(id === './review' ? './review.ts' : id, context);
  }
`)}`);
const { insightNotes, laborCostSalesNote, bookingNotes, readInsight } = await import('../app/lib/review-insights.ts');

const period = ['2026-11-23', '2026-11-29'];
const comparison = ['2025-11-24', '2025-11-30'];
const day = { net: 10000, groups: { Cafe: 10000 }, prize: 0, deductions: 0, labor: null, hours: null };
function spanDays([start, end]) {
  const days = {};
  for (let t = Date.parse(start); t <= Date.parse(end); t += 86400000)
    days[new Date(t).toISOString().slice(0, 10)] = day;
  return days;
}
const review = {
  start: comparison[0],
  through: period[1],
  days: { ...spanDays(comparison), ...spanDays(period) },
  insights: {
    week: {
      period, comparison, coverage: 'complete',
      facts: [
        { code: 'streak', count: 3, direction: 'down', group: null },
        { code: 'record', scope: 'since', since: '2026-06-01' },
        { code: 'weekday_count', weekday: 5, now: 4, then: 5, averageCents: 3212100 },
        { code: 'holiday', now: ['Thanksgiving Day'], then: [] },
        { code: 'mix', group: 'Bar', share: 24, shareThen: 21 },
        { code: 'traffic_food', gamesNow: 120, gamesThen: 100, foodNow: 800000, foodThen: 760000 },
      ],
    },
  },
};

test('insights render only for the exact completed period, comparison and coverage', () => {
  const notes = insightNotes(review, 'Week', period, comparison);
  assert.equal(notes.lead.length, 2);
  assert.match(notes.lead[0], /Net sales down vs last year for 3 weeks/);
  assert.match(notes.lead[1], /Highest week net sales since 2026-06-01/);
  assert.match(notes.more.join(' '), /4 Saturdays vs 5 in the comparison/);
  assert.match(notes.more.join(' '), /Average Saturday sales \$32,121.00 for context; this is not a measured loss/);
  assert.match(notes.more.join(' '), /Thanksgiving Day/);
  assert.match(notes.more.join(' '), /Bowling games 120 vs 100; Cafe sales/);
  assert.doesNotMatch([...notes.lead, ...notes.more].join(' '), /because|caused|due to|measured loss of/i);
  assert.deepEqual(insightNotes(review, 'Week', period, ['2025-11-17', '2025-11-23']), { lead: [], more: [] });
  assert.deepEqual(insightNotes(review, 'Day', period, comparison), { lead: [], more: [] });
  assert.deepEqual(insightNotes({}, 'Week', period, comparison), { lead: [], more: [] });
  const partial = { ...review, insights: { week: { ...review.insights.week, coverage: 'partial' } } };
  assert.equal(readInsight(partial, 'Week', period, comparison), null);
  const dirty = { ...review, insights: { week: { ...review.insights.week, facts: [{ code: 'holiday', now: ['PRIVATE'], then: [] }] } } };
  assert.equal(readInsight(dirty, 'Week', period, comparison), null);
  const missing = { ...review, days: spanDays(period) };
  assert.equal(readInsight(missing, 'Week', period, comparison), null);
});

test('labor note states cost vs matched sales without causal wording', () => {
  const now = { covered: 7, days: 7, labor: 280000, matched: 1000000, pct: 28 };
  const then = { covered: 7, days: 7, labor: 250000, matched: 1000000, pct: 25 };
  const note = laborCostSalesNote(now, then);
  assert.match(note, /Labor cost \$2,800.00 on matched sales \$10,000.00 \(28.0%\)/);
  assert.match(note, /Comparison cost \$2,500.00 on matched sales \$10,000.00 \(25.0%\)/);
  assert.match(note, /share rose 3.0 points/);
  assert.doesNotMatch(note, /because|caused|due to/i);
  assert.match(laborCostSalesNote({ ...now, covered: 5 }, then), /5\/7 days/);
});

test('bookings distinguish deposit per party from average payment', () => {
  const notes = bookingNotes({
    month: '2027-01', asOf: '2026-12-17', events: 2, deposits: 30000, payments: 3,
    previous: 2, previousDeposits: 20000, previousPayments: 2,
  });
  assert.match(notes[0], /2 parties · 3 payments · \$300.00 deposits/);
  assert.match(notes[1], /average deposit per party \$150.00/);
  assert.match(notes[1], /average payment \$100.00/);
  assert.match(notes[2], /average deposit per party \$100.00/);
  assert.match(notes[2], /average payment \$100.00/);
  const older = bookingNotes({
    month: '2027-01', asOf: '2026-12-17', events: 2, deposits: 30000,
    previous: 2, previousDeposits: 20000,
  });
  assert.match(older.join(' '), /average deposit per party \$150.00/);
  assert.match(older.join(' '), /average payment withheld/);
  assert.doesNotMatch(older.join(' '), /average payment \$/);
});
