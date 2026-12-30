import { bounds, compare, kinds, shift, type Kind, type Review, type Span } from './review';

const pacific = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit',
  day: '2-digit', hour: '2-digit', hourCycle: 'h23',
});

export function latestDay(review: Review, now = new Date()) {
  const parts = Object.fromEntries(pacific.formatToParts(now).map(p => [p.type, p.value]));
  const completed = shift(`${parts.year}-${parts.month}-${parts.day}`, +parts.hour < 4 ? -2 : -1);
  return completed < review.through ? completed : review.through;
}

export function validRange([a, b]: Span, start: string, latest: string) {
  return start <= a && a <= b && b <= latest &&
    [a, b].every(s => /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && shift(s, 0) === s);
}

export function preset(kind: Kind, anchor: string, latest: string): Span {
  const span = bounds(kind, anchor);
  return span[1] > latest ? bounds(kind, shift(span[0], -1)) : span;
}

export function readPeriod(review: Review, query: Pick<URLSearchParams, 'get'>, latest = latestDay(review)) {
  const from = query.get('from'), to = query.get('to');
  const requested = query.get('kind');
  const kind = kinds.find(k => k === requested) ??
    (!requested && from && to && from !== to ? 'Custom' : 'Day');
  const period: Span = from === null && to === null
    ? preset(kind, latest, latest)
    : [from ?? '', to ?? ''];
  if ((requested !== null && requested !== kind) ||
      !validRange(period, review.start, latest) ||
      (kind !== 'Custom' && bounds(kind, period[1]).some((s, i) => s !== period[i]))) {
    const fallback: Span = [latest, latest];
    return { kind: 'Day' as const, period: fallback, comparison: compare('Day', fallback), prior: false };
  }
  const prior = kind === 'Custom' || query.get('prior') === '1';
  return { kind, period, comparison: compare(kind, period, prior), prior };
}

export function adjacent(kind: Kind, [a, b]: Span, direction: -1 | 1): Span {
  if (kind === 'Custom') {
    const days = (Date.parse(b) - Date.parse(a)) / 86400000 + 1;
    return [shift(a, days * direction), shift(b, days * direction)];
  }
  if (kind === 'WTD') return bounds(kind, shift(b, direction * 7));
  if (kind === 'MTD' || kind === 'YTD') {
    const date = new Date(b);
    const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() +
      direction * (kind === 'YTD' ? 12 : 1), 1));
    const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0));
    target.setUTCDate(Math.min(date.getUTCDate(), last.getUTCDate()));
    return bounds(kind, target.toISOString().slice(0, 10));
  }
  return bounds(kind, direction === -1 ? shift(a, -1) : shift(b, 1));
}

export function periodQuery(search: string, kind: Kind, [from, to]: Span, prior: boolean) {
  const query = new URLSearchParams(search);
  for (const key of ['group', 'category', 'item', 'day']) query.delete(key);
  query.set('kind', kind);
  query.set('from', from);
  query.set('to', to);
  if (prior && kind !== 'Custom') query.set('prior', '1');
  else query.delete('prior');
  return `?${query}`;
}
