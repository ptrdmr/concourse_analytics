import type { PacePayment } from './booking-pace';

export function largestTypeChange(current: Record<string, number>, previous: Record<string, number>) {
  return Array.from(new Set([...Object.keys(current), ...Object.keys(previous)]))
    .map(type => ({ type, current: current[type] ?? 0, previous: previous[type] ?? 0 }))
    .filter(row => row.current !== row.previous)
    .sort((a, b) => Math.abs(b.current - b.previous) - Math.abs(a.current - a.previous))[0];
}

export function paceMonths(payments: PacePayment[], through: string) {
  // A cancelled-only month is observed, but contributes zero to the totals.
  const observed = new Set(payments.flatMap(row => row.event ? [row.event.slice(0, 7)] : []));
  const [year, month] = through.split('-').map(Number);
  const next = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7);
  return { observed, next, choices: Array.from(new Set([...observed, next])).sort() };
}

// Both sets of rows must already be filtered to their respective aligned cutoffs.
export function paceChanges(current: PacePayment[], previous: PacePayment[], since: string, priorSince: string) {
  function split(rows: PacePayment[], start: string) {
    const parties: Record<string, number> = Object.create(null);
    const cents: Record<string, number> = Object.create(null);
    const recent = { parties: 0, cents: 0 };
    for (const row of rows) {
      const type = row.type || 'Unclassified';
      const amount = Math.round(row.amount * 100);
      parties[type] = (parties[type] ?? 0) + Number(row.isFirstPayment);
      cents[type] = (cents[type] ?? 0) + amount;
      if (row.paid >= start) {
        recent.parties += Number(row.isFirstPayment);
        recent.cents += amount;
      }
    }
    return { parties, cents, recent };
  }
  const a = split(current, since);
  const b = split(previous, priorSince);
  return {
    parties: largestTypeChange(a.parties, b.parties),
    cents: largestTypeChange(a.cents, b.cents),
    recent: a.recent,
    previousRecent: b.recent,
  };
}
