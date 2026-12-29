'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { useEffect, useState, useRef, useCallback } from 'react';
import { getApiUrl } from '@/lib/api';
import { fpoFetch as authenticatedFetch } from '@/lib/fpo-fetch';
import { shouldReloadForTranslation } from '@/lib/translation-refresh';
import { Bell, MessageCircleMore } from 'lucide-react';
import SideNav from '@/app/components/SideNav';
import GooglePlayBadge from '@/app/components/GooglePlayBadge';


// Two separate keys:
// NOTIF_SEEN_KEY  â†’ "since" cursor for the API â€“ updated after each successful fetch
// NOTIF_READ_KEY  â†’ unread boundary â€“ only updated when the user opens the panel
const NOTIF_SEEN_KEY = 'cofarmz_notif_seen_at';
const NOTIF_READ_KEY = 'cofarmz_notif_read_at';

interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  image: string | null;
  time: string;
  link: string;
  status?: string;
  available?: boolean;
}

function timeAgo(dateStr: string) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function NotifIcon({ type, status }: { type: string; status?: string }) {
  if (type === 'message') return <i className="ph-fill ph-chat-circle text-blue-500 text-lg" />;
  if (type === 'profile_completion' || type === 'profile_match_setup') return <i className="ph-fill ph-plant text-green-600 text-lg" />;
  if (type === 'booking_new') return <i className="ph-fill ph-calendar-plus text-green-600 text-lg" />;
  if (type === 'booking_update') {
    if (status === 'accepted') return <i className="ph-fill ph-check-circle text-green-600 text-lg" />;
    if (status === 'rejected' || status === 'cancelled') return <i className="ph-fill ph-x-circle text-red-500 text-lg" />;
    return <i className="ph-fill ph-calendar text-orange-500 text-lg" />;
  }
  if (type === 'equipment') return <i className="ph-fill ph-tractor text-yellow-600 text-lg" />;
  return <i className="ph-fill ph-bell text-gray-500 text-lg" />;
}

export default function TopNav() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isAuthenticated } = useAuth();

  const isActive = (path: string) => pathname === path;

  const [selectedLang, setSelectedLang] = useState(() => {
    if (typeof window === 'undefined') return 'en';
    const saved = window.localStorage.getItem('cofarmz_language');
    const cookieLanguage = document.cookie.match(/googtrans=\/en\/([a-z]+)/)?.[1];
    return saved || cookieLanguage || 'en';
  });
  const [showNotifPanel, setShowNotifPanel] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const notifRef = useRef<HTMLDivElement>(null);
  // Add this state near the other notification states
