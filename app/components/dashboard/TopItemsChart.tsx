'use client';

import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, Cell,
} from 'recharts';
import { formatCurrency } from '@/lib/format';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { InfoTip } from '@/components/InfoTip';

interface ItemData {
  name: string;
  revenue: number;
  quantity: number;
  category: string;
}

interface Props {
  items: ItemData[];
  colors: Record<string, string>;
}

const FALLBACK = '#22c55e';

function truncateLabel(name: string, maxLen: number): string {
  if (name.length <= maxLen) return name;
  return `${name.slice(0, maxLen - 1)}…`;
}

function CustomTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: ItemData }> }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="bg-card border border-border-hover rounded-lg px-4 py-3 shadow-xl">
      <p className="text-sm font-semibold text-foreground">{d.name}</p>
      <p className="text-xs text-muted">{d.category}</p>
      <p className="text-sm text-accent mt-1">{formatCurrency(d.revenue)}</p>
    </div>
  );
}

export function TopItemsChart({ items, colors }: Props) {
  const isMobile = useMediaQuery('(max-width: 640px)');
  const leftMargin = isMobile ? 80 : 120;
  const yAxisWidth = isMobile ? 70 : 110;
  const labelMaxLen = isMobile ? 12 : 24;

  return (
    <div className="card p-6">
      <div className="mb-6 flex items-center gap-2">
        <h3 className="text-lg font-semibold text-foreground">Top 20 Items by Sales</h3>
        <InfoTip label="Top 20 items">Highest sales items in the current filters for the selected dates.</InfoTip>
      </div>
      <div className="h-[520px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={items} layout="vertical" margin={{ left: leftMargin, right: 10 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1f1f1f" horizontal={false} />
            <XAxis
              type="number"
              stroke="#525252"
              fontSize={11}
              axisLine={false}
              tickLine={false}
              tickFormatter={v => formatCurrency(v)}
            />
            <YAxis
              type="category"
              dataKey="name"
              stroke="#525252"
              fontSize={isMobile ? 10 : 12}
              axisLine={false}
              tickLine={false}
              width={yAxisWidth}
              tickFormatter={(value: string) => truncateLabel(value, labelMaxLen)}
            />
            <Tooltip content={<CustomTooltip />} />
            <Bar dataKey="revenue" radius={[0, 6, 6, 0]} maxBarSize={24} fillOpacity={0.85}>
              {items.map((entry) => (
                <Cell key={entry.name} fill={colors[entry.category] || FALLBACK} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
