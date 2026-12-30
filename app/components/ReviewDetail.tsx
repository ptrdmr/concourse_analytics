'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ChevronRight, ArrowUpRight } from 'lucide-react';
import { useMemo } from 'react';
import { useSummary, useTransactions } from '@/hooks/useTransactions';
import { nonRevenueMap } from '@/lib/departments';
import { delta, magnitude, reconcile, type Amount, type Span } from '@/lib/review';
import { changeFromTallies, tallyRows, type MeasuredChange } from '@/lib/item-change';
import {
  contributionNotes, departmentActions, detailRows, drillQuery, evidenceLinks, groupDepartments, levels,
  materialDrivers, verifiedEntries, type DetailProps, type DetailRow,
} from '@/lib/review-detail';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (cents: number) => usd.format(cents / 100);
const rate = (centsPerUnit: number) => usd.format(centsPerUnit / 100);
const signedMoney = (cents: number) => `${cents > 0 ? '+' : ''}${money(cents)}`;
const range = ([a, b]: Span) => a === b ? a : `${a} – ${b}`;
const label = (name: string) => name || '(Unlabeled)';
const grid = 'grid grid-cols-[1fr_1fr_1fr_1rem] sm:grid-cols-[2fr_1fr_1fr_1fr_1rem] items-center gap-x-2 gap-y-1';
const focus = 'cursor-pointer rounded-md focus-visible:outline-2 focus-visible:outline-offset-2';

function SplitNote({ split, compact }: { split: MeasuredChange; compact?: boolean }) {
  if (!split.ok) return null;
  if (compact) {
    return <span className="mt-1 block text-xs font-normal text-secondary">
      Units {signedMoney(split.volume)} · realized $/unit {signedMoney(split.rate)}
    </span>;
  }
  return <p>
    Units {split.nowQty} vs {split.thenQty} · realized {rate(split.nowRate)} vs {rate(split.thenRate)} per unit
    {' '}(measured sales ÷ units, not list price).
    {' '}Change {signedMoney(split.delta)} = units {signedMoney(split.volume)} + realized rate {signedMoney(split.rate)}.
  </p>;
}

function Change({ value }: { value: number }) {
  const tone = value > 0 ? 'text-emerald-700 [.dark_&]:text-emerald-400'
    : value < 0 ? 'text-rose-700 [.dark_&]:text-rose-400' : 'text-secondary';
  return <span className={`font-semibold ${tone}`}>{value > 0 && '+'}{money(value)}</span>;
}

