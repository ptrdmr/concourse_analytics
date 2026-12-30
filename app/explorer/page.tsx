'use client';

import { useState, useEffect, useMemo, useCallback, Suspense, type ReactNode } from 'react';
import Link from 'next/link';
import { SalesFinding, RankedChanges } from '@/components/SalesFinding';
import { compare, reconcile } from '@/lib/review';
import { categoryNames, cents, coverage, movements, salesLink, validSpan } from '@/lib/sales-finding';
import { changeFromTallies, tallyRows } from '@/lib/item-change';
import { useTransactions, useSummary, useFilteredData, useModifiers, useModifierTransactions } from '@/hooks/useTransactions';
import type { Filters } from '@/types';
import { getYTD } from '@/lib/date-ranges';
import { buildExplorerSummary } from '@/lib/build-data-summary';
import { useDataContext } from '@/context/DataContext';
import { parseDateRangeFromUrl, useUrlParams } from '@/hooks/useUrlFilters';
import { departmentLabel, isNonRevenueSelection, isRevenueDepartment, nonRevenueMap, parseDepartmentsParam, serializeDepartmentsParam } from '@/lib/departments';
import { FilterBar } from '@/components/dashboard/FilterBar';
import { NonRevenueNotice } from '@/components/dashboard/DepartmentPills';
import { KpiRow } from '@/components/dashboard/KpiRow';
import { CategoryPieChart } from '@/components/dashboard/CategoryPieChart';
import { WeeklyTrendsChart } from '@/components/dashboard/WeeklyTrendsChart';
import { TopItemsChart } from '@/components/dashboard/TopItemsChart';
import { ModifiersPanel } from '@/components/dashboard/ModifiersPanel';
import { ItemDetailTable } from '@/components/dashboard/ItemDetailTable';
import { ItemHistoryPanel } from '@/components/dashboard/ItemHistoryPanel';
import { RevenueCalendarCard } from '@/components/dashboard/RevenueCalendarCard';
import { DayDetailModal } from '@/components/dashboard/DayDetailModal';
import type { ItemData } from '@/components/dashboard/ItemDetailTable';
import { Nav } from '@/components/Nav';
import { InfoTip } from '@/components/InfoTip';

