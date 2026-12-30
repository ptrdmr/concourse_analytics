import type { Span } from './review';

export type ChangeSkip =
  | 'deductions'
  | 'unknown'
  | 'zero-baseline'
  | 'unmatched-periods'
  | 'fractional-units'
  | 'unavailable';

export type MeasuredChange =
  | { ok: false; reason: ChangeSkip }
  | {
      ok: true;
      delta: number;
      volume: number;
      rate: number;
      nowQty: number;
      thenQty: number;
      nowRate: number;
      thenRate: number;
    };

export type QtyRow = {
  name: string;
  quantity: number;
  revenue?: number;
  cents?: number;
  category?: string;
};

const spanDays = ([start, end]: Span) => (Date.parse(end) - Date.parse(start)) / 86400000 + 1;

export function isDeduction(name: string, category = '', adjustment = '[Adjustments & Refunds]') {
  return name === adjustment || category === adjustment;
}

function wholeUnits(quantity: number) {
  return Number.isFinite(quantity) && Number.isInteger(quantity);
}

export function tallyRows(rows: QtyRow[], name?: string) {
  let cents = 0;
  let quantity = 0;
  let unknown = false;
  let fractional = false;
  let category = '';
  for (const row of rows) {
    if (name !== undefined && row.name !== name) continue;
    const rowCents = row.cents ?? Math.round((row.revenue ?? 0) * 100);
    if (!Number.isSafeInteger(rowCents)) unknown = true;
    else cents += rowCents;
    if (!Number.isFinite(row.quantity)) unknown = true;
    else if (!wholeUnits(row.quantity)) fractional = true;
    else quantity += row.quantity;
    if (row.category) category = row.category;
  }
  return { cents, quantity, unknown, fractional, category, name: name ?? rows[0]?.name ?? '' };
}

// Volume uses the prior realized rate. Rate takes the residual so the two
// signed cent amounts always equal the observed revenue delta.
export function measuredChange(input: {
  name: string;
  category?: string;
  adjustment?: string;
  nowCents: number;
  thenCents: number;
  nowQty: number | null;
  thenQty: number | null;
  period: Span;
  comparison: Span;
  comparable: boolean;
  matched?: boolean;
  unknown?: boolean;
  fractional?: boolean;
}): MeasuredChange {
  const {
    name, category = '', adjustment, nowCents, thenCents, nowQty, thenQty,
    period, comparison, comparable, matched = true, unknown = false, fractional = false,
  } = input;
  if (!comparable || !matched || spanDays(period) !== spanDays(comparison) ||
      period[0] > period[1] || comparison[0] > comparison[1])
    return { ok: false, reason: 'unmatched-periods' };
  if (isDeduction(name, category, adjustment)) return { ok: false, reason: 'deductions' };
  if (!name.trim() || unknown || nowQty == null || thenQty == null ||
      !Number.isSafeInteger(nowCents) || !Number.isSafeInteger(thenCents))
    return { ok: false, reason: 'unknown' };
  if (fractional || !wholeUnits(nowQty) || !wholeUnits(thenQty) || nowQty < 0 || thenQty < 0)
    return { ok: false, reason: 'fractional-units' };
  if (thenQty === 0 || nowQty === 0) return { ok: false, reason: 'zero-baseline' };
  const delta = nowCents - thenCents;
  const volume = Math.round((nowQty - thenQty) * thenCents / thenQty);
  const rate = delta - volume;
  return {
    ok: true,
    delta,
    volume,
    rate,
    nowQty,
    thenQty,
    nowRate: nowCents / nowQty,
    thenRate: thenCents / thenQty,
  };
}

export function changeFromTallies(
  now: ReturnType<typeof tallyRows>,
  then: ReturnType<typeof tallyRows>,
  opts: {
    period: Span;
    comparison: Span;
    comparable: boolean;
    matched?: boolean;
    adjustment?: string;
    name?: string;
    category?: string;
  },
) {
  return measuredChange({
    name: opts.name ?? now.name ?? then.name,
    category: opts.category ?? (now.category || then.category),
    adjustment: opts.adjustment,
    nowCents: now.cents,
    thenCents: then.cents,
    nowQty: now.unknown ? null : now.quantity,
    thenQty: then.unknown ? null : then.quantity,
    period: opts.period,
    comparison: opts.comparison,
    comparable: opts.comparable,
    matched: opts.matched,
    unknown: now.unknown || then.unknown,
    fractional: now.fractional || then.fractional,
  });
}
