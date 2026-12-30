'use client';

import { useSearchParams } from 'next/navigation';
import { InfoTip } from './InfoTip';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { type Kind, type Review, type Span } from '../lib/review';
import { adjacent, latestDay, periodQuery, preset, readPeriod, validRange } from '../lib/review-period';

export function useReviewPeriod(review: Review) {
  return readPeriod(review, useSearchParams());
}

const date = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});
function label([from, to]: Span) {
  return from === to ? date.format(new Date(from)) : date.formatRange(new Date(from), new Date(to));
}

const control = 'h-10 min-w-0 rounded-lg border border-border bg-card px-2 text-sm text-foreground hover:border-accent focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50';
const names = { WTD: 'Week to date', MTD: 'Month to date', YTD: 'Year to date' };
const menu: Kind[] = ['WTD', 'MTD', 'YTD', 'Day', 'Week', 'Month', 'Quarter', 'Year', 'Custom'];

export function ReviewPeriod({ review }: { review: Review }) {
  const { kind, period, comparison, prior } = useReviewPeriod(review);
  const latest = latestDay(review);
  const valid = (span: Span) => validRange(span, review.start, latest);
  const previous = adjacent(kind, period, -1);
  const next = adjacent(kind, period, 1);

  function select(span: Span, mode = kind, override = prior && kind !== 'Custom') {
    if (!valid(span)) return;
    const url = periodQuery(window.location.search, mode, span, override);
    if (url !== window.location.search) window.history.pushState(null, '', url);
  }

  return (
    <section aria-labelledby="review-title" className="mb-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 id="review-title" className="text-left text-2xl font-semibold tracking-tight sm:text-3xl">Business review <InfoTip label="Review dates">Choose a time frame and an end date, then choose what to compare it with. Check the two date ranges below before interpreting a change. WTD, MTD and YTD mean week, month and year to date.</InfoTip></h1>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="flex w-full items-center gap-1 sm:w-auto">
            <button type="button" aria-label="Previous period" disabled={!valid(previous)}
              className={control} onClick={() => select(previous)}>
              <ChevronLeft className="size-4" aria-hidden />
            </button>
            <select aria-label="Review period" className={`${control} flex-1`} value={kind}
              onChange={event => {
                const mode = event.target.value as Kind;
                select(mode === 'Custom' ? period : preset(mode, latest, latest), mode);
              }}>
              {menu.map(mode => (
                <option key={mode} value={mode} disabled={!valid(preset(mode, latest, latest))}>
                  {mode === 'WTD' || mode === 'MTD' || mode === 'YTD' ? names[mode] : mode}
                </option>
              ))}
            </select>
            <button type="button" aria-label="Next period" disabled={!valid(next)}
              className={control} onClick={() => select(next)}>
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>
          {kind !== 'Custom' && (
            <input type="date" aria-label="Date in review period" className={`${control} flex-1 sm:flex-none`}
              min={review.start} max={latest} value={period[1]}
              onChange={event => {
                const day = event.target.value;
                if (valid([day, day])) select(preset(kind, day, latest));
              }} />
          )}
          <select aria-label="Compare with" className={`${control} flex-1 sm:flex-none`}
            disabled={kind === 'Custom'} value={prior ? 'prior' : 'year'}
            onChange={event => select(period, kind, event.target.value === 'prior')}>
            <option value="year">{kind === 'Day' ? 'Same weekday LY' : 'Last year'}</option>
            <option value="prior">Prior period</option>
          </select>
        </div>
      </div>
      {kind === 'Custom' && (
        <form key={period.join('/')} className="grid grid-cols-2 items-end gap-2 sm:flex sm:justify-end"
          onSubmit={event => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const span: Span = [String(data.get('from')), String(data.get('to'))];
            const end = event.currentTarget.elements.namedItem('to') as HTMLInputElement;
            if (!valid(span)) {
              end.setCustomValidity('End date must be on or after the start date.');
              end.reportValidity();
            } else select(span);
          }}
          onInput={event => {
            (event.currentTarget.elements.namedItem('to') as HTMLInputElement).setCustomValidity('');
          }}>
          {(['from', 'to'] as const).map((name, i) => (
            <label key={name} className="grid min-w-0 gap-1 text-xs text-secondary">
              {i ? 'To' : 'From'}
              <input type="date" required name={name} min={review.start} max={latest}
                className={`${control} w-full`} defaultValue={period[i]} />
            </label>
          ))}
          <button className={`${control} col-span-2 font-medium`}>Apply dates</button>
        </form>
      )}
      <div aria-live="polite" className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-secondary">
        <span>Review: <strong className="font-medium text-foreground">{label(period)}</strong></span>
        <span>Comparison: {label(comparison)}</span>
      </div>
    </section>
  );
}
