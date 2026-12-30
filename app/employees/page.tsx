'use client';

import { useEffect, useMemo, useState } from 'react';
import { Nav } from '@/components/Nav';
import { InfoTip } from '@/components/InfoTip';
import { ManagerReview, type ReviewFilters } from '@/components/ManagerReview';
import { useEmployees } from '@/hooks/useEmployees';
import { EmployeeRoster, type RosterSortKey } from '@/components/employees/EmployeeRoster';
import { EmployeeSnapshot } from '@/components/employees/EmployeeSnapshot';
import {
  allRoles,
  computeEmployeeRankings,
  intersectPeriod,
  rollupEmployee,
} from '@/lib/employee-metrics';
import type { EmployeePeriod } from '@/types';

const PERIODS: { value: EmployeePeriod; label: string }[] = [
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
  { value: 365, label: '365 days' },
  { value: 'all', label: 'All time' },
];

const SORT_OPTIONS: { value: RosterSortKey; label: string }[] = [
  { value: 'sales', label: 'Sales' },
  { value: 'tipsPerHour', label: 'Tips / hr' },
  { value: 'salesPerHour', label: 'Sales / hr' },
  { value: 'hours', label: 'Hours' },
  { value: 'name', label: 'Name' },
];

export default function EmployeesPage() {
  return (
    <>
      <Nav />
      <ManagerReview title="Employees" report={EmployeesReport} />
    </>
  );
}

