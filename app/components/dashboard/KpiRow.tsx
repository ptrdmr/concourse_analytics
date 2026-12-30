'use client';

import { DollarSign, ShoppingCart, TrendingUp, Package } from 'lucide-react';
import { formatCompact, formatNumber } from '@/lib/format';
import { InfoTip } from '@/components/InfoTip';

interface Props {
  kpis: {
    totalRevenue: number;
    totalQuantity: number;
    totalTransactions: number;
    uniqueItems: number;
  };
  /** Replaces the Sales label when the view is a non-revenue department. */
  revenueLabel?: string;
}

export function KpiRow({ kpis, revenueLabel = 'Sales' }: Props) {
  const cards = [
    { icon: <DollarSign className="w-5 h-5" />, label: revenueLabel, value: formatCompact(kpis.totalRevenue), accent: true, tip: 'Sum of filtered item sales in the selected dates.' },
    { icon: <ShoppingCart className="w-5 h-5" />, label: 'Quantity Sold', value: formatNumber(kpis.totalQuantity), tip: 'Sum of item quantities in the filtered rows.' },
    { icon: <TrendingUp className="w-5 h-5" />, label: 'Transactions', value: formatNumber(kpis.totalTransactions), tip: 'Sum of item-level ticket counts. A ticket with several items can be counted more than once.' },
    { icon: <Package className="w-5 h-5" />, label: 'Unique Items', value: String(kpis.uniqueItems), tip: 'Count of distinct item names in the filtered rows.' },
  ];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {cards.map(c => (
        <div key={c.label} className="card p-5">
          <div className="flex items-center gap-2 text-secondary mb-1.5">
            {c.icon}
            <span className="text-sm">{c.label}</span>
            <InfoTip label={c.label}>{c.tip}</InfoTip>
          </div>
          <div className={`text-2xl font-bold font-mono ${c.accent ? 'text-gradient' : ''}`}>
            {c.value}
          </div>
        </div>
      ))}
    </div>
  );
}