const [showAllNotifications, setShowAllNotifications] = useState(false);
const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    authenticatedFetch('/api/users/language')
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (!active || !data?.language) return;
        const language = String(data.language);
        setSelectedLang(language);
        window.localStorage.setItem('cofarmz_language', language);
        const cookieLanguage = document.cookie.match(/googtrans=\/en\/([a-z]+)/)?.[1];
        const reloadKey = 'cofarmz_translate_reload_language';
        const inSync = language === 'en' ? !cookieLanguage : language === cookieLanguage;
        if (shouldReloadForTranslation(language, cookieLanguage, window.sessionStorage.getItem(reloadKey) === language)) {
          window.sessionStorage.setItem(reloadKey, language);
          if (language === 'en') {
            document.cookie = 'googtrans=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
            document.cookie = `googtrans=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=.${window.location.hostname}`;
          } else {
            document.cookie = `googtrans=/en/${language}; path=/; max-age=31536000; SameSite=Lax`;
          }
          window.location.reload();
        } else if (inSync) window.sessionStorage.removeItem(reloadKey);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [user?.id]);

  useEffect(() => {
  if (!user?.id) return;
  // Check pending follow requests count
  fetch(getApiUrl(`/api/follows?user_id=${user.id}&type=both`))
    .then(r => r.json())
    .then(data => setPendingCount(data.pending_count ?? 0))
    .catch(() => {});
}, [user?.id]);

  // ---------------------------------------------------------------------------
  // Fetch notifications
  //   â€¢ seenAt is READ from localStorage (getItem), never assigned from setItem.
  //     Previously `localStorage.setItem(...)` was mistakenly assigned to seenAt,
  //     returning undefined and breaking the fetch URL with `since=undefined`.
  //     This was the root cause of the + button disappearing on mobile â€” the
  //     malformed URL caused an error that silently crashed the render branch.
  //   â€¢ unreadCount is computed locally against NOTIF_READ_KEY so the badge
  //     survives 30-second polls without flickering or resetting.
  // ---------------------------------------------------------------------------
  const fetchNotifications = useCallback(async () => {
    if (!user?.id) return;

    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    // âœ… FIX: getItem (read), not setItem (write) â€” setItem returns undefined
    const seenAt = localStorage.getItem(NOTIF_SEEN_KEY) || oneDayAgo;

    try {
      const res = await authenticatedFetch(`/api/notifications?userId=${encodeURIComponent(user.id)}&since=${encodeURIComponent(seenAt)}`, { cache: 'no-store' });
      if (!res.ok) return;

      const data = await res.json();
      const fetched: Notification[] = data.notifications || [];
      setNotifications(fetched);

      // Compute unread using the read-timestamp (only set when panel opens)
      const readAt = localStorage.getItem(NOTIF_READ_KEY) || oneDayAgo;
      const unread = fetched.filter(
        (n) => new Date(n.time).getTime() > new Date(readAt).getTime()
      ).length;
      setUnreadCount(unread);

      // Advance the seen cursor to the latest notification time
      if (fetched.length > 0) {
        const latestTime = fetched.reduce(
          (max, n) => (new Date(n.time) > new Date(max) ? n.time : max),
          fetched[0].time
        );
        localStorage.setItem(NOTIF_SEEN_KEY, latestTime);
      }
    } catch {
      // silent â€” never let notification errors affect the rest of the nav
    }
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 30000);
    return () => clearInterval(interval);
  }, [fetchNotifications]);

  // Close panels on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setShowNotifPanel(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Mark read only when panel OPENS, not immediately (which cleared badge prematurely)
