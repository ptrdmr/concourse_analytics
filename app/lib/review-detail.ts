import { delta, magnitude, reconcile, type Amount, type Evidence, type Review, type Span } from './review';
import type { Transaction } from '../types';

export type DetailProps = {
  review: Review;
  period: Span;
  comparison: Span;
  group: string;
  parent: Amount;
  comparable: boolean;
};

type Side = 'now' | 'then';
type Entry = { tx: Transaction; side: Side; cents: number; category: string };
export type DetailRow = Amount & { date?: string; prior?: string };

// Verify each business day as well as the period total. Equal and opposite
// changes on different dates must not let an old export pass the gate.
export function verifiedEntries(
  { review, group, period, comparison, comparable, parent }: DetailProps,
  raw: Transaction[], generated: string | undefined, held: Record<string, string>,
) {
  if (!generated || generated !== review.generated || !raw.length) return null;
  const departments = Object.keys(review.labels).filter(
    dept => review.labels[dept] === group && !Object.hasOwn(held, dept),
  );
  const totals = new Map<string, number>();
  const entries: Entry[] = [];
  const adjustment = review.adjustments || '[Adjustments & Refunds]';
  for (const tx of raw) {
    const now = tx.date >= period[0] && tx.date <= period[1];
    const then = comparable && tx.date >= comparison[0] && tx.date <= comparison[1];
    if ((!now && !then) || !departments.includes(tx.department)) continue;
    const cents = Math.round(tx.revenue * 100);
    if (!Number.isSafeInteger(cents) || Math.abs(tx.revenue * 100 - cents) > 1e-5) return null;
    totals.set(tx.date, (totals.get(tx.date) ?? 0) + cents);
    const category = tx.name === adjustment ? adjustment : tx.category;
    if (now) entries.push({ tx, side: 'now', cents, category });
    if (then) entries.push({ tx, side: 'then', cents, category });
  }
  function matches([start, end]: Span, expected: number) {
    if (start < review.start || end > review.through || start > end) return false;
    let total = 0;
    for (let t = Date.parse(start); t <= Date.parse(end); t += 86400000) {
      const date = new Date(t).toISOString().slice(0, 10);
      const actual = totals.get(date) ?? 0;
      if (review.days[date]?.groups[group] !== actual) return false;
      total += actual;
    }
    return Number.isSafeInteger(total) && total === expected;
  }
  if (!entries.length || !matches(period, parent.now) ||
      (comparable && !matches(comparison, parent.then))) return null;
  return { entries, departments };
}

// Calendar comparisons keep March 1 paired across leap years. Otherwise
// pair by position in the two spans, leaving overhangs explicitly unpaired.
function counterpart(date: string, from: Span, to: Span) {
  const calendar = from[0].slice(5) === to[0].slice(5) &&
    Math.abs(+from[0].slice(0, 4) - +to[0].slice(0, 4)) === 1;
  const other = calendar
    ? `${+date.slice(0, 4) + +to[0].slice(0, 4) - +from[0].slice(0, 4)}${date.slice(4)}`
    : new Date(Date.parse(to[0]) + (Date.parse(date) - Date.parse(from[0]))).toISOString().slice(0, 10);
  return other >= to[0] && other <= to[1] && new Date(other).toISOString().startsWith(other)
    ? other : undefined;
}

export function detailRows(entries: Entry[], props: DetailProps, category: string | null, item: string | null) {
  const { period, comparison, comparable } = props;
  const rows = new Map<string, DetailRow>();
  for (const entry of entries) {
    const { tx, side, cents } = entry;
    if (category !== null && category !== entry.category) continue;
    if (item !== null && item !== tx.name) continue;
    let date, prior;
    let name = category === null ? entry.category : tx.name;
    if (item !== null) {
      date = side === 'now' ? tx.date : counterpart(tx.date, comparison, period);
      prior = side === 'then' ? tx.date : comparable ? counterpart(tx.date, period, comparison) : undefined;
      name = date ?? tx.date;
    }
    const row = rows.get(name) ?? { name, date, prior, now: 0, then: 0 };
    row[side] += cents;
    rows.set(name, row);
  }
  return Array.from(rows.values());
}

export const levels = ['category', 'item', 'day'] as const;

export function drillQuery(query: string, path: string[]) {
  const params = new URLSearchParams(query);
  levels.forEach((level, i) => {
    if (i < path.length) params.set(level, path[i]);
    else params.delete(level);
  });
  return params.toString();
}

