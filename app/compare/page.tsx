'use client';

import { useMemo, Suspense, useEffect } from 'react';
import Link from 'next/link';
import { SalesFinding } from '@/components/SalesFinding';
import { compare } from '@/lib/review';
import { categoryNames, cents, coverage, movements, salesLink } from '@/lib/sales-finding';
import { useTransactions, useSummary, useFilteredData, useModifierTransactions } from '@/hooks/useTransactions';
import type { Filters } from '@/types';
import { aggregateByPeriod, type PeriodGranularity } from '@/lib/aggregate-by-period';
import { Nav } from '@/components/Nav';
import { InfoTip } from '@/components/InfoTip';
import { ComparisonPeriodPicker } from '@/components/dashboard/ComparisonPeriodPicker';
import { ComparisonBarChart } from '@/components/dashboard/ComparisonBarChart';
import { ComparisonCategoryChart } from '@/components/dashboard/ComparisonCategoryChart';
import { getYTD } from '@/lib/date-ranges';
import { useUrlCompareState, useUrlParams } from '@/hooks/useUrlFilters';
import { useDataContext } from '@/context/DataContext';
import { DepartmentPills, NonRevenueNotice } from '@/components/dashboard/DepartmentPills';
import { isNonRevenueSelection, nonRevenueMap } from '@/lib/departments';

const GRANULARITIES: { id: PeriodGranularity; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
];

