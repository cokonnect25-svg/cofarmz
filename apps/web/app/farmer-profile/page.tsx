'use client';

import CropPhoto from '@/app/components/CropPhoto';

import { useAuth } from '@/hooks/useAuth';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, Suspense, useCallback, useRef } from 'react';
import {
  ArrowLeft, MessageCircle, Phone, MapPin, Heart, MessageSquare,
  ChevronUp, ChevronDown, ChevronLeft, ChevronRight, Leaf, ShoppingCart, Award, Package,
  Tractor, Users, UserCheck, Star, Calendar, TrendingUp,
  BadgeCheck, Wheat, Info, ExternalLink, PlayCircle, X, Share2
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { getApiUrl } from '@/lib/api';
import { normalizePhoneNumber } from '@/lib/phone';
import { buildOpenUrl } from '@/lib/deep-link';
import UserAvatar from '@/app/components/UserAvatar';
import LinkifiedText from '@/app/components/LinkifiedText';


// ─── Interfaces ──────────────────────────────────────────────────────────────

interface Certificate {
  id: string;
  name: string;
  issued_by: string;
  issued_date?: string;
  expiry_date?: string;
  certificate_url?: string;
  verified?: boolean;
  grade?: string;           // e.g. "A+", "Grade 1", "Premium"
  crop_names?: string[];    // crops this certificate is linked to
}

interface FarmerProfile {
  id: string;
  name: string;
  email: string;
  image: string;
  location: string;
  role: 'farmer' | 'buyer' | 'supplier' | 'fpo';
  bio?: string;
  followers_count: number;
  following_count: number;
  crops_count: number;
  equipments_count: number;
  certificates_count?: number;
  isFollowing: boolean;
  phone?: string;
  has_phone?: boolean;
  calling_enabled?: boolean;
  can_call?: boolean;
  followStatus?: 'none' | 'pending' | 'accepted';
  rating?: number;
  reviews_count?: number;
  member_since?: string;
  is_verified?: boolean;
  latitude?: number;
  longitude?: number;
  distance?: number;
}

interface Reel {
  id: string;
  video_url: string;
  thumbnail_url: string;
  caption: string;
  likes: number;
  comments: number;
  is_liked: boolean;
  crop_tags?: string[];   // crop names this reel is tagged with
}

function getRealThumbnail(url?: string | null) {
  if (!url) return '';
  return url.includes('via.placeholder.com') ? '' : url;
}

function getDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getRealProfilePhoto(url?: string | null) {
  if (!url) return '';
  const lower = url.toLowerCase();
  if (lower.includes('via.placeholder.com')) return '';
  if (lower.includes('api.dicebear.com')) return '';
  return url;
}

interface Follower {
  id: string;
  name: string;
  image: string;
}

interface Crop {
  crop_name: string;
  comment?: string | null;
  cultivated_acres?: number | string | null;
  expertise_level: string;
  expected_yield_date?: string | null;
  expected_yield_quantity?: number | null;
  expected_yield_quantity_uom?: string;
  is_crop_waste: boolean;
  certificate_url?: string | null;
  grade?: string | null;
  certification_type?: string | null;
  image_url?: string | null;
  // linked data — populated client-side by matching crop_name
  certificates?: Certificate[];
  reels?: Reel[];
}

interface Equipment {
  id: string;
  name: string;
  model: string;
  daily_rate: number;
  image_url: string;
  condition?: string;
  availability?: boolean;
}

interface FarmerProduct {
  id: number;
  name: string;
  category: string | null;
  description: string | null;
  price: number | string;
  unit: string;
  quantity: number | string | null;
  image_url: string | null;
}

interface ProfilePost {
  id: number;
  content: string;
  image_url: string | null;
  audience: string;
  created_at: string;
}

const displayProductUnit = (unit: string) => unit === 'litre' ? 'L' : unit;

// ─── Role Config ──────────────────────────────────────────────────────────────

const ROLE_CONFIG = {
  farmer: {
    label: 'Farmer',
    icon: Leaf,
    gradient: 'from-green-500 to-emerald-600',
    badge: 'bg-green-100 text-green-700',
    accent: 'text-green-600',
    accentBg: 'bg-green-600',
    accentLight: 'bg-green-50',
    border: 'border-green-200',
    tag: 'bg-green-100 text-green-700',
  },
  buyer: {
    label: 'Buyer',
    icon: ShoppingCart,
    gradient: 'from-blue-500 to-indigo-600',
    badge: 'bg-blue-100 text-blue-700',
    accent: 'text-blue-600',
    accentBg: 'bg-blue-600',
    accentLight: 'bg-blue-50',
    border: 'border-blue-200',
    tag: 'bg-blue-100 text-blue-700',
  },
  supplier: {
    label: 'Supplier',
    icon: Package,
    gradient: 'from-amber-500 to-orange-600',
    badge: 'bg-amber-100 text-amber-700',
    accent: 'text-amber-600',
    accentBg: 'bg-amber-600',
    accentLight: 'bg-amber-50',
    border: 'border-amber-200',
    tag: 'bg-amber-100 text-amber-700',
  },
  fpo: {
    label: 'FPO',
    icon: Users,
    gradient: 'from-teal-500 to-cyan-600',
    badge: 'bg-teal-100 text-teal-700',
    accent: 'text-teal-600',
    accentBg: 'bg-teal-600',
    accentLight: 'bg-teal-50',
    border: 'border-teal-200',
    tag: 'bg-teal-100 text-teal-700',
  },
};

// ─── Section Header ───────────────────────────────────────────────────────────


function ProfileCardRail({ label, count, reserveControls = false, children }: { label: string; count: number; reserveControls?: boolean; children: import('react').ReactNode }) {
  const rail = useRef<HTMLDivElement>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const updateControls = useCallback(() => {
    const element = rail.current;
    if (!element) return;
    setCanGoBack(element.scrollLeft > 2);
    setCanGoForward(element.scrollLeft + element.clientWidth < element.scrollWidth - 2);
  }, []);
  useEffect(() => {
    updateControls();
    const observer = new ResizeObserver(updateControls);
    if (rail.current) observer.observe(rail.current);
    return () => observer.disconnect();
  }, [count, updateControls]);
  const move = (direction: number) => {
    const element = rail.current;
    if (element) element.scrollBy({ left: direction * element.clientWidth * 0.85, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  return <div className="flex min-h-0 flex-1 flex-col">
    {(count > 1 || reserveControls) && <div className="flex min-h-12 items-center justify-between px-4 pt-3"><p className="text-xs font-medium text-gray-500">{count > 1 ? 'Scroll to explore' : '1 item'}</p><div className="flex h-9 gap-2"><button type="button" aria-label={`Previous ${label}`} disabled={count < 2 || !canGoBack} onClick={() => move(-1)} className="grid h-9 w-9 place-items-center rounded-full border border-gray-200 bg-white text-gray-700 transition hover:bg-gray-50 disabled:opacity-30"><ChevronLeft className="h-4 w-4"/></button><button type="button" aria-label={`Next ${label}`} disabled={count < 2 || !canGoForward} onClick={() => move(1)} className="grid h-9 w-9 place-items-center rounded-full border border-gray-200 bg-white text-gray-700 transition hover:bg-gray-50 disabled:opacity-30"><ChevronRight className="h-4 w-4"/></button></div></div>}
    <div ref={rail} role="region" aria-label={label} tabIndex={0} onScroll={updateControls} className={`flex min-w-0 flex-1 snap-x snap-mandatory items-stretch gap-4 overflow-x-auto overscroll-x-contain scroll-px-4 p-4 [scrollbar-width:thin] [scrollbar-color:#86b89a_transparent] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-green-600 ${count === 1 ? '[&>*]:w-full' : ''}`}>{children}</div>
  </div>;
}

function SectionHeader({
  title, count, expanded, onToggle, icon: Icon, color = 'text-gray-900'
}: {
  title: string; count?: number; expanded: boolean;
  onToggle: () => void; icon: any; color?: string;
}) {
  return (
    <div
      onClick={onToggle}
      className="px-4 py-3 flex items-center justify-between cursor-pointer hover:bg-gray-50 active:bg-gray-100 transition select-none"
    >
      <div className="flex items-center gap-2">
        <Icon className={`w-4 h-4 ${color}`} />
        <h3 className={`font-bold text-base ${color}`}>
          {title}
          {count !== undefined && (
            <span className="ml-1 text-sm font-normal text-gray-500">({count})</span>
          )}
        </h3>
      </div>
      {expanded
        ? <ChevronUp className="w-5 h-5 text-gray-400" />
        : <ChevronDown className="w-5 h-5 text-gray-400" />}
    </div>
  );
}

// ─── Empty State ──────────────────────────────────────────────────────────────

function EmptyState({ text }: { text: string }) {
  return (
    <div className="px-4 py-6 text-center text-gray-400 text-sm italic">{text}</div>
  );
}

// ─── VideoThumb ───────────────────────────────────────────────────────────────
// Auto-generates a thumbnail by seeking the video to 0.5s and drawing to canvas.
// Falls back gracefully if the video is cross-origin or metadata can't load.

function VideoThumb({
  reel,
  onClick,
  small = false,
}: {
  reel: { id: string; video_url: string; thumbnail_url?: string; likes: number; comments: number };
  onClick: (e: React.MouseEvent) => void;
  small?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const thumbnail = getRealThumbnail(reel.thumbnail_url);
  const [poster, setPoster] = useState<string>(thumbnail);
  const [captured, setCaptured] = useState(!!thumbnail);

  useEffect(() => {
    const thumbnail = getRealThumbnail(reel.thumbnail_url);
    if (thumbnail) {
      setPoster(thumbnail);
      setCaptured(true);
      return;
    }
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    const capture = () => {
      try {
        canvas.width = video.videoWidth || 320;
        canvas.height = video.videoHeight || 568;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        setPoster(canvas.toDataURL('image/jpeg', 0.75));
      } catch {
        /* cross-origin — skip capture, video element will show */
      } finally {
        setCaptured(true);
      }
    };

    const onMeta = () => { video.currentTime = 0.5; };
    const onSeeked = () => capture();

    video.addEventListener('loadedmetadata', onMeta);
    video.addEventListener('seeked', onSeeked);
    return () => {
      video.removeEventListener('loadedmetadata', onMeta);
      video.removeEventListener('seeked', onSeeked);
    };
  }, [reel.video_url, reel.thumbnail_url]);

  const sizeClass = small ? 'w-24' : 'w-full';
  const iconSize  = small ? 'w-7 h-7' : 'w-9 h-9';

  return (
    <div
      onClick={onClick}
      className={`relative ${sizeClass} aspect-[9/16] rounded-xl overflow-hidden bg-gray-900 cursor-pointer active:scale-95 transition-transform flex-shrink-0`}
    >
      {/* Hidden canvas for frame extraction */}
      <canvas ref={canvasRef} className="hidden" />

      {/* Hidden video for metadata + seek (only when no stored thumbnail) */}
      {!thumbnail && (
        <video
          ref={videoRef}
          src={reel.video_url}
          className={captured && poster ? 'hidden' : 'w-full h-full object-cover pointer-events-none'}
          preload="metadata"
          playsInline
          muted
          crossOrigin="anonymous"
        />
      )}

      {/* Captured / stored poster */}
      {poster && (
        <img src={poster} alt="reel" className="absolute inset-0 w-full h-full object-cover" />
      )}

      {/* Overlays */}
      <div className="absolute inset-0 bg-black/25" />
      <div className="absolute inset-0 flex items-center justify-center">
        <div className={`${iconSize} rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center border border-white/30`}>
          <PlayCircle className={`${small ? 'w-4 h-4' : 'w-5 h-5'} text-white`} />
        </div>
      </div>
      <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/70 to-transparent px-2 py-1.5">
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-0.5 text-white text-[10px] font-bold">
            <Heart className={small ? 'w-2.5 h-2.5' : 'w-3 h-3'} />{reel.likes || 0}
          </span>
          <span className="flex items-center gap-0.5 text-white text-[10px] font-bold">
            <MessageSquare className={small ? 'w-2.5 h-2.5' : 'w-3 h-3'} />{reel.comments || 0}
          </span>
        </div>
      </div>
    </div>
  );
}

// ─── Expertise Badge ──────────────────────────────────────────────────────────

function ExpertiseBadge({ level }: { level: string }) {
  const map: Record<string, string> = {
    beginner: 'bg-gray-100 text-gray-600',
    intermediate: 'bg-yellow-100 text-yellow-700',
    advanced: 'bg-green-100 text-green-700',
    expert: 'bg-purple-100 text-purple-700',
  };
  return (
    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wide ${map[level?.toLowerCase()] || 'bg-gray-100 text-gray-600'}`}>
      {level}
    </span>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

function FarmerProfileContent() {
  const { user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const farmerId = searchParams.get('id') || searchParams.get('userId');
  const tabParam = searchParams.get('tab') || searchParams.get('expandSection');

  const [profile, setProfile] = useState<FarmerProfile | null>(null);
  const [reels, setReels] = useState<Reel[]>([]);
  const [isFollowing, setIsFollowing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [followers, setFollowers] = useState<Follower[]>([]);
  const [following, setFollowing] = useState<Follower[]>([]);
  const [crops, setCrops] = useState<Crop[]>([]);
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [products, setProducts] = useState<FarmerProduct[]>([]);
  const [posts, setPosts] = useState<ProfilePost[]>([]);
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [mounted, setMounted] = useState(false);
  const [expandedCropIdx, setExpandedCropIdx] = useState<number | null>(null);
  const [showPhotoModal, setShowPhotoModal] = useState(false);
  const [profilePhotoFailed, setProfilePhotoFailed] = useState(false);
  const [followStatus, setFollowStatus] = useState<'none' | 'pending' | 'accepted'>('none');
  const [shareToast, setShareToast] = useState<string | null>(null);
  const [showShareMenu, setShowShareMenu] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const SCROLL_KEY = 'nearbyFarmers_scrollY';
  const VISIBLE_KEY = 'nearbyFarmers_visibleCount';

  const [distanceKm, setDistanceKm] = useState<number | null>(null);

useEffect(() => {
  if (!profile) return;

  // Prefer a server-computed distance if the API already returns one
  if (typeof profile.distance === 'number' && profile.distance < 9999) {
    setDistanceKm(profile.distance);
    return;
  }

  // Fall back to client-side calc using the location saved by the nearby page
  if (profile.latitude && profile.longitude) {
    try {
      const saved = sessionStorage.getItem('nearbyFarmers_userLocation');
      if (saved) {
        const { latitude, longitude } = JSON.parse(saved);
        if (latitude && longitude) {
          setDistanceKm(getDistanceKm(latitude, longitude, profile.latitude, profile.longitude));
        }
      }
    } catch {}
  }
}, [profile]);

  // Manage which sections are open (multi-expand)
  const [openSections, setOpenSections] = useState<Set<string>>(() => {
    const initial = new Set<string>(['crops', 'equipment']);
    if (tabParam) initial.add(tabParam);
    return initial;
  });

  const toggleSection = (section: string) => {
    setOpenSections(prev => {
      const next = new Set(prev);
      if (next.has(section)) next.delete(section);
      else next.add(section);
      return next;
    });
  };

  const fetchProfile = useCallback(async () => {
    if (!farmerId || !user) return;
    try {
      const url = getApiUrl(`/api/farmers/profile?farmerId=${encodeURIComponent(farmerId)}&currentUserId=${encodeURIComponent(user.id)}`);
      const res = await fetch(url, { headers: { 'x-user-id': user.id } });

      if (!res.ok) {
        const ct = res.headers.get('content-type');
        let err: any = {};
        try { err = ct?.includes('json') ? await res.json() : { error: `HTTP ${res.status}` }; }
        catch { err = { error: `HTTP ${res.status}` }; }
        const detail = typeof err.details === 'string' ? err.details : '';
        throw new Error([err.error || `HTTP ${res.status}`, detail].filter(Boolean).join(': '));
      }

      const data = await res.json();
      if (!data?.id) throw new Error('Invalid profile data');

      setProfile(data);
      setIsFollowing(data.isFollowing || false);
      // Check follow status
      setFollowStatus(data.followStatus || (data.isFollowing ? 'accepted' : 'none'));

      const rawCrops: Crop[] = Array.isArray(data.crops) ? data.crops : [];
      const rawCerts: Certificate[] = Array.isArray(data.certificates) ? data.certificates : [];
      const rawReels: Reel[] = Array.isArray(data.reels) ? data.reels : [];

      // Enrich each crop with matching certificates and reels
      const enrichedCrops = rawCrops.map(crop => {
        const cropLower = crop.crop_name.toLowerCase();
        const linkedCerts = rawCerts.filter(c =>
          Array.isArray(c.crop_names)
            ? c.crop_names.some(cn => cn.toLowerCase() === cropLower)
            : false
        );
        const linkedReels = rawReels.filter(r =>
          Array.isArray(r.crop_tags)
            ? r.crop_tags.some(t => t.toLowerCase() === cropLower)
            : false
        );
        return { ...crop, certificates: linkedCerts, reels: linkedReels };
      });

      setCrops(enrichedCrops);
      setCertificates(rawCerts);
      setReels(rawReels);
      setEquipment(Array.isArray(data.equipment) ? data.equipment : []);
      setFollowers(Array.isArray(data.followers) ? data.followers : []);
      setFollowing(Array.isArray(data.following) ? data.following : []);

      try {
        const [productsRes, postsRes] = await Promise.all([
          fetch(getApiUrl(`/api/farmer-products?userId=${encodeURIComponent(farmerId)}`)),
          fetch(getApiUrl(`/api/posts?userId=${encodeURIComponent(farmerId)}&viewerId=${encodeURIComponent(user.id)}`)),
        ]);
        const [productsData, postsData] = await Promise.all([productsRes.json(), postsRes.json()]);
        setProducts(productsRes.ok && Array.isArray(productsData) ? productsData : []);
        setPosts(postsRes.ok && Array.isArray(postsData) ? postsData : []);
      } catch {
        setProducts([]);
        setPosts([]);
      }
    } catch (e: any) {
      setError(e?.message || 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [farmerId, user]);

  useEffect(() => { setMounted(true); }, []);
  useEffect(() => { setProfilePhotoFailed(false); }, [profile?.image]);
  useEffect(() => { if (mounted && farmerId && user) fetchProfile(); }, [mounted, farmerId, user, fetchProfile]);

const handleFollow = async () => {
  if (!farmerId || !user) return;

  if (followStatus === 'accepted' || isFollowing) {
    // Unfollow
    try {
      const res = await fetch(getApiUrl('/api/follows'), {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', 'x-user-id': user.id },
        body: JSON.stringify({ followingId: farmerId }),
      });
      if (res.ok) {
        setFollowStatus('none');
        setIsFollowing(false);
        setProfile(p => p ? { ...p, followers_count: p.followers_count - 1 } : p);
      }
    } catch (e) { console.error(e); }
    return;
  }

  if (followStatus === 'pending') return; // already requested

  // Send follow request
  try {
    const res = await fetch(getApiUrl('/api/follows'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-user-id': user.id },
      body: JSON.stringify({ followingId: farmerId }),
    });
    if (res.ok) {
      setFollowStatus('pending');
    }
  } catch (e) { console.error(e); }
};

const getProfileShareData = () => {
  if (!profile) return null;
  const profileUrl = buildOpenUrl('/farmer-profile', { id: profile.id });
  return {
    title: `${profile.name} on CoFarmz`,
    text: `Check out ${profile.name}'s CoFarmz profile. Tap the link to open CoFarmz app or install it.`,
    url: profileUrl,
    message: `Check out ${profile.name}'s CoFarmz profile:\n${profileUrl}\n\nIf CoFarmz is installed, this opens in the app. If not, install it from Play Store.`,
  };
};

const showTemporaryShareToast = (message: string) => {
  setShareToast(message);
  setTimeout(() => setShareToast(null), 2200);
};

const handleShareInsideCoFarmz = async () => {
  const shareData = getProfileShareData();
  if (!shareData) return;

  try {
    sessionStorage.setItem('cofarmz_message_draft', shareData.message);
    router.push('/chat');
  } catch {
    showTemporaryShareToast('Could not start CoFarmz share');
  } finally {
    setShowShareMenu(false);
  }
};

const handleShareOutsideCoFarmz = async () => {
  const shareData = getProfileShareData();
  if (!shareData) return;

if (Capacitor.isNativePlatform()) {
    try {
      await Share.share({ title: shareData.title, text: shareData.text, url: shareData.url });
    } catch (err: any) {
      showTemporaryShareToast(err?.message || 'Share failed');
    } finally {
      setShowShareMenu(false);
    }
    return;
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: shareData.title, text: shareData.text, url: shareData.url });
      setShowShareMenu(false);
      return;
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setShowShareMenu(false);
        return;
      }
    }
  }

  try {
    await navigator.clipboard.writeText(shareData.message);
    showTemporaryShareToast('Profile link copied');
  } catch {
    showTemporaryShareToast('Sharing not supported');
  } finally {
    setShowShareMenu(false);
  }
};

  // ── Loading / Error States ──────────────────────────────────────────────────

  if (loading) return (
    <div className="flex items-center justify-center min-h-[100dvh]">
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600" />
    </div>
  );

  if (error || !profile || !user) return (
    <div className="flex items-center justify-center min-h-[100dvh] flex-col gap-4">
      <p className="text-gray-500">{error || 'Profile not found'}</p>
      {error && <button onClick={() => { setError(null); setLoading(true); void fetchProfile(); }} className="px-4 py-2 bg-green-700 text-white rounded-lg font-semibold">Try Again</button>}
      <button onClick={() => router.back()} className="px-4 py-2 bg-green-600 text-white rounded-lg font-semibold">
        Go Back
      </button>
    </div>
  );

  const isOwnProfile = user?.id === farmerId;
  const trackProfileCall = () => {
    fetch(getApiUrl('/api/analytics'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventType: 'call_contact',
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        pagePath: `/farmer-profile?id=${profile.id}`,
        entityType: 'user',
        entityId: profile.id,
        entityName: profile.name,
        metadata: {
          source: 'farmer_profile',
          phone_available: Boolean(profile.phone),
        },
      }),
    }).catch(() => {});
  };

  const handleOpenMaps = () => {
  const dest = profile.latitude && profile.longitude
    ? `${profile.latitude},${profile.longitude}`
    : profile.location ? encodeURIComponent(profile.location) : null;

  if (!dest) {
    alert('This user has not set a location yet.');
    return;
  }

  // Reuse the same viewer-location key the nearby page saves
  let origin = '';
  try {
    const saved = sessionStorage.getItem('nearbyFarmers_userLocation');
    if (saved) {
      const { latitude, longitude } = JSON.parse(saved);
      if (latitude && longitude) origin = `${latitude},${longitude}`;
    }
  } catch {}

  window.open(
    `https://www.google.com/maps/dir/?api=1${origin ? `&origin=${origin}` : ''}&destination=${dest}`,
    '_blank'
  );
};
  const role = (profile.role as keyof typeof ROLE_CONFIG) || 'farmer';
  const rc = ROLE_CONFIG[role] || ROLE_CONFIG.farmer;
  const RoleIcon = rc.icon;
  const realProfilePhoto = profilePhotoFailed ? '' : getRealProfilePhoto(profile.image);

  // Sections to show: only if data exists OR always show crops/equipment if counts > 0
  const hasCrops = crops.length > 0;
  const hasEquipment = equipment.length > 0;
  const hasProducts = products.length > 0;
  const hasCertificates = certificates.length > 0;
  const hasFollowers = followers.length > 0;
  const hasFollowing = following.length > 0;
  const hasReels = reels.length > 0;
  const callUnavailableMessage = profile.calling_enabled === false
    ? 'Calls are off.'
    : 'Phone number is not available.';

  return (
    <div className="min-h-[100dvh] bg-gray-50 pb-24">

      {/* ── Sticky Header ────────────────────────────────────────────────────── */}
      <div className="sticky top-0 bg-white border-b px-4 py-3 flex items-center z-40 shadow-sm">
        <button onClick={() => router.back()} className="mr-3 p-1 rounded-full hover:bg-gray-100 transition">
          <ArrowLeft className="w-6 h-6 text-gray-900" />
        </button>
        <h1 className="text-xl font-bold text-gray-900 truncate flex-1">{profile.name}</h1>
        {profile.is_verified && <BadgeCheck className="w-5 h-5 text-blue-500 ml-2 flex-shrink-0" />}
      </div>

      {/* ── Cover + Avatar + Info ─────────────────────────────────────────────── */}
      <div className="bg-white border-b">
        {/* Cover */}
        <div className={`h-28 bg-gradient-to-r ${rc.gradient} relative overflow-hidden`}>
          <div className="absolute inset-0 opacity-20"
            style={{ backgroundImage: 'repeating-linear-gradient(45deg,transparent,transparent 20px,rgba(255,255,255,.15) 20px,rgba(255,255,255,.15) 40px)' }} />
        </div>

        <div className="px-4 pb-5">
          {/* Avatar row */}
          <div className="flex justify-between items-end -mt-10 mb-3">
            <div className="relative">
              <button
                onClick={() => setShowPhotoModal(true)}
                className="relative focus:outline-none active:scale-95 transition-transform"
              >
                <UserAvatar
                  image={profile.image}
                  name={profile.name}
                  size={80}
                  className="rounded-full border-4 border-white shadow-md"
                />
                {/* view hint ring on hover */}
                <div className="absolute inset-0 rounded-full bg-black/20 opacity-0 hover:opacity-100 transition-opacity flex items-center justify-center">
                  <span className="text-white text-[10px] font-bold">View</span>
                </div>
              </button>
              {profile.is_verified && (
                <BadgeCheck className="absolute bottom-0 right-0 w-5 h-5 text-blue-500 bg-white rounded-full" />
              )}
            </div>
{!isOwnProfile && (
  <button
    onClick={handleFollow}
    className={`px-5 py-2 rounded-full font-bold text-sm transition ${
      followStatus === 'accepted' || isFollowing
        ? 'bg-gray-200 text-gray-800 hover:bg-gray-300'
        : followStatus === 'pending'
        ? 'bg-yellow-100 text-yellow-700 border border-yellow-300 cursor-default'
        : `${rc.accentBg} text-white hover:opacity-90`
    }`}
  >
    {followStatus === 'accepted' || isFollowing
      ? 'Following'
      : followStatus === 'pending'
      ? 'Requested'
      : 'Follow'}
  </button>
)}
          </div>

          {/* Name + role */}
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <h2 className="text-xl font-black text-gray-900">{profile.name}</h2>
            <span className={`flex items-center gap-1 text-xs font-bold px-3 py-1 rounded-full ${rc.badge}`}>
              <RoleIcon className="w-3 h-3" />
              {rc.label}
            </span>
          </div>

          {/* Location */}
          {profile.location && (
            <p className="text-sm text-gray-500 flex items-center gap-1 mb-1">
              <MapPin className="w-3.5 h-3.5 flex-shrink-0" />
              {profile.location}
              {distanceKm !== null && (
                <span className="text-gray-400">· {Math.round(distanceKm)} km away</span>
              )}
            </p>
          )}

          {/* Bio */}
          {profile.bio && (
            <LinkifiedText text={profile.bio} className="text-sm text-gray-600 mt-2 leading-relaxed whitespace-pre-wrap" />
          )}

          {/* Rating */}
          {profile.rating !== undefined && profile.rating > 0 && (
            <div className="flex items-center gap-1 mt-2">
              {[1, 2, 3, 4, 5].map(s => (
                <Star key={s} className={`w-3.5 h-3.5 ${s <= Math.round(profile.rating!) ? 'text-amber-400 fill-amber-400' : 'text-gray-300'}`} />
              ))}
              <span className="text-xs text-gray-500 ml-1">
                {profile.rating.toFixed(1)} {profile.reviews_count ? `(${profile.reviews_count} reviews)` : ''}
              </span>
            </div>
          )}

          {/* Member since */}
          {profile.member_since && (
            <p className="text-xs text-gray-400 mt-1 flex items-center gap-1">
              <Calendar className="w-3 h-3" />
              Member since {new Date(profile.member_since).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
            </p>
          )}

          {/* ── Stats Bar ──────────────────────────────────────────────────── */}
          <div className="grid grid-cols-5 gap-1 mt-4 rounded-2xl bg-gray-50 border border-gray-100 overflow-hidden">
            {[
              { key: 'followers', label: 'Followers', count: profile.followers_count, icon: Users, show: true },
              { key: 'following', label: 'Following', count: profile.following_count, icon: UserCheck, show: true },
              { key: 'crops', label: role === 'farmer' ? 'Current crops' : role === 'buyer' ? 'Crops/Commodities You Want to Buy' : 'Crops', count: profile.crops_count, icon: Wheat, show: true },
              { key: 'products', label: 'Products', count: products.length, icon: Package, show: true },
              { key: 'equipment', label: 'Equipment', count: profile.equipments_count, icon: Tractor, show: true },
            ].map(({ key, label, count, icon: Icon }) => (
              <button
                key={key}
                onClick={() => {
                  if (key === 'crops' || key === 'equipment') {
                    document.getElementById(`profile-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  } else toggleSection(key);
                }}
                className={`py-3 flex flex-col items-center gap-0.5 transition ${openSections.has(key) ? `${rc.accentLight}` : 'hover:bg-gray-100'}`}
              >
                <Icon className={`w-4 h-4 ${openSections.has(key) ? rc.accent : 'text-gray-400'}`} />
                <p className={`font-black text-base leading-none ${openSections.has(key) ? rc.accent : 'text-gray-900'}`}>{count}</p>
                <p className="text-[10px] text-gray-500 font-medium">{label}</p>
              </button>
            ))}
          </div>

          {/* ── Action Buttons ────────────────────────────────────────────── */}
          {!isOwnProfile && (
  <div className="grid grid-cols-4 gap-2 mt-4">
    <button
      onClick={() => router.push(`/messages?ownerId=${profile.id}&ownerName=${encodeURIComponent(profile.name)}`)}
      className={`${rc.accentBg} text-white py-2.5 rounded-xl font-bold hover:opacity-90 transition flex items-center justify-center gap-2`}
    >
      <MessageCircle className="w-4 h-4" />
      Message
    </button>
    <button
      onClick={() => {
        if (profile.can_call && profile.phone) {
          trackProfileCall();
          window.location.href = `tel:${normalizePhoneNumber(profile.phone)}`;
        }
        else alert(callUnavailableMessage);
      }}
      className={`py-2.5 rounded-xl font-bold transition flex items-center justify-center gap-2 ${
        profile.can_call
          ? 'bg-gray-100 text-gray-800 hover:bg-gray-200'
          : 'bg-gray-50 text-gray-400 border border-gray-100'
      }`}
    >
      <Phone className="w-4 h-4" />
      Call
    </button>
    <button
      onClick={handleOpenMaps}
      className="py-2.5 rounded-xl font-bold transition flex items-center justify-center gap-2 bg-purple-50 text-purple-700 hover:bg-purple-100"
    >
      <MapPin className="w-4 h-4" />
      Maps
    </button>
    <button
      onClick={() => setShowShareMenu(true)}
      className="py-2.5 rounded-xl font-bold transition flex items-center justify-center gap-2 bg-gray-100 text-gray-800 hover:bg-gray-200"
    >
      <Share2 className="w-4 h-4" />
      Share
    </button>
  </div>
)}
        </div>
      </div>

      {/* ── Expandable Sections ───────────────────────────────────────────────── */}
      <div className="mx-auto mt-5 grid w-full max-w-7xl grid-cols-1 items-stretch gap-5 px-4 pb-6 lg:grid-cols-2 [&>div]:order-3 [&>div]:rounded-2xl [&>div]:border [&>div]:border-gray-100 [&>div]:bg-white [&>div]:lg:col-span-2">

        {/* ── Crops / Commodities ─────────────────────────────────────────────── */}
        {hasCrops && (
          <section id="profile-crops" className="order-1 flex min-w-0 flex-col scroll-mt-20 overflow-hidden rounded-3xl border border-green-100 bg-white shadow-sm">
            <div className="flex items-center gap-3 border-b border-green-100 bg-green-50/70 p-5"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-green-600 text-white shadow-sm"><Wheat className="h-6 w-6"/></span><div className="min-w-0 flex-1"><h3 className="text-lg font-black text-gray-900">{role === 'farmer' ? 'Current crops' : role === 'buyer' ? 'Crops wanted' : 'Crops & Expertise'}</h3><p className="mt-0.5 text-xs text-green-700">{role === 'buyer' ? 'What this buyer is looking for' : 'Explore what’s growing on the farm'}</p></div><span className="rounded-full border border-green-200 bg-white px-3 py-1 text-sm font-bold text-green-700">{crops.length}</span></div>
            {(
              <div role="region" aria-label="Crop list" tabIndex={0} className="max-h-[32rem] space-y-3 overflow-y-auto overflow-x-hidden p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-green-600">
                {crops.map((crop, idx) => {
                  const isOpen = expandedCropIdx === idx;
                  const isWaste = crop.is_crop_waste;

                  // Cert data lives directly on the crop row
                  const hasCert = !!(crop.certificate_url || crop.grade || crop.certification_type);

                  // Reels: match by crop_tags, fall back to caption keyword
                  const displayReels = reels.filter(r =>
                    Array.isArray(r.crop_tags) && r.crop_tags.length > 0
                      ? r.crop_tags.some((t: string) => t.toLowerCase() === crop.crop_name.toLowerCase())
                      : (r.caption || '').toLowerCase().includes(crop.crop_name.toLowerCase())
                  );

                  // Find certification label
                  const CERT_TYPES: Record<string, { label: string; icon: string }> = {
                    organic:        { label: 'Organic Certified',                  icon: '🌿' },
                    ipm:            { label: 'IPM (Low Pesticide)',                 icon: '🛡️' },
                    gap:            { label: 'Good Agricultural Practices (GAP)',   icon: '✅' },
                    natural:        { label: 'Natural Farming',                     icon: '🍃' },
                    residue_free:   { label: 'Residue-Free',                        icon: '🧪' },
                    premium:        { label: 'Premium Quality',                     icon: '⭐' },
                    export_quality: { label: 'Export Quality',                      icon: '🌍' },
                    other:          { label: 'Other',                               icon: '📜' },
                  };
                  const certType = crop.certification_type ? CERT_TYPES[crop.certification_type] : null;

                  return (
                    <div
                      key={idx}
                      className={`grid w-full min-w-0 grid-cols-[4.5rem_minmax(0,1fr)] items-start gap-x-3 rounded-2xl border overflow-hidden transition-all duration-200 sm:grid-cols-[6rem_minmax(0,1fr)] ${
                        isWaste ? 'border-amber-200 bg-amber-50' : 'border-green-100 bg-white shadow-sm hover:shadow-md'
                      } ${isOpen ? 'shadow-md border-green-200' : ''}`}
                    >
                    <div className="m-2 h-20 w-16 self-start overflow-hidden rounded-xl sm:h-24 sm:w-20 bg-gradient-to-br from-green-50 to-emerald-100">
                      {crop.image_url ? (
                        <CropPhoto src={crop.image_url} name={crop.crop_name} />
                      ) : (
                        <div className="grid h-full place-items-center">
                          <Wheat className="h-10 w-10 text-green-200" />
                        </div>
                      )}
                    </div>                      {/* ── Crop Header — always tap to expand ── */}
                      <button
                        aria-expanded={isOpen}
                        className="min-w-0 w-full text-left py-3 pr-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-green-600"
                        onClick={() => setExpandedCropIdx(isOpen ? null : idx)}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0">
                            <span className="text-base">{isWaste ? '♻️' : '🌾'}</span>
                            <span className={`font-black text-base ${isWaste ? 'text-amber-800' : 'text-gray-900'}`}>
                              {crop.crop_name}
                            </span>
                            {crop.expertise_level && <ExpertiseBadge level={crop.expertise_level} />}
                            {isWaste && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-200 text-amber-700 uppercase">Waste</span>
                            )}
                            {hasCert && (
                              <span className="flex items-center gap-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-yellow-100 text-yellow-700">
                                <Award className="w-2.5 h-2.5" />
                                {crop.grade ? `Grade ${crop.grade}` : 'Certified'}
                              </span>
                            )}
                            {displayReels.length > 0 && (
                              <span className="flex items-center gap-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-600">
                                <PlayCircle className="w-2.5 h-2.5" />
                                    {displayReels.length} tale{displayReels.length !== 1 ? 's' : ''}
                              </span>
                            )}
                          </div>
                          {isOpen
                            ? <ChevronUp className="w-4 h-4 text-gray-400 flex-shrink-0" />
                            : <ChevronDown className="w-4 h-4 text-gray-400 flex-shrink-0" />
                          }
                        </div>

                        {/* Meta row — always visible */}
                        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                          {crop.expected_yield_date && (
                            <span className="text-xs text-blue-600 font-medium flex items-center gap-1">
                              <Calendar className="w-3 h-3" />
                              {role === 'buyer' ? 'Needed by' : 'Yield by'}: {new Date(crop.expected_yield_date).toLocaleDateString('en-IN')}
                            </span>
                          )}
                          {role === 'farmer' && crop.cultivated_acres != null && <span className="text-xs text-green-700 font-medium">Acres cultivated: {crop.cultivated_acres}</span>}
                          {crop.expected_yield_quantity && (
                            <span className="text-xs text-blue-600 font-medium">
                              Qty: {crop.expected_yield_quantity} {crop.expected_yield_quantity_uom || 'kg'}
                            </span>
                          )}
                        </div>
                      </button>

                      {/* ── Expanded Panel ── */}
                      {isOpen && (
                        <div className="col-span-2 border-t border-dashed border-gray-200">

                          {crop.comment && <div className="px-3 py-3 text-sm text-gray-700 whitespace-pre-wrap break-words"><strong>Comment:</strong> {crop.comment}</div>}
                          {/* ── Cert / Grade Panel ── */}
                          {hasCert ? (
                            <div className="bg-yellow-50/70 px-3 py-3">
                              <p className="text-[10px] font-black text-yellow-600 uppercase tracking-widest mb-2 flex items-center gap-1">
                                <Award className="w-3 h-3" /> Certificate &amp; Grade
                              </p>
                              <div className="bg-white rounded-xl p-3 border border-yellow-100 shadow-sm space-y-2">

                                {/* Grade */}
                                {crop.grade && (
                                  <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold text-gray-500 flex items-center gap-1.5">
                                      <span className="w-6 h-6 rounded-lg bg-yellow-100 flex items-center justify-center text-sm">🏅</span>
                                      Grade
                                    </span>
                                    <span className="text-sm font-black text-yellow-700 bg-yellow-50 px-3 py-0.5 rounded-full border border-yellow-200">
                                      {crop.grade}
                                    </span>
                                  </div>
                                )}

                                {/* Certification type */}
                                {certType && (
                                  <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold text-gray-500 flex items-center gap-1.5">
                                      <span className="w-6 h-6 rounded-lg bg-green-100 flex items-center justify-center text-sm">{certType.icon}</span>
                                      Certification
                                    </span>
                                    <span className="text-xs font-black text-green-700 bg-green-50 px-3 py-0.5 rounded-full border border-green-200">
                                      {certType.label}
                                    </span>
                                  </div>
                                )}

                                {/* Certificate document link */}
                                {crop.certificate_url && (
                                  <div className="flex items-center justify-between pt-1 border-t border-yellow-100">
                                    <span className="text-xs font-bold text-gray-500 flex items-center gap-1.5">
                                      <span className="w-6 h-6 rounded-lg bg-indigo-100 flex items-center justify-center text-sm">
                                        {crop.certificate_url.toLowerCase().endsWith('.pdf') ? '📄' : '🖼️'}
                                      </span>
                                      Document
                                    </span>
                                    <a
                                      href={crop.certificate_url}
                                      target="_blank"
                                      rel="noreferrer"
                                      onClick={e => e.stopPropagation()}
                                      className="flex items-center gap-1 text-xs font-black text-indigo-600 bg-indigo-50 px-3 py-1 rounded-full border border-indigo-200 hover:bg-indigo-100 transition"
                                    >
                                      View <ExternalLink className="w-3 h-3" />
                                    </a>
                                  </div>
                                )}
                              </div>
                            </div>
                          ) : (
                            <div className="bg-yellow-50/40 px-3 py-2.5 flex items-center gap-2">
                              <Award className="w-4 h-4 text-gray-300" />
                              <p className="text-xs text-gray-400 italic">No certificates linked to this crop yet</p>
                            </div>
                          )}

                          {/* Reels for this crop */}
                          {displayReels.length > 0 && (
                            <div className="bg-gray-900/[0.04] px-3 py-3 border-t border-dashed border-gray-200">
                              <p className="text-[10px] font-black text-red-500 uppercase tracking-widest mb-2 flex items-center gap-1">
                                <PlayCircle className="w-3 h-3" /> Farm Tales for this crop
                              </p>
                              <div className="flex gap-2 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
                                {displayReels.map((reel) => (
                                  <VideoThumb
                                    key={reel.id}
                                    reel={reel}
                                    small
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      router.push(`/reels?reelId=${reel.id}&userId=${profile!.id}`);
                                    }}
                                  />
                                ))}
                              </div>
                              {displayReels[0]?.caption && (
                                <p className="text-xs text-gray-500 mt-1.5 line-clamp-2 italic">"{displayReels[0].caption}"</p>
                              )}
                            </div>
                          )}

                          {/* View nearby farmers — now inside the panel, not the only action */}
                          {role === 'farmer' && !isWaste && (
                            <div className="px-3 py-2.5 border-t border-gray-100 bg-white">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  router.push(`/nearby-farmers?crops=${encodeURIComponent(crop.crop_name)}`);
                                }}
                                className="w-full flex items-center justify-center gap-2 py-2 rounded-xl bg-green-50 text-green-700 text-xs font-bold border border-green-200 hover:bg-green-100 transition"
                              >
                                <TrendingUp className="w-3.5 h-3.5" />
                                Find nearby farmers growing {crop.crop_name}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {posts.length > 0 && (
          <div>
            <SectionHeader title="Posts" count={posts.length} expanded={openSections.has('posts')} onToggle={() => toggleSection('posts')} icon={MessageCircle} color="text-blue-600" />
            {openSections.has('posts') && <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-4 pt-1 hide-scrollbar">{posts.map(post => <article key={post.id} className="w-[88%] flex-none snap-center overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm"><p className="whitespace-pre-wrap p-4 text-sm leading-relaxed text-gray-700">{post.content}</p>{post.image_url && <img src={post.image_url} alt="Post" className="h-52 w-full object-cover" />}<p className="border-t px-4 py-2 text-[10px] font-semibold text-gray-400">{new Date(post.created_at).toLocaleDateString('en-IN')} · {post.audience === 'everyone' ? 'Everyone' : `${post.audience}s only`}</p></article>)}</div>}
          </div>
        )}

        {/* ── Equipment ───────────────────────────────────────────────────────── */}
        {hasProducts && (
          <div>
            <SectionHeader
              title="Products for Sale"
              count={products.length}
              expanded={openSections.has('products')}
              onToggle={() => toggleSection('products')}
              icon={Package}
              color="text-emerald-600"
            />
            {openSections.has('products') && (
              <div className="grid grid-cols-2 gap-3 px-4 pb-4 pt-1">
                {products.map(product => (
                  <article key={product.id} className="min-w-0 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
                    <div className="aspect-square bg-green-50">
                      {product.image_url
                        ? <img src={product.image_url} alt={product.name} className="h-full w-full object-cover" />
                        : <div className="grid h-full place-items-center"><Package className="h-10 w-10 text-green-200" /></div>}
                    </div>
                    <div className="p-3">
                      {product.category && <p className="truncate text-[9px] font-black uppercase tracking-wide text-green-700">{product.category}</p>}
                      <h4 className="mt-0.5 truncate text-sm font-black text-gray-900">{product.name}</h4>
                      <p className="mt-1 truncate text-base font-black text-green-700">₹{Number(product.price).toLocaleString('en-IN')}<span className="text-[10px] font-semibold text-gray-500"> / {Number(product.quantity || 1).toLocaleString()} {displayProductUnit(product.unit)}</span></p>
                      {product.description && <p className="mt-1 line-clamp-2 text-[10px] leading-relaxed text-gray-500">{product.description}</p>}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {(hasEquipment || profile.equipments_count > 0) && (
          <section id="profile-equipment" className="order-2 flex min-w-0 flex-col scroll-mt-20 overflow-hidden rounded-3xl border border-orange-100 bg-white shadow-sm">
            <div className="flex items-center gap-3 border-b border-orange-100 bg-orange-50/70 p-5"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-orange-500 text-white shadow-sm"><Tractor className="h-6 w-6"/></span><div className="min-w-0 flex-1"><h3 className="text-lg font-black text-gray-900">Equipment Available</h3><p className="mt-0.5 text-xs text-orange-700">Machinery for your next farm task</p></div><span className="rounded-full border border-orange-200 bg-white px-3 py-1 text-sm font-bold text-orange-700">{equipment.length || profile.equipments_count}</span></div>
            {(
              <ProfileCardRail label="Equipment cards" count={equipment.length} reserveControls={crops.length > 1}>
                {equipment.length === 0 ? (
                  <EmptyState text="No equipment listed yet" />
                ) : (
                  equipment.map((equip: any, idx: number) => {
                    const equipId   = equip.id   ?? idx;
                    const equipName = equip.name  || equip.machinery_name || 'Unnamed Equipment';
                    const equipModel = equip.model || equip.machinery_model || '';
                    const equipRate  = equip.daily_rate ?? equip.rate ?? 0;
                    const equipImg   = equip.image_url  || equip.image || '';
                    const equipCond  = equip.condition  || '';
                    const equipAvail = equip.availability ?? equip.is_available ?? null;

                    return (
                      <button
                        key={equipId}
                        onClick={() => router.push(`/machinery-details?id=${equipId}`)}
                        className="group flex w-[84%] min-w-0 flex-none snap-start flex-col sm:w-72 overflow-hidden rounded-2xl border border-orange-100 bg-white text-left shadow-sm transition hover:border-orange-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                      >
                        {equipImg ? (
                          <img
                            src={equipImg}
                            alt={equipName}
                            className="h-40 w-full shrink-0 sm:h-44 bg-orange-50 object-cover"
                          />
                        ) : (
                          <div className="h-40 w-full shrink-0 sm:h-44 bg-gradient-to-br from-orange-50 to-amber-100 flex items-center justify-center">
                            <Tractor className="h-12 w-12 text-orange-300" />
                          </div>
                        )}
                        <div className="w-full min-w-0 flex-1 p-4">
                          <p className="text-base font-black text-gray-900">{equipName}</p>
                          {equipModel ? <p className="text-xs text-gray-500">Model: {equipModel}</p> : null}
                          {equipCond  ? <p className="text-xs text-gray-400">Condition: {equipCond}</p> : null}
                          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-orange-50 pt-3">
                            <p className="text-sm font-black text-green-600">
                              ₹{Number(equipRate).toLocaleString('en-IN')}/day
                            </p>
                            {equipAvail !== null && (
                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${equipAvail ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'}`}>
                                {equipAvail ? 'Available' : 'Rented'}
                              </span>
                            )}
                          </div>
                        </div>
                        <span className="mx-4 mb-4 inline-flex items-center gap-1.5 text-xs font-bold text-orange-700">View equipment <ExternalLink className="h-3.5 w-3.5" /></span>
                      </button>
                    );
                  })
                )}
              </ProfileCardRail>
            )}
          </section>
        )}

        {/* ── Followers ────────────────────────────────────────────────────────── */}
        <div>
          <SectionHeader
            title="Followers"
            count={followers.length}
            expanded={openSections.has('followers')}
            onToggle={() => toggleSection('followers')}
            icon={Users}
            color="text-indigo-600"
          />
          {openSections.has('followers') && (
            <div className="divide-y divide-gray-50">
              {!hasFollowers
                ? <EmptyState text="No followers yet" />
                : followers.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => router.push(f.id === user.id ? '/user-profile' : `/farmer-profile?id=${f.id}`)}
                    className="w-full px-4 py-3 flex items-center gap-3 hover:bg-gray-50 transition text-left"
                  >
                    <UserAvatar image={f.image} name={f.name} size={40} />
                    <p className="font-semibold text-gray-900 text-sm">{f.name}</p>
                  </button>
                ))}
            </div>
          )}
        </div>

        {/* ── Following ────────────────────────────────────────────────────────── */}
        <div>
          <SectionHeader
            title="Following"
            count={following.length}
            expanded={openSections.has('following')}
            onToggle={() => toggleSection('following')}
            icon={UserCheck}
            color="text-violet-600"
          />
          {openSections.has('following') && (
            <div className="divide-y divide-gray-50">
              {!hasFollowing
                ? <EmptyState text="Not following anyone yet" />
                : following.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => router.push(f.id === user.id ? '/user-profile' : `/farmer-profile?id=${f.id}`)}
                    className="w-full px-4 py-3 flex items-center gap-3 hover:bg-gray-50 transition text-left"
                  >
                    <UserAvatar image={f.image} name={f.name} size={40} />
                    <p className="font-semibold text-gray-900 text-sm">{f.name}</p>
                  </button>
                ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Reels Section ─────────────────────────────────────────────────────── */}
      {hasReels && (
        <div className="mt-2 bg-white border-y p-4">
          <div className="flex items-center gap-2 mb-3">
            <PlayCircle className="w-5 h-5 text-red-500" />
            <h3 className="text-base font-bold text-gray-900">Tales ({reels.length})</h3>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {reels.map((reel) => (
              <VideoThumb
                key={reel.id}
                reel={reel}
                onClick={() => router.push(`/reels?reelId=${reel.id}&userId=${profile.id}`)}
              />
            ))}
          </div>
        </div>
      )}

      {/* ── Nothing to show fallback ──────────────────────────────────────────── */}
      {!hasCrops && !hasProducts && !hasEquipment && !hasCertificates && !hasReels && (
        <div className="mt-8 text-center text-gray-400 px-6">
          <Info className="w-10 h-10 mx-auto mb-2 text-gray-300" />
          <p className="font-semibold text-gray-500">No additional profile info yet</p>
          <p className="text-sm mt-1">This user hasn't added crops, products, equipment, or certificates.</p>
        </div>
      )}

      {/* ── Profile Photo Modal ───────────────────────────────────────────────── */}
      {showPhotoModal && (
        <div
          className="app-dialog-overlay fixed inset-0 z-[100] bg-black/85 flex items-center justify-center p-4"
          onClick={() => setShowPhotoModal(false)}
        >
          <div className="relative w-full max-w-[min(94vw,40rem)]" onClick={e => e.stopPropagation()}>
            {/* Close button */}
            <button
              onClick={() => setShowPhotoModal(false)}
              className="absolute -top-10 right-0 p-2 text-white/80 hover:text-white transition"
            >
              <X className="w-6 h-6" />
            </button>

            {/* Full-size photo */}
            {realProfilePhoto ? (
              <img
                src={realProfilePhoto}
                alt={profile.name || 'Profile'}
                onError={() => setProfilePhotoFailed(true)}
                className="mx-auto w-full max-h-[84dvh] rounded-3xl object-contain bg-black shadow-2xl"
              />
            ) : (
              <div className="w-full aspect-square max-h-[84dvh] rounded-3xl bg-white shadow-2xl border border-white/20 flex flex-col items-center justify-center text-center p-6">
                <UserAvatar
                  image={null}
                  name={profile.name}
                  size={156}
                  className="rounded-full shadow-sm mb-4"
                  style={{ border: '4px solid #dcfce7' }}
                />
                <p className="text-sm font-bold text-gray-900">No clear profile photo available</p>
                <p className="text-xs text-gray-500 mt-1">This profile is using a default avatar.</p>
              </div>
            )}

            {/* Name + role bar */}
            <div className="mt-3 flex items-center gap-2 justify-center">
              <p className="text-white font-bold text-lg">{profile.name}</p>
              <span className={`flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full ${rc.badge}`}>
                <RoleIcon className="w-3 h-3" />
                {rc.label}
              </span>
              {profile.is_verified && <BadgeCheck className="w-5 h-5 text-blue-400" />}
            </div>
            {profile.location && (
              <p className="text-white/60 text-xs text-center mt-1 flex items-center justify-center gap-1">
                <MapPin className="w-3 h-3" />{profile.location}
              </p>
            )}
          </div>
        </div>
      )}

      {/* ── In-App Call Modal ─────────────────────────────────────────────────── */}
      {showShareMenu && (
        <div className="app-dialog-overlay fixed inset-0 bg-black/50 z-[10030] flex items-end justify-center px-4 pt-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]" onClick={() => setShowShareMenu(false)}>
          <div className="bg-white rounded-2xl w-full max-w-sm p-4 space-y-2 shadow-2xl mb-2" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-black text-gray-900">Share Profile</h3>
              <button onClick={() => setShowShareMenu(false)} className="p-2 rounded-full hover:bg-gray-100">
                <X className="w-5 h-5 text-gray-600" />
              </button>
            </div>
            <button onClick={handleShareInsideCoFarmz} className="w-full flex items-center gap-3 p-3 rounded-xl bg-green-50 text-green-700 font-bold hover:bg-green-100 transition">
              <MessageCircle className="w-5 h-5" />
              Share in CoFarmz
            </button>
            <button onClick={handleShareOutsideCoFarmz} className="w-full flex items-center gap-3 p-3 rounded-xl bg-gray-100 text-gray-800 font-bold hover:bg-gray-200 transition">
              <Share2 className="w-5 h-5" />
              Share outside CoFarmz
            </button>
          </div>
        </div>
      )}

      {shareToast && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[60] rounded-full bg-gray-900 text-white px-4 py-2 text-sm font-bold shadow-xl">
          {shareToast}
        </div>
      )}
    </div>
  );
}

export default function FarmerProfilePage() {
  return (
    <Suspense fallback={
      <div className="flex items-center justify-center min-h-[100dvh]">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600" />
      </div>
    }>
      <FarmerProfileContent />
    </Suspense>
  );
}
