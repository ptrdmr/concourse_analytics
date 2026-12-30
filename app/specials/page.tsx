'use client';

import { useState, useMemo, useEffect, Suspense } from 'react';
import { Nav } from '@/components/Nav';
import { InfoTip } from '@/components/InfoTip';
import { DateRangePicker } from '@/components/dashboard/DateRangePicker';
import { SpecialtyCocktailsPanel } from '@/components/dashboard/SpecialtyCocktailsPanel';
import { PackageDetailTable } from '@/components/dashboard/PackageDetailTable';
import { ItemHistoryPanel } from '@/components/dashboard/ItemHistoryPanel';
import type { ItemData } from '@/components/dashboard/ItemDetailTable';
import { useTransactions, useSummary, useFilteredData, usePackages } from '@/hooks/useTransactions';
import { aggregatePackageItems, filterPackages } from '@/lib/packages';
import { getYTD } from '@/lib/date-ranges';
import type { Filters } from '@/types';
import { parseDateRangeFromUrl, useUrlDateRange, useUrlParams } from '@/hooks/useUrlFilters';
import { SalesFinding } from '@/components/SalesFinding';
import { compare, type Span } from '@/lib/review';
import { cents, coverage, movements, validSpan } from '@/lib/sales-finding';
import type { Transaction } from '@/types';
import { useDataContext } from '@/context/DataContext';
import { formatCurrency, formatNumber } from '@/lib/format';

function normalize(name: string) {
  return name.trim().toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
}

function CollectionFinding({ label, entries, source, period, comparison }: {
  label: string; entries: Transaction[]; source: Transaction[]; period: Span; comparison: Span;
}) {
  const [a, b] = useMemo(() => coverage(source, period, comparison), [source, period, comparison]);
  const during = ([start, end]: Span) => entries.filter(r => r.date >= start && r.date <= end);
  const now = during(period);
  const then = during(comparison);
  const sum = (rows: Transaction[]) => cents(rows.reduce((s, r) => s + r.revenue, 0));
  if (!source.length) return <p role="status">{label} data unavailable.</p>;
  return <SalesFinding total={{ name: label, now: sum(now), then: sum(then) }}
    source="Recorded activity" period={period} comparison={comparison} rows={movements(now, then)} unavailable={!a.actual}
    limitation={a.complete && b.complete ? undefined :
      `Source rows on ${a.actual}/${a.expected} selected and ${b.actual}/${b.expected} comparison days. Missing days may reflect inactivity or gaps.`} />;
}

function SpecialsContent() {
  const { setDataSummary } = useDataContext();
  const { raw, loading: txnLoading } = useTransactions();
  const { summary, loading: sumLoading } = useSummary();
  const { packages, loading: pkgLoading } = usePackages();

  const dataThrough = summary?.dateRange?.[1] ?? null;
  const [requested, setDateRange] = useUrlDateRange(getYTD(dataThrough));
  const { get, replaceParams } = useUrlParams();
  const dateRange = useMemo(() => requested && validSpan(requested) ? requested : getYTD(dataThrough),
    [requested, dataThrough]);
  const period = dateRange;
  const custom = parseDateRangeFromUrl(get('bFrom'), get('bTo'));
  const comparison = custom && validSpan(custom) ? custom :
    compare(period[0] === period[1] ? 'Day' : period[0].endsWith('-01-01') ? 'YTD' : 'Custom', period);
  const [names, setNames] = useState<Set<string> | null>(null);
  useEffect(() => {
    fetch('/data/specialty_cocktails.json').then(r => r.json())
      .then((list: string[]) => setNames(new Set(list.map(normalize))))
      .catch(() => setNames(new Set()));
  }, []);
  const drinks = useMemo(() => names ? raw.filter(row =>
    row.department === 'Bar' && names.has(normalize(row.name))) : [], [names, raw]);
  const [selectedItem, setSelectedItem] = useState<ItemData | null>(null);

  const barFilters = useMemo<Filters>(() => ({
    departments: ['Bar'],
    dateRange,
    categories: [],
    searchTerm: '',
  }), [dateRange]);

  const packageFilters = useMemo<Filters>(() => ({
    departments: [],
    dateRange,
    categories: [],
    searchTerm: '',
  }), [dateRange]);

  const { topItems: barTopItems } = useFilteredData(raw, barFilters);
  const packageFiltered = useMemo(
    () => filterPackages(packages, packageFilters),
    [packages, packageFilters],
  );
  const packageItems = useMemo(
    () => aggregatePackageItems(packageFiltered),
    [packageFiltered],
  );

  const categoryColors = summary?.categoryColors || {};
  const loading = txnLoading || sumLoading || pkgLoading;

  const summaryText = useMemo(() => {
    if (loading) return '';
    const lines = [
      'Dashboard: Specials',
      `Date Range: ${dateRange ? `${dateRange[0]} to ${dateRange[1]}` : 'All time'}`,
      '',
      'Package specials:',
      ...packageItems.slice(0, 10).map(
        (p, i) => `${i + 1}. ${p.name} - ${formatCurrency(p.revenue)} (qty: ${formatNumber(p.quantity)})`,
      ),
    ];
    return lines.join('\n');
  }, [loading, dateRange, packageItems]);

  useEffect(() => {
    if (summaryText) setDataSummary(summaryText);
  }, [summaryText, setDataSummary]);

  if (loading) {
    return (
      <div className="min-h-screen pb-16 flex items-center justify-center">
        <div className="text-secondary animate-pulse text-lg">Loading specials data...</div>
      </div>
    );
  }

  return (
    <main className="min-h-screen pb-16">
      <Nav />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 sm:space-y-8">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-gradient sm:text-3xl">Specials
            <InfoTip label="Specials">The current cocktail list applies to both periods. The export does not track when offers were available.</InfoTip>
          </h1>
          <p className="text-sm text-muted mt-1">
            Package and cocktail sales may overlap; don’t add them to POS totals.
          </p>
        </div>

        <DateRangePicker value={dateRange} onChange={setDateRange} dataThrough={dataThrough} />

        {custom && <button className="underline" onClick={() => replaceParams({ bFrom: null, bTo: null })}>
          Reset custom comparison
        </button>}
        {!names ? <p>Loading cocktail list…</p> : !names.size ? <p>Cocktail list unavailable.</p> : <>
          <CollectionFinding label="Specialty cocktails" source={raw} entries={drinks} period={period} comparison={comparison} />
          <SpecialtyCocktailsPanel items={barTopItems} colors={categoryColors} />
        </>}

        <div className="flex items-center gap-2">
          <h2 className="text-lg font-semibold">Packages</h2>
          <InfoTip label="Packages">Package sales come from the package export for the selected dates. Click a package to see monthly sales.</InfoTip>
        </div>
        <CollectionFinding label="Packages" source={packages} entries={packages} period={period} comparison={comparison} />
        <PackageDetailTable
          items={packageItems}
          colors={categoryColors}
          onItemClick={setSelectedItem}
        />
      </div>

      {selectedItem && (
        <ItemHistoryPanel
          item={selectedItem}
          transactions={packageFiltered}
          colors={categoryColors}
          onClose={() => setSelectedItem(null)}
        />
      )}
    </main>
  );
}

export default function SpecialsPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen pb-16 flex items-center justify-center">
        <div className="text-secondary animate-pulse text-lg">Loading...</div>
      </div>
    }>
      <SpecialsContent />
    </Suspense>
  );
}
