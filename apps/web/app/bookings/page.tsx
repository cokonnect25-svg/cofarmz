'use client';

import { CalendarCheck, Inbox, Phone } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import BookingRequestBadge from '@/app/components/BookingRequestBadge';
import UserAvatar from '@/app/components/UserAvatar';
import { useBookingRequests, type Reservation } from '@/hooks/useBookingRequests';
import { useAuth } from '@/hooks/useAuth';
import { getApiUrl } from '@/lib/api';
import { normalizePhoneNumber } from '@/lib/phone';

function BookingsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isAuthenticated, loading, user } = useAuth();
  const userId = isAuthenticated ? user?.id : undefined;

  useEffect(() => {
    if (!loading && !isAuthenticated) router.replace('/login');
  }, [isAuthenticated, loading, router]);

  if (loading || !userId) return <p className="p-6 text-sm text-gray-600">Loading bookings?</p>;

  return <BookingTabs key={userId} userId={userId} showMyBookings={searchParams.get('tab') === 'mine'} />;
}

function BookingTabs({ userId, showMyBookings }: { userId: string; showMyBookings: boolean }) {
  const router = useRouter();
  const activeTab = showMyBookings ? 'bookings' : 'rentals';
  const {
    requests: rentals, pendingCount, loading: loadingRentals, error: requestsError,
    refreshRequests, updateRequestStatus,
  } = useBookingRequests();
  const [bookings, setBookings] = useState<Reservation[]>([]);
  const [loadingBookings, setLoadingBookings] = useState(true);
  const [bookingsError, setBookingsError] = useState(false);
  const [bookingReload, setBookingReload] = useState(0);
  const [processingId, setProcessingId] = useState<number | null>(null);
  const [cancelDialog, setCancelDialog] = useState<{ booking: Reservation; refundAmt: number; pct: number } | null>(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (activeTab !== 'bookings' || !userId) return;
    const controller = new AbortController();

    const fetchBookings = async () => {
      setLoadingBookings(true);
      try {
        const response = await fetch(getApiUrl(`/api/reservations?user_id=${encodeURIComponent(userId)}`), { signal: controller.signal });
        if (!response.ok) throw new Error('Failed to fetch bookings');
        const data = await response.json();
        const bookingsWithDetails = await Promise.all(
          data.map(async (reservation: Reservation) => {
            let booking = { ...reservation };
            if (reservation.machinery_id) {
              try {
                const machineRes = await fetch(getApiUrl(`/api/machinery/${reservation.machinery_id}`), { signal: controller.signal });
                if (machineRes.ok) {
                  const machineData = await machineRes.json();
                  booking = { ...booking, image_url: machineData.image_url, machinery_location: machineData.location, owner_phone: machineData.contact_phone };
                  if (machineData.owner_id) {
                    try {
                      const ownerRes = await fetch(getApiUrl(`/api/farmers/profile?userId=${machineData.owner_id}`), { signal: controller.signal });
                      if (ownerRes.ok) {
                        const ownerData = await ownerRes.json();
                        booking = { ...booking, owner_id: ownerData.id, owner_name: ownerData.name, owner_email: ownerData.email, owner_image: ownerData.image, owner_location: ownerData.location };
                      }
                    } catch (err) { console.error('Failed to fetch owner details:', err); }
                  }
                }
              } catch (err) { console.error('Failed to fetch machinery details:', err); }
            }
            return booking;
          })
        );
        if (controller.signal.aborted) return;
        setBookings(Array.isArray(bookingsWithDetails) ? bookingsWithDetails : []);
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error('Failed to fetch bookings:', error);
        setBookings([]);
        setBookingsError(true);
      } finally {
        if (!controller.signal.aborted) setLoadingBookings(false);
      }
    };

    setBookingsError(false);
    void fetchBookings();
    return () => controller.abort();
  }, [activeTab, userId, bookingReload]);

  const handleAcceptBooking = async (id: number) => {
    setProcessingId(id);
    try {
      const response = await fetch(getApiUrl(`/api/reservations`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status: 'accepted' }),
      });
      if (response.ok) {
        updateRequestStatus(id, 'accepted');
        alert('Booking confirmed!');
      } else {
        alert('Failed to accept booking. Please try again.');
      }
    } catch (error) {
      console.error('Error accepting booking:', error);
      alert('Error processing your request.');
    } finally {
      setProcessingId(null);
    }
  };

  const handleRejectBooking = async (id: number) => {
    if (!confirm('Are you sure you want to decline this booking request?')) return;
    setProcessingId(id);
    try {
      const response = await fetch(getApiUrl(`/api/reservations`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status: 'rejected' }),
      });
      if (response.ok) {
        updateRequestStatus(id, 'rejected');
        alert('Booking declined.');
      } else {
        alert('Failed to decline booking. Please try again.');
      }
    } catch (error) {
      console.error('Error rejecting booking:', error);
      alert('Error processing your request.');
    } finally {
      setProcessingId(null);
    }
  };

  const getRefundInfo = (startDate: string) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const start = new Date(startDate);
    start.setHours(0, 0, 0, 0);
    const days = Math.floor((start.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    if (days >= 7) return { pct: 100, label: '100% refund' };
    if (days >= 3) return { pct: 50, label: '50% refund' };
    if (days >= 1) return { pct: 25, label: '25% refund' };
    return { pct: 0, label: 'No refund' };
  };

  const handleCancelBooking = async () => {
    if (!cancelDialog) return;
    setCancelling(true);
    try {
      const response = await fetch(getApiUrl(`/api/reservations/${cancelDialog.booking.id}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'cancelled' }),
      });
      if (!response.ok) throw new Error('Failed to cancel booking');
      setBookings(prev => prev.map(b => b.id === cancelDialog.booking.id ? { ...b, status: 'cancelled' } : b));
      setCancelDialog(null);
    } catch (e) {
      console.error(e);
      alert('Failed to cancel booking. Please try again.');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
      <h1 className="mb-4 text-2xl font-black tracking-tight text-gray-900">Bookings</h1>
      <nav aria-label="Booking tabs" className="grid grid-cols-2 gap-1 rounded-2xl border border-green-100 bg-green-50 p-1">
        <Link
          href="/bookings"
          aria-current={!showMyBookings ? 'page' : undefined}
          className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl px-2 text-center text-xs font-bold text-gray-700 hover:bg-white/70 aria-[current=page]:bg-white aria-[current=page]:text-green-800 aria-[current=page]:shadow-sm sm:text-sm"
        >
          <Inbox size={17} className="hidden shrink-0 sm:block" aria-hidden="true" />
          Booking Requests
          <BookingRequestBadge count={pendingCount} />
        </Link>
        <Link
          href="/bookings?tab=mine"
          aria-current={showMyBookings ? 'page' : undefined}
          className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl px-2 text-center text-xs font-bold text-gray-700 hover:bg-white/70 aria-[current=page]:bg-white aria-[current=page]:text-green-800 aria-[current=page]:shadow-sm sm:text-sm"
        >
          <CalendarCheck size={17} className="hidden shrink-0 sm:block" aria-hidden="true" />
          My Bookings
        </Link>
      </nav>
      <section aria-label={showMyBookings ? 'My Bookings' : 'Booking Requests'} className="py-4">
        {activeTab === 'bookings' && (
          <div>
            {loadingBookings ? (<div className="flex justify-center py-12"><div className="w-10 h-10 rounded-full border-4 border-green-600 border-t-transparent animate-spin"></div></div>)
              : bookingsError ? (<button type="button" className="py-4 font-semibold text-green-700" onClick={() => setBookingReload(value => value + 1)}>Could not load your bookings. Try again.</button>)
              : bookings.length === 0 ? (<div className="text-center py-12"><p className="text-gray-500 text-sm">No bookings yet</p></div>)
              : (<div className="space-y-4">{bookings.map(booking => (
                <div key={booking.id} className="bg-white border rounded-lg p-4 shadow-sm">
                  <div className="flex gap-3">
                    <img src={booking.image_url || 'https://via.placeholder.com/80'} alt={booking.machinery_name} className="w-20 h-20 rounded-lg object-cover cursor-pointer" onClick={() => router.push(`/machinery-details?id=${booking.machinery_id}`)} />
                    <div className="flex-1">
                      <h3 className="font-semibold text-gray-900 cursor-pointer hover:text-green-700 transition-colors" onClick={() => router.push(`/machinery-details?id=${booking.machinery_id}`)}>{booking.machinery_name}</h3>
                      {booking.owner_id && (<div className="flex items-center gap-1.5 mt-1.5 cursor-pointer group" onClick={() => router.push(`/farmer-profile?id=${booking.owner_id}`)}>
                        <UserAvatar image={booking.owner_image} name={booking.owner_name || 'O'} size={20} />
                        <span className="text-xs text-gray-600 group-hover:text-green-700 transition font-medium">{booking.owner_name || 'Owner'}</span>
                        <i className="ph ph-arrow-right text-gray-400 text-[10px]"></i>
                      </div>)}
                      <p className="text-xs text-gray-600 mt-1">{new Date(booking.start_date).toLocaleDateString()} - {new Date(booking.end_date).toLocaleDateString()}</p>
                      <p className="text-xs text-gray-600">{booking.total_days} days</p>
                      <p className="font-bold text-green-600 mt-1">₹{booking.total_price}</p>
                      <div className="flex items-center gap-2 mt-2 flex-wrap">
                        <span className={`text-xs px-2 py-1 rounded-full font-semibold ${booking.status === 'accepted' ? 'bg-green-100 text-green-700' : booking.status === 'pending' ? 'bg-yellow-100 text-yellow-700' : booking.status === 'completed' ? 'bg-blue-100 text-blue-700' : 'bg-red-100 text-red-700'}`}>{booking.status}</span>
                        {booking.owner_phone && (<button onClick={(e) => { e.stopPropagation(); window.location.href = `tel:${normalizePhoneNumber(booking.owner_phone)}`; }} className="flex items-center gap-1 text-xs px-2 py-1 rounded-full bg-green-50 text-green-700 border border-green-200 font-semibold hover:bg-green-100 transition"><Phone className="w-3 h-3" />Call</button>)}
                        {(booking.status === 'pending' || booking.status === 'accepted') && (() => {
                          const totalPrice = Number(booking.total_price);
                          const { pct } = getRefundInfo(booking.start_date);
                          const refundAmt = Math.round((totalPrice * pct) / 100);
                          return (<button onClick={() => setCancelDialog({ booking, refundAmt, pct })} className="text-xs px-2 py-1 rounded-full bg-red-50 text-red-600 border border-red-200 font-semibold hover:bg-red-100 transition">Cancel</button>);
                        })()}
                      </div>
                    </div>
                  </div>
                </div>
              ))}</div>)}
          </div>
        )}

        {showMyBookings && cancelDialog && (
          <div className="app-dialog-overlay fixed inset-0 bg-black/50 z-50 flex items-center justify-center px-4">
            <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl">
              <h3 className="text-lg font-black text-gray-900 mb-1">Cancel Booking?</h3>
              <p className="text-sm text-gray-500 mb-4">{cancelDialog.booking.machinery_name}</p>
              <div className={`rounded-xl p-4 mb-5 ${cancelDialog.pct === 100 ? 'bg-green-50 border border-green-200' : cancelDialog.pct === 0 ? 'bg-red-50 border border-red-200' : 'bg-yellow-50 border border-yellow-200'}`}>
                <p className="text-xs font-semibold text-gray-600 mb-1">Refund based on cancellation policy</p>
                <p className="text-2xl font-black text-gray-900">₹{cancelDialog.refundAmt.toLocaleString()}</p>
                <p className={`text-xs font-bold mt-1 ${cancelDialog.pct === 100 ? 'text-green-700' : cancelDialog.pct === 0 ? 'text-red-600' : 'text-yellow-700'}`}>{cancelDialog.pct}% of ₹{Number(cancelDialog.booking.total_price).toLocaleString()} total</p>
              </div>
              <div className="text-xs text-gray-400 mb-5 space-y-1">
                <p>• 7+ days before: 100% refund</p><p>• 3–6 days before: 50% refund</p><p>• 1–2 days before: 25% refund</p><p>• Same day: No refund</p>
              </div>
              <div className="flex gap-3">
                <button onClick={() => setCancelDialog(null)} className="flex-1 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold text-gray-600 hover:bg-gray-50 transition">Keep Booking</button>
                <button onClick={handleCancelBooking} disabled={cancelling} className="flex-1 py-2.5 rounded-xl bg-red-600 text-white text-sm font-bold hover:bg-red-700 transition disabled:opacity-50">{cancelling ? 'Cancelling...' : 'Yes, Cancel'}</button>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'rentals' && (
          <div>
            {loadingRentals ? (<div className="flex justify-center py-12"><div className="w-10 h-10 rounded-full border-4 border-green-600 border-t-transparent animate-spin"></div></div>)
              : requestsError ? (<button type="button" className="py-4 font-semibold text-green-700" onClick={() => void refreshRequests()}>Could not load booking requests. Try again.</button>)
              : rentals.length === 0 ? (<div className="text-center py-12"><p className="text-gray-500 text-sm">No booking requests yet. Add machinery to receive bookings.</p></div>)
              : (<div className="space-y-4">{rentals.map(rental => (
                <div key={rental.id} className={`bg-white border rounded-2xl overflow-hidden shadow-sm transition-all ${rental.status === 'pending' ? 'border-yellow-200 ring-1 ring-yellow-50' : 'border-gray-100'}`}>
                  <div className="p-4">
                    <div className="flex gap-4">
                      <div className="relative">
                        <img src={rental.image_url || 'https://via.placeholder.com/100'} alt={rental.machinery_name} className="w-24 h-24 rounded-xl object-cover shadow-sm" />
                        <div className={`absolute -top-2 -right-2 px-2 py-1 rounded-lg text-[10px] font-black uppercase tracking-tight shadow-md ${rental.status === 'accepted' ? 'bg-green-600 text-white' : rental.status === 'pending' ? 'bg-amber-500 text-white' : rental.status === 'completed' ? 'bg-blue-600 text-white' : 'bg-red-600 text-white'}`}>{rental.status}</div>
                      </div>
                      <div className="flex-1 min-w-0">
                        <h3 className="font-bold text-gray-900 text-lg truncate">{rental.machinery_name}</h3>
                        <div className="mt-2 border-y border-gray-50 py-2">
                          <div className="flex items-center gap-2 cursor-pointer hover:bg-gray-50 rounded-lg px-1 transition" onClick={() => rental.user_id && router.push(`/farmer-profile?id=${rental.user_id}`)}>
                            <UserAvatar image={rental.renter_image} name={rental.renter_name || 'U'} size={24} />
                            <p className="text-xs font-bold text-gray-700 truncate flex-1">{rental.renter_name || 'Anonymous Renter'}</p>
                            <i className="ph ph-arrow-right text-gray-400 text-xs"></i>
                          </div>
                          {rental.renter_phone && (<a href={`tel:${normalizePhoneNumber(rental.renter_phone)}`} onClick={e => e.stopPropagation()} className="ml-auto"><div className="w-7 h-7 rounded-full bg-green-600 flex items-center justify-center"><i className="ph-bold ph-phone text-white text-xs"></i></div></a>)}
                        </div>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1 mt-3">
                          <div><p className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">Duration</p><p className="text-xs font-bold text-gray-800">{rental.total_days} nights</p></div>
                          <div><p className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">Earnings</p><p className="text-xs font-black text-green-700">₹{rental.total_price}</p></div>
                        </div>
                      </div>
                    </div>
                    <div className="mt-4 pt-3 flex items-center justify-between border-t border-gray-50">
                      <div className="flex items-center gap-2">
                        <i className="ph ph-calendar text-gray-400"></i>
                        <span className="text-xs font-bold text-gray-600">{new Date(rental.start_date).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' })} - {new Date(rental.end_date).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' })}</span>
                      </div>
                    </div>
                    {rental.status === 'pending' && (
                      <div className="mt-4 flex gap-3">
                        <button onClick={() => handleRejectBooking(rental.id)} disabled={processingId === rental.id} className="flex-1 py-3 rounded-xl border-2 border-gray-100 text-sm font-bold text-gray-600 hover:bg-gray-50 active:scale-95 transition-all disabled:opacity-50">Decline</button>
                        <button onClick={() => handleAcceptBooking(rental.id)} disabled={processingId === rental.id} className="flex-[2] py-3 rounded-xl bg-green-600 text-white text-sm font-black shadow-lg hover:bg-green-700 active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-2">
                          {processingId === rental.id ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div> : <><i className="ph ph-check-circle text-lg"></i>Confirm Booking</>}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}</div>)}
          </div>
        )}

      </section>
    </div>
  );
}

export default function BookingsPage() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-gray-600">Loading bookings?</p>}>
      <BookingsContent />
    </Suspense>
  );
}
