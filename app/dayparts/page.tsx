'use client';

import { useState, useMemo, useEffect, Suspense } from 'react';
import { Nav } from '@/components/Nav';
import { InfoTip } from '@/components/InfoTip';
import { DateRangePicker } from '@/components/dashboard/DateRangePicker';
import { DayShapeChart } from '@/components/dashboard/DayShapeChart';
import { DaypartHeatmap } from '@/components/dashboard/DaypartHeatmap';
import { TimeSlotTopItems } from '@/components/dashboard/TimeSlotTopItems';
import { DaypartItemFilter } from '@/components/dashboard/DaypartItemFilter';
import { CategoryMultiSelect } from '@/components/dashboard/CategoryMultiSelect';
import {
  useIntradayIndex,
  useIntradayData,
  useIntradayDepartments,
  type IntradayFilters,
} from '@/hooks/useIntraday';
import { getYTD } from '@/lib/date-ranges';
import { useUrlDateRange, useUrlDepartments } from '@/hooks/useUrlFilters';
import { DepartmentPills, NonRevenueNotice } from '@/components/dashboard/DepartmentPills';
import { BUNDLED_NON_REVENUE, departmentLabel, isNonRevenueSelection, nonRevenueNames } from '@/lib/departments';
import { useDataThrough } from '@/hooks/useTransactions';
import { buildDaypartsSummary } from '@/lib/build-data-summary';
import { useDataContext } from '@/context/DataContext';
import {
  buildDayShapeSeries,
  buildHeatmap,
  buildLaborDayShape,
  countDaysByDow,
  countDaysByDowFromData,
  explainTimedPeak,
  topItemsForSlot,
  getDayLabel,
} from '@/lib/intraday';
import { useIntradayLabor } from '@/hooks/useIntradayLabor';
import type { IntradayMetric, TimeResolution } from '@/lib/intraday';

const ALL_DOW = [0, 1, 2, 3, 4, 5, 6];

const DAY_OPTIONS = [
  { dow: 1, label: 'Mon' },
  { dow: 2, label: 'Tue' },
  { dow: 3, label: 'Wed' },
  { dow: 4, label: 'Thu' },
  { dow: 5, label: 'Fri' },
  { dow: 6, label: 'Sat' },
  { dow: 0, label: 'Sun' },
];

const RESOLUTION_OPTIONS: { value: TimeResolution; label: string }[] = [
  { value: 30, label: '30 min' },
  { value: 60, label: '1 hr' },
  { value: 120, label: '2 hr' },
];

export default function DaypartsPage() {
  return (
    <Suspense fallback={
      <main className="min-h-screen pb-16">
        <Nav />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 text-center text-muted animate-pulse">
          Loading Time of Day…
        </div>
      </main>
    }>
      <DaypartsContent />
    </Suspense>
  );
}