export function ReviewDetail(props: DetailProps) {
  const { review, period, comparison, comparable, group, parent } = props;
  const { raw, loading } = useTransactions();
  const { summary, loading: loadingSummary } = useSummary();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const data = useMemo(() => {
    if (loading || !summary) return null;
    return verifiedEntries({ review, period, comparison, comparable, group, parent },
      raw, summary.generatedAt, nonRevenueMap(summary));
  }, [loading, summary, review, period, comparison, comparable, group, parent, raw]);

  function visit(path: string[]) {
    router.push(`${pathname}?${drillQuery(params.toString(), path)}${window.location.hash}`, { scroll: false });
  }
  const unavailable = 'POS detail does not match this review. Refresh to load a matching export.';
  if (loading || loadingSummary || !data) {
    return <p role="status" className="p-4 text-sm text-secondary">
      {loading || loadingSummary ? 'Checking POS totals…' : !raw.length || !summary
        ? 'POS detail unavailable. Refresh to try again.' : unavailable}
    </p>;
  }

  const path: string[] = [];
  let total: DetailRow = comparable ? parent : { ...parent, then: 0 };
  let rows: DetailRow[] = [];
  for (const key of levels) {
    rows = detailRows(data.entries, props, path[0] ?? null, path[1] ?? null);
    if (!rows.length || !reconcile(rows, total)) {
      return <p role="status" className="p-4 text-sm text-secondary">{unavailable}</p>;
    }
    const selected = rows.find(row => row.name === params.get(key));
    if (!selected) break;
    total = selected;
    path.push(selected.name);
  }
  const day = path.length === 3;
  const days = path.length === 2;
  const paired = (r: DetailRow) => comparable && (!days && !day || !!(r.date && r.prior));
  const complete = rows.every(paired);
  const highlights = materialDrivers(rows, total, {
    kind: 'contribution', source: 'POS net sales', coverage: complete ? 'complete' : 'partial',
    period, comparison,
  });
  const actions = departmentActions(
    group, groupDepartments(review.labels, group), period, comparison, comparable,
  );
  rows.sort(complete ? magnitude : (a, b) =>
    Math.max(Math.abs(b.now), Math.abs(b.then)) - Math.max(Math.abs(a.now), Math.abs(a.then)));
  const rest = rows.slice(5);
  const remaining = rest.reduce((sum, r) => sum + delta(r), 0);
  const title = ['Category', 'Item', 'Day'][path.length];
  const crumbs = [group, ...path];
  const adjustment = review.adjustments || '[Adjustments & Refunds]';
  const items = path.length === 1;
  const entries = data.entries;
  function splitFor(item: string, nowDate?: string, thenDate?: string) {
    const nowRows = entries.filter(e => e.side === 'now' && e.category === path[0] && e.tx.name === item &&
      (!nowDate || e.tx.date === nowDate));
    const thenRows = entries.filter(e => e.side === 'then' && e.category === path[0] && e.tx.name === item &&
      (!thenDate || e.tx.date === thenDate));
    const daySpan = nowDate && thenDate;
    return changeFromTallies(
      tallyRows(nowRows.map(e => ({ name: e.tx.name, quantity: e.tx.quantity, cents: e.cents, category: e.category }))),
      tallyRows(thenRows.map(e => ({ name: e.tx.name, quantity: e.tx.quantity, cents: e.cents, category: e.category }))),
      {
        name: item, category: path[0], adjustment, comparable,
        period: daySpan ? [nowDate, nowDate] : period,
        comparison: daySpan ? [thenDate, thenDate] : comparison,
        matched: !daySpan || !!(nowDate && thenDate),
      },
    );
  }
  const itemSplit = path.length >= 2 ? splitFor(path[1], day ? total.date : undefined, day ? total.prior : undefined) : null;

  function rowButton(row: DetailRow) {
    const current = !days || !!row.date;
    const previous = comparable && (!days || !!row.prior);
    const rowSplit = items ? splitFor(row.name) : null;
    return (
      <button key={row.name} type="button" onClick={() => visit([...path, row.name])}
        className={`${grid} ${focus} min-h-11 w-full px-2 py-2 text-right hover:bg-card-hover`}>
        <span className="col-span-4 text-left font-medium sm:col-span-1">
          {days ? row.date ?? 'No current day' : label(row.name)}
          {days && comparable && <span className="ml-2 text-xs text-secondary sm:ml-0 sm:block">
            {row.prior ? `vs ${row.prior}` : 'No prior day'}
          </span>}
          {rowSplit && <SplitNote split={rowSplit} compact />}
        </span>
        <span><span className="sr-only">Current: </span>{current ? money(row.now) : '—'}</span>
        <span className="text-secondary"><span className="sr-only">Prior: </span>{previous ? money(row.then) : '—'}</span>
        <span><span className="sr-only">Change: </span>{paired(row) ? <Change value={delta(row)} /> : '—'}</span>
        <ChevronRight aria-hidden size={16} className="text-secondary" />
      </button>
    );
  }

  return (
    <section aria-label={`${group} sales detail`}
      className="space-y-3 rounded-xl border border-border bg-background p-3 text-xs text-foreground tabular-nums [overflow-wrap:anywhere] sm:p-4 sm:text-sm">
      <nav aria-label="Department context" className="flex flex-wrap gap-x-4 gap-y-1">
        {actions.map(action =>
          <Link key={action.href} href={action.href} prefetch={false}
            className={`${focus} inline-flex items-center py-1 underline underline-offset-4`}>
            {action.label}<ArrowUpRight size={14} aria-hidden />
          </Link>)}
      </nav>
      <nav aria-label="Sales breakdown" className="flex flex-wrap items-center gap-x-1">
        {crumbs.map((name, i) => i === path.length
          ? <strong key={i} aria-current="page">{label(name)}</strong>
          : <span key={i} className="inline-flex min-w-0 items-center gap-1">
              <button type="button" onClick={() => visit(path.slice(0, i))}
                className={`${focus} py-2 text-secondary underline underline-offset-4 hover:text-foreground`}>
                {label(name)}
              </button>
              <ChevronRight size={14} aria-hidden />
            </span>)}
      </nav>
      <div aria-live="polite" className="space-y-1">
        <p className="text-secondary">POS net sales · {range(period)} vs {range(comparison)}
          {!comparable && ' · Prior coverage unavailable'}</p>
        {!day && <p className="font-medium">
          {label(total.name)} · {money(total.now)}
          {comparable && <> vs {money(total.then)} · <Change value={delta(total)} /></>}
        </p>}
        {!day && highlights.length > 0 && <p>
          {contributionNotes(highlights).map((note, i) => (
            <span key={note.name}>
              {i > 0 && ' · '}{note.prefix}{label(note.name)} <Change value={note.cents} />
            </span>
          ))}
        </p>}
        {days && itemSplit && <SplitNote split={itemSplit} />}
        {days && comparable && !complete && <p>Unpaired dates count toward period totals only. No change is shown for those dates.</p>}
      </div>
      {day ? (
        <div className="space-y-2 rounded-lg bg-card p-3">
          {paired(total) && <p>Day change · <Change value={delta(total)} /></p>}
          {itemSplit && paired(total) && <SplitNote split={itemSplit} />}
          {(['now', 'then'] as const).map(side => {
            const date = side === 'now' ? total.date : total.prior;
            const heading = side === 'now' ? 'Current' : 'Prior';
            if (!date) return <p key={side} className="text-secondary">{heading} day unavailable</p>;
            const records = data.entries.filter(e => e.side === side && e.tx.date === date &&
              e.category === path[0] && e.tx.name === path[1]);
            const match = paired(total) ? (side === 'now' ? total.prior : total.date) : undefined;
            const links = evidenceLinks(date, data.departments, path[0], path[1],
              review.adjustments || '[Adjustments & Refunds]', match);
            return (
              <div key={side} className="flex flex-wrap items-center justify-between gap-2">
                <p>{heading} · {date} · <strong>{money(total[side])}</strong>
                  <span className="text-secondary"> · {records.length} POS {records.length === 1 ? 'row' : 'rows'}</span>
                </p>
                <div className="flex flex-wrap gap-3">
                  {Object.entries({ Explorer: links.explorer, 'Time of Day': links.dayparts }).map(([text, href]) =>
                    <Link key={text} href={href} prefetch={false} aria-label={`${text} for ${date}`}
                      className={`${focus} inline-flex items-center py-2 underline underline-offset-4`}>
                      {text}<ArrowUpRight size={14} aria-hidden />
                    </Link>)}
                </div>
              </div>
            );
          })}
          <p className="text-secondary">Explorer searches item names. Time of Day covers the whole department group.</p>
        </div>
      ) : (
        <div className="rounded-lg border border-border bg-card">
          <div className={`${grid} px-2 py-2 text-right text-xs text-secondary`}>
            <span className="hidden text-left sm:block">{title}</span>
            <span>Current</span><span>Prior</span><span>Change</span>
          </div>
          <div className="divide-y divide-border border-t border-border">{rows.slice(0, 5).map(rowButton)}</div>
          {rest.length > 0 && <details key={params.toString()} className="border-t border-border">
            <summary className={`${focus} px-2 py-3 font-medium hover:bg-card-hover`}>
              Remaining {rest.length} {rest.length === 1 ? title.toLowerCase() : ['categories', 'items', 'days'][path.length]}
              {rest.every(paired) && <> · <Change value={remaining} /></>}
            </summary>
            <div className="divide-y divide-border">{rest.map(rowButton)}</div>
          </details>}
        </div>
      )}
    </section>
  );
}