function CompareContent() {
  const { setDataSummary } = useDataContext();
  const { raw, loading: txnLoading } = useTransactions();
  const { summary, loading: sumLoading } = useSummary();
  const { modifierTransactions, loading: modTxnLoading } = useModifierTransactions();

  const { get, searchParams, replaceParams } = useUrlParams();
  const categories = useMemo(() => categoryNames(get('cats')), [get]);
  const searchTerm = get('q') ?? '';
  const defaults = useMemo(() => {
    const periodA = getYTD(summary?.dateRange[1]);
    return { periodA, periodB: compare('YTD', periodA) };
  }, [summary]);
  const {
    periodA,
    periodB,
    departments: selectedDepts,
    granularity: granularityStr,
    setPeriodA,
    setPeriodB,
    setDepartments,
    setGranularity,
  } = useUrlCompareState({
    periodA: defaults.periodA,
    periodB: defaults.periodB,
    granularity: 'week',
  });
  const isModifiersView = selectedDepts.length === 1 && selectedDepts[0] === 'Modifiers';

  const granularity = granularityStr as PeriodGranularity;

  const nonRevenue = useMemo(() => nonRevenueMap(summary), [summary]);
  const nonRevenueList = useMemo(() => Object.keys(nonRevenue), [nonRevenue]);
  const nonRevenueView = isNonRevenueSelection(selectedDepts, nonRevenue);
  const nonRevenueLabel = selectedDepts.map(d => nonRevenue[d]).filter(Boolean)[0];

  const departments = useMemo(() => {
    if (!summary) return [];
    const depts = Object.keys(summary.departments).filter(d => d !== 'Vending Machines');
    const sorted = depts.sort((a, b) => {
      const aHeld = nonRevenueList.includes(a) ? 1 : 0;
      const bHeld = nonRevenueList.includes(b) ? 1 : 0;
      if (aHeld !== bHeld) return aHeld - bHeld;
      return (summary.departments[b]?.revenue || 0) - (summary.departments[a]?.revenue || 0);
    });
    if (!sorted.includes('Modifiers')) sorted.push('Modifiers');
    return ['All', ...sorted];
  }, [summary, nonRevenueList]);

  const sourceData = isModifiersView ? modifierTransactions : raw;

  const filtersA: Filters = useMemo(() => ({
    departments: selectedDepts,
    dateRange: periodA,
    categories, searchTerm,
  }), [selectedDepts, periodA, categories, searchTerm]);

  const filtersB: Filters = useMemo(() => ({
    departments: selectedDepts,
    dateRange: periodB,
    categories, searchTerm,
  }), [selectedDepts, periodB, categories, searchTerm]);

  const filteredA = useFilteredData(sourceData, filtersA, nonRevenue);
  const filteredB = useFilteredData(sourceData, filtersB, nonRevenue);

  const periodDataA = useMemo(
    () => aggregateByPeriod(filteredA.filtered, granularity),
    [filteredA.filtered, granularity]
  );
  const periodDataB = useMemo(
    () => aggregateByPeriod(filteredB.filtered, granularity),
    [filteredB.filtered, granularity]
  );

  const [a, b] = useMemo(() => coverage(sourceData, periodA, periodB), [sourceData, periodA, periodB]);
  const rows = useMemo(() => movements(filteredA.filtered, filteredB.filtered), [filteredA.filtered, filteredB.filtered]);
  const total = { name: nonRevenueView ? 'Collected (not revenue)' : isModifiersView ? 'Modifier sales' : 'Filtered sales',
    now: cents(filteredA.kpis.totalRevenue), then: cents(filteredB.kpis.totalRevenue) };
  const limitation = !a.complete || !b.complete
    ? `Partial source coverage: A ${a.actual}/${a.expected} days, B ${b.actual}/${b.expected} days.` : undefined;
  const summaryText = !summary || !sourceData.length ? '' :
    `Period Comparison · ${total.name} · ${selectedDepts.join(', ') || 'All'} · ${categories.join(', ')} · ${searchTerm}
    A ${periodA.join(' to ')} $${total.now / 100}; B ${periodB.join(' to ')} $${total.then / 100}.
    ${limitation ?? `A minus B: $${(total.now - total.then) / 100}`}`;

  useEffect(() => {
    setDataSummary(summaryText);
  }, [summaryText, setDataSummary]);

  const loading = txnLoading || sumLoading || (isModifiersView && modTxnLoading);

  if (loading) {
    return (
      <div className="min-h-screen pb-16 flex items-center justify-center">
        <div className="text-center">
          <div className="text-secondary animate-pulse text-lg mb-2">Loading data...</div>
          <p className="text-sm text-muted">Processing transaction data</p>
        </div>
      </div>
    );
  }

  const categoryColors = summary?.categoryColors || {};

  return (
    <main className="min-h-screen pb-16">
      <Nav />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 sm:space-y-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="flex items-center gap-2 text-2xl font-bold">Compare periods
            <InfoTip label="Compare periods">Period A is the selected span. Period B is the baseline. Change is A minus B. Totals are not daily averages when the spans differ in length.</InfoTip>
          </h1>
          <Link className="py-2 underline underline-offset-4" href={salesLink('explorer', searchParams.toString(), periodA, periodB)}>
            Explore item changes →
          </Link>
        </header>

        <section>
          <p className="mb-3 text-sm text-secondary">POS through {summary?.dateRange[1] ?? 'unknown'}.</p>
          <ComparisonPeriodPicker
            periodA={periodA}
            periodB={periodB}
            onPeriodAChange={(r) => r && setPeriodA(r)}
            onPeriodBChange={(r) => r && setPeriodB(r)}
          />
        </section>

        <section>
          {(searchTerm || categories.length > 0) && <button className="mb-3 underline"
            onClick={() => replaceParams({ q: null, cats: null })}>
            Clear item filters: {[searchTerm, ...categories].filter(Boolean).join(' · ')}
          </button>}
          <DepartmentPills
            options={departments}
            selected={selectedDepts}
            exclusive={['Modifiers', ...nonRevenueList]}
            nonRevenue={nonRevenueList}
            onChange={setDepartments}
          />
          {nonRevenueView && nonRevenueLabel && (
            <div className="mt-3">
              <NonRevenueNotice label={nonRevenueLabel} />
            </div>
          )}
        </section>

        {!summary || !sourceData.length ? <p role="alert">Source data unavailable. Refresh to retry.</p> : <>
        <SalesFinding total={total} rows={rows} period={periodA} comparison={periodB}
          source={isModifiersView ? 'Modifiers' : 'POS'} limitation={limitation} unavailable={!a.actual} />
        {a.actual > 0 && b.actual > 0 && <>
        <section>
          <div className="flex flex-wrap gap-2 items-center">
            Group chart by
            <InfoTip label="Chart grouping">Bars are grouped by day, week, month, or year. Only intervals with matching rows are plotted.</InfoTip>
            {GRANULARITIES.map(g => (
              <button
                key={g.id}
                aria-pressed={granularity === g.id}
                onClick={() => setGranularity(g.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                  granularity === g.id
                    ? 'bg-accent/20 text-accent border border-accent/40'
                    : 'bg-overlay/5 text-secondary hover:bg-overlay/10 hover:text-foreground border border-transparent'
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>
        </section>

        <p className="text-sm text-secondary">{limitation && 'Partial data only. '}
          Charts pair active intervals by position. Intervals without matching rows are omitted.</p>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <section>
            <ComparisonBarChart
              dataA={periodDataA}
              dataB={periodDataB}
              granularity={granularity}
            />
          </section>
          <section>
            <ComparisonCategoryChart
              dataA={filteredA.departmentBreakdown}
              dataB={filteredB.departmentBreakdown}
              colors={categoryColors}
              title={`${total.name} by department`}
              subtitle="Period A vs Period B by department"
            />
          </section>
        </div>
        <details>
          <summary className="cursor-pointer py-3">Amounts, quantity, transactions and unique items</summary>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {([['totalRevenue', total.name], ['totalQuantity', 'Quantity'], ['totalTransactions', 'Transactions'], ['uniqueItems', 'Unique items']] as const)
              .map(([key, label]) => {
                const selected = filteredA.kpis[key];
                const base = filteredB.kpis[key];
                return <div className="card p-4 tabular-nums" key={key}>
                  <h3 className="flex items-center gap-2 font-semibold">{label}
                    <InfoTip label={label}>{key === 'totalRevenue' ? 'Filtered sales in each period after department, category, and item filters.' : key === 'totalQuantity' ? 'Sum of item quantities in the filtered rows.' : key === 'totalTransactions' ? 'Sum of item-level ticket counts. A ticket with several items can be counted more than once.' : 'Count of distinct item names in the filtered rows.'}</InfoTip>
                  </h3>
                  <p>A {key === 'totalRevenue' && '$'}{selected.toLocaleString()} · B {key === 'totalRevenue' && '$'}{base.toLocaleString()}</p>
                  {!limitation && base > 0 && <p>Change: {((selected - base) * 100 / base).toFixed(1)}%</p>}
                </div>;
              })}
          </div>
        </details>
        </>}
        </>}
      </div>
    </main>
  );
}

export default function ComparePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen pb-16 flex items-center justify-center">
          <div className="text-secondary animate-pulse text-lg">Loading...</div>
        </div>
      }
    >
      <CompareContent />
    </Suspense>
  );
}
