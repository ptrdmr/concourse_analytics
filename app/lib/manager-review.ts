import type { Span } from './review';
import { validRange } from './review-period';

export function managerRange(query: Pick<URLSearchParams, 'get'>): Span | null {
  const range: Span = [query.get('from') ?? '', query.get('to') ?? ''];
  return validRange(range, '0001-01-01', '9999-12-31') ? range : null;
}

export function monthRange(month: string, range: Span | null): Span | null {
  if (!range || month < range[0].slice(0, 7) || month > range[1].slice(0, 7)) return null;
  const last = new Date(`${month}-01T00:00:00Z`);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const end = last.toISOString().slice(0, 10);
  return [range[0] > `${month}-01` ? range[0] : `${month}-01`, range[1] < end ? range[1] : end];
}

// daily_review_data.py::_refund_tickets: neither an adjustment nor a negative sale qualifies.
export function refundAmount(ticket: { type: string; total: number }) {
  return ticket.type === 'Refund' ? Math.abs(ticket.total || 0) : null;
}
