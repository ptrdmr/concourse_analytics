'use client';

import { bannerChange } from '@/components/bannerChange';
import { InfoTip } from './InfoTip';
import Link from 'next/link';
import { Fragment, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowUpRight, ChevronDown, CalendarDays, Clock3 } from 'lucide-react';
import { useDataContext } from '@/context/DataContext';
import { bounds, delta, reconcile, rollup, type Amount, type Review } from '@/lib/review';
import { latestDay, periodQuery } from '@/lib/review-period';
import {
  adjustmentExplorer, collectionHref, contributionNotes, managerHref, materialDrivers, paceHref,
} from '@/lib/review-detail';
import { bookingNotes, insightNotes, laborCostSalesNote } from '@/lib/review-insights';
import { ReviewPeriod, useReviewPeriod } from './ReviewPeriod';
import { ReviewDetail } from './ReviewDetail';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (n: number) => currency.format(n / 100);
const signed = (n: number) => (n > 0 ? '+' : '') + money(n);
const change = (r: Amount) =>
  r.then > 0 ? `${delta(r) > 0 ? '+' : ''}${((100 * delta(r)) / r.then).toFixed(1)}%` : '—';
const tone = (n: number) =>
  n > 0
    ? 'text-emerald-700 [.dark_&]:text-emerald-400'
    : n < 0
      ? 'text-rose-700 [.dark_&]:text-rose-400'
      : 'text-secondary';
const card = 'rounded-2xl border border-border bg-card p-5';
const grid =
  'grid grid-cols-[1.2fr_1fr_1fr_16px] sm:grid-cols-[1fr_1fr_1fr_1fr_0.7fr_20px] items-center gap-1 sm:gap-4 text-right';
const link = 'inline-flex items-center gap-1 underline underline-offset-4 hover:text-accent';

