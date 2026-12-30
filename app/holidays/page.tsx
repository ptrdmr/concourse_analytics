'use client';

import { useState, useEffect, useMemo, Suspense } from 'react';
import { Nav } from '@/components/Nav';
import { InfoTip } from '@/components/InfoTip';
import { HolidaySelector } from '@/components/dashboard/HolidaySelector';
import { DepartmentPills } from '@/components/dashboard/DepartmentPills';
import { HolidayRanking } from '@/components/dashboard/HolidayRanking';
import { HolidayYoYTable } from '@/components/dashboard/HolidayYoYTable';
import { HolidayComparisonChart } from '@/components/dashboard/HolidayComparisonChart';
import { useUrlDepartments, useUrlString } from '@/hooks/useUrlFilters';
import { BUNDLED_NON_REVENUE, revenueForDepartments } from '@/lib/departments';
import { buildHolidaysSummary } from '@/lib/build-data-summary';
import { useDataContext } from '@/context/DataContext';
import { SalesFinding } from '@/components/SalesFinding';
import { cents, movements } from '@/lib/sales-finding';
import { useSummary } from '@/hooks/useTransactions';

interface HolidayYearData {
  year: number;
  startDate: string;
  endDate: string;
  revenue: number;
  transactions: number;
  byDepartment: Record<string, number>;
}

interface HolidayData {
  name: string;
  years: HolidayYearData[];
}

interface HolidayAnalysisData {
  generatedAt: string;
  holidays: HolidayData[];
  yearColors: string[];
}

export default function HolidaysPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen pb-16 flex items-center justify-center">
        <div className="text-secondary animate-pulse text-lg">Loading holiday data...</div>
      </div>
    }>
      <HolidaysContent />
    </Suspense>
  );
}