const handleOpenNotifPanel = () => {
  const opening = !showNotifPanel;
  setShowNotifPanel(opening);

  if (!opening) {
    setShowAllNotifications(false); // âœ… reset when closing
  }

  if (opening) {
    localStorage.setItem(NOTIF_READ_KEY, new Date().toISOString());
    setUnreadCount(0);
  }
};

  const handleNotifClick = (notif: Notification) => {
    setShowNotifPanel(false);
    router.push(notif.link || '/notifications');
  };

  const navLinks = [
    { href: '/', label: 'Home', icon: 'ph-house' },
    { href: '/products', label: 'Marketplace', icon: 'ph-storefront' },
    { href: '/machinery-list', label: 'Fleets', icon: 'ph-tractor' },
    { href: '/reels', label: 'Farm Tales', icon: 'ph-video' },
    { href: '/nearby-farmers', label: 'Farmers & Buyers', icon: 'ph-users' },
  ];

  return (
    <>
      {/* â”€â”€ TOP NAV â”€â”€ */}
      <nav
        className="fixed top-0 left-0 right-0 z-[45] bg-white shadow-sm border-b border-gray-100"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="app-bar-inner h-[64px] flex items-center gap-1.5 sm:gap-3 xl:gap-6 min-w-0">

          <SideNav
            pathname={pathname}
            isAuthenticated={isAuthenticated}
            onOpen={() => setShowNotifPanel(false)}
          />

          {/* Logo */}
          <Link href="/" className="flex items-center gap-2 min-w-0 flex-shrink-0" aria-label="CoFarmz home">
            <div className="w-9 h-9 rounded-full bg-green-50 border-2 border-green-200 p-0.5 flex-shrink-0">
              <img
                src="/assets/cofarmz-logo.png"
                alt="CoFarmz"
                className="w-full h-full rounded-full object-cover"
              />
            </div>
            <span className={`hidden text-[16px] font-black text-gray-900 tracking-tight ${isAuthenticated ? 'min-[400px]:block' : 'min-[480px]:block'}`}>CoFarmz</span>
          </Link>

          {/* Nav Links â€” desktop only, centered */}
          <div className="hidden lg:flex items-center gap-0.5 xl:gap-1 flex-1 justify-center min-w-0">
            {navLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={`relative flex items-center gap-1 px-2 xl:px-3.5 py-2 rounded-lg text-[12px] xl:text-[13px] whitespace-nowrap font-semibold transition-all duration-150 ${
                  isActive(link.href)
                    ? 'text-green-700 bg-green-50'
                    : 'text-gray-500 hover:text-gray-800 hover:bg-gray-50'
                }`}
              >
                <i className={`${isActive(link.href) ? 'ph-fill' : 'ph'} ${link.icon} text-[15px]`} />
                {link.label}
                {isActive(link.href) && (
                  <span className="absolute bottom-0.5 left-3 right-3 h-0.5 bg-green-600 rounded-full" />
                )}
              </Link>
            ))}
          </div>

          {/* Right side â€” language + actions */}
          <div className="flex items-center gap-1 min-[360px]:gap-1.5 sm:gap-2.5 min-w-0 flex-shrink ml-auto">

            <GooglePlayBadge compact className="hidden xl:inline-flex" />

            {/* Translate */}
            <div className="flex items-center min-w-0">
              <select
                value={selectedLang}
                onChange={async (e) => {
                  const lang = e.target.value;
                  if (!lang) return;
                  setSelectedLang(lang);
                  window.localStorage.setItem('cofarmz_language', lang);
                  window.sessionStorage.setItem('cofarmz_translate_reload_language', lang);
                  await authenticatedFetch('/api/users/language', {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ language: lang }),
                  }).catch(() => null);
                  if (lang === 'en') {
                    document.cookie =
                      'googtrans=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/';
                    document.cookie = `googtrans=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=.${window.location.hostname}`;
                    window.location.reload();
                  } else {
                    document.cookie = `googtrans=/en/${lang}; path=/; max-age=31536000; SameSite=Lax`;
                    if (typeof (window as any).triggerTranslate === 'function') {
                      (window as any).triggerTranslate(lang);
                    }
                  }
                }}
                aria-label="Choose language"
                className="w-[42px] min-[390px]:w-[92px] sm:w-auto min-w-0 text-[12px] font-semibold text-gray-600 bg-gray-50 border border-gray-200 rounded-lg px-1 min-[390px]:px-2 py-1.5 cursor-pointer focus:outline-none focus:border-green-500 hover:border-gray-300 transition"
              >
                <option value="en">English</option>
                <option value="hi">Hindi</option>
                <option value="te">Telugu</option>
                <option value="ta">Tamil</option>
                <option value="kn">Kannada</option>
                <option value="mr">Marathi</option>
                <option value="gu">Gujarati</option>
                <option value="pa">Punjabi</option>
                <option value="bn">Bengali</option>
                <option value="ml">Malayalam</option>
                <option value="ur">Urdu</option>
              </select>
            </div>

            {isAuthenticated ? (
              <>
                <Link
                  href="/chat"
                  aria-label="Messages"
                  aria-current={pathname === '/chat' ? 'page' : undefined}
                  className="flex size-10 shrink-0 items-center justify-center rounded-full text-gray-700 transition-colors hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-700 aria-[current=page]:bg-green-50 aria-[current=page]:text-green-700"
                >
                  <MessageCircleMore size={22} aria-hidden="true" />
                </Link>
                {/* Notification Bell */}
                <div className="relative" ref={notifRef}>
<button
  onClick={() => router.push('/notifications')}
  aria-label="Notifications"
  className="relative p-2 hover:bg-gray-100 rounded-full transition"
>
  <Bell className="w-5 h-5 text-gray-700" />
{(unreadCount > 0 || pendingCount > 0) && (
  <span className="absolute top-1 right-1 w-4 h-4 bg-red-500 rounded-full text-white text-[9px] font-black flex items-center justify-center">
    {unreadCount + pendingCount}
  </span>
)}
</button>

                  {/* Notification Dropdown */}
{/* Notification Dropdown */}
{showNotifPanel && (
  <div
    className="absolute right-0 top-12 w-[340px] max-w-[90vw] bg-white rounded-2xl shadow-2xl border border-gray-100 z-[10000] overflow-hidden max-h-[80vh] flex flex-col"
  >
    {/* Header */}
    <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 flex-shrink-0">
      <span className="text-[15px] font-black text-gray-900">
        Notifications
        {unreadCount > 0 && (
          <span className="ml-2 text-xs font-bold text-red-500">
            {unreadCount} new
          </span>
        )}
      </span>
      <button
        onClick={() => {
          setShowNotifPanel(false);
          setShowAllNotifications(false); // reset on close3 
        }}
        className="text-gray-400 hover:text-gray-600 transition"
      >
        <i className="ph ph-x text-lg" />
      </button>
    </div>

    {/* Scrollable list */}
    <div className="flex-1 overflow-y-auto min-h-0">
      {notifications.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-10 gap-2">
          <i className="ph ph-bell-slash text-4xl text-gray-300" />
          <p className="text-sm text-gray-400 font-medium">No new notifications</p>
        </div>
      ) : (
        <>
          {/* Show first 4 or all depending on state */}
          {(showAllNotifications ? notifications : notifications.slice(0, 4)).map((notif) => (
            <button
              key={notif.id}
              onClick={() => handleNotifClick(notif)}
              className="w-full flex items-start gap-3 px-4 py-3 hover:bg-gray-50 transition-colors text-left border-b border-gray-50 last:border-0"
            >
              <div className="flex-shrink-0 w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center overflow-hidden">
                {notif.image ? (
                  <img
                    src={notif.image}
                    alt=""
                    className="w-full h-full object-cover rounded-full"
                    onError={(e) => { e.currentTarget.style.display = 'none'; }}
                  />
                ) : (
                  <NotifIcon type={notif.type} status={notif.status} />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13px] font-bold text-gray-900 truncate">
                    {notif.title}
                  </p>
                  <span className="text-[11px] text-gray-400 flex-shrink-0">
                    {timeAgo(notif.time)}
                  </span>
                </div>
                <p className="text-[12px] text-gray-600 mt-0.5 line-clamp-2">
                  {notif.body}
                </p>
                {/* Show notification type badge */}
                <span className={`text-[10px] font-bold mt-1 inline-block px-2 py-0.5 rounded-full ${
                  notif.type === 'message' ? 'bg-blue-50 text-blue-600' :
                  notif.type === 'booking_new' ? 'bg-green-50 text-green-600' :
                  notif.type === 'booking_update' ? 'bg-orange-50 text-orange-600' :
                  'bg-gray-50 text-gray-500'
                }`}>
                  {notif.type === 'message' ? 'ðŸ’¬ Message' :
                   notif.type === 'booking_new' ? 'ðŸ“… New Booking' :
                   notif.type === 'booking_update' ? 'ðŸ”„ Booking Update' :
                   notif.type === 'equipment' ? 'ðŸšœ Equipment' : 'ðŸ”” Notification'}
                </span>
              </div>
            </button>
          ))}

          {/* Expand/Collapse toggle â€” only show if more than 4 */}
          {notifications.length > 4 && (
            <button
              onClick={() => setShowAllNotifications((v) => !v)}
              className="w-full px-4 py-3 text-[13px] font-bold text-green-700 hover:bg-green-50 transition-colors flex items-center justify-center gap-2 border-t border-gray-100"
            >
              {showAllNotifications ? (
                <>
                  <i className="ph ph-caret-up text-base" />
                  Show less
                </>
              ) : (
                <>
                  <i className="ph ph-caret-down text-base" />
                  View all {notifications.length} notifications
                </>
              )}
            </button>
          )}
        </>
      )}
    </div>

    {/* Footer â€” go to chat for messages specifically */}
    {notifications.some(n => n.type === 'message') && (
      <div className="border-t border-gray-100 px-4 py-2.5 flex-shrink-0 bg-white">
        <button
          onClick={() => {
            setShowNotifPanel(false);
            setShowAllNotifications(false);
            router.push('/chat');
          }}
          className="w-full text-center text-[13px] font-bold text-blue-600 hover:text-blue-700 transition flex items-center justify-center gap-1.5"
        >
          <i className="ph ph-chat-circle text-base" />
          Open Messages
        </button>
      </div>
    )}
  </div>
)}
                </div>

              </>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  href="/login"
                  className="whitespace-nowrap px-2 py-2 text-[13px] font-semibold text-gray-600 hover:text-gray-900 rounded-lg hover:bg-gray-50 transition sm:px-3"
                >
                  Sign In
                </Link>
                <Link
                  href="/signup"
                  className="whitespace-nowrap px-2.5 py-2 text-[13px] font-bold bg-green-700 hover:bg-green-800 text-white rounded-xl transition shadow-sm sm:px-4"
                >
                  Get Started
                </Link>
              </div>
            )}
          </div>
        </div>
        <div className="h-[2px] bg-gradient-to-r from-green-700 via-green-500 to-emerald-400" />
      </nav>
    </>
  );
}