function DaypartsContent() {
  const { setDataSummary } = useDataContext();
  const { index, loading: indexLoading, error: indexError } = useIntradayIndex();
  const departments = useIntradayDepartments(index);

  const [selectedDepts, setSelectedDepts] = useUrlDepartments();
  const dataThrough = useDataThrough();
  const [dateRange, setDateRange] = useUrlDateRange(getYTD(dataThrough));
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>(ALL_DOW);
  const [resolution, setResolution] = useState<TimeResolution>(60);
  const [metric, setMetric] = useState<IntradayMetric>('quantity');
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedItems, setSelectedItems] = useState<string[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const [showLabor, setShowLabor] = useState(false);

  const { laborDays, available: laborAvailable } = useIntradayLabor();

  useEffect(() => {
    if (departments.length === 0) return;
    const known = selectedDepts.filter(d => departments.includes(d));
    if (known.length !== selectedDepts.length) setSelectedDepts(known);
  }, [departments, selectedDepts, setSelectedDepts]);

  const filters: IntradayFilters = useMemo(
    () => ({ departments: selectedDepts, dateRange, daysOfWeek, categories, selectedItems }),
    [selectedDepts, dateRange, daysOfWeek, categories, selectedItems],
  );

  const { filteredSales, dayCount, categories: availableCategories, availableItems, loading, isReady } =
    useIntradayData(index, filters);

  const singleDay = dateRange !== null && dateRange[0] === dateRange[1];

  const effectiveDayCount = useMemo(() => {
    if (singleDay) return 1;
    if (dateRange) return dayCount;
    const uniqueDates = new Set<string>();
    for (const r of filteredSales) {
      if (daysOfWeek.length === 0 || daysOfWeek.includes(new Date(r.date + 'T12:00:00').getDay())) {
        uniqueDates.add(r.date);
      }
    }
    return uniqueDates.size || 1;
  }, [dateRange, dayCount, filteredSales, daysOfWeek, singleDay]);

  const dayCountsByDow = useMemo(() => {
    if (dateRange) return countDaysByDow(dateRange, daysOfWeek);
    return countDaysByDowFromData(filteredSales, daysOfWeek);
  }, [dateRange, daysOfWeek, filteredSales]);

  const dayShapeSeries = useMemo(
    () => buildDayShapeSeries(
      filteredSales,
      resolution,
      daysOfWeek,
      dayCountsByDow,
      singleDay,
    ),
    [filteredSales, resolution, daysOfWeek, dayCountsByDow, singleDay],
  );

  const singleSeriesView = dayShapeSeries.length === 1;

  const laborDayCount = useMemo(() => {
    if (singleDay) return 1;
    if (daysOfWeek.length === 1) return dayCountsByDow[daysOfWeek[0]] || effectiveDayCount;
    return effectiveDayCount;
  }, [singleDay, daysOfWeek, dayCountsByDow, effectiveDayCount]);

  const laborSeries = useMemo(() => {
    if (!laborAvailable || !singleSeriesView || daysOfWeek.length === 0) return [];
    const dayOfWeek = singleDay ? null : (daysOfWeek.length === 1 ? daysOfWeek[0] : null);
    return buildLaborDayShape(laborDays, {
      dateRange,
      dayOfWeek,
      resolution,
      dayCount: laborDayCount,
      singleDay,
    });
  }, [
    laborAvailable,
    singleSeriesView,
    daysOfWeek,
    laborDays,
    dateRange,
    resolution,
    laborDayCount,
    singleDay,
  ]);

  const laborCount = useMemo(() => Object.entries(laborDays).filter(([date, day]) =>
    (!dateRange || (date >= dateRange[0] && date <= dateRange[1])) &&
    daysOfWeek.includes(new Date(date + 'T12:00:00').getDay()) && Object.keys(day.slots).length
  ).length, [laborDays, dateRange, daysOfWeek]);
  const canShowLaborToggle = laborAvailable && singleSeriesView && laborCount === laborDayCount &&
    laborSeries.some(point => (metric === 'revenue' ? point.avgCost : point.avgHeadcount) > 0);
  const activeDays = useMemo(() => new Set(filteredSales.map(r => r.date)).size, [filteredSales]);
  const matchingDays = Object.values(dayCountsByDow).reduce((sum, count) => sum + count, 0);

  const heatmapCells = useMemo(() => {
    return buildHeatmap(filteredSales, resolution, dayCountsByDow);
  }, [filteredSales, resolution, dayCountsByDow]);

  const topItems = useMemo(
    () => topItemsForSlot(filteredSales, selectedSlot, resolution, effectiveDayCount),
    [filteredSales, selectedSlot, resolution, effectiveDayCount],
  );

  const timedFinding = useMemo(() => explainTimedPeak({
    series: dayShapeSeries,
    metric,
    labor: laborSeries,
    laborRecordedDays: laborCount,
    laborExpectedDays: laborDayCount,
    singleClock: singleSeriesView,
  }), [dayShapeSeries, metric, laborSeries, laborCount, laborDayCount, singleSeriesView]);

  const summaryText = useMemo(() => {
    if (!isReady || !filteredSales.length) return '';
    let peakSlot: string | undefined;
    let peakValue: number | undefined;
    for (const series of dayShapeSeries) {
      for (const slot of series.slots) {
        const val = metric === 'revenue' ? slot.avgRevenue : slot.avgQuantity;
        if (peakValue == null || val > peakValue) {
          peakValue = val;
          peakSlot = slot.label;
        }
      }
    }
    return buildDaypartsSummary({
      departments: selectedDepts,
      dateRange,
      metric,
      dayCount,
      peakSlot,
      peakValue,
    }) + `\n${timedFinding.peak}\n${timedFinding.staffing}`;
  }, [isReady, filteredSales, dayShapeSeries, selectedDepts, dateRange, metric, dayCount, timedFinding]);

  useEffect(() => {
    setDataSummary(summaryText);
  }, [summaryText, setDataSummary]);

  const allDaysSelected =
    daysOfWeek.length === ALL_DOW.length && ALL_DOW.every(d => daysOfWeek.includes(d));

  function selectAllDays() {
    setDaysOfWeek(ALL_DOW);
  }

  function toggleDay(dow: number) {
    setDaysOfWeek(prev =>
      prev.includes(dow) ? prev.filter(d => d !== dow) : [...prev, dow],
    );
  }

  if (indexLoading) {
    return (
      <main className="min-h-screen pb-16">
        <Nav />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 text-center text-muted animate-pulse">
          Loading Time of Day…
        </div>
      </main>
    );
  }

  if (indexError || !index) {
    return (
      <main className="min-h-screen pb-16">
        <Nav />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 text-center">
          <p className="text-red-400 mb-2">Failed to load intraday data.</p>
          <p className="text-sm text-muted">Run <code className="text-accent">python scripts/export_dashboards.py</code> to generate intraday JSON.</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen pb-16">
      <Nav />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold">Time of Day <InfoTip label="Time of Day">
            The business day starts at 4 AM. Only items with a recorded time appear here.
            Adjustments and untimed activity are excluded, so totals may differ from POS net sales.
          </InfoTip></h1>
        </div>

        {/* Department */}
        <DepartmentPills
          options={departments}
          selected={selectedDepts}
          nonRevenue={nonRevenueNames(index)}
          onChange={next => { setSelectedDepts(next); setCategories([]); setSelectedItems([]); setSelectedSlot(null); }}
        />
        {isNonRevenueSelection(selectedDepts, nonRevenueNames(index)) && (
          <NonRevenueNotice label={BUNDLED_NON_REVENUE[selectedDepts[0]] ?? 'Held for someone else'} />
        )}

        {/* Date range */}
        <DateRangePicker value={dateRange} onChange={setDateRange} dataThrough={dataThrough} />

        {/* Day of week */}
        <div className="space-y-2">
          <p className="text-xs text-muted uppercase tracking-wide">Day of week <InfoTip label="Day of week">
            Choose weekdays within the date range. For example, select Saturday to see a typical Saturday and compare staffing at the same time.
          </InfoTip></p>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={selectAllDays}
              aria-pressed={allDaysSelected}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                allDaysSelected
                  ? 'bg-accent/20 text-accent border border-accent/40'
                  : 'bg-overlay/5 text-muted hover:text-secondary border border-transparent'
              }`}
            >
              All
            </button>
            {DAY_OPTIONS.map(({ dow, label }) => (
              <button
                key={dow}
                onClick={() => toggleDay(dow)}
                aria-pressed={daysOfWeek.includes(dow)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                  daysOfWeek.includes(dow)
                    ? 'bg-accent/20 text-accent border border-accent/40'
                    : 'bg-overlay/5 text-muted hover:text-secondary border border-transparent'
                }`}
              >
                {label}
              </button>
            ))}
            {daysOfWeek.length > 0 && (
              <button
                onClick={() => setDaysOfWeek([])}
                className="px-3 py-1.5 rounded-full text-xs text-muted hover:text-foreground"
              >
                Clear
              </button>
            )}
          </div>
          <p className="text-xs text-muted">
            {daysOfWeek.length === 0
              ? 'No days selected — pick days or click All to view patterns'
              : `Showing: ${
                  allDaysSelected
                    ? 'All days'
                    : [...daysOfWeek]
                        .sort((a, b) => [1, 2, 3, 4, 5, 6, 0].indexOf(a) - [1, 2, 3, 4, 5, 6, 0].indexOf(b))
                        .map(d => getDayLabel(d))
                        .join(', ')
                } · ${matchingDays} matching calendar days`}
          </p>
        </div>

        {/* Resolution + metric */}
        <div className="flex flex-wrap gap-4 items-center">
          <div className="flex gap-1.5">
            {RESOLUTION_OPTIONS.map(opt => (
              <button
                key={opt.value}
                aria-pressed={resolution === opt.value}
                onClick={() => { setResolution(opt.value); setSelectedSlot(null); }}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                  resolution === opt.value
                    ? 'bg-accent/20 text-accent border border-accent/40'
                    : 'bg-overlay/5 text-muted hover:text-secondary border border-transparent'
                }`}
              >
                {opt.label}
              </button>
            ))}
            <InfoTip label="Time intervals">Shorter intervals reveal brief rushes. Longer intervals combine more activity, so their peak values can be higher.</InfoTip>
          </div>
          <div className="flex gap-1.5">
            {(['quantity', 'revenue'] as IntradayMetric[]).map(m => (
              <button
                key={m}
                aria-pressed={metric === m}
                onClick={() => setMetric(m)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors capitalize ${
                  metric === m
                    ? 'bg-accent/20 text-accent border border-accent/40'
                    : 'bg-overlay/5 text-muted hover:text-secondary border border-transparent'
                }`}
              >
                {m === 'revenue' && isNonRevenueSelection(selectedDepts, nonRevenueNames(index)) ? 'collected' : m}
              </button>
            ))}
          </div>
          {canShowLaborToggle && (
            <button
              type="button"
              onClick={() => setShowLabor(prev => !prev)}
              aria-pressed={showLabor}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                showLabor
                  ? 'bg-[#f97316]/20 text-[#f97316] border border-[#f97316]/40'
                  : 'bg-overlay/5 text-muted hover:text-secondary border border-transparent'
              }`}
            >
              {showLabor ? 'Hide venue labor' : 'Show venue labor'}
            </button>
          )}
        </div>

        {/* Item + category filters */}
        <div className="flex flex-wrap items-start gap-6">
          <DaypartItemFilter
            items={availableItems}
            selected={selectedItems}
            onChange={setSelectedItems}
          />
          <CategoryMultiSelect
            categories={availableCategories}
            selected={categories}
            onChange={setCategories}
          />
        </div>

        {loading && (
          <p className="text-sm text-muted animate-pulse">
            Loading {selectedDepts.length === 0 ? 'all departments' : departmentLabel(selectedDepts)} data...
          </p>
        )}

        {isReady && daysOfWeek.length === 0 && !loading && (
          <div className="card p-8 text-center text-muted">
            Select one or more days of the week, or click All, to view hourly patterns.
          </div>
        )}

        {isReady && daysOfWeek.length > 0 && filteredSales.length === 0 && !loading && (
          <div className="card p-8 text-center text-muted">
            No timed activity available for these filters. Missing data doesn’t establish zero sales.
          </div>
        )}

        {isReady && daysOfWeek.length > 0 && filteredSales.length > 0 && (
          <div className="space-y-6">
            <aside className="grid gap-4 rounded-xl border border-border bg-card p-4 text-sm sm:grid-cols-3">
              <div>
                <p className="text-secondary">Peak timed {metric === 'quantity' ? 'quantity' : 'sales'} <InfoTip label="Peak activity">
                  The time interval with the highest average for your filters, not the busiest individual sale. Only items with a recorded time count.
                </InfoTip></p>
                <strong>{timedFinding.peakValue}</strong>
              </div>
              <div>
                <p className="text-secondary">Venue staffing at peak <InfoTip label="Staffing at peak">
                  Staffing covers the whole venue, not just the selected items or departments. We compare the same clock time only when labor records cover every matching date.
                </InfoTip></p>
                <strong>{timedFinding.staffingValue}</strong>
              </div>
              <div>
                <p className="text-secondary">Days with activity <InfoTip label="Days with activity">
                  Counts dates with at least one matching timed item. All selected calendar days count toward the average. A missing entry does not prove zero sales.
                </InfoTip></p>
                <strong>{activeDays} of {matchingDays} days</strong>
                {activeDays < matchingDays && <p className="text-xs text-secondary">Gaps can lower the average.</p>}
              </div>
            </aside>
            <DayShapeChart
              series={dayShapeSeries}
              metric={metric}
              resolution={resolution}
              singleDay={singleDay}
              laborSeries={laborSeries}
              showLabor={showLabor && canShowLaborToggle}
              onSlotClick={setSelectedSlot}
            />

            <DaypartHeatmap
              cells={heatmapCells}
              metric={metric}
              resolution={resolution}
              selectedSlot={selectedSlot}
              onCellClick={(slot) => setSelectedSlot(slot)}
            />

            <TimeSlotTopItems
              items={topItems}
              selectedSlot={selectedSlot}
              resolution={resolution}
              metric={metric}
              singleDay={singleDay}
            />
          </div>
        )}
      </div>
    </main>
  );
}
