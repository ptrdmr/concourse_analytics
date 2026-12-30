'use client';

import { useManagerData } from './useManagerData';
import type { BookingPaceFile } from '@/lib/booking-pace';

export function useBookingPace() {
  const { data: payload, loading } = useManagerData<BookingPaceFile>('booking_pace');
  const data = Array.isArray(payload?.payments) ? payload : null;
  return { data, loading, error: !loading && !data };
}
