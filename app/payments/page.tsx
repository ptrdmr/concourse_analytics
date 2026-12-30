'use client';

import { useMemo, Suspense, useEffect } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Nav } from '@/components/Nav';
import { InfoTip } from '@/components/InfoTip';
import { usePayments } from '@/hooks/useTransactions';
import {
  PaymentDailyTrendChart,
  PaymentNamePieChart,
} from '@/components/dashboard/PaymentBreakdownChart';
import {
  aggregateByName,
  aggregateDailyByType,
  filterPayments,
  getPaymentDateBounds,
  getYesterday,
  shiftDate,
  PAYMENT_TYPE_COLORS,
  PAYMENT_TYPE_LABELS,
} from '@/lib/payments';
import { formatCurrency, formatNumber } from '@/lib/format';
import { useUrlPaymentsState, useUrlParams } from '@/hooks/useUrlFilters';
import { CollectionChange } from '@/components/CollectionChange';
import { collectionBack, collectionPeriod, tenderChanges } from '@/lib/collection-review';
import type { Span } from '@/lib/review';
import Link from 'next/link';
import { buildPaymentsSummary } from '@/lib/build-data-summary';
import { useDataContext } from '@/context/DataContext';
import { useLeagues } from '@/hooks/useLeagues';
import { prizeFundInRange } from '@/lib/leagues';

export default function PaymentsPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen pb-16 flex items-center justify-center">
        <div className="text-secondary animate-pulse text-lg">Loading payment data...</div>
      </div>
    }>
      <PaymentsContent />
    </Suspense>
  );
}

