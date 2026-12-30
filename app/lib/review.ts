export type Span = [string, string];
export type Amount = { name: string; now: number; then: number };
export type Evidence = {
  kind: 'fact' | 'contribution' | 'association' | 'hypothesis';
  source: string;
  period: Span;
  comparison: Span;
  coverage: 'complete' | 'partial';
};
export type Day = {
  net: number;
  groups: Record<string, number>;
  prize: number;
  deductions: number;
  labor: number | null;
  hours: number | null;
};
export type Review = {
  version: 1;
  through: string;
  start: string;
  generated: string;
  days: Record<string, Day>;
  labels: Record<string, string>;
  laborSource: string;
  laborThrough: string | null;
  adjustments?: string;
  thresholds?: Record<
    string,
    { deptDropPct: number; deptDropMinLyCents: number; refundsCents: number; laborPctHigh: number }
  >;
  pace: null | {
    month: string;
    asOf: string;
    events: number;
    previous: number | null;
    deposits: number;
    previousDeposits: number | null;
    payments?: number;
    previousPayments?: number | null;
  };
  insights?: Record<string, Insight>;
};

export type InsightFact = {
  code: string;
  [key: string]: string | number | null | string[] | undefined;
};
export type Insight = {
  period: Span;
  comparison: Span;
  coverage: 'complete' | 'partial';
  facts: InsightFact[];
};

export function reconcile(rows: Amount[], parent: Amount) {
  return (
    (['now', 'then'] as const).every(
      (k) =>
        Number.isSafeInteger(parent[k]) &&
        rows.every((r) => Number.isSafeInteger(r[k])) &&
        rows.reduce((n, r) => n + r[k], 0) === parent[k],
    ) && rows.reduce((n, r) => n + r.now - r.then, 0) === parent.now - parent.then
  );
}
export const delta = (r: Amount) => r.now - r.then;
export const magnitude = (a: Amount, b: Amount) => Math.abs(delta(b)) - Math.abs(delta(a));
export function drivers(rows: Amount[], parent: Amount, evidence: Evidence) {
  if (evidence.kind !== 'contribution' || evidence.coverage !== 'complete' || !reconcile(rows, parent))
    return [];
  const ranked = rows.filter((r) => delta(r) !== 0).sort(magnitude);
  const lead = ranked[0];
  if (!lead) return [];
  const offset = ranked.find((r) => Math.sign(delta(r)) !== Math.sign(delta(lead)));
  return (offset ? [lead, offset] : ranked.slice(0, 2)).map((row) => ({ row, evidence }));
}

export function shift(date: string, days: number) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export const kinds = ['Day', 'Week', 'Month', 'Quarter', 'Year', 'WTD', 'MTD', 'YTD', 'Custom'] as const;
export type Kind = (typeof kinds)[number];
function first(year: number, month: number) {
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
}
function monday(s: string) {
  return shift(s, -((new Date(s + 'T00:00Z').getUTCDay() + 6) % 7));
}
export function bounds(kind: Kind, anchor: string): Span {
  const y = +anchor.slice(0, 4),
    m = +anchor.slice(5, 7) - 1;
  const width = kind === 'Year' || kind === 'YTD' ? 12 : kind === 'Quarter' ? 3 : 1;
  const start =
    kind === 'Day' || kind === 'Custom'
      ? anchor
      : kind === 'Week' || kind === 'WTD'
        ? monday(anchor)
        : first(y, m - (m % width));
  const end =
    kind === 'Week'
      ? shift(start, 6)
      : ['Month', 'Quarter', 'Year'].includes(kind)
        ? shift(first(y, m - (m % width) + width), -1)
        : anchor;
  return [start, end];
}
export function compare(kind: Kind, [a, b]: Span, prior = false): Span {
  const length = Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;
  if (prior || kind === 'Custom') return [shift(a, -length), shift(a, -1)];
  if (kind === 'Day') return [shift(a, -364), shift(b, -364)];
  if (kind === 'Week' || kind === 'WTD') {
    const year = +shift(a, 3).slice(0, 4);
    const wk1 = (y: number) => monday(`${y}-01-04`);
    const offset = (Date.parse(a) - Date.parse(wk1(year))) / 86400000;
    const start = shift(
      wk1(year - 1),
      Math.min(offset, (Date.parse(wk1(year)) - Date.parse(wk1(year - 1))) / 86400000 - 7),
    );
    return [start, shift(start, length - 1)];
  }
  const ly = (s: string) => `${+s.slice(0, 4) - 1}${s.slice(4)}`;
  const start = ly(a);
  if (kind === 'MTD' || kind === 'YTD')
    return [start, b.endsWith('02-29') ? ly(b).slice(0, 8) + '28' : ly(b)];
  return [start, shift(ly(shift(b, 1)), -1)];
}

export function rollup(review: Review, [start, end]: Span) {
  if (start < review.start || end > review.through || start > end) return null;
  const groups: Record<string, number> = {};
  let net = 0,
    labor = 0,
    hours = 0,
    prize = 0,
    deductions = 0,
    days = 0,
    covered = 0,
    matched = 0;
  let valid = true,
    hoursAvailable = true;
  for (let key = start; key <= end; key = shift(key, 1)) {
    const d = review.days[key];
    if (!d || !Number.isSafeInteger(d.net)) return null;
    net += d.net;
    days++;
    prize += d.prize;
    deductions += d.deductions;
    if (d.labor != null) {
      labor += d.labor;
      covered++;
      matched += d.net;
      if (d.hours == null) hoursAvailable = false;
      else hours += d.hours;
    }
    if (!d.groups || Object.values(d.groups).reduce((sum, v) => sum + v, 0) !== d.net) valid = false;
    for (const [name, value] of Object.entries(d.groups ?? {}))
      groups[name] = (groups[name] ?? 0) + value;
  }
  return {
    net,
    groups,
    valid,
    days,
    covered,
    prize,
    deductions,
    labor,
    hours: hoursAvailable ? hours : null,
    matched,
    pct: matched > 0 ? (labor * 100) / matched : null,
    productivity: hoursAvailable && hours > 0 ? Math.round(matched / hours) : null,
  };
}