export function BusinessReview({ review }: { review: Review }) {
  const { period, comparison, kind, prior } = useReviewPeriod(review);
  const selected = useSearchParams().get('group');
  const { setDataSummary } = useDataContext();
  const now = rollup(review, period);
  const then = rollup(review, comparison);
  const comparable = !!then;
  const summary = now
    ? `Dashboard: Business Overview\nPOS net ${period.join(' to ')}: ${money(now.net)}. ${then ? `Comparison ${comparison.join(' to ')}: ${money(then.net)}.` : 'No comparison available.'}`
    : '';
  useEffect(() => {
    setDataSummary(summary);
  }, [summary, setDataSummary]);
  if (!now)
    return (
      <>
        <ReviewPeriod review={review} />
        <p role="alert">Sales coverage incomplete. Select a different period.</p>
      </>
    );
  const rows = Array.from(
    new Set([
      ...Object.values(review.labels),
      ...Object.keys(now.groups),
      ...Object.keys(then?.groups ?? {}),
    ]),
  ).map((name) => ({ name, now: now.groups[name] ?? 0, then: then?.groups[name] ?? 0 }));
  const total = { name: 'Net sales', now: now.net, then: then?.net ?? 0 };
  const valid = now.valid && (!then || then.valid) && reconcile(rows, total);
  const leads = valid
    ? materialDrivers(rows, total, {
        kind: 'contribution',
        source: 'POS',
        period,
        comparison,
        coverage: comparable ? 'complete' : 'partial',
      })
    : [];
  const query = periodQuery('', kind, period, prior);
  const target = (name: string) => `${query}&group=${encodeURIComponent(name)}`;
  const dates = `from=${period[0]}&to=${period[1]}`;
  const adjustment = review.adjustments || '[Adjustments & Refunds]';
  const limits = review.thresholds?.[kind.toLowerCase()];
  const warnings: { text: string; href: string; extra?: { text: string; href: string } }[] = [];
  if (limits) {
    if (valid && then && !prior)
      for (const r of rows) {
        if (
          ['Cafe', 'Bar', 'Bowling'].includes(r.name) &&
          r.then >= limits.deptDropMinLyCents &&
          -delta(r) * 100 >= limits.deptDropPct * r.then
        )
          warnings.push({
            text: `${r.name} fell ${money(-delta(r))} (${change(r)})`,
            href: target(r.name) + '#departments',
          });
      }
    if (
      now.covered === now.days &&
      review.laborSource === 'report' &&
      now.pct != null &&
      now.pct > limits.laborPctHigh
    )
      warnings.push({ text: `Labor exceeded ${limits.laborPctHigh}% of sales`, href: '#labor' });
    if (now.deductions >= limits.refundsCents)
      warnings.push({
        text: `Adjustments and refunds: ${money(now.deductions)}`,
        href: managerHref('/tickets', period, { refunds: '1' }),
        extra: { text: 'Adjustment items', href: adjustmentExplorer(period, comparison, comparable, adjustment) },
      });
  }
  const stale = latestDay({ ...review, through: '9999-12-31' }) > review.through;
  const pace = review.pace;
  const missing = now.covered !== now.days;
  const insights = insightNotes(review, kind, period, comparison);
  const bookings = bookingNotes(pace);
  return (
    <div className="space-y-5 tabular-nums">
      <ReviewPeriod review={review} />
      {(stale || !valid || !then || missing || review.laborSource === 'estimated') && (
        <aside role="status" className="rounded-lg bg-amber-500/10 px-4 py-3 text-sm">
          {stale && `Delayed refresh. Last verified POS day: ${review.through}. `}
          {!valid && 'Department totals do not reconcile. Breakdown withheld. '}
          {!then && 'Comparison unavailable for these dates. '}
          {missing && `Labor coverage: ${now.covered}/${now.days} days. Only matched days included. `}
          {review.laborSource === 'estimated' && 'Labor is estimated.'}
        </aside>
      )}
      <section className="grid gap-6 rounded-2xl bg-review-banner p-6 text-white sm:p-8 md:grid-cols-[1fr_1.1fr]">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-[.15em] text-blue-100">
            Net sales <InfoTip label="Net sales">Sales for the review dates, excluding league prize funds. The change is current sales minus comparison sales. The percentage uses comparison sales as its starting point.</InfoTip>
          </h2>
          <div className="my-2 text-3xl font-semibold tracking-tight sm:text-5xl">{money(now.net)}</div>
          {then && (
            <p className="text-sm text-blue-50">
              <strong className={bannerChange(delta(total))}>
                {signed(delta(total))} {then.net > 0 && `(${change(total)})`}
              </strong>{' '}
              vs {money(then.net)}
            </p>
          )}
          <p className="mt-4 text-sm">
            Labor {now.covered ? money(now.labor) : 'unavailable'}{' '}
            {now.pct != null && ` · ${now.pct.toFixed(1)}% of matched sales`}
            <InfoTip label="Matched sales">Labor cost is divided by sales on dates with labor records. When coverage is incomplete, that sales figure can differ from the headline total.</InfoTip>
          </p>
        </div>
        <div className="flex flex-col justify-center border-t border-white/20 pt-4 md:border-l md:border-t-0 md:pl-7 md:pt-0">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-[.15em] text-blue-100">
            What changed <InfoTip label="What changed">These departments contributed large dollar changes. A gain in one can offset a decline in another. Select a name to investigate.</InfoTip>
          </h2>
          {leads.length > 0 ? (
            <p className="text-lg leading-relaxed">
              {contributionNotes(leads).map((note) => (
                <Fragment key={note.name}>
                  {note.prefix && ` ${note.prefix}`}
                  <Link
                    href={target(note.name) + '#departments'}
                    className="underline decoration-white/50 underline-offset-4"
                  >
                    {note.name}
                  </Link>
                  {' '}<span className={bannerChange(note.cents)}>{signed(note.cents)}</span>.
                </Fragment>
              ))}
            </p>
          ) : (
            <p>
              {!valid || !then
                ? 'No verified breakdown for this comparison.'
                : 'No department movement for these dates.'}
            </p>
          )}
          {insights.lead.length > 0 && (
            <p className="mt-2 text-sm leading-relaxed text-blue-50">{insights.lead.join(' ')}</p>
          )}
          {insights.more.length > 0 && (
            <details className="mt-2 text-sm text-blue-50">
              <summary className="cursor-pointer">More context</summary>
              <p className="mt-1 leading-relaxed">{insights.more.join(' ')}</p>
            </details>
          )}
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {(['WTD', 'MTD', 'YTD'] as const).map((k) => {
              const span = bounds(k, period[1]),
                value = rollup(review, span);
              return (
                value && (
                  <Link key={k} href={periodQuery('', k, span, false)} className="hover:underline">
                    <span className="mr-1 text-xs text-blue-100">{k}</span>
                    {money(value.net)}
                  </Link>
                )
              );
            })}
          </div>
        </div>
      </section>
      {warnings.length > 0 && (
        <section className="rounded-xl border border-amber-500/40 px-5 py-3 text-sm">
          <h2 className="font-semibold">Needs attention</h2>
          {warnings.map((w) => (
            <div key={w.text} className="flex flex-wrap gap-x-4 gap-y-1">
              <Link className={link} href={w.href}>
                {w.text}
                <ArrowUpRight size={14} />
              </Link>
              {w.extra && (
                <Link className={link} href={w.extra.href}>
                  {w.extra.text}
                  <ArrowUpRight size={14} />
                </Link>
              )}
            </div>
          ))}
        </section>
      )}
      {valid && (
        <section id="departments" className="scroll-mt-20 rounded-2xl border border-border bg-card">
          <div className="flex items-center justify-between p-4 sm:px-6">
            <h2 className="text-lg font-semibold">Departments <InfoTip label="Departments">Open a department to see what contributed to its change. Dollar changes show the impact on total sales; percentages show the change relative to that department’s starting sales.</InfoTip></h2>
            <Link
              className={`${link} text-sm`}
              href={`/compare?aFrom=${period[0]}&aTo=${period[1]}&bFrom=${comparison[0]}&bTo=${comparison[1]}`}
            >
              Compare <ArrowUpRight size={14} />
            </Link>
          </div>
          <div className={`${grid} px-3 pb-2 text-xs text-secondary sm:px-6`}>
            <span className="text-left">Select to explore</span>
            <span>Sales</span>
            <span className="hidden sm:block">Comparison</span>
            <span>Change</span>
            <span className="hidden sm:block">Change %</span>
          </div>
          {rows.map((row) => {
            const open = selected === row.name;
            return (
              <Fragment key={row.name}>
                <Link
                  href={open ? query : target(row.name)}
                  scroll={false}
                  aria-expanded={open}
                  className={`${grid} border-t border-border px-3 py-3 text-xs hover:bg-card-hover sm:px-6 sm:text-sm ${open ? 'bg-card-hover' : ''}`}
                >
                  <strong className="text-left">{row.name}</strong>
                  <span>{money(row.now)}</span>
                  <span className="hidden text-secondary sm:block">{then ? money(row.then) : '—'}</span>
                  <span className={tone(then ? delta(row) : 0)}>{then ? signed(delta(row)) : '—'}</span>
                  <span className={`hidden sm:block ${tone(then ? delta(row) : 0)}`}>
                    {then ? change(row) : '—'}
                  </span>
                  <ChevronDown size={16} className={open ? 'rotate-180' : ''} />
                </Link>
                {open && (
                  <div className="p-2 sm:px-5 sm:pb-5">
                    {row.now === 0 && row.then === 0 ? (
                      <p className="p-3 text-sm">No net sales for this selection.</p>
                    ) : (
                      <>
                        <ReviewDetail
                          {...{ review, period, comparison, comparable }}
                          group={row.name}
                          parent={row}
                        />
                        {row.name === 'Bowling' && (
                          <p className="px-3 pt-2 text-sm">
                            <Link className={link} href={`/bowling${query}`}>
                              Bowling activity <ArrowUpRight size={14} />
                            </Link>
                          </p>
                        )}
                        {row.name === 'Leagues' && (
                          <p className="px-3 pt-2 text-sm">
                            <Link className={link} href={collectionHref('/leagues', period, comparison, kind, prior)}>
                              League collections <ArrowUpRight size={14} />
                            </Link>
                          </p>
                        )}
                      </>
                    )}
                  </div>
                )}
              </Fragment>
            );
          })}
          <p className="border-t border-border px-4 py-3 text-xs text-secondary sm:px-6">
            POS through {review.through} ·{' '}
            <Link href={collectionHref('/leagues', period, comparison, kind, prior)} className="underline">
              League prize funds {money(now.prize)}
            </Link>{' '}
            excluded from sales.
          </p>
        </section>
      )}
      <div className="grid gap-5 text-sm sm:grid-cols-2">
        <section id="labor" className={`${card} scroll-mt-20 space-y-2`}>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Clock3 size={17} /> Labor &amp; productivity
            <InfoTip label="Sales per labor hour">Sales on dates with labor records divided by total labor hours on those dates. This measures the whole venue, not individual performance.</InfoTip>
          </h2>
          <p>
            {now.covered && now.hours != null ? `${now.hours.toFixed(1)} hours` : 'Hours unavailable'} ·{' '}
            {now.productivity != null
              ? `${money(now.productivity)} sales per hour`
              : 'Productivity unavailable'}
          </p>
          <p>{laborCostSalesNote(now, then)}</p>
          <p className="text-xs text-secondary">
            7shifts through {review.laborThrough ?? 'unknown'} · {review.laborSource}
          </p>
          <Link href={`/dayparts?${dates}`} className={link}>
            Time of Day <ArrowUpRight size={14} />
          </Link>
        </section>
        <section className={`${card} space-y-2`}>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <CalendarDays size={17} /> Bookings ahead
            <InfoTip label="Bookings ahead">This is a snapshot of future events on the books as of the date shown. Changing the sales period does not move the booking snapshot.</InfoTip>
          </h2>
          {pace && <p>{pace.month} events</p>}
          {bookings.map((note) => (
            <p key={note}>{note}</p>
          ))}
          {pace && (
            <p className="text-xs text-secondary">
              As of {pace.asOf} · Independent of the sales period
            </p>
          )}
          <Link href={pace ? paceHref(pace.month) : '/reservations?view=pace'} className={link}>
            Review reservations <ArrowUpRight size={14} />
          </Link>
        </section>
      </div>
      <nav aria-label="Tools" className="flex flex-wrap gap-5 pb-12 text-sm">
        {[
          ['Bowling activity', `/bowling${query}`],
          ['Leagues', collectionHref('/leagues', period, comparison, kind, prior)],
          ['Payments', collectionHref('/payments', period, comparison, kind, prior)],
          ['Employees', managerHref('/employees', period)],
          ['Tickets', managerHref('/tickets', period)],
          ['Gratuity', '/gratuity'],
        ].map(([name, href]) => (
          <Link className={link} key={name} href={href}>
            {name}
            <ArrowUpRight size={14} />
          </Link>
        ))}
      </nav>
    </div>
  );
}
