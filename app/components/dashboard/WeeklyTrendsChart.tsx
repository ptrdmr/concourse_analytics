'use client';

import {
  ComposedChart, Line, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer,
} from 'recharts';
import { formatCompact, formatCurrency, formatNumber } from '@/lib/format';
import { InfoTip } from '@/components/InfoTip';

interface WeekData {
  week: string;
  revenue: number;
  transactions: number;
}

interface Props {
  data: WeekData[];
}

function CustomTooltip({ active, payload, label }: { active?: boolean; payload?: Array<{ value: number; dataKey: string }>; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-card border border-border-hover rounded-lg px-4 py-3 shadow-xl">
      <p className="text-xs text-muted mb-1">Week of {label}</p>
      {payload.map(p => (
        <p key={p.dataKey} className="text-sm">
          <span className="text-secondary">{p.dataKey === 'revenue' ? 'Sales' : 'Transactions'}: </span>
          <span className="text-foreground font-mono">
            {p.dataKey === 'revenue' ? formatCurrency(p.value) : formatNumber(p.value)}
          </span>
        </p>
      ))}
    </div>
  );
}

export function WeeklyTrendsChart({ data }: Props) {
  const displayData = data.slice(-52);

  return (
    <div className="card p-6">
      <div className="mb-6 flex items-center gap-2">
        <h3 className="text-lg font-semibold text-foreground">Weekly Trends</h3>
        <InfoTip label="Weekly Trends">Last 52 Monday-start weeks in the current filters. The line is sales; bars are summed item-level ticket counts.</InfoTip>
      </div>
      <div className="h-[300px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={displayData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1f1f1f" vertical={false} />
            <XAxis
              dataKey="week"
              stroke="#525252"
              fontSize={11}
              axisLine={false}
              tickLine={false}
              tickFormatter={v => v.slice(5)}
              interval={Math.max(Math.floor(displayData.length / 8), 1)}
            />
            <YAxis
              yAxisId="revenue"
              stroke="#525252"
              fontSize={11}
              axisLine={false}
              tickLine={false}
              tickFormatter={v => formatCompact(v)}
            />
            <YAxis
              yAxisId="txns"
              orientation="right"
              stroke="#525252"
              fontSize={11}
              axisLine={false}
              tickLine={false}
              tickFormatter={v => formatNumber(v)}
            />
            <Tooltip content={<CustomTooltip />} />
            <Bar
              yAxisId="txns"
              dataKey="transactions"
              fill="#4ade80"
              fillOpacity={0.2}
              radius={[2, 2, 0, 0]}
              maxBarSize={12}
            />
            <Line
              yAxisId="revenue"
              type="monotone"
              dataKey="revenue"
              stroke="#22c55e"
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, fill: '#22c55e', stroke: '#000', strokeWidth: 2 }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
