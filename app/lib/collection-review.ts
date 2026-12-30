import { compare, drivers, magnitude, reconcile, type Amount, type Span } from './review';
import { cents, coverage, validSpan } from './sales-finding';
import { inRange, periodTotals, type LeaguesData } from './leagues';
import type { PaymentRecord } from '@/types';

type Query = Pick<URLSearchParams, 'get'>;

export function collectionPeriod(period: Span | null, query: Query) {
  if (!period || !validSpan(period)) return null;
  const from = query.get('bFrom'), to = query.get('bTo');
  const custom = from !== null || to !== null;
  const day = period[0] === period[1];
  const comparison: Span = custom ? [from ?? '', to ?? ''] : compare(day ? 'Day' : 'Custom', period);
  if (!validSpan(comparison)) return null;
  return {
    period, comparison, custom,
    label: custom ? 'Selected comparison' : day ? 'Same weekday last year' : 'Previous equal-length period',
  };
}

export function collectionBack(query: Query, period: Span | null) {
  const back = query.get('back');
  if (back?.startsWith('/?')) return back;
  const params = new URLSearchParams();
  if (period && validSpan(period)) {
    params.set('from', period[0]);
    params.set('to', period[1]);
    for (const key of ['kind', 'prior', 'group']) {
      const value = query.get(key);
      if (value) params.set(key, value);
    }
  }
  return params.size ? `/?${params}` : '/';
}

type Window = NonNullable<ReturnType<typeof collectionPeriod>>;
type Bucket = { total: number; amounts: Map<string, number> };

function changes(window: Window, name: string, source: string, a: Bucket, b: Bucket) {
  const parent = { name, now: a.total, then: b.total };
  const rows: Amount[] = Array.from(new Set([...a.amounts.keys(), ...b.amounts.keys()]), key => ({
    name: key, now: a.amounts.get(key) ?? 0, then: b.amounts.get(key) ?? 0,
  }));
  if (!reconcile(rows, parent)) return null;
  const leads = drivers(rows, parent, {
    kind: 'contribution', source, coverage: 'complete',
    period: window.period, comparison: window.comparison,
  });
  return { parent, rows: rows.sort(magnitude), leads, source };
}

export function tenderChanges(data: PaymentRecord[], window: Window) {
  if (!coverage(data, window.period, window.comparison).every(day => day.complete)) return null;
  function bucket(span: Span) {
    const amounts = new Map<string, number>();
    let total = 0;
    for (const row of data) {
      if (!inRange(row.date, span)) continue;
      total += row.amount;
      amounts.set(row.name, (amounts.get(row.name) ?? 0) + cents(row.amount));
    }
    return { total: cents(total), amounts };
  }
  return changes(window, 'Total tender', 'POS payments', bucket(window.period), bucket(window.comparison));
}

export function leagueChanges(data: LeaguesData, window: Window) {
  // The league export is sparse: no ring on a given night is normal.
  const records = [...data.combined, ...data.split];
  const start = records.reduce((first, row) => row.date < first ? row.date : first, data.dataThrough);
  function bucket(span: Span) {
    if (span[0] < start || span[1] > data.dataThrough) return null;
    const rings = records.filter(row => inRange(row.date, span));
    if (!rings.length) return null;
    const t = periodTotals(data, span);
    return {
      total: rings.reduce((sum, row) => sum + cents(row.revenue), 0),
      amounts: new Map([
        ['Combined fees (before split)', cents(t.combined)],
        ['Lineage / house', cents(t.lineage + t.leaguePayment)],
        ['Prize fund (held)', cents(t.prizeFund + t.prizeFundGeneral)],
      ]),
    };
  }
  const a = bucket(window.period), b = bucket(window.comparison);
  return a && b ? changes(window, 'Total collected', 'League collections', a, b) : null;
}
