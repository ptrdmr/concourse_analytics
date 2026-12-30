import { delta, type Span } from '@/lib/review';
import type { collectionPeriod, tenderChanges } from '@/lib/collection-review';
import Link from 'next/link';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (n: number) => usd.format(n / 100);
const signed = (n: number) => (n > 0 ? '+' : '') + money(n);
const dates = ([a, b]: Span) => a === b ? a : `${a} to ${b}`;

export function CollectionChange({ window, change, evidence, back, reset }: {
  window: ReturnType<typeof collectionPeriod>;
  change: ReturnType<typeof tenderChanges>;
  evidence: '#payment-detail' | '#league-collections';
  back: string;
  reset: () => void;
}) {
  const report = evidence === '#payment-detail' ? '/payments' : '/leagues';
  const previous = window && new URLSearchParams({
    from: window.comparison[0], to: window.comparison[1],
    bFrom: window.period[0], bTo: window.period[1], back,
  });
  return (
    <section className="card p-5 space-y-3" aria-label="Period change">
      {window && <p className="text-sm text-secondary">
        {dates(window.period)} · {window.label}: {dates(window.comparison)}
      </p>}
      {change ? <>
        <h2 className="text-xl font-semibold">
          {change.parent.name} {money(change.parent.now)} · {signed(delta(change.parent))}
        </h2>
        {change.leads.length > 0 && <p>
          Largest movements: {change.leads.map(({ row }) => `${row.name} ${signed(delta(row))}`).join(' · ')}
        </p>}
        <details>
          <summary className="cursor-pointer text-sm">{change.source} · reconciled breakdown</summary>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right tabular-nums">
              <thead><tr><th className="text-left py-2">Type</th><th>Selected</th><th>Comparison</th><th>Change</th></tr></thead>
              <tbody>{[...change.rows, change.parent].map((row, i) => (
                <tr key={i} className="border-t border-border last:font-semibold">
                  <th className="text-left py-2 font-normal">{row.name}</th>
                  <td>{money(row.now)}</td><td>{money(row.then)}</td><td>{signed(delta(row))}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </details>
      </> : <p>{window ? 'Comparison unavailable: records are missing, incomplete or do not reconcile.' : 'Select valid dates for both periods to compare.'}</p>}
      <div className="flex flex-wrap gap-4 text-sm">
        <a href={evidence} className="underline">Selected period detail</a>
        {previous && <Link href={`${report}?${previous}${evidence}`} className="underline">Comparison detail</Link>}
        {(!window || window.custom) && <button className="underline" onClick={reset}>Reset comparison</button>}
      </div>
    </section>
  );
}
