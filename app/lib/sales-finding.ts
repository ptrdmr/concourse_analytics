import type { Amount, Span } from './review';

type Sale = { name: string; revenue: number };
export const cents = (value: number) => Math.round(value * 100);
export const duration = ([a, b]: Span) => (Date.parse(b) - Date.parse(a)) / 86400000 + 1;

export function validSpan(span: Span) {
  return span[0] <= span[1] && span.every(date =>
    /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date);
}

// Count source days before applying item filters: a missing export is not zero sales.
export function coverage(rows: { date: string }[], ...spans: Span[]) {
  const days = new Set(rows.map(row => row.date));
  return spans.map(span => {
    const expected = duration(span);
    const actual = Array.from(days).filter(date => date >= span[0] && date <= span[1]).length;
    return { actual, expected, complete: validSpan(span) && actual === expected };
  });
}

export function movements(now: Sale[], then: Sale[]): Amount[] {
  const map = new Map<string, Amount>();
  function add(items: Sale[], key: 'now' | 'then') {
    for (const item of items) {
      const row = map.get(item.name) ?? { name: item.name, now: 0, then: 0 };
      row[key] += cents(item.revenue);
      map.set(item.name, row);
    }
  }
  add(now, 'now');
  add(then, 'then');
  return [...map.values()];
}

export function categoryNames(raw: string | null) {
  return (raw ?? '').split(',').filter(Boolean).map(name => {
    try { return decodeURIComponent(name); } catch { return name; }
  });
}

export function salesLink(target: 'explorer' | 'compare', query: string, period: Span, comparison: Span) {
  const source = new URLSearchParams(query);
  const params = new URLSearchParams();
  for (const key of ['q', 'cats', 'dept', 'gran']) {
    const value = source.get(key);
    if (value) params.set(key, value);
  }
  params.set(target === 'compare' ? 'aFrom' : 'from', period[0]);
  params.set(target === 'compare' ? 'aTo' : 'to', period[1]);
  params.set('bFrom', comparison[0]);
  params.set('bTo', comparison[1]);
  return `/${target}?${params}`;
}