export function evidenceLinks(
  date: string, departments: string[], category: string, item: string, adjustment: string,
  comparison?: string,
) {
  const params = new URLSearchParams({ from: date, to: date, dept: departments.join(',') });
  const dayparts = `/dayparts?${params}`;
  params.set('q', item);
  // Explorer splits cats on commas before decoding individual names.
  if (category !== adjustment && category) params.set('cats', encodeURIComponent(category));
  if (comparison) {
    params.set('bFrom', comparison);
    params.set('bTo', comparison);
  }
  return { dayparts, explorer: `/explorer?${params}` };
}

export function groupDepartments(labels: Record<string, string>, group: string) {
  return Object.keys(labels).filter(dept => labels[dept] === group);
}

// Tiny opposite moves can hide a larger same-direction contribution. Keep an
// offset only when it is at least a tenth of the lead movement.
export function materialDrivers(rows: Amount[], parent: Amount, evidence: Evidence) {
  if (evidence.kind !== 'contribution' || evidence.coverage !== 'complete' || !reconcile(rows, parent))
    return [];
  const ranked = rows.filter(row => delta(row) !== 0).sort(magnitude);
  const lead = ranked[0];
  if (!lead) return [];
  const material = (row: Amount) => Math.abs(delta(row)) * 10 >= Math.abs(delta(lead));
  const offset = ranked.find(row => Math.sign(delta(row)) !== Math.sign(delta(lead)) && material(row));
  if (offset) return [lead, offset].map(row => ({ row, evidence }));
  const next = ranked.find(row =>
    row !== lead && Math.sign(delta(row)) === Math.sign(delta(lead)) && material(row));
  return (next ? [lead, next] : [lead]).map(row => ({ row, evidence }));
}

export function contributionNotes(leads: { row: Amount }[]) {
  const lead = leads[0]?.row;
  return leads.map(({ row }, i) => ({
    name: row.name,
    cents: delta(row),
    prefix: i === 0 ? '' : delta(row) * delta(lead) < 0
      ? 'Partly offset by '
      : 'Also moving in the same direction: ',
  }));
}

type LaborSlice = { covered: number; days: number; labor: number; pct: number | null };

export function laborRatio(now: LaborSlice, then: LaborSlice | null) {
  if (!then) return { ok: false as const, reason: 'Comparison unavailable. Labor share is not compared.' };
  if (now.covered !== now.days || then.covered !== then.days)
    return {
      ok: false as const,
      reason: `Labor coverage is ${now.covered}/${now.days} days this period and ${then.covered}/${then.days} comparison days. Share comparison withheld.`,
    };
  if (now.pct == null || then.pct == null)
    return { ok: false as const, reason: 'Labor share unavailable because matched sales are zero.' };
  return {
    ok: true as const,
    points: now.pct - then.pct,
    nowPct: now.pct,
    thenPct: then.pct,
    cost: now.labor - then.labor,
  };
}

function dates(period: Span, comparison?: Span) {
  const params = new URLSearchParams({ from: period[0], to: period[1] });
  if (comparison) {
    params.set('bFrom', comparison[0]);
    params.set('bTo', comparison[1]);
  }
  return params;
}

export function collectionHref(
  path: '/leagues' | '/payments', period: Span, comparison: Span, kind?: string, prior?: boolean,
) {
  const params = dates(period, comparison);
  if (kind) params.set('kind', kind);
  if (prior && kind !== 'Custom') params.set('prior', '1');
  if (path === '/payments') params.set('mode', 'range');
  return `${path}?${params}`;
}

export function managerHref(path: '/employees' | '/tickets', period: Span, extra: Record<string, string> = {}) {
  return `${path}?${new URLSearchParams({ from: period[0], to: period[1], ...extra })}`;
}

export function adjustmentExplorer(period: Span, comparison: Span, comparable: boolean, adjustment: string) {
  const params = dates(period, comparable ? comparison : undefined);
  params.set('q', adjustment);
  return `/explorer?${params}`;
}

export function paceHref(month: string) {
  return `/reservations?view=pace&month=${month}`;
}

export function departmentActions(
  group: string, departments: string[], period: Span, comparison: Span, comparable: boolean,
) {
  const timed = dates(period);
  if (departments.length) timed.set('dept', departments.join(','));
  const actions = [{ label: 'Time of Day', href: `/dayparts?${timed}` }];
  if (group === 'Bar' || group === 'Cafe' || group === 'Parties')
    actions.push({ label: 'Specials', href: `/specials?${dates(period, comparable ? comparison : undefined)}` });
  if (group !== 'Leagues') {
    const holiday = new URLSearchParams();
    if (departments.length) holiday.set('dept', departments.join(','));
    actions.push({ label: 'Holidays', href: holiday.size ? `/holidays?${holiday}` : '/holidays' });
  }
  return actions;
}
