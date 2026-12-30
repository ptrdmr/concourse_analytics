import { bannerChange } from '@/components/bannerChange';
import { delta, drivers, magnitude, reconcile, type Amount, type Span } from '@/lib/review';
import { duration } from '@/lib/sales-finding';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (value: number) => usd.format(value / 100);
const signed = (value: number) => (value > 0 ? '+' : '') + money(value);
const dates = ([a, b]: Span) => a === b ? a : `${a} – ${b}`;

interface Props {
  total: Amount;
  rows: Amount[];
  period: Span;
  comparison: Span;
  source: string;
  limitation?: string;
  detailNote?: string;
  unavailable?: boolean;
}

export function SalesFinding({ total, rows, period, comparison, source, limitation, detailNote, unavailable }: Props) {
  const issue = limitation || (!reconcile(rows, total) && 'Detail does not reconcile to the totals.');
  const leads = drivers(rows, total, {
    kind: 'contribution', source, period, comparison, coverage: issue ? 'partial' : 'complete',
  });
  return (
    <section className="grid gap-5 rounded-2xl bg-review-banner p-5 text-white tabular-nums [overflow-wrap:anywhere] sm:p-7 md:grid-cols-2">
      <div>
        <h2 className="text-xs font-semibold uppercase tracking-[.15em] text-blue-100">{total.name}</h2>
        <p className="my-2 text-3xl font-semibold">{unavailable ? 'Unavailable' : money(total.now)}</p>
        <p className="text-sm">{dates(period)} · {source}</p>
      </div>
      <div className="space-y-2 border-t border-white/20 pt-4 md:border-l md:border-t-0 md:pl-6 md:pt-0">
        <h2 className="text-xs font-semibold uppercase tracking-[.15em] text-blue-100">What changed</h2>
        {issue ? <p role="status">{issue} Change unavailable.</p> : <>
          <p><strong className={bannerChange(delta(total))}>{signed(delta(total))}</strong> vs {money(total.then)}</p>
          <p>{detailNote || (leads.length ? leads.map(({ row }) =>
            <span key={row.name}>{row.name || 'Unlabeled'} <span className={bannerChange(delta(row))}>{delta(row) > 0 ? 'rose' : 'fell'} {money(Math.abs(delta(row)))}</span>.{' '}</span>
          ) : rows.length ? 'No movement in the breakdown.' : 'No matching activity in either period.')}</p>
        </>}
        <p className="text-sm text-blue-100">Comparison: {dates(comparison)}
          {duration(period) !== duration(comparison) && ' · Unequal periods; totals are not daily averages.'}</p>
      </div>
    </section>
  );
}

export function RankedChanges({ rows, onItem }: { rows: Amount[]; onItem?: (name: string) => void }) {
  const sorted = [...rows].sort(magnitude);
  const grid = 'grid grid-cols-3 gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr] text-right';
  function line(row: Amount) {
    return <li key={row.name} className={`${grid} items-center border-t border-border py-2`}>
      <span className="col-span-3 text-left sm:col-span-1">
        {onItem ? <button className="min-h-10 text-left underline underline-offset-4" onClick={() => onItem(row.name)}>
          {row.name || 'Unlabeled'}
        </button> : row.name || 'Unlabeled'}
      </span>
      <span>{money(row.now)}</span><span>{money(row.then)}</span><strong>{signed(delta(row))}</strong>
    </li>;
  }
  return <section className="rounded-2xl border border-border bg-card p-4 text-sm tabular-nums [overflow-wrap:anywhere]">
    <h2 className="mb-3 text-lg font-semibold">Items by dollar change</h2>
    <div className={`${grid} pb-2 text-secondary`}>
      <span className="hidden text-left sm:block">Item</span><span>Selected</span><span>Comparison</span><span>Change</span>
    </div>
    <ol>{sorted.slice(0, 5).map(line)}</ol>
    {sorted.length > 5 && <details>
      <summary className="cursor-pointer py-3">Show {sorted.length - 5} more items</summary>
      <ol start={6}>{sorted.slice(5).map(line)}</ol>
    </details>}
  </section>;
}