function PaymentsContent() {
  const { setDataSummary } = useDataContext();
  const { payments, loading } = usePayments();
  const { data: leagues } = useLeagues();

  const { get, replaceParams, searchParams } = useUrlParams();
  const dateBounds = useMemo(() => getPaymentDateBounds(payments), [payments]);
  const yesterday = getYesterday();
  const defaultRangeEnd = dateBounds && dateBounds.max < yesterday ? dateBounds.max : yesterday;
  const defaultRangeStart = (() => {
    const start = new Date(defaultRangeEnd + 'T00:00:00');
    start.setDate(start.getDate() - 6);
    return start.toISOString().slice(0, 10);
  })();

  const {
    mode,
    dayDate,
    rangeStart,
    rangeEnd,
  } = useUrlPaymentsState({
    mode: get('from') && get('to') ? 'range' : 'day',
    dayDate: get('to') || defaultRangeEnd,
    rangeStart: defaultRangeStart,
    rangeEnd: defaultRangeEnd,
  });
  const period: Span = mode === 'day' ? [dayDate, dayDate] : [rangeStart, rangeEnd];
  const back = collectionBack(searchParams, period);
  const comparison = collectionPeriod(period, searchParams);
  const reset = { bFrom: null, bTo: null };
  const setMode = (mode: 'day' | 'range') => replaceParams({ mode, back, ...reset });
  const setDayDate = (date: string) => replaceParams({ mode: 'day', date, back, ...reset });
  const setRange = (from: string, to: string) => replaceParams({ mode: 'range', from, to, back, ...reset });

  const filtered = useMemo(
    () => filterPayments(payments, mode, dayDate, rangeStart, rangeEnd),
    [payments, mode, dayDate, rangeStart, rangeEnd],
  );

  const byName = useMemo(() => aggregateByName(filtered), [filtered]);
  const dailyTrend = useMemo(() => aggregateDailyByType(filtered), [filtered]);

  const cashKpi = useMemo(() => {
    const row = byName.find((d) => d.name === 'Cash');
    return { amount: row?.amount ?? 0, transactions: row?.transactions ?? 0 };
  }, [byName]);

  const creditKpi = useMemo(() => {
    return byName
      .filter((d) => d.paymentType === 'PaymentCredit')
      .reduce(
        (acc, row) => ({
          amount: acc.amount + row.amount,
          transactions: acc.transactions + row.transactions,
        }),
        { amount: 0, transactions: 0 },
      );
  }, [byName]);

  const cashSideNames = useMemo(
    () => byName.filter((d) => d.paymentType === 'PaymentCash' || d.paymentType === 'PaymentStoredValue'),
    [byName],
  );

  const creditNames = useMemo(
    () => byName.filter((d) => d.paymentType === 'PaymentCredit'),
    [byName],
  );

  const totalAmount = useMemo(
    () => byName.reduce((sum, row) => sum + row.amount, 0),
    [byName],
  );

  const prizeFundCollected = useMemo(() => {
    if (!leagues) return 0;
    if (mode === 'day') return prizeFundInRange(leagues, dayDate, dayDate);
    return prizeFundInRange(leagues, rangeStart, rangeEnd);
  }, [leagues, mode, dayDate, rangeStart, rangeEnd]);

  const canGoPrevDay = dateBounds ? dayDate > dateBounds.min : false;
  const canGoNextDay = dateBounds ? dayDate < dateBounds.max : false;

  const periodLabel = useMemo(() => {
    if (mode === 'day') return dayDate;
    if (rangeStart === rangeEnd) return rangeStart;
    return `${rangeStart} to ${rangeEnd}`;
  }, [mode, dayDate, rangeStart, rangeEnd]);

  const summaryText = useMemo(() => {
    if (loading || !byName.length) return '';
    const base = buildPaymentsSummary({
      periodLabel,
      cashAmount: cashKpi.amount,
      cashTransactions: cashKpi.transactions,
      creditAmount: creditKpi.amount,
      creditTransactions: creditKpi.transactions,
      totalAmount,
      topPayments: byName.map((r) => ({ name: r.name, amount: r.amount, transactions: r.transactions })),
    });
    if (prizeFundCollected <= 0) return base;
    return `${base}\nIncludes ${formatCurrency(prizeFundCollected)} collected for league prize funds (not business revenue).`;
  }, [loading, payments.length, periodLabel, cashKpi, creditKpi, totalAmount, byName, prizeFundCollected]);

  useEffect(() => {
    setDataSummary(summaryText);
  }, [summaryText, setDataSummary]);

  if (loading) {
    return (
      <div className="min-h-screen pb-16 flex items-center justify-center">
        <div className="text-secondary animate-pulse text-lg">Loading payment data...</div>
      </div>
    );
  }

  if (!payments.length) {
    return (
      <main className="min-h-screen pb-16">
        <Nav />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12 text-center">
          <Link href={back} className="underline">← Back to review</Link>
          <h2 className="text-2xl font-bold text-foreground mb-2">Payments</h2>
          <p className="text-secondary">
            No payment data available. Run <code className="text-accent">python scripts/export_dashboards.py</code> to generate.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen pb-16">
      <Nav />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 sm:space-y-8">
        <div>
          <Link href={back} className="text-sm underline">← Back to review</Link>
          <h2 className="text-2xl sm:text-3xl font-bold text-foreground mb-2 inline-flex items-center gap-2">
            Payments
            <InfoTip label="Payments">POS tender is money received, not net sales. Cash, card, and stored value are counted by payment name. Totals can include funds held for leagues.</InfoTip>
          </h2>
          <p className="text-secondary">
            POS tender is money received, not net sales. It can include funds held for leagues.
          </p>
          {prizeFundCollected > 0 && (
            <p className="text-sm text-muted mt-2">
              Includes {formatCurrency(prizeFundCollected)} collected for league prize funds (not business revenue).
            </p>
          )}
        </div>

        <div className="card p-4 sm:p-5">
          <div className="flex flex-wrap gap-2 mb-4">
            <button
              type="button"
              onClick={() => setMode('day')}
              className={`px-4 py-2 rounded-full text-sm transition-colors ${
                mode === 'day'
                  ? 'bg-accent/15 text-accent'
                  : 'text-secondary hover:bg-overlay/5 hover:text-foreground'
              }`}
            >
              Day
            </button>
            <button
              type="button"
              onClick={() => setMode('range')}
              className={`px-4 py-2 rounded-full text-sm transition-colors ${
                mode === 'range'
                  ? 'bg-accent/15 text-accent'
                  : 'text-secondary hover:bg-overlay/5 hover:text-foreground'
              }`}
            >
              Custom Range
            </button>
          </div>

          {mode === 'day' ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm text-secondary">Date</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setDayDate(shiftDate(dayDate, -1))}
                  disabled={!canGoPrevDay}
                  className="p-2 rounded-lg bg-overlay/5 text-secondary hover:bg-overlay/10 hover:text-foreground transition-colors disabled:opacity-30 disabled:pointer-events-none"
                  aria-label="Previous day"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <input
                  id="payment-day"
                  type="date"
                  value={dayDate}
                  min={dateBounds?.min}
                  max={dateBounds?.max}
                  onChange={(e) => setDayDate(e.target.value)}
                  className="bg-background/40 border border-border rounded-lg px-3 py-2 text-sm text-foreground"
                />
                <button
                  type="button"
                  onClick={() => setDayDate(shiftDate(dayDate, 1))}
                  disabled={!canGoNextDay}
                  className="p-2 rounded-lg bg-overlay/5 text-secondary hover:bg-overlay/10 hover:text-foreground transition-colors disabled:opacity-30 disabled:pointer-events-none"
                  aria-label="Next day"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-sm text-secondary" htmlFor="payment-start">
                From
              </label>
              <input
                id="payment-start"
                type="date"
                value={rangeStart}
                onChange={(e) => setRange(e.target.value, rangeEnd)}
                className="bg-background/40 border border-border rounded-lg px-3 py-2 text-sm text-foreground"
              />
              <label className="text-sm text-secondary" htmlFor="payment-end">
                To
              </label>
              <input
                id="payment-end"
                type="date"
                value={rangeEnd}
                onChange={(e) => setRange(rangeStart, e.target.value)}
                className="bg-background/40 border border-border rounded-lg px-3 py-2 text-sm text-foreground"
              />
            </div>
          )}

          <p className="text-xs text-muted mt-3">Showing {periodLabel}</p>
        </div>

        <CollectionChange window={comparison} change={comparison && tenderChanges(payments, comparison)}
          evidence="#payment-detail" back={back} reset={() => replaceParams(reset)} />

        {filtered.length > 0 && <>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="card p-5 sm:p-6">
            <p className="text-sm text-secondary mb-1 inline-flex items-center gap-1">
              Cash
              <InfoTip label="Cash">Cash tender only. Checks and stored value are listed separately in Cash & Check.</InfoTip>
            </p>
            <p className="text-3xl sm:text-4xl font-bold text-gradient">
              {formatCurrency(cashKpi.amount)}
            </p>
            <p className="text-sm text-muted mt-2">
              {formatNumber(cashKpi.transactions)} payment{cashKpi.transactions === 1 ? '' : 's'}
            </p>
            <div
              className="h-1 rounded-full mt-4"
              style={{ background: PAYMENT_TYPE_COLORS.PaymentCash }}
            />
          </div>
          <div className="card p-5 sm:p-6">
            <p className="text-sm text-secondary mb-1 inline-flex items-center gap-1">
              Credit / Card
              <InfoTip label="Credit / Card">All card and credit tenders combined, including each card brand.</InfoTip>
            </p>
            <p className="text-3xl sm:text-4xl font-bold text-gradient">
              {formatCurrency(creditKpi.amount)}
            </p>
            <p className="text-sm text-muted mt-2">
              {formatNumber(creditKpi.transactions)} payment{creditKpi.transactions === 1 ? '' : 's'}
            </p>
            <div
              className="h-1 rounded-full mt-4"
              style={{ background: PAYMENT_TYPE_COLORS.PaymentCredit }}
            />
          </div>
        </div>

        <div className="card p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm text-secondary inline-flex items-center gap-1">
              Total Tender
              <InfoTip label="Total Tender">Sum of every tender in the selected period, including cash, card, check, and stored value.</InfoTip>
            </p>
            <p className="text-xl font-bold text-foreground">{formatCurrency(totalAmount)}</p>
          </div>
          <p className="text-sm text-muted">{periodLabel}</p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
          <PaymentNamePieChart
            title="Cash & Check"
            subtitle="Non-card tenders by payment name"
            data={cashSideNames}
          />
          <PaymentNamePieChart
            title="Credit & Card"
            subtitle="Card and credit tenders by payment name"
            data={creditNames}
          />
        </div>

        {mode === 'range' && <PaymentDailyTrendChart data={dailyTrend} />}
        </>}

        <div id="payment-detail" className="card p-6 scroll-mt-20">
          <h3 className="text-lg font-semibold text-foreground mb-1 inline-flex items-center gap-1.5">
            Payment Detail
            <InfoTip label="Payment Detail">Breakdown by card brand or tender name. Payments count how many times that tender was used.</InfoTip>
          </h3>
          {byName.length === 0 ? (
            <p className="text-secondary text-sm">No payments for the selected period.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-muted border-b border-border">
                    <th className="py-3 pr-4 font-medium">Name</th>
                    <th className="py-3 pr-4 font-medium">Type</th>
                    <th className="py-3 pr-4 font-medium text-right">Amount</th>
                    <th className="py-3 font-medium text-right">Payments</th>
                  </tr>
                </thead>
                <tbody>
                  {byName.map((row) => (
                    <tr key={row.name} className="border-b border-border/60">
                      <td className="py-3 pr-4 text-foreground">{row.name}</td>
                      <td className="py-3 pr-4 text-secondary">
                        {PAYMENT_TYPE_LABELS[row.paymentType]}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono text-foreground">
                        {formatCurrency(row.amount)}
                      </td>
                      <td className="py-3 text-right font-mono text-secondary">
                        {formatNumber(row.transactions)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