function EmployeesReport({ range }: ReviewFilters) {
  const { employees, dateRange, laborDateRange, loading, available } = useEmployees();
  const [period, setPeriod] = useState<EmployeePeriod | 'review'>(range ? 'review' : 90);
  const scope = useMemo(() => period === 'review' && range
    ? intersectPeriod(...range, ...dateRange) : null, [period, range, dateRange]);
  const matched = scope && intersectPeriod(...scope, ...laborDateRange);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('All');
  const [sortKey, setSortKey] = useState<RosterSortKey>('sales');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const roles = useMemo(() => allRoles(employees), [employees]);

  const rollups = useMemo(() => {
    const bounds = period === 'review' ? scope : period;
    if (!bounds) return [];
    return employees
      .map((e) => rollupEmployee(e, bounds, dateRange, laborDateRange))
      .filter((r) => {
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          if (!r.displayName.toLowerCase().includes(q)) return false;
        }
        if (roleFilter !== 'All') {
          if (!r.roles.some((x) => x.toLowerCase() === roleFilter.toLowerCase())) return false;
        }
        return r.sales > 0 || r.totalTips > 0 || r.hours > 0 ||
          (period === 'review' && (r.sales !== 0 || r.totalTips !== 0 || r.tickets > 0));
      });
  }, [employees, period, scope, dateRange, laborDateRange, search, roleFilter]);

  useEffect(() => {
    if (rollups.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !rollups.some((r) => r.employeeId === selectedId)) {
      setSelectedId(rollups[0].employeeId);
    }
  }, [rollups, selectedId]);

  const selectedRollup = rollups.find((r) => r.employeeId === selectedId) ?? null;
  const selectedProfile = employees.find((e) => e.id === selectedId) ?? null;
  const rankings = useMemo(() => {
    if (!selectedRollup) {
      return {
        salesRank: null,
        salesPercentile: null,
        tipsPerHourRank: null,
        tipsPerHourPercentile: null,
        splhRank: null,
        splhPercentile: null,
        hoursRank: null,
        hoursPercentile: null,
        peerCount: 0,
        roleLabel: null,
      };
    }
    return computeEmployeeRankings(rollups, selectedRollup, employees);
  }, [rollups, selectedRollup, employees]);

  const formatRangeLabel = (start: string, end: string) => {
    if (!start || !end) return '';
    const fmt = (iso: string) => {
      const [y, m, d] = iso.split('-').map(Number);
      return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', year: 'numeric', day: 'numeric' });
    };
    return `${fmt(start)} – ${fmt(end)}`;
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="text-secondary animate-pulse text-lg mb-2">Loading employees…</div>
          <p className="text-sm text-muted">Fetching employee snapshot data</p>
        </div>
      </div>
    );
  }

  if (!available) {
    return (
      <main className="min-h-screen pb-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
          <h1 className="text-2xl font-bold text-gradient">Employees</h1>
          <p className="text-secondary mt-2">
            Employee data is unavailable. Lock and unlock to retry.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen pb-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gradient inline-flex items-center gap-2">
            Employees
            <InfoTip label="Employees">Per-employee snapshot of POS sales and tips (gratuity plus VIP and party service charges) with 7shifts hours and wage. Rankings compare people in the current roster filter.</InfoTip>
          </h1>
        </div>

        <div className="card p-4 sm:p-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="flex flex-col gap-1 text-xs text-muted">
              Period
              <select
                value={String(period)}
                onChange={(e) => {
                  const v = e.target.value;
                  setPeriod(v === 'review' || v === 'all' ? v : (Number(v) as EmployeePeriod));
                }}
                className="rounded-lg bg-background/40 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
              >
                {range && <option value="review">Review · {formatRangeLabel(...range)}</option>}
                {PERIODS.map((p) => (
                  <option key={String(p.value)} value={String(p.value)}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Role
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="rounded-lg bg-background/40 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
              >
                <option value="All">All roles</option>
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Sort roster by
              <select
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as RosterSortKey)}
                className="rounded-lg bg-background/40 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
              >
                {SORT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Search
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Name…"
                className="rounded-lg bg-background/40 border border-border px-3 py-2 text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent/40"
              />
            </label>
          </div>
          <p className="text-xs text-muted mt-3">
            Showing {rollups.length} active employees
            {dateRange[0] && dateRange[1] ? (
              <>
                {' '}
                · POS coverage {formatRangeLabel(dateRange[0], dateRange[1])}
              </>
            ) : null}
            {laborDateRange[0] && laborDateRange[1] ? (
              <>
                {' '}
                · 7shifts coverage {formatRangeLabel(laborDateRange[0], laborDateRange[1])}
              </>
            ) : null}
          </p>
        </div>

        {period === 'review' && (
          <details open className="card p-4 space-y-2 text-sm">
            <summary className="cursor-pointer font-semibold">Review staff · {scope ? formatRangeLabel(...scope) : 'No POS coverage'}</summary>
            {scope && <>
              <p className="text-secondary inline-flex flex-wrap items-center gap-1">
                {matched ? `Matched hours: ${formatRangeLabel(...matched)}.` : 'No overlapping 7shifts coverage.'}
                {' '}A dash means no linked hours recorded.
                <InfoTip label="Review staff">Sales mix and top items follow this window only when the file supports it. Otherwise they stay under All-time POS profile.</InfoTip>
              </p>
              <div className="max-h-80 overflow-auto">
              <table className="w-full text-right tabular-nums">
                <thead><tr><th className="text-left">Staff</th><th>POS sales</th><th>Matched hours</th></tr></thead>
                <tbody>
                  {[...rollups].sort((a, b) => sortKey === 'name'
                    ? a.displayName.localeCompare(b.displayName)
                    : (b[sortKey] ?? -Infinity) - (a[sortKey] ?? -Infinity)).map(r => (
                    <tr key={r.employeeId} className="border-t border-border">
                      <td className="text-left py-2">
                        <a href="#staff-detail" className="text-accent underline"
                          onClick={() => setSelectedId(r.employeeId)}>{r.displayName}</a>
                      </td>
                      <td>{r.sales.toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</td>
                      <td>{r.laborLinked ? r.hours.toFixed(2) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
              {!rollups.length && <p>No matching staff activity.</p>}
            </>}
          </details>
        )}

        <div id="staff-detail" className="grid lg:grid-cols-[minmax(280px,360px)_1fr] gap-6 items-start">
          <EmployeeRoster
            rollups={rollups}
            selectedId={selectedId}
            sortKey={sortKey}
            onSelect={setSelectedId}
          />
          {selectedRollup && selectedProfile ? (
            <EmployeeSnapshot
              rollup={selectedRollup}
              profile={selectedProfile}
              rankings={rankings}
              allRollups={rollups}
            />
          ) : (
            <div className="card p-8 text-center text-secondary">Select an employee from the roster</div>
          )}
        </div>
      </div>
    </main>
  );
}