function HolidaysContent() {
  const { summary, loading: summaryLoading } = useSummary();
  const { setDataSummary } = useDataContext();
  const [data, setData] = useState<HolidayAnalysisData | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedHoliday, setSelectedHoliday] = useUrlString('holiday', '');
  const [selectedDepts, setSelectedDepts] = useUrlDepartments();

  useEffect(() => {
    fetch('/data/holiday_analysis.json')
      .then((r) => {
        if (!r.ok) throw new Error(`Failed to load (${r.status})`);
        return r.json();
      })
      .then((d) => {
        setData(d);
        if (d?.holidays?.length > 0 && !selectedHoliday) {
          setSelectedHoliday(d.holidays[0].name);
        }
      })
      .catch((err) => {
        console.error('Holiday data load error:', err instanceof Error ? err.message : err);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (data?.holidays?.length && !data.holidays.some((h) => h.name === selectedHoliday)) {
      setSelectedHoliday(data.holidays[0].name);
    }
  }, [data, selectedHoliday]);

  const selectedData = useMemo(() => {
    if (!data) return null;
    const holiday = data.holidays.find((h) => h.name === selectedHoliday);
    if (!holiday) return null;
    // The holiday export also includes empty placeholders for future dates.
    const years = holiday.years.filter(y =>
      Object.keys(y.byDepartment ?? {}).length > 0 &&
      (!summary || (y.startDate >= summary.dateRange[0] && y.endDate <= summary.dateRange[1])))
      .sort((a, b) => a.year - b.year);
    return { ...holiday, years, omitted: holiday.years.length - years.length };
  }, [data, selectedHoliday, summary]);

  const availableDepartments = useMemo(() => {
    if (!selectedData?.years) return [];
    const depts = new Set<string>();
    for (const y of selectedData.years) {
      if (y.byDepartment) {
        Object.keys(y.byDepartment).forEach((d) => depts.add(d));
      }
    }
    // Keep a selected department visible even if this holiday has no sales for it.
    selectedDepts.forEach((d) => depts.add(d));
    return ['All', ...Array.from(depts).sort()];
  }, [selectedData, selectedDepts]);

  const rankingYears = useMemo(() => {
    if (!selectedData) return [];
    return selectedData.years.map((y) => ({
      year: y.year,
      revenue: revenueForDepartments(y.revenue, y.byDepartment, selectedDepts),
      transactions: y.transactions,
    }));
  }, [selectedData, selectedDepts]);

  const summaryText = useMemo(() => {
    if (!selectedHoliday || rankingYears.length === 0) return '';
    return buildHolidaysSummary({
      holiday: selectedHoliday,
      departments: selectedDepts,
      years: rankingYears,
    });
  }, [selectedHoliday, selectedDepts, rankingYears]);

  useEffect(() => {
    if (summaryText) setDataSummary(summaryText);
  }, [summaryText, setDataSummary]);

  if (loading || summaryLoading) {
    return (
      <div className="min-h-screen pb-16 flex items-center justify-center">
        <div className="text-secondary animate-pulse text-lg">Loading holiday data...</div>
      </div>
    );
  }

  if (!data?.holidays?.length) {
    return (
      <main className="min-h-screen pb-16">
        <Nav />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12 text-center">
          <h2 className="text-2xl font-bold text-foreground mb-2">Holiday Analysis</h2>
          <p className="text-secondary">
            No holiday data available. Run <code className="text-accent">python scripts/export_dashboards.py</code> to generate.
          </p>
        </div>
      </main>
    );
  }

  const [latest, prior] = [...(selectedData?.years ?? [])].reverse();
  function amounts(y: HolidayYearData) {
    return Object.entries(y.byDepartment)
      .filter(([name]) => selectedDepts.length ? selectedDepts.includes(name) : !(name in BUNDLED_NON_REVENUE))
      .map(([name, revenue]) => ({ name, revenue }));
  }
  const amount = (y: HolidayYearData) => cents(revenueForDepartments(y.revenue, y.byDepartment, selectedDepts));

  return (
    <main className="min-h-screen pb-16">
      <Nav />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 sm:space-y-8">
        <div>
          <h1 className="mb-2 flex items-center gap-2 text-2xl font-bold text-foreground sm:text-3xl">Holidays
            <InfoTip label="Holidays">Compare the same named holiday across years. Related days such as a holiday weekend are grouped in the selector.</InfoTip>
          </h1>
          <p className="text-secondary">
            Weekdays can differ. Transaction counts cover the whole venue, even when sales are filtered.
          </p>
        </div>

        <div className="space-y-4">
          <h3 className="flex items-center gap-2 text-sm font-medium text-secondary">Select Holiday
            <InfoTip label="Select Holiday">Pick a group, then a day in that group. Sales use the holiday date range from the export.</InfoTip>
          </h3>
          <HolidaySelector
            holidays={data.holidays.map((h) => h.name)}
            selected={selectedHoliday}
            onChange={setSelectedHoliday}
          />
        </div>

        {selectedData && (
          <>
            <DepartmentPills
              options={availableDepartments}
              selected={selectedDepts}
              nonRevenue={Object.keys(BUNDLED_NON_REVENUE)}
              onChange={setSelectedDepts}
            />

            <p className="text-sm text-secondary">
              Holiday export: {data.generatedAt.slice(0, 10)}. {summary ? `POS through ${summary.dateRange[1]}.` : 'POS date coverage unavailable.'}
              {selectedData.omitted > 0 && ` Excluded ${selectedData.omitted} occurrence(s) outside coverage or without recorded activity.`}
              {' '}Percentages compare adjacent available rows, which may skip years.
            </p>
            {latest && prior ? <SalesFinding
              total={{ name: `${selectedHoliday} sales`, now: amount(latest), then: amount(prior) }}
              rows={movements(amounts(latest), amounts(prior))}
              period={[latest.startDate, latest.endDate]} comparison={[prior.startDate, prior.endDate]}
              source="Holiday POS" limitation={!summary ? 'POS date coverage unavailable.' :
                latest.year !== prior.year + 1 ? 'No consecutive annual observations.' : undefined}
              detailNote={selectedDepts.length === 1 ? 'Item detail is not available in this department summary.' : undefined}
            /> : <p role="status">Two recorded holiday dates are needed to explain a change.</p>}
            {latest && <>
            <HolidayRanking years={rankingYears} yearColors={data.yearColors} />

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
              <HolidayComparisonChart
                years={selectedData.years}
                departments={selectedDepts}
                yearColors={data.yearColors}
              />
              <HolidayYoYTable years={selectedData.years} departments={selectedDepts} />
            </div>
            </>}
          </>
        )}
      </div>
    </main>
  );
}
