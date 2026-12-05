'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { getApiUrl } from '@/lib/api';

export interface Reservation {
  id: number;
  machinery_name: string;
  machinery_id: string;
  start_date: string;
  end_date: string;
  total_days: number;
  daily_rate: number | string;
  total_price: number | string;
  status: string;
  image_url?: string;
  renter_name?: string;
  renter_email?: string;
  renter_image?: string;
  user_id?: string;
  owner_id?: string;
  owner_name?: string;
  owner_email?: string;
  owner_image?: string;
  owner_phone?: string;
  owner_location?: string;
  renter_phone?: string;
  machinery_location?: string;
}

interface BookingRequestsState {
  userId: string;
  requests: Reservation[];
  error: boolean;
}

interface BookingRequestsContextValue {
  requests: Reservation[];
  pendingCount: number;
  loading: boolean;
  error: boolean;
  refreshRequests: () => Promise<void>;
  updateRequestStatus: (id: number, status: 'accepted' | 'rejected') => void;
}

const BookingRequestsContext = createContext<BookingRequestsContextValue | null>(null);
const emptyRequests: Reservation[] = [];

export function BookingRequestsProvider({ userId, children }: { userId?: string; children: ReactNode }) {
  const [state, setState] = useState<BookingRequestsState>();
  const activeUserId = useRef<string | undefined>(undefined);
  const inFlight = useRef<AbortController | null>(null);

  const refreshRequests = useCallback(async () => {
    if (!userId || activeUserId.current !== userId) return;
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;

    try {
      const response = await fetch(getApiUrl(`/api/reservations?owner_id=${encodeURIComponent(userId)}`), {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('Failed to load booking requests');
      const requests: Reservation[] = await response.json();
      if (!Array.isArray(requests)) throw new Error('Invalid booking requests response');
      if (!controller.signal.aborted) setState({ userId, requests, error: false });
    } catch {
      if (!controller.signal.aborted) {
        setState(previous => ({
          userId,
          requests: previous?.userId === userId ? previous.requests : emptyRequests,
          error: true,
        }));
      }
    }
  }, [userId]);

  useEffect(() => {
    activeUserId.current = userId;
    if (!userId) {
      setState(undefined);
      return;
    }
    void refreshRequests();
    const interval = window.setInterval(refreshRequests, 30_000);
    window.addEventListener('focus', refreshRequests);
    return () => {
      activeUserId.current = undefined;
      inFlight.current?.abort();
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshRequests);
    };
  }, [userId, refreshRequests]);

  const updateRequestStatus: BookingRequestsContextValue['updateRequestStatus'] = (id, status) => {
    setState(previous => previous && previous.userId === userId
      ? { ...previous, requests: previous.requests.map(request => request.id === id ? { ...request, status } : request) }
      : previous);
    void refreshRequests();
  };

  const current = state?.userId === userId ? state : undefined;
  const requests = current?.requests ?? emptyRequests;
  const pendingCount = requests.filter(request => request.status === 'pending').length;

  return (
    <BookingRequestsContext.Provider value={{
      requests,
      pendingCount,
      loading: !!userId && !current,
      error: current?.error ?? false,
      refreshRequests,
      updateRequestStatus,
    }}>
      {children}
    </BookingRequestsContext.Provider>
  );
}

export function useBookingRequests() {
  const context = useContext(BookingRequestsContext);
  if (!context) throw new Error('BookingRequestsProvider is required');
  return context;
}