function More({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <details className="rounded-xl border border-border px-4" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="min-h-11 cursor-pointer py-3 font-medium focus-visible:outline-2 focus-visible:outline-offset-2">{label}</summary>
    {open && <div className="pb-4">{children}</div>}
  </details>;
}

function ExplorerContent() {
  const { get, replaceParams, searchParams } = useUrlParams();
  const { setDataSummary } = useDataContext();

  const { raw, loading: txnLoading } = useTransactions();
  const { summary, loading: sumLoading } = useSummary();
  const { modifiers } = useModifiers();
  const { modifierTransactions, loading: modTxnLoading } = useModifierTransactions();

  const dataThrough = summary?.dateRange?.[1] ?? null;

  const filters = useMemo<Filters>(() => {
    const categories = categoryNames(get('cats'));
    const parsed = parseDateRangeFromUrl(get('from'), get('to'));
    const ytd = getYTD(dataThrough);
    return {
      departments: parseDepartmentsParam(get('dept')),
      dateRange: parsed && validSpan(parsed) ? parsed : ytd,
      categories,
      searchTerm: get('q') || '',
    };
  }, [searchParams, get, dataThrough]);

  const setFilters = useCallback(
    (next: Filters | ((prev: Filters) => Filters)) => {
      const resolved = typeof next === 'function' ? next(filters) : next;
      replaceParams({
        dept: serializeDepartmentsParam(resolved.departments),
        from: resolved.dateRange?.[0] ?? null,
        to: resolved.dateRange?.[1] ?? null,
        cats: resolved.categories.length
          ? resolved.categories.map((c) => encodeURIComponent(c)).join(',')
          : null,
        q: resolved.searchTerm || null,
      });
    },
    [filters, replaceParams],
  );

  const [selectedItem, setSelectedItem] = useState<ItemData | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const period = filters.dateRange!;
  const custom = parseDateRangeFromUrl(get('bFrom'), get('bTo'));
  const comparison = custom && validSpan(custom) ? custom :
    compare(period[0] === period[1] ? 'Day' : period[0].endsWith('-01-01') ? 'YTD' : 'Custom', period);

  const nonRevenue = useMemo(() => nonRevenueMap(summary), [summary]);
  const nonRevenueList = useMemo(() => Object.keys(nonRevenue), [nonRevenue]);

  const departments = useMemo(() => {
    if (!summary) return [];
    const depts = Object.keys(summary.departments).filter(d => d !== 'Vending Machines');
    const sorted = depts.sort((a, b) => {
      const aHeld = nonRevenueList.includes(a) ? 1 : 0;
      const bHeld = nonRevenueList.includes(b) ? 1 : 0;
      if (aHeld !== bHeld) return aHeld - bHeld;
      return (summary.departments[b]?.revenue || 0) - (summary.departments[a]?.revenue || 0);
    });
    // Modifiers comes from modifiers.json, not transactions - add so user can view it
    if (!sorted.includes('Modifiers')) {
      sorted.push('Modifiers');
    }
    return ['All', ...sorted];
  }, [summary, nonRevenueList]);

  const nonRevenueView = isNonRevenueSelection(filters.departments, nonRevenue);
  const nonRevenueLabel = filters.departments.map(d => nonRevenue[d]).filter(Boolean)[0];

  const isModifiersView = filters.departments.length === 1 && filters.departments[0] === 'Modifiers';

  const availableCategories = useMemo(() => {
    if (isModifiersView) {
      const cats = new Set(modifiers.map(m => m.subdepartment || 'Other').filter(Boolean));
      return Array.from(cats).sort();
    }
    const cats = new Set<string>();
    if (summary) {
      const names = filters.departments.length > 0
        ? filters.departments
        : Object.keys(summary.departments).filter(d => isRevenueDepartment(d, nonRevenue));
      names
        .map(d => summary.departments[d])
        .filter(Boolean)
        .forEach(d => d.categories.forEach(c => cats.add(c)));
    }
    return Array.from(cats).sort();
  }, [summary, filters.departments, isModifiersView, modifiers, nonRevenue]);

  const { filtered, kpis, categoryBreakdown, weeklyTrends, topItems, dailyRevenueAllTime } =
    useFilteredData(raw, filters, nonRevenue);

  const modifierFiltered = useFilteredData(modifierTransactions, filters);

  // When Modifiers is selected, use date-granular modifier_transactions.json for full dashboard
  const displayKpis = isModifiersView ? modifierFiltered.kpis : kpis;
  const displayCategoryBreakdown = isModifiersView ? modifierFiltered.categoryBreakdown : categoryBreakdown;
  const displayTopItems = isModifiersView ? modifierFiltered.topItems : topItems;
  const displayWeeklyTrends = isModifiersView ? modifierFiltered.weeklyTrends : weeklyTrends;
  const displayDailyRevenueAllTime = isModifiersView ? modifierFiltered.dailyRevenueAllTime : dailyRevenueAllTime;
  const displayFiltered = isModifiersView ? modifierFiltered.filtered : filtered;
  const source = isModifiersView ? modifierTransactions : raw;
  const [current, baseline] = useMemo(() => coverage(source, period, comparison),
    [source, period, comparison[0], comparison[1]]);
  const priorRows = useMemo(() => displayDailyRevenueAllTime
    .filter(d => d.date >= comparison[0] && d.date <= comparison[1]).flatMap(d => d.items),
    [displayDailyRevenueAllTime, comparison[0], comparison[1]]);
  const rows = useMemo(() => movements(displayFiltered, priorRows), [displayFiltered, priorRows]);
  const label = nonRevenueView ? 'Collected (not revenue)' : isModifiersView ? 'Modifier sales' : 'Filtered sales';
  const total = { name: label, now: cents(displayKpis.totalRevenue),
    then: cents(priorRows.reduce((sum, row) => sum + row.revenue, 0)) };
  const limitation = !current.complete || !baseline.complete
    ? `Partial source coverage: ${current.actual}/${current.expected} selected days, ${baseline.actual}/${baseline.expected} comparison days.`
    : undefined;
  const focus = 'rounded-md focus-visible:outline-2 focus-visible:outline-offset-2';
  const soleItem = displayTopItems.length === 1 ? displayTopItems[0].name
    : rows.length === 1 ? rows[0].name : '';
  const itemSplit = soleItem && !limitation
    ? changeFromTallies(
        tallyRows(displayFiltered.map(row => ({
          name: row.name, quantity: row.quantity, revenue: row.revenue, category: row.category,
        })), soleItem),
        tallyRows(priorRows.map(row => ({
          name: row.name, quantity: row.quantity, revenue: row.revenue, category: row.category,
        })), soleItem),
        { name: soleItem, period, comparison, comparable: true, matched: current.complete && baseline.complete },
      )
    : null;

  const summaryText = useMemo(() => {
    if (txnLoading || sumLoading || !summary || !source.length) return '';
    return buildExplorerSummary({
      departments: filters.departments,
      dateRange: filters.dateRange,
      kpis: displayKpis,
      categoryBreakdown: displayCategoryBreakdown,
      weeklyTrends: displayWeeklyTrends,
      topItems: displayTopItems,
    }) + `\n${label}. ${limitation ?? `Compared with ${comparison.join(' to ')}: $${total.then / 100}.`}`;
  }, [txnLoading, sumLoading, summary, source, label, limitation, comparison[0], comparison[1], total.then,
    filters.departments, filters.dateRange, displayKpis, displayCategoryBreakdown, displayWeeklyTrends, displayTopItems]);

  useEffect(() => {
    setDataSummary(summaryText);
  }, [summaryText, setDataSummary]);

  const loading = txnLoading || sumLoading || (isModifiersView && modTxnLoading);

  if (loading) {
    return (
      <div className="min-h-screen pb-16 flex items-center justify-center">
        <div className="text-center">
          <div className="text-secondary animate-pulse text-lg mb-2">Loading data...</div>
        </div>
      </div>
    );
  }

  const categoryColors = summary?.categoryColors || {};
  const collections = new URLSearchParams({ from: period[0], to: period[1], bFrom: comparison[0], bTo: comparison[1] });

  return (
    <main className="min-h-screen pb-16">
      <Nav />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 sm:space-y-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold">Explorer
              <InfoTip label="Explorer">Filter POS sales by department, dates, category, or item. The banner compares the selected dates with the prior matching span unless a custom comparison is set.</InfoTip>
            </h1>
            <p className="text-sm text-secondary">{period[0] === period[1] ? period[0] : `${period[0]} – ${period[1]}`}
              {' '}vs {comparison[0] === comparison[1] ? comparison[0] : `${comparison[0]} – ${comparison[1]}`}</p>
          </div>
          <Link className={`${focus} inline-flex min-h-11 items-center py-2 underline underline-offset-4`}
            href={salesLink('compare', searchParams.toString(), period, comparison)}>
            Compare periods →
          </Link>
        </header>
        <FilterBar
          departments={departments}
          exclusiveDepartments={['Modifiers', ...nonRevenueList]}
          nonRevenueDepartments={nonRevenueList}
          categories={availableCategories}
          filters={filters}
          onChange={setFilters}
          dataThrough={dataThrough}
        />

        {nonRevenueView && nonRevenueLabel && <NonRevenueNotice label={nonRevenueLabel} />}

        {filters.categories.length > 0 && <button type="button"
          className={`${focus} min-h-11 text-sm underline`}
          onClick={() => setFilters({ ...filters, categories: [] })}>
          Clear categories: {filters.categories.join(', ')}
        </button>}
        {custom && <button type="button" className={`${focus} min-h-11 text-sm underline`}
          onClick={() => replaceParams({ bFrom: null, bTo: null })}>
          Reset custom comparison
        </button>}
        {!summary || !source.length ? <p role="alert">Source data unavailable. Refresh to retry.</p> : <>
          <SalesFinding total={total} rows={rows} period={period} comparison={comparison}
            source={isModifiersView ? 'Modifiers' : 'POS'} limitation={limitation} unavailable={!current.actual} />
          {itemSplit?.ok && <p className="text-sm tabular-nums [overflow-wrap:anywhere]">
            {soleItem}: units {itemSplit.nowQty} vs {itemSplit.thenQty} · realized {(itemSplit.nowRate / 100)
              .toLocaleString('en-US', { style: 'currency', currency: 'USD' })} vs {(itemSplit.thenRate / 100)
              .toLocaleString('en-US', { style: 'currency', currency: 'USD' })} per unit
            (measured sales ÷ units, not list price). Change {itemSplit.delta > 0 ? '+' : ''}{(itemSplit.delta / 100)
              .toLocaleString('en-US', { style: 'currency', currency: 'USD' })} = units {itemSplit.volume > 0 ? '+' : ''}{(itemSplit.volume / 100)
              .toLocaleString('en-US', { style: 'currency', currency: 'USD' })} + realized rate {itemSplit.rate > 0 ? '+' : ''}{(itemSplit.rate / 100)
              .toLocaleString('en-US', { style: 'currency', currency: 'USD' })}.
          </p>}
          {limitation && displayTopItems.length > 0 && <section>
            <h2 className="mb-2 flex items-center gap-2 font-semibold">Top recorded items · selected period
              <InfoTip label="Top recorded items">Shown when source coverage is incomplete. These are the highest recorded sales in the selected dates only, without a comparison.</InfoTip>
            </h2>
            {displayTopItems.slice(0, 5).map(item => <button key={item.name} type="button"
              className={`${focus} flex min-h-11 w-full justify-between gap-3 border-b border-border py-3 text-left`}
              onClick={() => setSelectedItem(item)}>
              <span className="underline">{item.name}</span>
              <span>{item.revenue.toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</span>
            </button>)}
          </section>}
          {!limitation && rows.length > 0 && reconcile(rows, total) && <RankedChanges rows={rows}
            onItem={name => setSelectedItem(displayTopItems.find(item => item.name === name) ??
              priorRows.find(item => item.name === name) ?? null)} />}
          <div className="space-y-2">
            <More label="Weekly trend">
              <WeeklyTrendsChart data={displayWeeklyTrends} />
            </More>
            <More label="Selected period · totals and sortable items">
              <div className="mb-3 flex items-center gap-2">
                <h2 className="font-semibold">Selected period totals</h2>
                <InfoTip label="Selected period totals">Totals and the item table use the current filters. Click an item to open its sales history.</InfoTip>
              </div>
              <KpiRow kpis={displayKpis} revenueLabel={label} />
              <ItemDetailTable items={displayTopItems} colors={categoryColors} onItemClick={setSelectedItem} />
            </More>
            <More label="Calendar · all dates">
              <RevenueCalendarCard dailyRevenue={displayDailyRevenueAllTime} dateRange={null}
                departmentLabel={departmentLabel(filters.departments)} onDayClick={setSelectedDate} />
            </More>
            <More label="Top 20 items"><TopItemsChart items={displayTopItems.slice(0, 20)} colors={categoryColors} /></More>
            <More label="Category mix"><CategoryPieChart data={displayCategoryBreakdown} colors={categoryColors} /></More>
            <More label="Modifiers · full export"><ModifiersPanel modifiers={modifiers} /></More>
          </div>
        </>}
        <Link className={`${focus} inline-flex min-h-11 items-center py-2 underline underline-offset-4`}
          href={`/specials?${collections}`}>
          Special collections · cocktails and packages for these dates →
        </Link>
      </div>

      {selectedItem && (
        <ItemHistoryPanel
          item={selectedItem}
          transactions={displayTopItems.some(item => item.name === selectedItem.name) ? displayFiltered : priorRows}
          colors={categoryColors}
          onClose={() => setSelectedItem(null)}
        />
      )}

      {selectedDate && (() => {
        const dayData = displayDailyRevenueAllTime.find(d => d.date === selectedDate);
        const items = dayData?.items ?? [];
        const totalRevenue = dayData?.revenue ?? items.reduce((s, r) => s + r.revenue, 0);
        return (
          <DayDetailModal
            date={selectedDate}
            items={items}
            totalRevenue={totalRevenue}
            colors={categoryColors}
            onClose={() => setSelectedDate(null)}
          />
        );
      })()}
    </main>
  );
}

export default function ExplorerPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen pb-16 flex items-center justify-center">
        <div className="text-secondary animate-pulse text-lg">Loading...</div>
      </div>
    }>
      <ExplorerContent />
    </Suspense>
  );
}
