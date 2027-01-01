'use client';

import { BookOpen, CalendarDays, ChevronRight, LogOut, Menu, MessagesSquare, Package, Pencil, Plus, Tractor, Trash2, Wheat, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { useEffect, useRef, useState } from 'react';
import BookingRequestBadge from '@/app/components/BookingRequestBadge';
import { useBookingRequests } from '@/hooks/useBookingRequests';
import UserAvatar from '@/app/components/UserAvatar';
import { fpoFetch } from '@/lib/fpo-fetch';

type MyFpo = { name: string; district: string | null; taluk: string | null };
type MyCrop = { id: number; crop_name: string; expected_yield_date?: string | null; expected_yield_quantity?: number | null; expected_yield_quantity_uom?: string | null; grade?: string | null };

const quickActions = [
  { href: '/posts', label: 'New Post', icon: 'ph-note-pencil', description: 'Share an update with CoFarmz' },
  { href: '/my-reels?action=upload', label: 'Upload Tale', icon: 'ph-video-camera', description: 'Share a farming video' },
  { href: '/rent-machinery', label: 'Add Equipment', icon: 'ph-tractor', description: 'List your machinery for rent' },
  { href: '/user-profile?addCrop=true', label: 'Add Crop', icon: 'ph-plant', description: 'Add your crop details' },
];

interface SideNavProps {
  pathname: string | null;
  isAuthenticated: boolean;
  onOpen: () => void;
}

export default function SideNav({ pathname, isAuthenticated, onOpen }: SideNavProps) {
  const drawer = useRef<HTMLDialogElement>(null);
  const cropsDialog = useRef<HTMLDialogElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const [myFpo, setMyFpo] = useState<MyFpo | null>(null);
  const [myCrops, setMyCrops] = useState<MyCrop[]>([]);
  const [cropsLoading, setCropsLoading] = useState(false);
  const [cropsError, setCropsError] = useState('');
  const [deletingCropId, setDeletingCropId] = useState<number | null>(null);
  const [addingCrop, setAddingCrop] = useState(false);
  const [newCropName, setNewCropName] = useState('');
  const [newCropComment, setNewCropComment] = useState('');
  const [newCropDate, setNewCropDate] = useState('');
  const [newCropQuantity, setNewCropQuantity] = useState('');
  const [newCropUnit, setNewCropUnit] = useState('kg');
  const [newCropWaste, setNewCropWaste] = useState(false);
  const [savingCrop, setSavingCrop] = useState(false);
  const { signOut, user } = useAuth();
  const router = useRouter();

  const { pendingCount, refreshRequests } = useBookingRequests();
  const bookingsActive = pathname === '/bookings';
  const messagesActive = pathname === '/chat';
  const isBuyer = user?.role === 'buyer';
  const isFarmer = user?.role === 'farmer';
  const closeDrawer = () => drawer.current?.close();

  async function openMyCrops() {
    closeDrawer();
    setAddingCrop(false);
    cropsDialog.current?.showModal();
    if (!user?.id) return;
    setCropsLoading(true);
    setCropsError('');
    try {
      const response = await fpoFetch(`/api/farmer-crops?user_id=${encodeURIComponent(user.id)}`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load crops');
      setMyCrops(Array.isArray(data) ? data : []);
    } catch (error) {
      setCropsError(error instanceof Error ? error.message : 'Could not load crops');
    } finally {
      setCropsLoading(false);
    }
  }

  function openAddCrop() {
    closeDrawer();
    setCropsError('');
    setAddingCrop(true);
    cropsDialog.current?.showModal();
  }

  async function saveNewCrop(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user?.id || !newCropName.trim() || !newCropDate) return;
    setSavingCrop(true);
    setCropsError('');
    try {
      const response = await fpoFetch('/api/farmer-crops', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: user.id,
          crop_name: newCropName.trim(),
          comment: newCropComment,
          expertise_level: 'Beginner',
          expected_yield_date: newCropDate,
          expected_yield_quantity: newCropQuantity ? Number(newCropQuantity) : null,
          expected_yield_quantity_uom: newCropUnit,
          crop_type: 'grow',
          is_crop_waste: isBuyer && newCropWaste,
        }),
      });
      const data = await response.json();
      if (!response.ok || data.error) throw new Error(data.error || 'Could not add crop');
      setMyCrops(current => [data, ...current]);
      setNewCropName('');
      setNewCropComment('');
      setNewCropDate('');
      setNewCropQuantity('');
      setNewCropUnit('kg');
      setNewCropWaste(false);
      setAddingCrop(false);
    } catch (error) {
      setCropsError(error instanceof Error ? error.message : 'Could not add crop');
    } finally {
      setSavingCrop(false);
    }
  }

  async function deleteCrop(crop: MyCrop) {
    if (!window.confirm(`Delete ${crop.crop_name}?`)) return;
    setDeletingCropId(crop.id);
    setCropsError('');
    try {
      const response = await fpoFetch(`/api/farmer-crops?id=${crop.id}`, { method: 'DELETE' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not delete crop');
      setMyCrops(current => current.filter(item => item.id !== crop.id));
    } catch (error) {
      setCropsError(error instanceof Error ? error.message : 'Could not delete crop');
    } finally {
      setDeletingCropId(null);
    }
  }

  useEffect(() => {
    if (!isAuthenticated || !user?.id || !isFarmer) {
      setMyFpo(null);
      return;
    }
    const controller = new AbortController();
    fpoFetch('/api/digital-fpos', { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Could not load FPO group');
        const data = await response.json();
        const mine = data?.mine;
        if (mine?.assignment_status === 'assigned') {
          setMyFpo({ name: mine.name || '', district: mine.district || null, taluk: mine.taluk || null });
        } else setMyFpo(null);
      })
      .catch(() => { if (!controller.signal.aborted) setMyFpo(null); });
    return () => controller.abort();
  }, [isAuthenticated, user?.id, isFarmer]);

  async function handleSignOut() {
    setIsSigningOut(true);
    setSignOutError('');
    try {
      await signOut();
      closeDrawer();
      router.replace('/login');
    } catch {
      setSignOutError('Could not sign out. Try again.');
    } finally {
      setIsSigningOut(false);
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label={pendingCount ? `Open navigation menu, ${pendingCount} pending booking requests` : 'Open navigation menu'}
        aria-haspopup="dialog"
        aria-controls="cofarmz-side-nav"
        aria-expanded={isOpen}
        onClick={() => {
          drawer.current?.showModal();
          setIsOpen(true);
          onOpen();
          if (isAuthenticated) void refreshRequests();
        }}
        className="relative grid size-11 shrink-0 place-items-center rounded-xl bg-green-50 text-green-800 transition-colors hover:bg-green-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-700"
      >
        <Menu size={22} aria-hidden="true" />
        {pendingCount > 0 && <span aria-hidden="true" className="absolute right-1.5 top-1.5 size-2 rounded-full bg-red-600 ring-2 ring-green-50" />}
      </button>

      <dialog
        id="cofarmz-side-nav"
        ref={drawer}
        aria-labelledby="cofarmz-side-nav-title"
        onClose={() => setIsOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeDrawer();
        }}
        className="fixed inset-y-0 left-0 right-auto m-0 h-full max-h-none w-[min(22rem,90vw)] max-w-none overflow-y-auto overscroll-contain bg-white p-0 text-gray-900 shadow-2xl backdrop:bg-gray-950/50"
      >
        <div
          className="flex min-h-full flex-col"
          style={{
            paddingLeft: 'env(safe-area-inset-left)',
            paddingBottom: 'env(safe-area-inset-bottom)',
          }}
        >
          <header className="border-b border-green-100 bg-green-50" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
            <div className="flex items-start gap-3 px-4 py-4">
              <div className="min-w-0 flex-1">
                <Link href="/user-profile" onClick={closeDrawer} aria-current={pathname === '/user-profile' ? 'page' : undefined} className="flex min-w-0 items-center gap-3 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-700">
                  <UserAvatar image={user?.image || ''} name={user?.name || 'My Profile'} size={40} className="size-10 shrink-0 rounded-full border border-green-200 bg-white object-cover" />
                  <h2 id="cofarmz-side-nav-title" className="truncate text-base font-black tracking-tight text-green-950">{user?.name || 'My Profile'}</h2>
                </Link>
                {isAuthenticated && isFarmer && <Link href={myFpo ? '/fpo-group' : '/digital-fpos'} onClick={closeDrawer} className="mt-2 flex min-w-0 items-center gap-2 rounded-lg pl-[52px] text-xs font-bold text-green-800 hover:text-green-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-700">
                  <i aria-hidden="true" className="ph-fill ph-users-three shrink-0 text-base" />
                  <span className="truncate">{myFpo ? (myFpo.taluk || myFpo.district ? `${myFpo.taluk || myFpo.district} Digital FPO` : myFpo.name || 'My FPO group') : 'Digital FPOs'}</span>
                </Link>}
              </div>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={closeDrawer}
                className="grid size-11 place-items-center rounded-xl text-green-800 hover:bg-green-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-700"
              >
                <X size={21} aria-hidden="true" />
              </button>
            </div>
          </header>

          <nav aria-label="Side navigation" className="space-y-4 p-4">
            {isAuthenticated && (
              <section aria-labelledby="cofarmz-actions-title">
                <h3 id="cofarmz-actions-title" className="px-2 pb-2 text-xs font-bold uppercase tracking-wider text-green-800">Quick Actions</h3>
                <ul className="space-y-1 rounded-2xl border border-green-100 bg-green-50/50 p-1.5">
                  {quickActions.map(({ href, label, icon, description }) => (
                    <li key={href}>
                      <Link
                        href={href}
                        onClick={event => {
                          if (label === 'Add Crop') {
                            event.preventDefault();
                            openAddCrop();
                          } else closeDrawer();
                        }}
                        className="flex items-center gap-3 rounded-xl px-2.5 py-2.5 hover:bg-green-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-700"
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-green-100 text-green-800">
                          <i className={'ph-bold ' + icon + ' text-lg'} aria-hidden="true" />
                        </span>
                        <span className="flex-1">
                          <span className="block text-sm font-bold">{label}</span>
                          <span className="block text-xs text-gray-600">{description}</span>
                        </span>
                        <ChevronRight size={16} className="shrink-0 text-green-700" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <div className="space-y-1">
              {isAuthenticated && (
                <Link
                  href="/bookings"
                  aria-current={bookingsActive ? 'page' : undefined}
                  onClick={closeDrawer}
                  className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold text-gray-700 hover:bg-green-50 hover:text-green-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-700 aria-[current=page]:bg-green-100 aria-[current=page]:text-green-900"
                >
                  <CalendarDays size={19} aria-hidden="true" />
                  <span className="flex-1">Bookings</span>
                  <BookingRequestBadge count={pendingCount} />
                </Link>
              )}
              {isAuthenticated && (
                <>
                  <button type="button" onClick={openMyCrops} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-gray-700 hover:bg-green-50 hover:text-green-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-700">
                    <Wheat size={19} aria-hidden="true" />
                    {isBuyer ? 'My Commodities' : 'My Crops'}
                  </button>
                  <Link href="/farmer-products" onClick={closeDrawer} className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold text-gray-700 hover:bg-green-50 hover:text-green-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-700">
                    <Package size={19} aria-hidden="true" />
                    My Products
                  </Link>
                  <Link href="/user-profile#current-equipment" onClick={closeDrawer} className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold text-gray-700 hover:bg-green-50 hover:text-green-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-700">
                    <Tractor size={19} aria-hidden="true" />
                    My Equipment
                  </Link>
                  <Link href="/my-reels" onClick={closeDrawer} className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold text-gray-700 hover:bg-green-50 hover:text-green-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-700">
                    <BookOpen size={19} aria-hidden="true" />
                    My Tales
                  </Link>
                </>
              )}
              <Link
                href="/chat"
                aria-current={messagesActive ? 'page' : undefined}
                onClick={closeDrawer}
                className={'flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-700 ' +
                  (messagesActive ? 'bg-green-100 text-green-900' : 'text-gray-700 hover:bg-green-50 hover:text-green-800')}
              >
                <MessagesSquare size={19} aria-hidden="true" />
                Messages
              </Link>
            </div>
          </nav>

          {isAuthenticated && (
            <footer className="mt-auto border-t border-gray-100 p-4">
              <button
                type="button"
                onClick={handleSignOut}
                disabled={isSigningOut}
                className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-semibold text-red-700 hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-700 disabled:opacity-60"
              >
                <LogOut size={19} aria-hidden="true" />
                {isSigningOut ? 'Signing out?' : 'Sign out'}
              </button>
              {signOutError && <p role="alert" className="px-3 pt-2 text-xs text-red-700">{signOutError}</p>}
            </footer>
          )}
        </div>
      </dialog>

      <dialog
        ref={cropsDialog}
        aria-labelledby="my-crops-dialog-title"
        onClick={event => { if (event.target === event.currentTarget) cropsDialog.current?.close(); }}
        className="fixed inset-0 m-auto max-h-[85dvh] w-[min(34rem,calc(100vw-2rem))] overflow-y-auto rounded-3xl bg-white p-0 text-gray-900 shadow-2xl backdrop:bg-gray-950/50"
      >
        <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-green-100 bg-white px-5 py-4">
          {addingCrop && <button type="button" aria-label="Back to my crops" onClick={() => setAddingCrop(false)} className="grid size-10 shrink-0 place-items-center rounded-xl text-gray-600 hover:bg-gray-100"><ChevronRight size={19} className="rotate-180" /></button>}
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-green-100 text-green-800"><Wheat size={20} /></span>
          <div className="min-w-0 flex-1"><h2 id="my-crops-dialog-title" className="font-black">{addingCrop ? 'Add Crop' : isBuyer ? 'My Commodities' : 'My Crops'}</h2><p className="text-xs text-gray-500">{addingCrop ? 'Add details to your profile' : `${myCrops.length} listed`}</p></div>
          <button type="button" aria-label="Close crops" onClick={() => cropsDialog.current?.close()} className="grid size-10 place-items-center rounded-xl text-gray-500 hover:bg-gray-100"><X size={20} /></button>
        </div>
        {addingCrop ? <form onSubmit={event => void saveNewCrop(event)} className="space-y-4 p-4">
          {cropsError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{cropsError}</p>}
          <label className="block text-sm font-semibold text-gray-800">Crop name *<input required maxLength={100} value={newCropName} onChange={event => setNewCropName(event.target.value)} placeholder="e.g. Wheat, Rice" className="mt-1.5 block w-full rounded-xl border border-gray-200 p-3 font-normal" /></label>
          <label className="block text-sm font-semibold text-gray-800">{isBuyer ? 'Want to buy by' : 'Expected yield date'} *<input required type="date" min={new Date().toISOString().slice(0, 10)} value={newCropDate} onChange={event => setNewCropDate(event.target.value)} className="mt-1.5 block w-full rounded-xl border border-gray-200 p-3 font-normal" /></label>
          <div className="flex gap-3"><label className="min-w-0 flex-1 text-sm font-semibold text-gray-800">{isBuyer ? 'Quantity needed' : 'Expected quantity'}<input type="number" min="0.1" step="any" value={newCropQuantity} onChange={event => setNewCropQuantity(event.target.value)} className="mt-1.5 block w-full rounded-xl border border-gray-200 p-3 font-normal" /></label><label className="w-28 text-sm font-semibold text-gray-800">Unit<select value={newCropUnit} onChange={event => setNewCropUnit(event.target.value)} className="mt-1.5 block w-full rounded-xl border border-gray-200 bg-white p-3 font-normal"><option value="kg">kg</option><option value="tons">tons</option><option value="quintals">quintals</option><option value="bags">bags</option></select></label></div>
          <label className="block text-sm font-semibold text-gray-800">Comment (optional)<textarea maxLength={2000} rows={3} value={newCropComment} onChange={event => setNewCropComment(event.target.value)} className="mt-1.5 block w-full rounded-xl border border-gray-200 p-3 font-normal" /></label>
          {isBuyer && <label className="flex items-center gap-2 rounded-xl bg-orange-50 p-3 text-sm font-semibold text-gray-800"><input type="checkbox" checked={newCropWaste} onChange={event => setNewCropWaste(event.target.checked)} className="accent-orange-600" />This is agricultural waste</label>}
          <button type="submit" disabled={savingCrop} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-green-700 px-4 text-sm font-bold text-white hover:bg-green-800 disabled:opacity-60">{savingCrop ? 'Adding…' : <><Plus size={18} />Add Crop</>}</button>
        </form> : <div className="space-y-3 p-4">
          {cropsError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{cropsError}</p>}
          {cropsLoading ? <p className="py-8 text-center text-sm text-gray-500">Loading crops…</p> : myCrops.length ? myCrops.map(crop => (
            <article key={crop.id} className="flex items-center gap-3 rounded-2xl border border-green-100 bg-green-50/40 p-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-green-700"><i className="ph-bold ph-plant text-lg" aria-hidden="true" /></span>
              <div className="min-w-0 flex-1"><h3 className="truncate text-sm font-bold text-gray-900">{crop.crop_name}</h3><p className="text-xs text-gray-500">{crop.expected_yield_date ? `Yield ${new Date(crop.expected_yield_date).toLocaleDateString()}` : 'Yield date not set'}{crop.expected_yield_quantity ? ` · ${crop.expected_yield_quantity} ${crop.expected_yield_quantity_uom || 'kg'}` : ''}{crop.grade ? ` · ${crop.grade}` : ''}</p></div>
              <Link href={`/user-profile?editCrop=${crop.id}`} onClick={() => cropsDialog.current?.close()} aria-label={`Edit ${crop.crop_name}`} className="grid size-9 shrink-0 place-items-center rounded-xl bg-white text-green-800 hover:bg-green-100"><Pencil size={16} /></Link>
              <button type="button" disabled={deletingCropId === crop.id} onClick={() => void deleteCrop(crop)} aria-label={`Delete ${crop.crop_name}`} className="grid size-9 shrink-0 place-items-center rounded-xl bg-white text-red-600 hover:bg-red-50 disabled:opacity-50">{deletingCropId === crop.id ? <span className="size-4 animate-spin rounded-full border-2 border-red-200 border-t-red-600" /> : <Trash2 size={16} />}</button>
            </article>
          )) : !cropsLoading && <div className="py-8 text-center"><Wheat className="mx-auto mb-2 text-green-300" size={30} /><p className="text-sm font-semibold text-gray-700">No crops added yet</p><p className="mt-1 text-xs text-gray-500">Add a crop to show it on your profile.</p></div>}
          <button type="button" onClick={() => { setCropsError(''); setAddingCrop(true); }} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-green-700 px-4 text-sm font-bold text-white hover:bg-green-800"><Plus size={18} /> {isBuyer ? 'Add Commodity' : 'Add Crop'}</button>
        </div>}
      </dialog>
    </>
  );
}
