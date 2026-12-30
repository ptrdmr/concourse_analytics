'use client';

import { bannerChange } from '@/components/bannerChange';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { Nav } from '@/components/Nav';
import { InfoTip } from '@/components/InfoTip';
import { ReviewPeriod, useReviewPeriod } from '@/components/ReviewPeriod';
import { useDataContext } from '@/context/DataContext';
import { useSummary, useTransactions } from '@/hooks/useTransactions';
import { activities, bowlingDays, bowlingPeriod, bowlingWeeks, isoWeek } from '@/lib/bowling-activity';
import { nonRevenueMap } from '@/lib/departments';
import { delta, magnitude, type Review } from '@/lib/review';
import { latestDay, periodQuery } from '@/lib/review-period';
import reviewConfig from '../../config/daily_review.json';

const bowling = reviewConfig.bowling;

const Seasonality = dynamic(() =>
  import('@/components/dashboard/SeasonalityChart').then(module => module.SeasonalityChart),
  { loading: () => <p role="status">Loading weekly chart…</p> });
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (cents: number) => usd.format(cents / 100);
const units = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const signed = (n: number, format = money) => (n > 0 ? '+' : '') + format(n);
const link = 'underline underline-offset-4 hover:text-accent';
const loading = <p role="status">Checking bowling activity…</p>;

