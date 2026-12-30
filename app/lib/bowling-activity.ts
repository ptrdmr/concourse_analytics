import type { Transaction } from '../types';
import { bounds, rollup, shift, type Review, type Span } from './review';

type Config = (typeof import('../../config/daily_review.json'))['bowling'];
export const activities = ['Games', 'Lane hours', 'Rental shoes', 'Online units'] as const;
const buckets = [...activities, 'Other bowling', 'Adjustments & refunds'] as const;
function empty() {
  return { net: 0, rows: buckets.map(name => ({ name, cents: 0, quantity: 0 })) };
}
type Daily = Map<string, ReturnType<typeof empty>>;

// Keep minutes unrounded until the entire selection has been summed.
export function bowlingDays(review: Review, raw: Transaction[], generated: string | undefined,
  held: Record<string, string>, config: Config): Daily | null {
  if (!generated || generated !== review.generated || !raw.length ||
      review.labels.Bowling !== 'Bowling' || Object.hasOwn(held, 'Bowling')) return null;
  const groups = [config.gamesSubdepartments, config.laneHoursSubdepartments,
    config.shoesSubdepartments, config.onlineSubdepartments];
  const days: Daily = new Map();
  for (const tx of raw) {
    if (tx.date < review.start || tx.date > review.through) continue;
    if (tx.department !== 'Bowling') continue;
    const day = days.get(tx.date) ?? empty();
    const cents = Math.round(tx.revenue * 100);
    if (!Number.isFinite(tx.revenue) || Math.abs(tx.revenue * 100 - cents) > 1e-5 ||
        !Number.isSafeInteger(cents) || !Number.isFinite(tx.quantity)) return null;
    const index = groups.findIndex(subs => subs.includes(tx.subdepartment));
    if (index >= 0) day.rows[index].quantity += tx.quantity;
    const adjustment = tx.name === (review.adjustments ?? '[Adjustments & Refunds]');
    day.rows[adjustment ? 5 : index < 0 ? 4 : index].cents += cents;
    day.net += cents;
    days.set(tx.date, day);
  }
  // A matching period total can hide stale dates with offsetting errors.
  if (!days.size) return null;
  // Published zero days (including closures) count toward full weeks and YTD.
  // Only dates explicitly covered by the review can supply a zero.
  const verified: Daily = new Map();
  for (const date of Object.keys(review.days)) {
    const day = days.get(date) ?? empty();
    const expected = rollup(review, [date, date]);
    if (expected?.valid && expected.groups.Bowling === day.net) verified.set(date, day);
  }
  return verified;
}

export function bowlingPeriod(days: Daily, [start, end]: Span, divisor: number) {
  if (start > end || !(divisor > 0)) return null;
  const total = empty();
  for (let date = start; date <= end; date = shift(date, 1)) {
    const day = days.get(date);
    if (!day) return null;
    total.net += day.net;
    day.rows.forEach((row, i) => {
      total.rows[i].cents += row.cents;
      total.rows[i].quantity += row.quantity;
    });
  }
  total.rows[1].quantity /= divisor;
  return total;
}

export function isoWeek(monday: string) {
  const year = Number(shift(monday, 3).slice(0, 4));
  const first = bounds('Week', `${year}-01-04`)[0];
  return { year, week: 1 + (Date.parse(monday) - Date.parse(first)) / 604800000 };
}

export function bowlingWeeks(days: Daily, through: string) {
  const weeks: Record<number, { week: number; revenue: number }[]> = {};
  for (const date of days.keys()) {
    if (new Date(date).getUTCDay() !== 1 || shift(date, 6) > through) continue;
    let cents = 0;
    for (let i = 0; i < 7; i++) cents += days.get(shift(date, i))?.net ?? NaN;
    if (!Number.isSafeInteger(cents)) continue;
    const { year, week } = isoWeek(date);
    (weeks[year] ??= []).push({ week, revenue: cents / 100 });
  }
  return { byYearWeek: weeks, years: Object.keys(weeks).map(Number) };
}
