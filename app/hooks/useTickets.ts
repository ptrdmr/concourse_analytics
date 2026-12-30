'use client';

import { useManagerData } from './useManagerData';
import type { Ticket } from '@/types';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const EMPTY: Ticket[] = [];

export function useTicketMonths() {
  const { data, loading } = useManagerData<string[]>('months');
  const months = Array.isArray(data) ? data.filter(m => typeof m === 'string' && MONTH.test(m)) : [];
  return { months, loading };
}

export function useTicketDetail(yearMonth: string | null) {
  const { data, loading } = useManagerData<Ticket[]>(yearMonth && MONTH.test(yearMonth) ? yearMonth : null);
  return {
    tickets: Array.isArray(data) ? data : EMPTY,
    loading,
    error: Boolean(yearMonth && !loading && !Array.isArray(data)),
  };
}