function BowlingReview({ review }: { review: Review }) {
  const { period, comparison, kind, prior } = useReviewPeriod(review);
  const { raw, loading: fetching } = useTransactions();
  const { summary, loading: pending } = useSummary();
  const { setDataSummary } = useDataContext();
  const [showWeeks, setShowWeeks] = useState(false);
  const days = useMemo(() => summary && bowlingDays(review, raw, summary.generatedAt,
    nonRevenueMap(summary), bowling), [summary, review, raw]);
  const end = period[1];
  const weeks = useMemo(() => showWeeks && days ? bowlingWeeks(days, end) : null,
    [showWeeks, days, end]);
  const now = days && bowlingPeriod(days, period, bowling.laneHoursDivisor);
  const unpaired = !prior && (kind === 'Week' || kind === 'WTD') && isoWeek(period[0]).week === 53;
  const then = days && !unpaired ? bowlingPeriod(days, comparison, bowling.laneHoursDivisor) : null;
  const text = now ? `Bowling POS net ${period.join(' to ')}: ${money(now.net)}. ` +
    activities.map((name, i) => `${name}: ${units(now.rows[i].quantity)}`).join('; ') +
    (then ? `. Comparison ${comparison.join(' to ')}: ${money(then.net)}.` : '. No comparison.') : '';
  useEffect(() => { setDataSummary(text); }, [setDataSummary, text]);

  const query = periodQuery('', kind, period, prior);
  const stale = latestDay({ ...review, through: '9999-12-31' }) > review.through;
  const controls = <>
    <ReviewPeriod review={review} />
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="flex items-center gap-2 text-xl font-semibold">Bowling activity
        <InfoTip label="Bowling activity">Net sales and activity counts use verified bowling POS days for the review period. Comparison uses the matching prior span when one exists.</InfoTip>
      </h2>
      <Link className={`${link} text-sm`} href={`/${query}&group=Bowling#departments`}>
        Bowling in business review
      </Link>
    </div>
    {stale && <p role="status" className="rounded-lg bg-amber-500/10 p-3 text-sm">
      Delayed refresh. Last verified POS day: {review.through}.
    </p>}
  </>;
  if (pending || fetching || !now) return <div className="space-y-5">
    {controls}
    {pending || fetching ? loading : <p role="alert">
      Bowling detail is missing or does not match this review. Refresh or select another period.
    </p>}
  </div>;

  const contributions = now.rows.map(({ name, cents }, i) => ({
    name, now: cents, then: then?.rows[i].cents ?? 0,
  })).sort(then ? magnitude : (a, b) => b.now - a.now);
  const dates = `from=${period[0]}&to=${end}&dept=Bowling`;
  return <div className="space-y-5 tabular-nums">
    {controls}
    <section className="rounded-2xl bg-review-banner p-6 text-white sm:p-8">
      <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.15em] text-blue-100">Bowling net sales
        <InfoTip label="Bowling net sales">Sum of verified bowling POS net sales for the selected dates, including other bowling items and adjustments.</InfoTip>
      </h3>
      <div className="my-2 text-3xl font-semibold tracking-tight sm:text-5xl">{money(now.net)}</div>
      <p className="text-sm text-blue-50">
        {then ? <>
          <strong className={bannerChange(now.net - then.net)}>{signed(now.net - then.net)}
            {then.net > 0 && ` (${((now.net - then.net) * 100 / then.net).toFixed(1)}%)`}
          </strong> vs {money(then.net)}
        </> : unpaired ? 'No matching ISO week 53 last year. Choose Prior period to compare.'
          : 'Comparison unavailable for these dates.'}
      </p>
      <dl className="mt-6 grid grid-cols-2 gap-5 border-t border-white/20 pt-5 sm:grid-cols-4">
        {activities.map((name, i) => <div key={name}>
          <dt className="flex items-center gap-1 text-sm text-blue-100">{name}
            <InfoTip label={name}>{name === 'Games' ? 'Quantity from Game Bowling items.' : name === 'Lane hours' ? `Time Bowling quantity divided by ${bowling.laneHoursDivisor}.` : name === 'Rental shoes' ? 'Quantity of rental shoe items.' : 'Online lane reservation quantities, not guest counts.'}</InfoTip>
          </dt>
          <dd className="text-2xl font-semibold">{units(now.rows[i].quantity)}</dd>
          {then && <dd className="text-sm text-blue-50">
            <span className={bannerChange(now.rows[i].quantity - then.rows[i].quantity)}>{signed(now.rows[i].quantity - then.rows[i].quantity, units)}</span> vs {units(then.rows[i].quantity)}
          </dd>}
        </div>)}
      </dl>
    </section>
    <section className="overflow-x-auto rounded-2xl border border-border bg-card p-4 sm:p-6">
      <table className="w-full text-right text-xs sm:text-sm">
        <caption className="pb-4 text-left text-lg font-semibold">
          <span className="inline-flex items-center gap-2">
            {then ? 'Contributions to net sales change' : 'Net sales breakdown'}
            <InfoTip label="Net sales breakdown">Games, lane hours, shoes, online units, other bowling, and adjustments. Dollar amounts are POS net sales, not the activity counts above.</InfoTip>
          </span>
        </caption>
        <thead className="text-secondary"><tr>
          <th className="pb-2 text-left">Activity</th><th>Sales</th>
          {then && <><th>Comparison</th><th>Change</th></>}
        </tr></thead>
        <tbody>{contributions.map(row => <tr key={row.name} className="border-t border-border">
          <th scope="row" className="py-3 pr-2 text-left font-medium">{row.name}</th>
          <td>{money(row.now)}</td>
          {then && <>
            <td className="pl-3 text-secondary">{money(row.then)}</td>
            <td className="pl-3 font-semibold">{signed(delta(row))}</td>
          </>}
        </tr>)}</tbody>
      </table>
      <p className="mt-3 text-xs text-secondary">
        POS through {review.through}.
      </p>
      <nav aria-label="Bowling evidence" className="mt-4 flex flex-wrap gap-5 text-sm">
        <Link className={link} href={`/explorer?${dates}`}>Selected POS items</Link>
        <Link className={link} href={`/dayparts?${dates}`}>Hourly activity</Link>
        {then && <Link className={link}
          href={`/explorer?from=${comparison[0]}&to=${comparison[1]}&dept=Bowling`}>Comparison POS items</Link>}
      </nav>
    </section>
    <button className={`${link} text-sm`} aria-expanded={showWeeks}
      onClick={() => setShowWeeks(!showWeeks)}>{showWeeks ? 'Hide' : 'Show'} weekly seasonality</button>
    {weeks && (weeks.years.length ? <Seasonality key={weeks.years.join()} data={weeks} />
      : <p>No complete weeks available through {end}.</p>)}
  </div>;
}

export default function BowlingPage() {
  const [review, setReview] = useState<Review | null>();
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    fetch('/data/business_review.json', { signal: controller.signal, cache: 'no-cache' })
      .then(response => response.ok ? response.json() : null)
      .then(data => setReview(data?.version === 1 && data.days?.[data.through] && data.labels ? data : null))
      .catch(() => setReview(null))
      .finally(() => clearTimeout(timeout));
    return () => { clearTimeout(timeout); controller.abort(); };
  }, []);
  return <>
    <Nav />
    <main className="mx-auto max-w-6xl px-4 py-6 pb-24 sm:px-6 sm:py-8">
      <Suspense fallback={loading}>
        {review ? <BowlingReview review={review} /> : review === null ?
          <p role="alert">Review unavailable. <a className={link} href="">Retry</a></p> : loading}
      </Suspense>
    </main>
  </>;
}
