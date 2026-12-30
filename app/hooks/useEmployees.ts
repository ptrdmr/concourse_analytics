'use client';

import { useMemo } from 'react';
import { useManagerData } from './useManagerData';
import type { EmployeesData, EmployeeProfile } from '@/types';

export function useEmployees() {
  const { data: payload, loading } = useManagerData<EmployeesData>('employees');
  const data = Array.isArray(payload?.employees) ? payload : null;
  const available = data !== null;

  const employees = useMemo((): EmployeeProfile[] => data?.employees ?? [], [data]);
  const dateRange = useMemo((): [string, string] => data?.dateRange ?? ['', ''], [data]);
  const laborDateRange = useMemo((): [string, string] => {
    if (data?.laborDateRange?.[0] && data?.laborDateRange?.[1]) {
      return data.laborDateRange;
    }
    return ['', ''];
  }, [data]);

  return {
    data,
    employees,
    dateRange,
    laborDateRange,
    loading,
    available,
  };
}
