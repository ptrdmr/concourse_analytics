'use client';

import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer,
} from 'recharts';
import { formatCompact, formatCurrency } from '@/lib/format';
import { departmentLabel, revenueForDepartments } from '@/lib/departments';
import { InfoTip } from '@/components/InfoTip';

interface YearData {
  year: number;
  revenue: number;
  transactions: number;
  byDepartment: Record<string, number>;
}

interface Props {
  years: YearData[];
  /** Empty means all departments. */
  departments: string[];
  yearColors: string[];
}

function CustomTooltip({ active, payload, label }: { active?: boolean; payload?: Array<{ value: number }>; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-card border border-border-hover rounded-lg px-4 py-3 shadow-xl">
      <p className="text-xs text-muted mb-1">{label}</p>
      <p className="text-sm font-mono text-foreground">{formatCurrency(payload[0]?.value ?? 0)}</p>
    </div>
  );
}

export function HolidayComparisonChart({ years, departments, yearColors }: Props) {
  const data = years
    .sort((a, b) => a.year - b.year)
    .map((y, i) => ({
      year: String(y.year),
      revenue: revenueForDepartments(y.revenue, y.byDepartment, departments),
      fill: yearColors[i % yearColors.length],
    }));

  return (
    <div className="card p-6">
      <h3 className="mb-1 flex items-center gap-2 text-lg font-semibold text-foreground">Sales by Year
        <InfoTip label="Sales by Year">Holiday sales for each recorded year after the department filter. Weekdays can differ across years.</InfoTip>
      </h3>
      <p className="text-sm text-muted mb-6">
        {departmentLabel(departments)} — {years.length} years
      </p>
      <div className="h-[300px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1f1f1f" vertical={false} />
            <XAxis
              dataKey="year"
              stroke="#525252"
              fontSize={11}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              stroke="#525252"
              fontSize={11}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v) => formatCompact(v)}
            />
            <Tooltip content={<CustomTooltip />} />
            <Bar
              dataKey="revenue"
              fill="#22c55e"
              radius={[4, 4, 0, 0]}
              maxBarSize={60}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
