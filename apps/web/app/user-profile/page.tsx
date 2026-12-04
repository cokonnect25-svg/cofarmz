'use client';

import { isValidCropYieldDate } from '@/lib/crop-yield-date';
import { fpoFetch } from '@/lib/fpo-fetch';
import type { MarketQuote } from '@/lib/market-prices';
import TalukSelect from '@/components/TalukSelect';
import DistrictSelect from '@/components/DistrictSelect';
import MyDigitalFpo from '@/components/MyDigitalFpo';
import { useRouter, useSearchParams } from 'next/navigation';
import { ChangeEvent, useEffect, useState, Suspense, useRef, useCallback } from 'react';
import { useAuth } from '@/hooks/useAuth';

import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { MapPin, ChevronUp, LogOut, X, Phone, MessageCircle, MapPinIcon, Heart, Send, Trash2, Star, Share2 } from 'lucide-react';
import dynamic from 'next/dynamic';
import InAppCall from '@/app/components/InAppCall';
import { getApiUrl } from '@/lib/api';
import {
  getCountryCodeFromLocation,
  getCountryCodeFromPhone,
  getLocalPhoneNumber,
  getPhoneCountry,
  getPhoneLengthMessage,
  getPhoneMaxLength,
  isValidLocalPhoneNumber,
  isValidPhoneNumber,
  normalizePhoneNumber,
  PHONE_COUNTRIES,
  sanitizeLocalPhoneInput,
} from '@/lib/phone';
import { buildOpenUrl } from '@/lib/deep-link';
import UserAvatar from '@/app/components/UserAvatar';
import LinkifiedText from '@/app/components/LinkifiedText';
import WhatsAppPreferences from '@/app/components/WhatsAppPreferences';

const MapPicker = dynamic(() => import('@/app/components/MapPicker'), { ssr: false });

interface FarmerCrop {
  id: number;
  crop_name: string;
  comment?: string | null;
  cultivated_acres?: number | string | null;
  expertise_level: string;
  expected_yield_date: string | null;
  expected_yield_quantity: number | null;
  expected_yield_quantity_uom: string;
  is_crop_waste: boolean;
  crop_type: string;
  certificate_url: string | null;
  image_url: string | null;
  grade: string | null;
  created_at: string;
  certification_type: string | null;
}

const COMMON_CROPS = [
  'Wheat', 'Rice', 'Corn', 'Maize', 'Barley', 'Oats', 'Rye', 'Millet',
  'Sorghum', 'Quinoa', 'Lentils', 'Chickpeas', 'Beans', 'Peas', 'Soybeans',
  'Peanuts', 'Sunflower', 'Canola', 'Soybean Oil', 'Cotton', 'Sugarcane',
  'Sugar Beet', 'Potato', 'Tomato', 'Onion', 'Garlic', 'Cucumber', 'Carrot',
  'Lettuce', 'Cabbage', 'Spinach', 'Broccoli', 'Cauliflower', 'Pepper',
  'Chili', 'Eggplant', 'Zucchini', 'Pumpkin', 'Squash', 'Watermelon', 'Melon',
  'Strawberry', 'Blueberry', 'Apple', 'Orange', 'Banana', 'Mango', 'Coconut',
  'Coffee', 'Tea', 'Cocoa', 'Tobacco', 'Jute', 'Hemp', 'Flax',
  'Almond', 'Walnut', 'Cashew', 'Pistachio', 'Grape', 'Olive', 'Date Palm',
  'Cacao', 'Vanilla', 'Nutmeg', 'Clove', 'Cinnamon', 'Turmeric', 'Ginger',
  'Chestnut', 'Pecan', 'Hazelnut', 'Macadamia', 'Kiwi', 'Avocado', 'Papaya',
  'Pineapple', 'Lemon', 'Lime', 'Grapefruit', 'Pomegranate', 'Kale', 'Arugula',
  'Celery', 'Beet', 'Turnip', 'Radish', 'Parsnip', 'Asparagus', 'Artichoke',
  'Green Beans', 'Snap Peas', 'Brussels Sprouts', 'Bok Choy', 'Swiss Chard'
];

const GRADE_OPTIONS = ['A+', 'A', 'B+', 'B', 'C', 'D', 'Organic', 'Premium', 'Ungraded'];

function CropImageUploader({ value, onChange, accent = 'green' }: { value: string; onChange: (url: string) => void; accent?: 'green' | 'blue' }) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const upload = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) return setError('Please select an image file.');
    if (file.size > 10 * 1024 * 1024) return setError('Image must be smaller than 10MB.');
    setUploading(true); setError('');
    try {
      const body = new FormData(); body.append('file', file);
      const response = await fetch(getApiUrl('/api/upload'), { method: 'POST', body });
      const result = await response.json();
      if (!response.ok || !result.url) throw new Error(result.error || 'Image upload failed');
      onChange(result.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed');
    } finally { setUploading(false); }
  };
  const pickNative = async (source: CameraSource) => {
    try {
      const photo = await Camera.getPhoto({ source, resultType: CameraResultType.Uri, quality: 85, correctOrientation: true });
      if (!photo.webPath) return;
      const blob = await (await fetch(photo.webPath)).blob();
      await upload(new File([blob], `crop-${Date.now()}.${photo.format || 'jpeg'}`, { type: blob.type || `image/${photo.format || 'jpeg'}` }));
    } catch (err: any) {
      if (!String(err?.message || err).toLowerCase().includes('cancel')) setError('Could not open the image picker.');
    }
  };
  const fileChanged = (event: ChangeEvent<HTMLInputElement>) => { void upload(event.target.files?.[0]); event.target.value = ''; };
  const imageBoxClass = accent === 'blue' ? 'border-blue-300 bg-blue-50' : 'border-green-300 bg-green-50';
  const spinnerClass = accent === 'blue' ? 'border-blue-600' : 'border-green-600';
  return <div>
    <label className="block text-sm font-semibold text-gray-900 mb-2">Crop Image <span className="text-gray-400 font-normal text-xs">(optional)</span></label>
    <div className={`relative aspect-[16/8] overflow-hidden rounded-xl border-2 border-dashed ${imageBoxClass}`}>
      {value ? <img src={value} alt="Crop preview" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-center text-gray-500"><div><i className="ph-bold ph-image text-3xl"></i><p className="text-xs font-bold mt-1">Add a crop photo</p></div></div>}
      {uploading && <div className="absolute inset-0 grid place-items-center bg-white/75"><div className={`h-8 w-8 animate-spin rounded-full border-4 border-t-transparent ${spinnerClass}`} /></div>}
    </div>
    <div className="grid grid-cols-2 gap-2 mt-2">
      <button type="button" disabled={uploading} onClick={() => Capacitor.isNativePlatform() ? void pickNative(CameraSource.Camera) : cameraRef.current?.click()} className="rounded-lg border px-3 py-2 text-sm font-bold disabled:opacity-50"><i className="ph-bold ph-camera mr-1" />Camera</button>
      <button type="button" disabled={uploading} onClick={() => Capacitor.isNativePlatform() ? void pickNative(CameraSource.Photos) : galleryRef.current?.click()} className="rounded-lg border px-3 py-2 text-sm font-bold disabled:opacity-50"><i className="ph-bold ph-images mr-1" />Gallery</button>
    </div>
    {value && <button type="button" onClick={() => onChange('')} className="mt-2 text-xs font-bold text-red-600">Remove image</button>}
    {error && <p className="mt-2 text-xs font-semibold text-red-600">{error}</p>}
    <input ref={cameraRef} type="file" accept="image/*" capture="environment" onChange={fileChanged} className="hidden" />
    <input ref={galleryRef} type="file" accept="image/*" onChange={fileChanged} className="hidden" />
  </div>;
}


const CERTIFICATION_TYPES = [
  { value: 'organic', label: 'Organic Certified', icon: '🌿', color: 'green' },
  { value: 'ipm', label: 'IPM (Low Pesticide)', icon: '🛡️', color: 'blue' },
  { value: 'gap', label: 'Good Agricultural Practices (GAP)', icon: '✅', color: 'teal' },
  { value: 'natural', label: 'Natural Farming', icon: '🍃', color: 'green' },
  { value: 'residue_free', label: 'Residue-Free', icon: '🧪', color: 'purple' },
  { value: 'premium', label: 'Premium Quality', icon: '⭐', color: 'yellow' },
  { value: 'export_quality', label: 'Export Quality', icon: '🌍', color: 'indigo' },
  { value: 'other', label: 'Other', icon: '📜', color: 'gray' },
];

interface Follower {
  id: string;
  name: string;
  image: string;
}

interface AuthUser {
  id: string;
  name: string;
  email: string;
  image?: string;
  role?: 'farmer' | 'buyer';
  phone?: string;
  location?: string;
  gender?: string;
  age?: number;
}

interface Equipment {
  id: string;
  name: string;
  model: string;
  daily_rate: number;
  image_url: string;
  is_unavailable: boolean;
}

interface FavoriteEquipment {
  id: string;
  name: string;
  model: string;
  daily_rate: number;
  image_url: string;
  location: string;
  owner_id: string;
}

interface Reservation {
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

function getRealThumbnail(url?: string | null) {
  if (!url) return '';
  return url.includes('via.placeholder.com') ? '' : url;
}

// ── Certificate uploader sub-component ───────────────────────
function isMostlyDarkFrame(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx || !canvas.width || !canvas.height) return true;

  const width = Math.min(canvas.width, 80);
  const height = Math.min(canvas.height, 120);
  const sample = ctx.getImageData(0, 0, width, height).data;
  let totalBrightness = 0;

  for (let i = 0; i < sample.length; i += 4) {
    totalBrightness += (sample[i] + sample[i + 1] + sample[i + 2]) / 3;
  }

  return totalBrightness / (sample.length / 4) < 18;
}

function ReelThumbnail({
  reel,
  onClick,
}: {
  reel: { id: string; video_url: string; thumbnail_url?: string | null; caption?: string };
  onClick: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const storedThumbnail = getRealThumbnail(reel.thumbnail_url);
  const [poster, setPoster] = useState(storedThumbnail);

  useEffect(() => {
    const nextStoredThumbnail = getRealThumbnail(reel.thumbnail_url);
    setPoster(nextStoredThumbnail);

    if (nextStoredThumbnail) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    let captured = false;
    let cancelled = false;
    let seekIndex = 0;
    const seekPoints = [1.2, 0.5, 2.2, 0.1];

    const captureFrame = () => {
      if (cancelled || captured || !video.videoWidth || !video.videoHeight) return;

      try {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        if (isMostlyDarkFrame(canvas) && seekIndex < seekPoints.length - 1) {
          seekIndex += 1;
          video.currentTime = Math.min(seekPoints[seekIndex], Math.max(video.duration - 0.1, 0.1));
          return;
        }

        captured = true;
        setPoster(canvas.toDataURL('image/jpeg', 0.78));
      } catch {
        if (!cancelled) setPoster('');
      }
    };

    const seekForPreview = () => {
      try {
        const preferredTime = Number.isFinite(video.duration) && video.duration > 1 ? seekPoints[0] : 0.1;
        const seekTime = Math.min(preferredTime, Math.max(video.duration - 0.1, 0.1));
        video.currentTime = seekTime;
      } catch {
        captureFrame();
      }
    };

    video.addEventListener('loadedmetadata', seekForPreview);
    video.addEventListener('seeked', captureFrame);
    video.load();

    if (video.readyState >= 1) {
      seekForPreview();
    }

    return () => {
      cancelled = true;
      video.removeEventListener('loadedmetadata', seekForPreview);
      video.removeEventListener('seeked', captureFrame);
    };
  }, [reel.id, reel.video_url, reel.thumbnail_url]);

  return (
    <div
      className="relative aspect-[9/16] bg-gray-200 rounded-lg overflow-hidden cursor-pointer group"
      onClick={onClick}
    >
      <canvas ref={canvasRef} className="hidden" />
      <video
        ref={videoRef}
        src={reel.video_url}
        className="hidden"
        muted
        playsInline
        preload="metadata"
      />
      {poster ? (
        <img
          src={poster}
          alt={reel.caption || 'Farm tale'}
          className="absolute inset-0 w-full h-full object-cover"
          onError={() => setPoster('')}
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-gray-100 to-gray-300 flex items-center justify-center">
          <i className="ph-fill ph-video-camera text-3xl text-gray-400"></i>
        </div>
      )}
      <div className="absolute inset-0 bg-black/10"></div>
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <div className="w-9 h-9 rounded-full bg-black/35 backdrop-blur-sm flex items-center justify-center">
          <i className="ph-fill ph-play text-white text-lg ml-0.5"></i>
        </div>
      </div>
    </div>
  );
}

interface CertUploaderProps {
  value: string;
  onChange: (url: string) => void;
  accentColor?: 'green' | 'blue';
}

function CertificateUploader({ value, onChange, accentColor = 'green' }: CertUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const ringClass = accentColor === 'green' ? 'focus:ring-green-500' : 'focus:ring-blue-500';
  const borderClass = accentColor === 'green' ? 'border-green-300 bg-green-50 text-green-700 hover:bg-green-100' : 'border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100';
  const uploadedBorderClass = accentColor === 'green' ? 'border-green-200 bg-green-50' : 'border-blue-200 bg-blue-50';
  const textClass = accentColor === 'green' ? 'text-green-700' : 'text-blue-700';
  const linkClass = accentColor === 'green' ? 'text-green-500' : 'text-blue-500';
  const spinClass = accentColor === 'green' ? 'border-green-600' : 'border-blue-600';

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/jpg'];
    if (!allowed.includes(file.type)) {
      setError('Only PDF or image files are allowed');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('File must be under 10 MB');
      return;
    }
    setError('');
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch(getApiUrl('/api/upload'), { method: 'POST', body: formData });
      if (!res.ok) throw new Error(`Upload failed (${res.status})`);
      const data = await res.json();
      if (!data.url) throw new Error('No URL in upload response');
      onChange(data.url as string);
    } catch (err: any) {
      setError(err.message || 'Upload failed');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const isPdf = value?.toLowerCase().endsWith('.pdf');

  return (
    <div>
      <label className="block text-sm font-semibold text-gray-900 mb-2">
        Certificate / Document <span className="text-gray-400 font-normal text-xs">(optional · PDF or image, max 10 MB)</span>
      </label>

      {value ? (
        <div className={`flex items-center gap-3 p-3 rounded-xl border-2 ${uploadedBorderClass}`}>
          {isPdf ? (
            <div className={`w-10 h-10 rounded-lg ${accentColor === 'green' ? 'bg-green-100' : 'bg-blue-100'} flex items-center justify-center flex-shrink-0`}>
              <i className={`ph-bold ph-file-pdf ${textClass} text-xl`}></i>
            </div>
          ) : (
            <img src={value} alt="Certificate" className="w-10 h-10 rounded-lg object-cover flex-shrink-0 border border-gray-200" />
          )}
          <div className="flex-1 min-w-0">
            <p className={`text-xs font-bold ${textClass} truncate`}>
              {isPdf ? 'PDF uploaded' : 'Image uploaded'}
            </p>
            <a href={value} target="_blank" rel="noopener noreferrer" className={`text-[10px] ${linkClass} underline underline-offset-2`}>
              View document ↗
            </a>
          </div>
          <button
            type="button"
            onClick={() => onChange('')}
            className="p-1.5 rounded-lg hover:bg-red-100 transition text-red-500"
            title="Remove"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className={`w-full flex items-center justify-center gap-2 px-4 py-3 border-2 border-dashed ${borderClass} rounded-xl text-sm font-semibold transition disabled:opacity-50 active:scale-[0.98]`}
        >
          {uploading ? (
            <>
              <div className={`w-4 h-4 rounded-full border-2 ${spinClass} border-t-transparent animate-spin`}></div>
              Uploading…
            </>
          ) : (
            <>
              <i className="ph-bold ph-upload-simple text-base"></i>
              Upload Certificate / Doc
            </>
          )}
        </button>
      )}

      {error && <p className="text-xs text-red-600 mt-1 font-medium">{error}</p>}

      <input ref={inputRef} type="file" accept="application/pdf,image/*" onChange={handleFile} className="hidden" />
    </div>
  );
}

function ProfileContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isAuthenticated, loading, signOut } = useAuth();
  const [profileData, setProfileData] = useState<any>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [myEquipment, setMyEquipment] = useState<Equipment[]>([]);
  const [favoriteEquipment, setFavoriteEquipment] = useState<FavoriteEquipment[]>([]);
  const [loadingFavorites, setLoadingFavorites] = useState(false);
  const [farmerCrops, setFarmerCrops] = useState<FarmerCrop[]>([]);
  const [marketPrices, setMarketPrices] = useState<{
    scope: string;
    prices: Record<string, MarketQuote>;
    needsLocation?: boolean;
    failed?: boolean;
  } | null>(null);
  const [productCount, setProductCount] = useState(0);
  const [newCrop, setNewCrop] = useState({
    crop_name: '', comment: '', cultivated_acres: '', expertise_level: 'Beginner',
    expected_yield_date: '', expected_yield_quantity: '', expected_yield_quantity_uom: 'kg',
    is_crop_waste: false, certificate_url: '', image_url: '', grade: '',certification_type: null as string | null,
  });
  const [addingCrop, setAddingCrop] = useState(false);
  const [showAddCropForm, setShowAddCropForm] = useState(false);
  const [cropSuggestions, setCropSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [expandedSection, setExpandedSection] = useState<string | null>('crops');
  const [followers, setFollowers] = useState<Follower[]>([]);
  const [following, setFollowing] = useState<Follower[]>([]);
  const [followersCount, setFollowersCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [userLocation, setUserLocation] = useState('Location not set');
  const [mounted, setMounted] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [isUpdatingProfile, setIsUpdatingProfile] = useState(false);
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [selectedLocation, setSelectedLocation] = useState<{ lat: number; lng: number; name: string } | null>(null);
  const [activeTab, setActiveTab] = useState<'bookings' | 'rentals' | 'favourites' | 'reels'>('bookings');
  const [myReels, setMyReels] = useState<any[]>([]);
  const [loadingReels, setLoadingReels] = useState(false);
  const [bookings, setBookings] = useState<Reservation[]>([]);
  const [cancelDialog, setCancelDialog] = useState<{ booking: any; refundAmt: number; pct: number } | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [matchingResults, setMatchingResults] = useState<any[]>([]);
  const [loadingMatches, setLoadingMatches] = useState(false);
  const [processingId, setProcessingId] = useState<number | null>(null);
  const [pendingFollowRequests, setPendingFollowRequests] = useState<any[]>([]);
const [showFollowRequests, setShowFollowRequests] = useState(false);
const [processingFollow, setProcessingFollow] = useState<string | null>(null);
  const [shareToast, setShareToast] = useState<string | null>(null);
  const [showShareMenu, setShowShareMenu] = useState(false);
  const [roleChangeRequest, setRoleChangeRequest] = useState<any | null>(null);
  const [canRequestRoleChange, setCanRequestRoleChange] = useState(true);
  const [submittingRoleChange, setSubmittingRoleChange] = useState(false);

  const today = new Date();
  const localDate = new Date(
    today.getTime() - today.getTimezoneOffset() * 60000
  ).toISOString().split('T')[0];

  const handleAcceptBooking = async (id: number) => {
    setProcessingId(id);
    try {
      const response = await fetch(getApiUrl(`/api/reservations`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status: 'accepted' }),
      });
      if (response.ok) {
        setRentals(prev => prev.map(req => req.id === id ? { ...req, status: 'accepted' } : req));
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
        setRentals(prev => prev.map(req => req.id === id ? { ...req, status: 'rejected' } : req));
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

  const getRefundInfo = (startDate: string, totalPrice: number) => {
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
      await fetch(getApiUrl(`/api/reservations/${cancelDialog.booking.id}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'cancelled' }),
      });
      setBookings(prev => prev.map(b => b.id === cancelDialog.booking.id ? { ...b, status: 'cancelled' } : b));
      setCancelDialog(null);
    } catch (e) {
      console.error(e);
    } finally {
      setCancelling(false);
    }
  };

  const [rentals, setRentals] = useState<Reservation[]>([]);
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [loadingRentals, setLoadingRentals] = useState(false);
  const [selectedReel, setSelectedReel] = useState<any | null>(null);
  const [selectedCrop, setSelectedCrop] = useState<FarmerCrop | null>(null);
  const [editForm, setEditForm] = useState({
    name: '', email: '', phone: '', location: '', gender: '', age: '', bio: '', state: '', district: '', taluk_id: '',
    latitude: null as number | null, longitude: null as number | null,
    calling_enabled: true,
  });
  const [editPhoneCountryCode, setEditPhoneCountryCode] = useState('91');
  const [profileLocationSuggestions, setProfileLocationSuggestions] = useState<any[]>([]);
  const [profileLocationSearching, setProfileLocationSearching] = useState(false);
  const [profileDetectingLocation, setProfileDetectingLocation] = useState(false);
  const profileLocationTimeout = useRef<any>(null);
  const [editingCrop, setEditingCrop] = useState<FarmerCrop | null>(null);
  const [editCropForm, setEditCropForm] = useState({
    crop_name: '', comment: '', cultivated_acres: '', expertise_level: 'Beginner',
    expected_yield_date: '', expected_yield_quantity: '', expected_yield_quantity_uom: 'kg',
    is_crop_waste: false, certificate_url: '', image_url: '', grade: '',certification_type: null as string | null,
  });
  const [editCropSuggestions, setEditCropSuggestions] = useState<string[]>([]);
  const [showEditCropSuggestions, setShowEditCropSuggestions] = useState(false);
  const [savingCrop, setSavingCrop] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [showImagePreview, setShowImagePreview] = useState(false);
  const [showProfileImageModal, setShowProfileImageModal] = useState(false);
  const [deletingReelId, setDeletingReelId] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(0);
  const videoRefsMap = useRef<{ [key: string]: HTMLVideoElement | null }>({});
  const [userReviews, setUserReviews] = useState<{ [key: number]: any }>({});
  const [userRole, setUserRole] = useState<'farmer' | 'buyer' | 'supplier' | 'fpo'>('buyer');
  const marketPriceScope = user?.id && userRole === 'farmer' && expandedSection === 'crops' &&
    farmerCrops.some(crop => !crop.is_crop_waste && crop.crop_type !== 'buy')
    ? JSON.stringify([user.id, profileData?.district_id, farmerCrops.map(crop => [crop.id, crop.crop_name, crop.is_crop_waste, crop.crop_type])])
    : '';
  const visibleMarketPrices = marketPriceScope && marketPrices?.scope === marketPriceScope ? marketPrices : null;

  useEffect(() => {
    if (!marketPriceScope) return;
    const controller = new AbortController();
    let pending = false;

    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const response = await fpoFetch('/api/farmer-crops/market-prices', { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error('Market prices unavailable');
        const data = await response.json();
        if (!data.prices || typeof data.prices !== 'object') throw new Error('Invalid market price response');
        if (!controller.signal.aborted) {
          setMarketPrices({ scope: marketPriceScope, prices: data.prices, needsLocation: data.needsLocation });
        }
      } catch {
        if (!controller.signal.aborted) setMarketPrices({ scope: marketPriceScope, prices: {}, failed: true });
      } finally {
        pending = false;
      }
    }

    void refresh();
    const timer = window.setInterval(refresh, 60 * 60 * 1000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [marketPriceScope]);
  const [supplierTypes, setSupplierTypes] = useState<Array<'commodities' | 'equipment'>>([]);
  const [isUpdatingCallPreference, setIsUpdatingCallPreference] = useState(false);
  const [showCallModal, setShowCallModal] = useState(false);
  const [callRecipient, setCallRecipient] = useState<{ id: string; name: string; image: string } | null>(null);
  const [callType, setCallType] = useState<'audio' | 'video'>('audio');

  useEffect(() => {
    setMounted(true);
    if (searchParams.get('addCrop') === 'true') {
      setShowAddCropForm(true);
    }
  }, []);

  useEffect(() => {
    if (mounted && user?.id) {
      const fetchInitialData = async () => {
        await fetchUserProfile();
        await fetchFollowersCounts();
        const crops = await fetchUserCrops();
        await fetchProductCount();
        if (crops && crops.length > 0) fetchMatches(crops);
        await fetchUserEquipment();
        await fetchFavoriteEquipment();
        await fetchBookings();
        await fetchRentals();
        const roleRequestResponse = await fetch(getApiUrl(`/api/role-change-requests?userId=${encodeURIComponent(user.id)}`));
        if (roleRequestResponse.ok) {
          const roleRequestData = await roleRequestResponse.json();
          setRoleChangeRequest(roleRequestData.request || null);
          setCanRequestRoleChange(roleRequestData.canRequest === true);
        }
      };
      fetchInitialData();
    }
  }, [mounted, user?.id]);

const isCommoditySupplier = userRole === 'supplier' && (supplierTypes.length === 0 || supplierTypes.includes('commodities'));
const isEquipmentSupplier = userRole === 'supplier' && (supplierTypes.length === 0 || supplierTypes.includes('equipment'));
const canManageCrops = userRole !== 'supplier' || isCommoditySupplier;
const canManageEquipment = userRole !== 'supplier' || isEquipmentSupplier;
const canUseFarmerCropFields = userRole === 'farmer' || userRole === 'fpo' || isCommoditySupplier;
const cropProfileLabel = userRole === 'farmer' ? 'Current crops' : userRole === 'buyer' ? 'Crops/Commodities You Want to Buy' : 'Crops/Commodities';
const cropProfileEmptyLabel = userRole === 'farmer' ? 'No current crops added yet' : userRole === 'buyer' ? 'No Crops/Commodities You Want to Buy added yet' : 'No crops added yet';
const addCropLabel = userRole === 'buyer' ? 'Add Crop You Want to Buy' : 'Add Crop';

const handleRoleChangeRequest = async () => {
  if (!user?.id || !['farmer', 'buyer'].includes(userRole) || !canRequestRoleChange) return;
  const requestedRole = userRole === 'farmer' ? 'buyer' : 'farmer';
  const confirmed = window.confirm(
    `Request a change from ${userRole} to ${requestedRole}?\n\nThis request can only be submitted once. Your role changes only if an admin approves it.`
  );
  if (!confirmed) return;

  setSubmittingRoleChange(true);
  try {
    const response = await fetch(getApiUrl('/api/role-change-requests'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: user.id, requestedRole }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Failed to submit request');
    setRoleChangeRequest(data.request);
    setCanRequestRoleChange(false);
    alert('Your one-time role-change request was sent to the admin.');
  } catch (error: any) {
    alert(error?.message || 'Failed to submit role-change request');
  } finally {
    setSubmittingRoleChange(false);
  }
};

const fetchProductCount = async () => {
  if (!user?.id) return;
  try {
    const response = await fetch(getApiUrl(`/api/farmer-products?userId=${encodeURIComponent(user.id)}`));
    if (response.ok) {
      const data = await response.json();
      setProductCount(Array.isArray(data) ? data.length : 0);
    }
  } catch (error) {
    console.error('Error fetching product count:', error);
  }
};

const toggleSupplierType = (type: 'commodities' | 'equipment') => {
  setSupplierTypes(prev => prev.includes(type) ? prev.filter(t => t !== type) : [...prev, type]);
};

useEffect(() => {
  if (userRole === 'supplier') setExpandedSection(isCommoditySupplier ? 'crops' : 'equipment'); 
  else setExpandedSection('crops'); // Default to crops for everyone else
}, [userRole, isCommoditySupplier]);


  const fetchMatches = async (crops: FarmerCrop[]) => {
    if (!user?.id) return;
    setLoadingMatches(true);
    try {
      const uniqueCrops = [...new Set(crops.map(c => c.crop_name))];
      let lat = 0, lon = 0;
      if (Capacitor.isNativePlatform()) {
        const { Geolocation } = await import('@capacitor/geolocation');
        const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true });
        lat = pos.coords.latitude; lon = pos.coords.longitude;
      } else {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject));
        lat = pos.coords.latitude; lon = pos.coords.longitude;
      }
      const buyersRes = await fetch(getApiUrl(`/api/nearby-farmers?type=buyers&crops=${uniqueCrops.join(',')}&latitude=${lat}&longitude=${lon}&currentUserId=${user.id}`));
      const buyersData = await buyersRes.json();
      const mapped = (Array.isArray(buyersData) ? buyersData : []).map((f: any) => ({
        ...f,
        crops: Array.isArray(f.crops) ? f.crops.map((c: any) => ({ crop_name: c.crop_name || c, is_crop_waste: !!c.is_crop_waste })) : [],
        distance: parseFloat(f.distance) || 9999,
      }));
      setMatchingResults(mapped);
    } catch (err) {
      console.error("Error fetching matches for profile:", err);
    } finally {
      setLoadingMatches(false);
    }
  };

  useEffect(() => {
    const handler = (e: any) => {
      const { location } = e.detail;
      setProfileData((prev: any) => prev ? { ...prev, location } : prev);
    };
    window.addEventListener('userLocationUpdated', handler);
    return () => window.removeEventListener('userLocationUpdated', handler);
  }, []);

  const fetchUserProfile = async () => {
    if (!user?.id) return;
    try {
      const response = await fetch(getApiUrl(`/api/users/profile?userId=${user.id}`));
      if (response.ok) {
        const data = await response.json();
        setProfileData(data);
        setUserRole(data.role || 'buyer');
        setSupplierTypes(Array.isArray(data.supplier_types) ? data.supplier_types : []);
      }
    } catch (error) { console.error('Error fetching user profile:', error); }
  };

const fetchFollowersCounts = async () => {
  if (!user?.id) return;
  try {
    const res = await fetch(getApiUrl(`/api/follows?user_id=${user.id}&type=both`));
    if (res.ok) {
      const data = await res.json();
      console.log('follows data:', data); // ← check this in browser console
      setFollowersCount(data.followers_count ?? 0);
      setFollowingCount(data.following_count ?? 0);
      if ((data.pending_count ?? 0) > 0) {
        const reqRes = await fetch(getApiUrl(`/api/follows?user_id=${user.id}&type=pending_requests`));
        if (reqRes.ok) {
          const requests = await reqRes.json();
          console.log('pending requests:', requests); // ← check this too
          setPendingFollowRequests(requests);
        }
      }
    }
  } catch (error) {
    console.error('Error fetching counts:', error);
  }
};


  const fetchUserCrops = async () => {
    if (!user?.id) return [];
    try {
      const response = await fetch(getApiUrl(`/api/farmer-crops?user_id=${user.id}`));
      if (!response.ok) throw new Error('Failed to fetch crops');
      const data = await response.json();
      const crops = Array.isArray(data) ? data : [];
      setFarmerCrops(crops);
      return crops;
    } catch (error) {
      console.error('Failed to fetch crops:', error);
      setFarmerCrops([]); return [];
    }
  };

  const fetchUserEquipment = async () => {
    if (!user?.id) return;
    try {
      const response = await fetch(getApiUrl(`/api/machinery?owner_id=${user.id}`));
      if (!response.ok) throw new Error('Failed to fetch equipment');
      const data = await response.json();
      setMyEquipment(Array.isArray(data) ? data : []);
    } catch (error) { console.error('Failed to fetch equipment:', error); setMyEquipment([]); }
  };

  const fetchFavoriteEquipment = async () => {
    if (!user?.id) return;
    setLoadingFavorites(true);
    try {
      const response = await fetch(getApiUrl('/api/machinery/favorites'), { headers: { 'x-user-id': user.id } });
      if (!response.ok) throw new Error('Failed to fetch favorites');
      const data = await response.json();
      setFavoriteEquipment(Array.isArray(data.favorites) ? data.favorites : []);
    } catch (error) { console.error('Failed to fetch favorite equipment:', error); setFavoriteEquipment([]); }
    finally { setLoadingFavorites(false); }
  };

  const fetchMyReels = async () => {
    if (!user?.id) return;
    setLoadingReels(true);
    try {
      const response = await fetch(getApiUrl(`/api/reels?userId=${user.id}`));
      if (!response.ok) throw new Error('Failed to fetch my reels');
      const data = await response.json();
      setMyReels(Array.isArray(data) ? data : Array.isArray(data.data) ? data.data : []);
    } catch (error) { console.error('Failed to fetch my reels:', error); setMyReels([]); }
    finally { setLoadingReels(false); }
  };

  const handleDeleteReel = async (reelId: string) => {
    if (!confirm('Are you sure you want to delete this reel?')) return;
    if (!user?.id) { alert('User not authenticated'); return; }
    setDeletingReelId(reelId);
    try {
      const response = await fetch(getApiUrl(`/api/reels/${reelId}`), { method: 'DELETE', headers: { 'x-user-id': user.id } });
      if (response.ok) {
        setMyReels(myReels.filter(r => r.id !== reelId));
        setSelectedReel(null);
        alert('Reel deleted successfully');
      } else {
        const errorData = await response.json();
        alert(`Failed to delete reel: ${errorData.error || 'Unknown error'}`);
      }
    } catch (error) { console.error('Error deleting reel:', error); alert('Error deleting reel'); }
    finally { setDeletingReelId(null); }
  };

  const fetchBookings = async () => {
    if (!user?.id) return;
    setLoadingBookings(true);
    try {
      const response = await fetch(getApiUrl(`/api/reservations?user_id=${user.id}`));
      if (!response.ok) throw new Error('Failed to fetch bookings');
      const data = await response.json();
      const bookingsWithDetails = await Promise.all(
        data.map(async (reservation: Reservation) => {
          let booking = { ...reservation };
          if (reservation.machinery_id) {
            try {
              const machineRes = await fetch(getApiUrl(`/api/machinery/${reservation.machinery_id}`));
              if (machineRes.ok) {
                const machineData = await machineRes.json();
                booking = { ...booking, image_url: machineData.image_url, machinery_location: machineData.location, owner_phone: machineData.contact_phone };
                if (machineData.owner_id) {
                  try {
                    const ownerRes = await fetch(getApiUrl(`/api/farmers/profile?userId=${machineData.owner_id}`));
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
      setBookings(Array.isArray(bookingsWithDetails) ? bookingsWithDetails : []);
      await fetchUserReviews();
    } catch (error) { console.error('Failed to fetch bookings:', error); setBookings([]); }
    finally { setLoadingBookings(false); }
  };

  const fetchUserReviews = async () => {
    if (!user?.id) return;
    try {
      const response = await fetch(getApiUrl(`/api/reviews?user_id=${user.id}`));
      if (response.ok) {
        const reviews = await response.json();
        const reviewMap: { [key: number]: any } = {};
        reviews.forEach((review: any) => { reviewMap[review.reservation_id] = review; });
        setUserReviews(reviewMap);
      }
    } catch (error) { console.error('Failed to fetch reviews:', error); }
  };

  const fetchRentals = async () => {
    if (!user?.id) return;
    setLoadingRentals(true);
    try {
      const response = await fetch(getApiUrl(`/api/reservations?owner_id=${user.id}`));
      if (!response.ok) throw new Error('Failed to fetch rentals');
      const data = await response.json();
      const rentalsWithImages = await Promise.all(
        data.map(async (reservation: Reservation) => {
          if (reservation.machinery_id) {
            try {
              const machineRes = await fetch(getApiUrl(`/api/machinery/${reservation.machinery_id}`));
              if (machineRes.ok) {
                const machineData = await machineRes.json();
                return { ...reservation, image_url: machineData.image_url };
              }
            } catch (err) { console.error('Failed to fetch machinery image:', err); }
          }
          return reservation;
        })
      );
      setRentals(Array.isArray(rentalsWithImages) ? rentalsWithImages : []);
    } catch (error) { console.error('Failed to fetch rentals:', error); setRentals([]); }
    finally { setLoadingRentals(false); }
  };

  const fetchFollowers = async () => {
    if (!user?.id) return;
    try {
      const response = await fetch(getApiUrl(`/api/follows?user_id=${user.id}&type=followers`));
      if (!response.ok) throw new Error('Failed to fetch followers');
      const data = await response.json();
      setFollowers(Array.isArray(data) ? data : []);
    } catch (error) { console.error('Failed to fetch followers:', error); setFollowers([]); }
  };

  const fetchFollowing = async () => {
    if (!user?.id) return;
    try {
      const response = await fetch(getApiUrl(`/api/follows?user_id=${user.id}&type=following`));
      if (!response.ok) throw new Error('Failed to fetch following');
      const data = await response.json();
      setFollowing(Array.isArray(data) ? data : []);
    } catch (error) { console.error('Failed to fetch following:', error); setFollowing([]); }
  };

  const handleCropNameChange = (value: string) => {
    setNewCrop({ ...newCrop, crop_name: value });
    if (value.trim().length > 0) {
      const filtered = COMMON_CROPS.filter(crop => crop.toLowerCase().includes(value.toLowerCase()));
      setCropSuggestions(filtered); setShowSuggestions(filtered.length > 0);
    } else {
      setCropSuggestions([]); setShowSuggestions(false);
    }
  };

  const handleSelectSuggestion = (crop: string) => {
    setNewCrop({ ...newCrop, crop_name: crop });
    setCropSuggestions([]); setShowSuggestions(false);
  };

  const handleAddCrop = async () => {
    if (!user?.id || !newCrop.crop_name.trim()) { alert('Please enter a crop name'); return; }

    const name = newCrop.crop_name.trim();
    const qty = newCrop.expected_yield_quantity;

    if (!name) { alert('Crop name is required'); return; }
    if (!/^[A-Za-z\s]+$/.test(name)) { alert('Crop name should contain only letters'); return; }

    if (!isValidCropYieldDate(newCrop.expected_yield_date)) { alert('Please select a valid yield date'); return; }
    if (newCrop.expected_yield_date) {
      const selectedDate = new Date(newCrop.expected_yield_date);
      const today = new Date(); today.setHours(0, 0, 0, 0);
      if (selectedDate < today) { alert('Yield date cannot be in the past'); return; }
    }
    if (qty) {
      const parsedQty = parseFloat(qty);
      if (isNaN(parsedQty)) { alert('Quantity must be a number'); return; }
      if (parsedQty <= 0) { alert('Quantity must be greater than 0'); return; }
      if (parsedQty > 1000000) { alert('Quantity too large'); return; }
    }

    const normalizedNewCrop = newCrop.crop_name.trim().toLowerCase();
    if (farmerCrops.some(c => c.crop_name.trim().toLowerCase() === normalizedNewCrop)) {
      alert('Crop already added'); return;
    }

    if (userRole === 'farmer' && newCrop.cultivated_acres && (!Number.isFinite(Number(newCrop.cultivated_acres)) || Number(newCrop.cultivated_acres) <= 0)) { alert('Enter a positive number of acres'); return; }
    setAddingCrop(true);
    try {
      const response = await fpoFetch('/api/farmer-crops', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: user.id,
          crop_name: newCrop.crop_name,
          comment: newCrop.comment,
          cultivated_acres: userRole === 'farmer' && newCrop.cultivated_acres ? Number(newCrop.cultivated_acres) : null,
          expertise_level: canUseFarmerCropFields ? newCrop.expertise_level : 'Beginner',
          expected_yield_date: newCrop.expected_yield_date || null,
          expected_yield_quantity: newCrop.expected_yield_quantity ? parseFloat(newCrop.expected_yield_quantity) : null,
          expected_yield_quantity_uom: newCrop.expected_yield_quantity_uom || 'kg',
          crop_type: 'grow',
          is_crop_waste: userRole === 'buyer' ? newCrop.is_crop_waste : false,
          certificate_url: newCrop.certificate_url || null,
          image_url: newCrop.image_url || null,
          certification_type: canUseFarmerCropFields ? (newCrop.certification_type || null) : null,
          grade: newCrop.grade || null,
        }),
      });
      const data = await response.json();
      if (response.ok && !data.error) {
        setNewCrop({ crop_name: '', comment: '', cultivated_acres: '', expertise_level: 'Beginner', expected_yield_date: '', expected_yield_quantity: '', expected_yield_quantity_uom: 'kg', is_crop_waste: false, certificate_url: '', image_url: '', grade: '', certification_type: null });
        setShowAddCropForm(false);
        setCropSuggestions([]); setShowSuggestions(false);
        await fetchUserCrops();
        alert('Crop added successfully!');
      } else {
        alert(`Failed to add crop: ${data.error || 'Unknown error'}`);
      }
    } catch (error: any) {
      console.error('Error adding crop:', error);
      alert(`Error adding crop: ${error.message}`);
    } finally {
      setAddingCrop(false);
    }
  };

  const handleDeleteCrop = async (cropId: number) => {
    if (!confirm('Remove this crop from your expertise?')) return;
    try {
      const response = await fetch(getApiUrl(`/api/farmer-crops?id=${cropId}`), { method: 'DELETE' });
      if (response.ok) { setFarmerCrops(farmerCrops.filter(c => c.id !== cropId)); alert('Crop removed'); }
      else { alert('Failed to remove crop'); }
    } catch (error) { console.error('Error deleting crop:', error); alert('Error removing crop'); }
  };

  const handleEditCropClick = (crop: FarmerCrop) => {
    setEditingCrop(crop);
    let formattedDate = '';
    if (crop.expected_yield_date) {
      try {
        const d = new Date(crop.expected_yield_date);
        if (!isNaN(d.getTime())) formattedDate = d.toISOString().split('T')[0];
      } catch (e) { console.error('Error formatting date for edit:', e); }
    }
    setEditCropForm({
      crop_name: crop.crop_name,
      comment: crop.comment || '',
      cultivated_acres: crop.cultivated_acres == null ? '' : String(crop.cultivated_acres),
      expertise_level: crop.expertise_level,
      expected_yield_date: formattedDate,
      expected_yield_quantity: crop.expected_yield_quantity ? String(crop.expected_yield_quantity) : '',
      expected_yield_quantity_uom: crop.expected_yield_quantity_uom || 'kg',
      is_crop_waste: crop.is_crop_waste || false,
      certificate_url: crop.certificate_url || '',
      image_url: crop.image_url || '',
      certification_type: crop.certification_type || null,
      grade: crop.grade || '',
    });
    setEditCropSuggestions([]); setShowEditCropSuggestions(false);
    setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 0);
  };

  const handleEditCropNameChange = (value: string) => {
    setEditCropForm({ ...editCropForm, crop_name: value });
    if (value.trim().length > 0) {
      const filtered = COMMON_CROPS.filter(crop => crop.toLowerCase().includes(value.toLowerCase()));
      setEditCropSuggestions(filtered); setShowEditCropSuggestions(filtered.length > 0);
    } else {
      setEditCropSuggestions([]); setShowEditCropSuggestions(false);
    }
  };

  const handleSelectEditCropSuggestion = (crop: string) => {
    setEditCropForm({ ...editCropForm, crop_name: crop });
    setEditCropSuggestions([]); setShowEditCropSuggestions(false);
  };

  const handleSaveEditCrop = async () => {
    if (!editingCrop || !editCropForm.crop_name.trim()) { alert('Please enter a crop name'); return; }
    if (!isValidCropYieldDate(editCropForm.expected_yield_date)) { alert('Please select a valid yield date'); return; }
    if (userRole === 'farmer' && editCropForm.cultivated_acres && (!Number.isFinite(Number(editCropForm.cultivated_acres)) || Number(editCropForm.cultivated_acres) <= 0)) { alert('Enter a positive number of acres'); return; }
    setSavingCrop(true);
    try {
      const response = await fpoFetch('/api/farmer-crops', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingCrop.id,
          crop_name: editCropForm.crop_name,
          comment: editCropForm.comment,
          cultivated_acres: userRole === 'farmer' && editCropForm.cultivated_acres ? Number(editCropForm.cultivated_acres) : null,
          expertise_level: canUseFarmerCropFields ? editCropForm.expertise_level : 'Beginner',
          expected_yield_date: editCropForm.expected_yield_date || null,
          expected_yield_quantity: editCropForm.expected_yield_quantity ? parseFloat(editCropForm.expected_yield_quantity) : null,
          expected_yield_quantity_uom: editCropForm.expected_yield_quantity_uom || 'kg',
          crop_type: 'grow',
          is_crop_waste: userRole === 'buyer' ? editCropForm.is_crop_waste : false,
          certificate_url: editCropForm.certificate_url || null,
          image_url: editCropForm.image_url || null,
          certification_type: canUseFarmerCropFields ? (editCropForm.certification_type || null) : null,
          grade: editCropForm.grade || null,
        }),
      });
      const data = await response.json();
      if (response.ok && !data.error) {
        setEditingCrop(null);
        await fetchUserCrops();
        alert('Crop updated successfully!');
      } else {
        alert(`Failed to update crop: ${data.error || 'Unknown error'}`);
      }
    } catch (error: any) {
      console.error('Error updating crop:', error);
      alert(`Error updating crop: ${error.message}`);
    } finally {
      setSavingCrop(false);
    }
  };

  const handleOpenEditModal = () => {
    if (user) {
      const p = profileData || {};
      const locationCountryCode = getCountryCodeFromLocation(p.location);
      const nextCountryCode = getCountryCodeFromPhone(p.phone, locationCountryCode);
      const displayPhone = p.phone ? getLocalPhoneNumber(p.phone, nextCountryCode) : '';
      setEditPhoneCountryCode(nextCountryCode);
      setEditForm({ taluk_id: String(p.taluk_id || ''), state: p.state || '', district: p.district || '', name: p.name || user.name || '', email: p.email || user.email || '', phone: displayPhone, location: p.location || '', gender: p.gender || '', age: p.age ? String(p.age) : '', bio: p.bio || '', latitude: p.latitude || null, longitude: p.longitude || null, calling_enabled: p.calling_enabled !== false });
      setShowEditModal(true);
    }
  };

  const handleUpdateProfile = async () => {
    if (!user?.id) return;
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const normalizedEditPhone = normalizePhoneNumber(editForm.phone, editPhoneCountryCode);
    const phoneChanged = normalizedEditPhone !== normalizePhoneNumber(profileData?.phone || '');
    if (
  !editForm.name.trim() ||
  !editForm.email.trim() ||
  !editForm.phone.trim() ||
  !editForm.location.trim()
) {
  alert('Name, email, phone and location are required');
  return;
}
    if (!editForm.name.trim()) { alert('Name is required'); return; }
    if (!emailRegex.test(editForm.email)) { alert('Enter a valid email'); return; }
    if (!isValidLocalPhoneNumber(editForm.phone, editPhoneCountryCode) || !isValidPhoneNumber(editForm.phone, editPhoneCountryCode)) { alert(getPhoneLengthMessage(editPhoneCountryCode)); return; }
    if (userRole === 'supplier' && supplierTypes.length === 0) { alert('Please choose Commodities Supplier, Equipment Supplier, or both.'); return; }
    if(userRole === 'farmer' && (!editForm.state || !editForm.district)) { alert('Please select your profile State and District for your Digital FPO.'); return; }
    setIsUpdatingProfile(true);
    try {
      const response = await fetch(getApiUrl(`/api/users/profile`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: user.id,
          name: editForm.name,
          email: editForm.email,
          phone: normalizedEditPhone,
          location: editForm.location,
          ...(userRole === 'farmer' ? { state: editForm.state, district: editForm.district,taluk_id:editForm.taluk_id || null } : {}),
          gender: editForm.gender || null,
          age: editForm.age ? parseInt(editForm.age) : null,
          bio: editForm.bio,
          calling_enabled: editForm.calling_enabled,
          ...(editForm.latitude != null ? { latitude: editForm.latitude, longitude: editForm.longitude } : {}),
          ...(userRole === 'supplier' ? { supplier_types: supplierTypes } : {}),
        }),
      });
      const updated = await response.json();
      if (!response.ok) throw new Error(updated.error || 'Failed to update profile');
      setProfileData(updated); setUserRole(updated.role || 'buyer');
      setSupplierTypes(Array.isArray(updated.supplier_types) ? updated.supplier_types : []);
      window.dispatchEvent(new CustomEvent('cofarmz:profile-updated', { detail: updated }));
      alert(phoneChanged ? 'Profile updated. Please verify your new mobile number.' : 'Profile updated successfully!');
      setShowEditModal(false);
    } catch (error: any) { console.error('Error updating profile:', error); alert(error?.message || 'Failed to update profile'); }
    finally { setIsUpdatingProfile(false); }
  };

  const handleToggleCallingPreference = async () => {
    if (!user?.id || isUpdatingCallPreference) return;
    const nextCallingEnabled = profileData?.calling_enabled === false;
    setIsUpdatingCallPreference(true);

    try {
      const response = await fetch(getApiUrl(`/api/users/profile`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: user.id,
          calling_enabled: nextCallingEnabled,
        }),
      });
      const updated = await response.json();
      if (!response.ok) throw new Error(updated.error || 'Failed to update call preference');

      setProfileData((prev: any) => ({ ...(prev || {}), ...updated, calling_enabled: nextCallingEnabled }));
      setEditForm(prev => ({ ...prev, calling_enabled: nextCallingEnabled }));
      window.dispatchEvent(new CustomEvent('cofarmz:profile-updated', { detail: { ...updated, calling_enabled: nextCallingEnabled } }));
    } catch (error: any) {
      console.error('Error updating call preference:', error);
      alert(error?.message || 'Failed to update call preference');
    } finally {
      setIsUpdatingCallPreference(false);
    }
  };

  const handleSignOut = async () => {
    setIsSigningOut(true);
    try { await signOut(); router.push('/login'); }
    catch (err) { console.error('Sign out failed:', err); }
    finally { setIsSigningOut(false); }
  };

  const handleProfilePhotoClick = async () => {
    try {
      setIsUploadingPhoto(true); setUploadError(null);
      if (Capacitor.isNativePlatform()) {
        const image = await Camera.getPhoto({ quality: 90, resultType: CameraResultType.DataUrl, source: CameraSource.Prompt });
        if (image.dataUrl) await uploadProfilePhoto(image.dataUrl);
      } else {
        fileInputRef.current?.click();
      }
    } catch (error) { console.error('Error capturing photo:', error); setUploadError('Failed to capture photo'); }
    finally { setIsUploadingPhoto(false); }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || !files[0]) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      if (event.target?.result && typeof event.target.result === 'string') {
        setPreviewImage(event.target.result); setShowImagePreview(true);
      }
    };
    reader.readAsDataURL(files[0]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };


  const handleFollowAction = async (followerId: string, action: 'accepted' | 'rejected') => {
  setProcessingFollow(followerId);
  try {
    const res = await fetch(getApiUrl('/api/follows'), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-user-id': user!.id },
      body: JSON.stringify({ followerId, action }),
    });
    if (res.ok) {
      setPendingFollowRequests(prev => prev.filter(r => r.user_id !== followerId));
      if (action === 'accepted') {
        setFollowersCount(prev => prev + 1);
      }
    }
  } catch (e) {
    console.error(e);
  } finally {
    setProcessingFollow(null);
  }
};

  const uploadProfilePhoto = async (dataUrl: string) => {
    try {
      setIsUploadingPhoto(true); setUploadError(null);
      const response = await fetch(dataUrl);
      const blob = await response.blob();
      const formData = new FormData();
      formData.append('file', blob, 'profile-photo.jpg');
      const uploadRes = await fetch(getApiUrl(`/api/upload`), { method: 'POST', body: formData });
      if (!uploadRes.ok) {
        const errorText = await uploadRes.text();
        throw new Error(`Upload failed with status ${uploadRes.status}: ${errorText}`);
      }
      const uploadData = await uploadRes.json();
      let imageUrl: string | null = null;
      if (typeof uploadData === 'string') imageUrl = uploadData;
      else if (uploadData.url) imageUrl = uploadData.url;
      else if (uploadData.path) imageUrl = uploadData.path;
      else if (uploadData.key) imageUrl = uploadData.key;
      else if (uploadData.filename) imageUrl = uploadData.filename;
      if (!imageUrl) throw new Error('No valid image URL from upload service');
      if (user?.id) {
        const updateRes = await fetch(getApiUrl(`/api/users/${user.id}`), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: imageUrl }) });
        if (!updateRes.ok) throw new Error(`Failed to update profile picture: ${updateRes.status}`);
        try {
          const { storeMobileSession } = await import('@/hooks/useAuth');
          if (Capacitor.isNativePlatform()) {
            const raw = localStorage.getItem('cofarmz_mobile_user');
            if (raw) { const stored = JSON.parse(raw); storeMobileSession({ ...stored, image: imageUrl }); }
          }
        } catch {}
        window.dispatchEvent(new CustomEvent('profileImageUpdated', { detail: { image: imageUrl } }));
        setProfileData((prev: any) => prev ? { ...prev, image: imageUrl } : prev);
        setPreviewImage(null); setShowImagePreview(false);
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : JSON.stringify(error);
      console.error('Photo upload error:', errorMessage); setUploadError(errorMessage);
    } finally { setIsUploadingPhoto(false); }
  };

  const getProfileShareData = () => {
    if (!user?.id) return null;
    const profileName = profileData?.name || user.name || 'CoFarmz User';
    const profileUrl = buildOpenUrl('/farmer-profile', { id: user.id });
    return {
      title: `${profileName} on CoFarmz`,
      text: `Check out ${profileName}'s CoFarmz profile. Tap the link to open CoFarmz app or install it.`,
      url: profileUrl,
      message: `Check out ${profileName}'s CoFarmz profile:\n${profileUrl}\n\nIf CoFarmz is installed, this opens in the app. If not, install it from Play Store.`,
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


  if (loading || !isAuthenticated || !mounted) {
    return (
      <div className="flex items-center justify-center min-h-[100dvh]">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600"></div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-gray-50">
      {/* Top bar */}
      <div className="sticky top-0 bg-white border-b px-4 py-3 flex items-center justify-between z-40">
        <div>
          <h1 className="text-xl font-bold text-gray-900">My Profile</h1>
          <p className="text-xs text-gray-500 mt-0.5">
           {userRole === 'farmer' ? '🌾 Farmer Profile' 
             : userRole === 'supplier' ? '🏭 Supplier Profile' 
             : userRole === 'fpo' ? '🏢 FPO Profile'
             : '🛒 Buyer Profile'}
        </p>        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setShowShareMenu(true)} className="flex items-center gap-1.5 px-3 py-2 bg-green-50 hover:bg-green-100 rounded-xl transition text-sm font-bold text-green-700 active:scale-95">
            <Share2 className="w-4 h-4" />
            Share
          </button>
          <button onClick={handleOpenEditModal} className="flex items-center gap-1.5 px-3 py-2 bg-gray-100 hover:bg-gray-200 rounded-xl transition text-sm font-bold text-gray-700 active:scale-95">
            <i className="ph-bold ph-pencil text-base"></i>Edit
          </button>
          <button onClick={handleSignOut} disabled={isSigningOut} className="flex items-center gap-1.5 px-3 py-2 bg-red-50 hover:bg-red-100 rounded-xl transition text-sm font-bold text-red-600 active:scale-95 disabled:opacity-50">
            <LogOut className="w-4 h-4" />
            {isSigningOut ? 'Logging out...' : 'Logout'}
          </button>
        </div>
      </div>

      {userRole === 'farmer' && <MyDigitalFpo key={`${profileData?.district_id || ''}:${profileData?.district || ''}`}/>}
      {['admin','superadmin','super_admin'].includes(userRole) && <a href="/digital-fpos" className="block m-4 p-4 rounded-xl bg-green-50 text-green-800 font-semibold">Digital FPO groups: messages, members and details</a>}
      {/* Profile header */}
      <div className="bg-white border-b">
        <div className="h-24 bg-gradient-to-r from-green-500 to-green-600"></div>
        <div className="px-4 pb-4">
          <div className="flex justify-between items-start -mt-12 mb-4">
            <div className="relative group">
              <button onClick={() => setShowProfileImageModal(true)} className="relative cursor-pointer">
                <UserAvatar image={profileData?.image || user?.image} name={user?.name} size={80} className="rounded-full border-4 border-white hover:opacity-80 transition" style={{ borderWidth: 4, borderStyle: 'solid', borderColor: 'white' }} />
                <div className="absolute inset-0 bg-black/30 rounded-full opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
                  <span className="text-white text-xs font-semibold">View</span>
                </div>
              </button>
              <button onClick={handleProfilePhotoClick} disabled={isUploadingPhoto} className="absolute bottom-0 right-0 bg-green-600 hover:bg-green-700 text-white p-1.5 rounded-full shadow-lg transition" title="Change photo">
                <i className="ph-bold ph-pencil text-sm"></i>
              </button>
            </div>
          </div>
          <div className="flex items-center gap-3 mb-2">
            <h2 className="text-xl font-bold text-gray-900">{user?.name || 'User'}</h2>
            <div className={`px-3 py-1 rounded-full ${
              userRole === 'farmer' ? 'bg-green-100' 
              : userRole === 'supplier' ? 'bg-purple-100' 
              : userRole === 'fpo' ? 'bg-teal-100'
              : 'bg-blue-100'}`}>
              <span className={`text-xs font-semibold ${
                userRole === 'farmer' ? 'text-green-700' 
                : userRole === 'supplier' ? 'text-purple-700' 
                : userRole === 'fpo' ? 'text-teal-700'
                : 'text-blue-700'}`}>
                {userRole === 'farmer' ? '🌾 Farmer' 
                : userRole === 'buyer' ? '🛒 Buyer' 
                : userRole === 'supplier' ? '🏭 Supplier'
                : '🏢 FPO'}
              </span>
            </div>
          </div>
          {['farmer', 'buyer'].includes(userRole) && (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
              {roleChangeRequest ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-gray-900">
                      Role change to {roleChangeRequest.requested_role}
                    </p>
                    <p className="mt-0.5 text-xs text-gray-600">
                      {roleChangeRequest.status === 'pending'
                        ? 'Waiting for admin approval. Your current role remains active.'
                        : roleChangeRequest.status === 'approved'
                          ? 'Approved. Your new role is active; this one-time change has been used.'
                          : 'Rejected by admin. Your role was not changed; the one-time request has been used.'}
                    </p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-[10px] font-black uppercase ${
                    roleChangeRequest.status === 'approved'
                      ? 'bg-green-100 text-green-700'
                      : roleChangeRequest.status === 'rejected'
                        ? 'bg-red-100 text-red-700'
                        : 'bg-amber-100 text-amber-700'
                  }`}>
                    {roleChangeRequest.status}
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-gray-900">Need to become a {userRole === 'farmer' ? 'buyer' : 'farmer'}?</p>
                    <p className="mt-0.5 text-xs text-gray-600">
                      You can submit this request only once. Your role changes after admin approval.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleRoleChangeRequest}
                    disabled={!canRequestRoleChange || submittingRoleChange}
                    className="rounded-lg bg-amber-600 px-3 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    {submittingRoleChange ? 'Sending...' : 'Request role change'}
                  </button>
                </div>
              )}
            </div>
          )}
          <button onClick={handleOpenEditModal} className="text-sm flex items-center gap-1 mt-1 hover:opacity-80 transition">
            <MapPin className="w-4 h-4 text-green-600 flex-shrink-0" />
            {profileData?.location
              ? <span className="text-gray-700 font-medium">{profileData.location}</span>
              : <span className="text-green-600 font-medium underline underline-offset-2">+ Add your location</span>}
          </button>
          <div
            onClick={handleOpenEditModal}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                handleOpenEditModal();
              }
            }}
            role="button"
            tabIndex={0}
            className="block text-left mt-3 group cursor-pointer focus:outline-none"
          >
            {profileData?.bio ? (
              <LinkifiedText text={profileData.bio} className="text-sm text-gray-700 leading-relaxed whitespace-pre-wrap" />
            ) : (
              <p className="text-sm text-green-600 font-semibold underline underline-offset-2 group-hover:text-green-700">+ Add bio</p>
            )}
          </div>
          <div className="mt-4 w-full min-w-0 rounded-2xl border border-green-100 bg-green-50/70 p-3 flex items-center justify-between gap-3 overflow-hidden">
            <div className="flex items-center gap-3 min-w-0">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${profileData?.calling_enabled === false ? 'bg-gray-100 text-gray-500' : 'bg-green-100 text-green-700'}`}>
                <i className={`ph-bold ${profileData?.calling_enabled === false ? 'ph-phone-slash' : 'ph-phone-call'} text-lg`}></i>
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-gray-900 break-words">Calls from followers</p>
                <p className="text-xs text-gray-500 break-words">
                  {profileData?.calling_enabled === false
                    ? 'Disabled. Followers cannot call you.'
                    : 'Enabled for accepted followers.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleToggleCallingPreference}
              disabled={isUpdatingCallPreference}
              aria-pressed={profileData?.calling_enabled !== false}
              className={`relative h-9 w-[76px] flex-shrink-0 overflow-hidden rounded-full border p-1 shadow-sm transition-all duration-300 disabled:opacity-60 ${
                profileData?.calling_enabled === false
                  ? 'border-gray-200 bg-gray-200 text-gray-500'
                  : 'border-green-400 bg-gradient-to-r from-green-500 to-emerald-600 text-white shadow-green-200'
              }`}
            >
              <span className={`absolute inset-y-0 flex items-center text-[10px] font-black uppercase tracking-normal transition-opacity ${profileData?.calling_enabled === false ? 'right-3 opacity-100' : 'left-3 opacity-100'}`}>
                {profileData?.calling_enabled === false ? 'Off' : 'On'}
              </span>
              <span className={`absolute left-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-white text-sm shadow-md ring-1 ring-black/5 transition-transform duration-300 ${
                profileData?.calling_enabled === false ? 'translate-x-0 text-gray-500' : 'translate-x-10 text-green-600'
              }`}>
                <i className={`ph-bold ${profileData?.calling_enabled === false ? 'ph-phone-slash' : 'ph-phone-call'} text-sm`}></i>
              </span>
              <span className="sr-only">{profileData?.calling_enabled === false ? 'Enable calls' : 'Disable calls'}</span>
            </button>
          </div>
          <WhatsAppPreferences
            key={profileData?.phone || 'profile-phone'}
            className="mt-4 rounded-2xl border border-gray-100 bg-gray-50 p-4"
          />
<div className="grid grid-cols-3 sm:grid-cols-5 gap-2 mt-4 text-center text-xs">
  <button onClick={() => router.push('/posts')} className="cursor-pointer hover:bg-green-50 p-2 rounded transition">
    <p className="font-bold text-lg text-green-700"><i className="ph-bold ph-note-pencil"></i></p>
    <p className="text-xs text-gray-600">Posts</p>
  </button>
  <button onClick={() => { if (expandedSection === 'followers') { setExpandedSection(null); } else { setExpandedSection('followers'); fetchFollowers(); } }} className="cursor-pointer hover:bg-gray-50 p-2 rounded transition">
    <p className="font-bold text-lg text-gray-900">{followersCount}</p>
    <p className="text-xs text-gray-600">Followers</p>
  </button>
  <button onClick={() => { if (expandedSection === 'following') { setExpandedSection(null); } else { setExpandedSection('following'); fetchFollowing(); } }} className="cursor-pointer hover:bg-gray-50 p-2 rounded transition">
    <p className="font-bold text-lg text-gray-900">{followingCount}</p>
    <p className="text-xs text-gray-600">Following</p>
  </button>
  {canManageCrops && <button id="current-crops" onClick={() => { if (expandedSection === 'crops') { setExpandedSection(null); } else { setExpandedSection('crops'); fetchUserCrops(); } }} className="cursor-pointer hover:bg-gray-50 p-2 rounded transition">
    <p className="font-bold text-lg text-gray-900">{farmerCrops.length}</p>
    <p className="text-xs text-gray-600 leading-tight">{cropProfileLabel}</p>
  </button>}
  {(userRole === 'farmer' || userRole === 'buyer' || userRole === 'fpo' || isCommoditySupplier) && <button onClick={() => router.push('/farmer-products')} className="cursor-pointer hover:bg-green-50 p-2 rounded transition">
    <p className="font-bold text-lg text-gray-900">{productCount}</p>
    <p className="text-xs text-gray-600">Products</p>
  </button>}
  {canManageEquipment && <button onClick={() => { if (expandedSection === 'equipment') { setExpandedSection(null); } else { setExpandedSection('equipment'); fetchUserEquipment(); } }} className="cursor-pointer hover:bg-gray-50 p-2 rounded transition">
    <p className="font-bold text-lg text-gray-900">{myEquipment.length}</p>
    <p className="text-xs text-gray-600">Equipment</p>
  </button>}
</div>
        </div>
       </div>

        {/* Expanded sections */}
        {expandedSection && (
        <div className="bg-white border-b">
          <div className="flex items-center justify-between px-4 py-3 border-b bg-gray-50">
<h3 className="font-bold text-gray-900 text-sm uppercase leading-tight">
  {expandedSection === 'followers' && 'Followers'}
  {expandedSection === 'following' && 'Following'}
  {expandedSection === 'crops' && (
    cropProfileLabel
  )}
  {expandedSection === 'equipment' && 'My Equipment'}
</h3>
            <button onClick={() => setExpandedSection(null)} className="p-1 hover:bg-gray-200 rounded transition">
              <X className="w-4 h-4 text-gray-600" />
            </button>
          </div>
          <div className="px-4 py-4 max-h-96 overflow-y-auto">

            {expandedSection === 'followers' && (
              followers.length === 0
                ? <div className="text-center py-8"><p className="text-sm text-gray-600">No followers yet</p></div>
                : <div className="space-y-3">{followers.map(follower => (
                  <button key={follower.id} onClick={() => router.push(`/farmer-profile?id=${follower.id}`)} className="flex items-center justify-between bg-gray-50 p-3 rounded-lg w-full text-left hover:bg-gray-100 transition">
                    <div className="flex items-center gap-3 flex-1">
                     <UserAvatar image={follower.image} name={follower.name} size={40} />
                      <p className="font-semibold text-sm text-gray-900">{follower.name}</p>
                    </div>
                  </button>
                ))}</div>
            )}

            {expandedSection === 'following' && (
              following.length === 0
                ? <div className="text-center py-8"><p className="text-sm text-gray-600">Not following anyone yet</p></div>
                : <div className="space-y-3">{following.map(u => (
                  <button key={u.id} onClick={() => router.push(`/farmer-profile?id=${u.id}`)} className="flex items-center justify-between bg-gray-50 p-3 rounded-lg w-full text-left hover:bg-gray-100 transition">
                    <div className="flex items-center gap-3 flex-1">
                      <UserAvatar image={u.image} name={u.name} size={40} />
                      <p className="font-semibold text-sm text-gray-900">{u.name}</p>
                    </div>
                  </button>
                ))}</div>
            )}

            {expandedSection === 'crops' && canManageCrops && (
              <>
                {farmerCrops.length === 0
                  ? <div className="text-center py-8"><p className="text-sm text-gray-600 mb-3">{cropProfileEmptyLabel}</p></div>
                  : <div className="space-y-3">{farmerCrops.map(crop => (
                    <div key={crop.id} className="flex items-start gap-3 bg-gray-50 p-3 rounded-lg border border-gray-200 cursor-pointer hover:bg-green-50 hover:border-green-200 transition-colors active:scale-[0.98]" onClick={() => setSelectedCrop(crop)}>
<div className="h-20 w-16 shrink-0 overflow-hidden rounded-lg bg-green-100 sm:h-24 sm:w-20">{crop.image_url ? <img src={crop.image_url} alt={crop.crop_name} className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-green-600"><i aria-hidden="true" className="ph-bold ph-plant text-3xl"></i></div>}</div><div className="min-w-0 flex-1">                      <div className="flex justify-between items-start mb-2">
                        <h4 className="font-semibold text-sm text-gray-900">{crop.crop_name}</h4>
                        <div className="flex gap-1">
                          <button onClick={(e) => { e.stopPropagation(); handleEditCropClick(crop); }} className="text-blue-600 hover:text-blue-700 text-xs p-1">
                            <i className="ph-bold ph-pencil text-sm"></i>
                          </button>
                          <button onClick={(e) => { e.stopPropagation(); handleDeleteCrop(crop.id); }} className="text-red-600 hover:text-red-700 text-xs p-1">
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
                        {crop.expertise_level && <p>Level: {crop.expertise_level}</p>}
                        {crop.is_crop_waste && <p className="text-orange-700 font-semibold">🌾 Crop Waste</p>}
                        {marketPriceScope && !crop.is_crop_waste && crop.crop_type !== 'buy' && (() => {
                          const quote = visibleMarketPrices?.prices[crop.id];
                          return quote ? (
                            <div className="mt-1 rounded-md bg-green-100 px-2 py-1 text-green-900">
                              <p className="font-semibold">Mandi price ₹{quote.price.toLocaleString('en-IN')} / quintal</p>
                              <p>{quote.market}{quote.variety ? ` · ${quote.variety}` : ''} · {quote.date.split('-').reverse().join('/')}</p>
                            </div>
                          ) : (
                            <p className="text-gray-600">
                              {!visibleMarketPrices ? 'Checking mandi price…' : visibleMarketPrices.needsLocation
                                ? 'Set your profile state and district to see mandi prices.'
                                : visibleMarketPrices.failed ? 'Mandi prices temporarily unavailable.'
                                  : 'No mandi price reported for this crop in your district.'}
                            </p>
                          );
                        })()}
                        {crop.expected_yield_date && <p className="text-green-700 font-medium">{userRole === 'farmer' || userRole === 'fpo' ? 'Expected Yield' : 'Want to Buy By'}: {new Date(crop.expected_yield_date).toLocaleDateString()}</p>}
                        {crop.expected_yield_quantity && <p className="text-green-700 font-medium">Quantity: {crop.expected_yield_quantity} {crop.expected_yield_quantity_uom}</p>}
                        {/* ── NEW: show grade & certificate badge in list ── */}
                        {userRole === 'farmer' && crop.cultivated_acres != null && <p className="text-green-700 font-medium">Acres cultivated: {crop.cultivated_acres}</p>}
                        {crop.comment && <p className="whitespace-pre-wrap break-words text-gray-700"><strong>Comment:</strong> {crop.comment}</p>}
                        {crop.grade && <p className="text-indigo-700 font-semibold">Grade: {crop.grade}</p>}
                        {crop.certificate_url && (
                          <a href={crop.certificate_url} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="inline-flex items-center gap-1 text-indigo-600 font-semibold hover:underline">
                            <i className="ph-bold ph-file-text text-sm"></i> View Certificate ↗
                          </a>
                        )}
                        {crop.certification_type && (() => {
                          const cert = CERTIFICATION_TYPES.find(c => c.value === crop.certification_type);
                          return cert ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-green-100 text-green-800 text-[10px] font-black border border-green-200">
                              {cert.icon} {cert.label}
                            </span>
                          ) : null;
                        })()}
                      </div>
                    </div>
                    </div>
                  ))}</div>
                }
{/* Add Crop button - available for all roles */}
<button onClick={() => setShowAddCropForm(true)} className="w-full mt-4 text-sm bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700 transition flex items-center justify-center gap-2">
  <i className="ph-bold ph-plus text-sm"></i>{addCropLabel}
</button>
              </>
            )}

            {expandedSection === 'equipment' && canManageEquipment && (
              <>
                {myEquipment.length === 0
                  ? <div className="text-center py-8"><p className="text-sm text-gray-600 mb-3">No equipment listed</p></div>
                  : <div className="space-y-3">{myEquipment.map(equipment => (
                    <div key={equipment.id} className="bg-gray-50 p-3 rounded-lg border border-gray-200">
                      <div className="flex gap-3">
                        <img src={equipment.image_url || 'https://via.placeholder.com/60'} alt={equipment.name} className="w-12 h-12 rounded object-cover cursor-pointer flex-shrink-0" onClick={() => router.push(`/machinery-details?id=${equipment.id}`)} />
                        <div className="flex-1 min-w-0" onClick={() => router.push(`/machinery-details?id=${equipment.id}`)} style={{ cursor: 'pointer' }}>
                          <h4 className="font-semibold text-sm text-gray-900 truncate">{equipment.name}</h4>
                          <p className="text-xs text-gray-600">{equipment.model}</p>
                          <p className="text-sm font-bold text-green-600 mt-1">₹{equipment.daily_rate}/day</p>
                        </div>
                        <div className="flex flex-col items-center gap-2 flex-shrink-0">
                          <button onClick={() => router.push(`/rent-machinery?id=${equipment.id}`)} className="w-8 h-8 rounded-lg bg-blue-50 flex items-center justify-center text-blue-600 hover:bg-blue-100 transition active:scale-95">
                            <i className="ph-bold ph-pencil text-sm"></i>
                          </button>
                          <button onClick={async () => {
                            const newVal = !equipment.is_unavailable;
                            try {
                              const res = await fetch(getApiUrl(`/api/machinery/${equipment.id}`), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ is_unavailable: newVal }) });
                              if (res.ok) setMyEquipment(prev => prev.map(e => e.id === equipment.id ? { ...e, is_unavailable: newVal } : e));
                            } catch {}
                          }} className="flex flex-col items-center gap-0.5">
                            <div className={`w-10 h-5 rounded-full relative flex items-center px-0.5 transition-colors ${!equipment.is_unavailable ? 'bg-green-500' : 'bg-gray-300'}`}>
                              <div className={`w-4 h-4 bg-white rounded-full shadow-sm transition-transform ${!equipment.is_unavailable ? 'translate-x-5' : 'translate-x-0'}`}></div>
                            </div>
                            <span className={`text-[9px] font-bold ${!equipment.is_unavailable ? 'text-green-600' : 'text-gray-400'}`}>{!equipment.is_unavailable ? 'Live' : 'Off'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}</div>
                }
                <button onClick={() => router.push('/rent-machinery')} className="w-full mt-4 text-sm bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700 transition flex items-center justify-center gap-2">
                  <i className="ph-bold ph-plus text-sm"></i>Add Equipment
                </button>
              </>
            )}
          </div>
        </div>
        )}

        {/* Tab Navigation */}
        <div className="bg-white border-b">
        <div className="flex">
          {(['bookings', 'rentals', 'favourites', 'reels'] as const).map(tab => (
            <button key={tab} onClick={() => { setActiveTab(tab); if (tab === 'bookings') fetchBookings(); else if (tab === 'rentals') fetchRentals(); else if (tab === 'favourites') fetchFavoriteEquipment(); else if (tab === 'reels') fetchMyReels(); }}
              className={`flex-1 py-3 text-sm font-semibold border-b-2 transition capitalize ${activeTab === tab ? 'border-green-600 text-green-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>
              {tab === 'bookings' ? 'My Bookings' : tab === 'rentals' ? 'Booking Requests' : tab === 'favourites' ? 'Favourites' : 'My Tales'}
            </button>
          ))}
        </div>
      </div>

      {/* Tab Content — unchanged from your current version, omitted for brevity */}
      <div className="px-4 py-4 min-h-[300px]">
        {activeTab === 'bookings' && (
          <div>
            {loadingBookings ? (<div className="flex justify-center py-12"><div className="w-10 h-10 rounded-full border-4 border-green-600 border-t-transparent animate-spin"></div></div>)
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
                          const { pct } = getRefundInfo(booking.start_date, totalPrice);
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

        {cancelDialog && (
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

        {activeTab === 'favourites' && (
          <div>
            {loadingFavorites ? (<div className="flex justify-center py-12"><div className="w-8 h-8 rounded-full border-4 border-green-600 border-t-transparent animate-spin"></div></div>)
              : favoriteEquipment.length === 0 ? (<div className="text-center py-12"><i className="ph-bold ph-heart text-3xl text-gray-300 mb-2 block"></i><p className="text-gray-500 text-sm">No favourites yet</p><p className="text-gray-400 text-xs mt-1">Tap the heart icon on any equipment to save it</p></div>)
              : (<div className="space-y-4">{favoriteEquipment.map(equipment => (
                <div key={equipment.id} className="bg-white border rounded-lg p-4 shadow-sm cursor-pointer hover:shadow-md transition" onClick={() => router.push(`/machinery-details?id=${equipment.id}`)}>
                  <div className="flex gap-3">
                    <div className="w-20 h-20 rounded-lg overflow-hidden bg-gray-100 flex-shrink-0 relative">
                      {equipment.image_url ? <img src={equipment.image_url} alt={equipment.name} className="w-full h-full object-cover" onError={e => { e.currentTarget.style.display = 'none'; }} /> : <div className="absolute inset-0 flex items-center justify-center"><i className="ph-bold ph-tractor text-2xl text-gray-300"></i></div>}
                    </div>
                    <div className="flex-1">
                      <h3 className="font-semibold text-gray-900">{equipment.name}</h3>
                      <p className="text-xs text-gray-600">{equipment.model}</p>
                      <p className="text-xs text-gray-500 flex items-center gap-1 mt-1"><MapPin className="w-3 h-3" />{equipment.location}</p>
                      <p className="font-bold text-green-600 mt-1">₹{equipment.daily_rate}/day</p>
                    </div>
                  </div>
                </div>
              ))}</div>)}
          </div>
        )}

        {activeTab === 'reels' && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-gray-900">My Tales</h3>
              <button onClick={() => router.push('/my-reels')} className="px-4 py-2 bg-green-600 text-white text-xs font-bold rounded-lg hover:bg-green-700 transition active:scale-95">Create New Tale</button>
            </div>
            {loadingReels ? (<div className="flex justify-center py-12"><div className="w-10 h-10 rounded-full border-4 border-green-600 border-t-transparent animate-spin"></div></div>)
              : myReels.length === 0 ? (<div className="text-center py-12"><p className="text-gray-500 text-sm mb-3">No tales yet</p><button onClick={() => router.push('/my-reels')} className="text-green-600 text-sm font-semibold hover:underline">Create your first tale</button></div>)
              : (<div className="grid grid-cols-3 gap-2">{myReels.map(reel => (
                <div key={reel.id} className="relative group">
                  <ReelThumbnail
                    reel={reel}
                    onClick={() => router.push(`/reels?reelId=${reel.id}&userId=${user.id}`)}
                  />
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteReel(reel.id);
                    }}
                    disabled={deletingReelId === reel.id}
                    className="absolute top-2 right-2 w-8 h-8 bg-red-600 text-white rounded-full flex items-center justify-center shadow-lg opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition disabled:opacity-50"
                    title="Delete tale"
                  >
                    {deletingReelId === reel.id ? (
                      <div className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin"></div>
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                  </button>
                </div>
              ))}</div>)}
          </div>
        )}
      </div>

      {/* ── Crop Detail Bottom-sheet ── */}
      {selectedCrop && (
        <div className="app-dialog-overlay fixed inset-0 bg-black/50 z-50 flex items-end justify-center" onClick={() => setSelectedCrop(null)}>
          <div className="bg-white rounded-t-3xl w-full max-w-md p-6 pb-8" onClick={e => e.stopPropagation()}>
            <div className="w-10 h-1 bg-gray-300 rounded-full mx-auto mb-5"></div>
<div className="mb-5 h-52 w-full rounded-2xl bg-green-50">
  {selectedCrop.image_url ? (
    <img src={selectedCrop.image_url} alt={selectedCrop.crop_name} className="h-full w-full rounded-2xl object-cover" />
  ) : (
    <div className="grid h-full place-items-center">
      <i className="ph-bold ph-plant text-4xl text-green-200"></i>
    </div>
  )}
</div>            <div className="flex items-center gap-3 mb-5">
              <div className="w-12 h-12 rounded-xl bg-green-100 flex items-center justify-center text-2xl flex-shrink-0">🌾</div>
              <div>
                <h3 className="text-xl font-black text-gray-900">{selectedCrop.crop_name}</h3>
                <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${selectedCrop.crop_type === 'grow' ? 'bg-green-100 text-green-700' : 'bg-blue-100 text-blue-700'}`}>
                  {selectedCrop.crop_type === 'grow' ? '🌱 Growing' : '🛒 Want to Buy'}
                </span>
              </div>
            </div>
            <div className="space-y-3">
              {userRole === 'farmer' && selectedCrop.cultivated_acres != null && <p className="text-sm font-semibold">Acres cultivated: {selectedCrop.cultivated_acres}</p>}
              {selectedCrop.comment && <p className="whitespace-pre-wrap break-words text-sm text-gray-700"><strong>Comment:</strong> {selectedCrop.comment}</p>}
              {selectedCrop.expertise_level && (
                <div className="flex items-center justify-between p-3.5 bg-gray-50 rounded-2xl border border-gray-100/50">
                  <div className="flex items-center gap-3"><div className="w-8 h-8 rounded-lg bg-orange-100 flex items-center justify-center"><i className="ph-fill ph-chart-bar text-orange-600 text-sm"></i></div><span className="text-sm font-bold text-gray-500">Expertise Level</span></div>
                  <span className="text-sm font-black text-gray-900 bg-white px-3 py-1 rounded-lg border border-gray-100 shadow-sm">{selectedCrop.expertise_level}</span>
                </div>
              )}
              {selectedCrop.expected_yield_quantity && (
                <div className="flex items-center justify-between p-3.5 bg-gray-50 rounded-2xl border border-gray-100/50">
                  <div className="flex items-center gap-3"><div className="w-8 h-8 rounded-lg bg-purple-100 flex items-center justify-center"><i className="ph-fill ph-scales text-purple-600 text-sm"></i></div><span className="text-sm font-bold text-gray-500">Total Quantity</span></div>
                  <span className="text-sm font-black text-gray-900 bg-white px-3 py-1 rounded-lg border border-gray-100 shadow-sm">{selectedCrop.expected_yield_quantity} {selectedCrop.expected_yield_quantity_uom}</span>
                </div>
              )}
              {/* ── NEW: Grade row ── */}
              {selectedCrop.grade && (
                <div className="flex items-center justify-between p-3.5 bg-gray-50 rounded-2xl border border-gray-100/50">
                  <div className="flex items-center gap-3"><div className="w-8 h-8 rounded-lg bg-yellow-100 flex items-center justify-center"><i className="ph-fill ph-medal text-yellow-600 text-sm"></i></div><span className="text-sm font-bold text-gray-500">Grade</span></div>
                  <span className="text-sm font-black text-yellow-700 bg-white px-3 py-1 rounded-lg border border-gray-100 shadow-sm">{selectedCrop.grade}</span>
                </div>
              )}
              {selectedCrop.is_crop_waste && (
                <div className="flex items-center justify-between p-3.5 bg-orange-50/50 rounded-2xl border border-orange-100">
                  <div className="flex items-center gap-3"><div className="w-8 h-8 rounded-lg bg-orange-100 flex items-center justify-center"><i className="ph-fill ph-recycle text-orange-600 text-sm"></i></div><span className="text-sm font-bold text-orange-700/70">Category</span></div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-orange-700 bg-white px-2 py-1 rounded-md border border-orange-100">Agricultural Waste</span>
                </div>
              )}
              {/* ── NEW: Certificate row ── */}
              {selectedCrop.certificate_url && (
                <div className="flex items-center justify-between p-3.5 bg-gray-50 rounded-2xl border border-gray-100/50">
                  <div className="flex items-center gap-3"><div className="w-8 h-8 rounded-lg bg-indigo-100 flex items-center justify-center"><i className={`ph-fill ${selectedCrop.certificate_url.endsWith('.pdf') ? 'ph-file-pdf' : 'ph-file-image'} text-indigo-600 text-sm`}></i></div><span className="text-sm font-bold text-gray-500">Certificate</span></div>
                  <a href={selectedCrop.certificate_url} target="_blank" rel="noopener noreferrer" className="text-xs font-black text-indigo-600 bg-white px-3 py-1 rounded-lg border border-indigo-100 shadow-sm hover:bg-indigo-50 transition">View ↗</a>
                </div>
              )}
              {selectedCrop.certification_type && (() => {
     const cert = CERTIFICATION_TYPES.find(c => c.value === selectedCrop.certification_type);
     return cert ? (
      <div className="flex items-center justify-between p-3.5 bg-gray-50 rounded-2xl border border-gray-100/50">
      <div className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-lg bg-green-100 flex items-center justify-center text-sm">{cert.icon}</div>
        <span className="text-sm font-bold text-gray-500">Certification</span>
      </div>
      <span className="text-sm font-black text-green-700 bg-white px-3 py-1 rounded-lg border border-green-100 shadow-sm">
        {cert.icon} {cert.label}
      </span>
     </div>
      ) : null;
      })()}
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={() => { setSelectedCrop(null); handleEditCropClick(selectedCrop); }} className="flex-1 py-3 bg-blue-50 text-blue-700 rounded-xl font-bold text-sm hover:bg-blue-100 transition">✏️ Edit</button>
              <button onClick={() => { handleDeleteCrop(selectedCrop.id); setSelectedCrop(null); }} className="flex-1 py-3 bg-red-50 text-red-700 rounded-xl font-bold text-sm hover:bg-red-100 transition">🗑️ Delete</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Add Crop Modal ── */}
      {showAddCropForm && canManageCrops && (
        <div className="app-dialog-overlay fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl overflow-hidden shadow-xl max-w-md w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-gradient-to-r from-green-500 to-green-600 px-6 py-4 flex items-center justify-between z-10">
              <h3 className="text-lg font-bold text-white">Add New Crop</h3>
              <button onClick={() => { setShowAddCropForm(false); setNewCrop({ crop_name: '', comment: '', cultivated_acres: '', expertise_level: 'Beginner', expected_yield_date: '', expected_yield_quantity: '', expected_yield_quantity_uom: 'kg', is_crop_waste: false, certificate_url: '', image_url: '', grade: '', certification_type: null }); setCropSuggestions([]); setShowSuggestions(false); }} className="p-1 hover:bg-white/20 rounded-lg transition">
                <X className="w-5 h-5 text-white" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              {(userRole === 'farmer' || userRole === 'buyer') && <label className="block text-sm font-semibold text-gray-900">Comment (optional)
                <textarea maxLength={2000} rows={3} value={newCrop.comment} onChange={e => setNewCrop(p => ({ ...p, comment: e.target.value }))} placeholder={userRole === 'buyer' ? 'Tell farmers about your requirements, quality or delivery preferences' : 'Tell buyers about this crop, quality or availability'} className="mt-2 block w-full rounded-lg border border-gray-300 p-3" />
                <span className="text-xs font-normal text-gray-500">{newCrop.comment.length} / 2000 characters. Visible on your crop profile.</span>
              </label>}
              {userRole === 'farmer' && <label className="block text-sm font-semibold text-gray-900">Acres cultivated for this crop (optional)
                <input type="number" inputMode="decimal" min="0.01" step="any" value={newCrop.cultivated_acres} onChange={e => setNewCrop(p => ({ ...p, cultivated_acres: e.target.value }))} placeholder="e.g. 2.5" className="mt-2 block w-full rounded-lg border border-gray-300 p-3" />
              </label>}
              <CropImageUploader value={newCrop.image_url} onChange={url => setNewCrop(p => ({ ...p, image_url: url }))} />
              {/* Crop name */}
              <div className="relative">
                <label className="block text-sm font-semibold text-gray-900 mb-2">Crop Name *</label>
                <input type="text" placeholder="e.g., Wheat, Rice, Corn..." value={newCrop.crop_name} onChange={e => handleCropNameChange(e.target.value)} className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500" />
                {showSuggestions && cropSuggestions.length > 0 && (
                  <div className="absolute z-10 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-48 overflow-y-auto">
                    {cropSuggestions.map(crop => <button key={crop} onClick={() => handleSelectSuggestion(crop)} className="w-full text-left px-4 py-2 hover:bg-green-50 transition text-sm">{crop}</button>)}
                  </div>
                )}
              </div>
              {/* Farmer-only */}
              {canUseFarmerCropFields && (<>
                <div>
                  <label className="block text-sm font-semibold text-gray-900 mb-2">Expertise Level</label>
                  <select value={newCrop.expertise_level} onChange={e => setNewCrop(p => ({ ...p, expertise_level: e.target.value }))} className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500">
                    <option value="Beginner">Beginner</option><option value="Intermediate">Intermediate</option><option value="Expert">Expert</option>
                  </select>
                </div>
              </>)}
              {/* Buyer-only */}
              {userRole === 'buyer' && (
                <div className="flex items-center gap-2 bg-orange-50 border border-orange-200 rounded-lg p-3">
                  <input type="checkbox" id="is_crop_waste_add" checked={newCrop.is_crop_waste} onChange={e => setNewCrop(p => ({ ...p, is_crop_waste: e.target.checked }))} className="w-4 h-4 text-green-600 rounded focus:ring-2 focus:ring-green-500" />
                  <label htmlFor="is_crop_waste_add" className="text-sm font-semibold text-gray-900 cursor-pointer">🌾 This is agricultural waste</label>
                </div>
              )}
              {/* Date */}
              <div>
                <label className="block text-sm font-semibold text-gray-900 mb-2">{canUseFarmerCropFields ? 'Expected Yield Date' : 'Want to Buy By'} <span className="text-red-600">*</span></label>
                <input required aria-required="true" type="date" min={localDate} value={newCrop.expected_yield_date} onChange={e => setNewCrop(p => ({ ...p, expected_yield_date: e.target.value }))} className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500" />
              </div>
              {/* Quantity + unit */}
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="block text-sm font-semibold text-gray-900 mb-2">{canUseFarmerCropFields ? 'Expected Quantity' : 'Quantity Needed'}</label>
                  <input type="number" min="1" step="0.1" value={newCrop.expected_yield_quantity} onChange={e => { const val = e.target.value; if (val === '' || parseFloat(val) >= 0) setNewCrop(p => ({ ...p, expected_yield_quantity: val })); }} onKeyDown={e => ['-', '+', 'e', 'E'].includes(e.key) && e.preventDefault()} className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500" />
                </div>
                <div className="w-24">
                  <label className="block text-sm font-semibold text-gray-900 mb-2">Unit</label>
                  <select value={newCrop.expected_yield_quantity_uom} onChange={e => setNewCrop(p => ({ ...p, expected_yield_quantity_uom: e.target.value }))} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500">
                    <option value="kg">kg</option><option value="tons">tons</option><option value="quintals">quintals</option><option value="bags">bags</option>
                  </select>
                </div>
              </div>
              {/* ── NEW: Grade ── */}
              <div>
                <label className="block text-sm font-semibold text-gray-900 mb-2">Grade</label>
                <select value={newCrop.grade} onChange={e => setNewCrop(p => ({ ...p, grade: e.target.value }))} className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500">
                  <option value="">Select grade…</option>
                  {GRADE_OPTIONS.map(g => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <div>
     <label className="block text-sm font-semibold text-gray-900 mb-2">
      Certification Type <span className="text-gray-400 font-normal text-xs">(optional)</span>
     </label>
     <div className="flex flex-wrap gap-2">
      {CERTIFICATION_TYPES.map(cert => (
        <button
          key={cert.value}
          type="button"
          onClick={() => setNewCrop(p => ({
            ...p,
            certification_type: p.certification_type === cert.value ? '' : cert.value
          }))}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border-2 transition active:scale-95
            ${newCrop.certification_type === cert.value
              ? 'bg-green-600 border-green-600 text-white shadow-md'
              : 'bg-white border-gray-200 text-gray-700 hover:border-green-400'}`}
        >
          <span>{cert.icon}</span>{cert.label}
        </button>
      ))}
     </div>
     </div>
              {/* ── NEW: Certificate ── */}
              {canUseFarmerCropFields && (
              <CertificateUploader value={newCrop.certificate_url} onChange={url => setNewCrop(p => ({ ...p, certificate_url: url }))} accentColor="green" />
              )}
              {/* Actions */}
            <div className="sticky bottom-0 bg-white border-t border-gray-100 px-6 py-4 flex gap-3">
              <button
                onClick={() => {
                  setShowAddCropForm(false);
                  setNewCrop({ crop_name: '', comment: '', cultivated_acres: '', expertise_level: 'Beginner', expected_yield_date: '', expected_yield_quantity: '', expected_yield_quantity_uom: 'kg', is_crop_waste: false, certificate_url: '', image_url: '', grade: '', certification_type: null });
                  setCropSuggestions([]); setShowSuggestions(false);
                }}
                className="flex-1 px-4 py-3 border-2 border-gray-200 text-gray-700 rounded-xl font-semibold hover:bg-gray-50 transition active:scale-95"
              >
                Cancel
              </button>
              <button
                onClick={handleAddCrop}
                disabled={addingCrop}
                className="flex-1 px-4 py-3 bg-green-600 hover:bg-green-700 text-white rounded-xl font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 active:scale-95"
              >
                {addingCrop
                  ? (<><div className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin"></div><span>Adding...</span></>)
                  : (<><i className="ph-bold ph-plus text-sm"></i><span>Add Crop</span></>)}
              </button>
            </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Edit Crop Modal ── */}
      {editingCrop && (
        <div className="app-dialog-overlay fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl overflow-hidden shadow-2xl max-w-md w-full max-h-[90vh] overflow-y-auto border border-blue-50">
            <div className="sticky top-0 bg-white px-6 py-5 flex items-center justify-between z-10 border-b border-gray-100/60">
              <div>
                <h3 className="text-xl font-black text-gray-900 leading-none mb-1">Edit Crop Details</h3>
                <p className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">Update your agricultural profile</p>
              </div>
              <button onClick={() => { setEditingCrop(null); setEditCropForm({ crop_name: '', comment: '', cultivated_acres: '', expertise_level: 'Beginner', expected_yield_date: '', expected_yield_quantity: '', expected_yield_quantity_uom: 'kg', is_crop_waste: false, certificate_url: '', image_url: '', grade: '', certification_type: null }); setEditCropSuggestions([]); setShowEditCropSuggestions(false); }} className="p-2 hover:bg-gray-100 rounded-xl transition">
                <X className="w-5 h-5 text-gray-600" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              {(userRole === 'farmer' || userRole === 'buyer') && <label className="block text-sm font-semibold text-gray-900">Comment (optional)
                <textarea maxLength={2000} rows={3} value={editCropForm.comment} onChange={e => setEditCropForm(p => ({ ...p, comment: e.target.value }))} placeholder={userRole === 'buyer' ? 'Tell farmers about your requirements, quality or delivery preferences' : 'Tell buyers about this crop, quality or availability'} className="mt-2 block w-full rounded-lg border border-gray-300 p-3" />
                <span className="text-xs font-normal text-gray-500">{editCropForm.comment.length} / 2000 characters. Visible on your crop profile.</span>
              </label>}
              {userRole === 'farmer' && <label className="block text-sm font-semibold text-gray-900">Acres cultivated for this crop (optional)
                <input type="number" inputMode="decimal" min="0.01" step="any" value={editCropForm.cultivated_acres} onChange={e => setEditCropForm(p => ({ ...p, cultivated_acres: e.target.value }))} placeholder="e.g. 2.5" className="mt-2 block w-full rounded-lg border border-gray-300 p-3" />
              </label>}
              <CropImageUploader value={editCropForm.image_url} onChange={url => setEditCropForm(p => ({ ...p, image_url: url }))} accent="blue" />
              {/* Crop name */}
              <div className="relative">
                <label className="block text-sm font-semibold text-gray-900 mb-2">Crop Name *</label>
                <input type="text" placeholder="e.g., Wheat, Rice, Corn..." value={editCropForm.crop_name} onChange={e => handleEditCropNameChange(e.target.value)} className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" />
                {showEditCropSuggestions && editCropSuggestions.length > 0 && (
                  <div className="absolute z-10 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-48 overflow-y-auto">
                    {editCropSuggestions.map(crop => <button key={crop} onClick={() => handleSelectEditCropSuggestion(crop)} className="w-full text-left px-4 py-2 hover:bg-blue-50 transition text-sm">{crop}</button>)}
                  </div>
                )}
              </div>
              {/* Farmer-only */}
              {canUseFarmerCropFields && (<>
                <div>
                  <label className="block text-sm font-semibold text-gray-900 mb-2">Expertise Level</label>
                  <select value={editCropForm.expertise_level} onChange={e => setEditCropForm(p => ({ ...p, expertise_level: e.target.value }))} className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500">
                    <option value="Beginner">Beginner</option><option value="Intermediate">Intermediate</option><option value="Expert">Expert</option>
                  </select>
                </div>
              </>)}
              {/* Buyer-only */}
              {userRole === 'buyer' && (
                <div className="flex items-center gap-2 bg-orange-50 border border-orange-200 rounded-lg p-3">
                  <input type="checkbox" id="edit_is_crop_waste" checked={editCropForm.is_crop_waste} onChange={e => setEditCropForm(p => ({ ...p, is_crop_waste: e.target.checked }))} className="w-4 h-4 text-blue-600 rounded focus:ring-2 focus:ring-blue-500" />
                  <label htmlFor="edit_is_crop_waste" className="text-sm font-semibold text-gray-900 cursor-pointer">🌾 This is agricultural waste</label>
                </div>
              )}
              {/* Date — ✅ FIXED: bound to editCropForm, not newCrop */}
              <div>
                <label className="block text-sm font-semibold text-gray-900 mb-2">{canUseFarmerCropFields ? 'Expected Yield Date' : 'Want to Buy By'} <span className="text-red-600">*</span></label>
                <input required aria-required="true" type="date" min={localDate} value={editCropForm.expected_yield_date} onChange={e => setEditCropForm(p => ({ ...p, expected_yield_date: e.target.value }))} className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" />
              </div>
              {/* Quantity + unit */}
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="block text-sm font-semibold text-gray-900 mb-2">{canUseFarmerCropFields ? 'Expected Quantity' : 'Quantity Needed'}</label>
                  <input type="number" inputMode="decimal" value={editCropForm.expected_yield_quantity} onChange={e => { const val = e.target.value.replace(/[^0-9.]/g, ''); const parts = val.split('.'); const clean = parts[0] + (parts.length > 1 ? '.' + parts[1] : ''); if (clean === '' || (parseFloat(clean) > 0 && parseFloat(clean) <= 1000000)) setEditCropForm(p => ({ ...p, expected_yield_quantity: clean })); }} onKeyDown={e => ['-', '+', 'e', 'E'].includes(e.key) && e.preventDefault()} className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" />
                </div>
                <div className="w-24">
                  <label className="block text-sm font-semibold text-gray-900 mb-2">Unit</label>
                  <select value={editCropForm.expected_yield_quantity_uom} onChange={e => setEditCropForm(p => ({ ...p, expected_yield_quantity_uom: e.target.value }))} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500">
                    <option value="kg">kg</option><option value="tons">tons</option><option value="quintals">quintals</option><option value="bags">bags</option>
                  </select>
                </div>
              </div>
              {/* ── NEW: Grade ── */}
              <div>
                <label className="block text-sm font-semibold text-gray-900 mb-2">Grade <span className="text-gray-400 font-normal text-xs">(optional)</span></label>
                <select value={editCropForm.grade} onChange={e => setEditCropForm(p => ({ ...p, grade: e.target.value }))} className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500">
                  <option value="">Select grade…</option>
                  {GRADE_OPTIONS.map(g => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              {/* ── Certification Type — farmer only ── */}
     {canUseFarmerCropFields && (
     <div>
     <label className="block text-sm font-semibold text-gray-900 mb-2">
      Certification Type <span className="text-gray-400 font-normal text-xs">(optional)</span>
     </label>
     <div className="flex flex-wrap gap-2">
      {CERTIFICATION_TYPES.map(cert => (
        <button
          key={cert.value}
          type="button"
          onClick={() => setEditCropForm(p => ({
            ...p,
            certification_type: p.certification_type === cert.value ? null : cert.value
          }))}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border-2 transition active:scale-95
            ${editCropForm.certification_type === cert.value
              ? 'bg-blue-600 border-blue-600 text-white shadow-md'
              : 'bg-white border-gray-200 text-gray-700 hover:border-blue-400'}`}
        >
          <span>{cert.icon}</span>{cert.label}
        </button>
      ))}
          </div>
          {editCropForm.certification_type && (
            <button
              type="button"
              onClick={() => setEditCropForm(p => ({ ...p, certification_type: null }))}
              className="mt-2 text-xs text-red-500 font-semibold hover:underline flex items-center gap-1"
            >
              <i className="ph-bold ph-x-circle text-sm"></i> Clear certification
            </button>
          )}
        </div>
      )}
              {/* ── NEW: Certificate ── */}
              {canUseFarmerCropFields ? (
                <CertificateUploader value={editCropForm.certificate_url} onChange={url => setEditCropForm(p => ({ ...p, certificate_url: url }))} accentColor="blue" />
              ) : null}
              {/* Actions */}
              <div className="flex gap-3 pt-4">
                <button onClick={() => { setEditingCrop(null); setEditCropForm({ crop_name: '', comment: '', cultivated_acres: '', expertise_level: 'Beginner', expected_yield_date: '', expected_yield_quantity: '', expected_yield_quantity_uom: 'kg', is_crop_waste: false, certificate_url: '', image_url: '', grade: '',certification_type: null }); setEditCropSuggestions([]); setShowEditCropSuggestions(false); }} className="flex-1 px-4 py-3 border-2 border-gray-300 text-gray-900 rounded-lg font-semibold hover:bg-gray-50 transition">Cancel</button>
                <button onClick={handleSaveEditCrop} disabled={savingCrop} className="flex-1 px-4 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2">
                  {savingCrop ? (<><div className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin"></div><span>Saving...</span></>) : (<><i className="ph-bold ph-check text-sm"></i><span>Save Changes</span></>)}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Edit Profile Modal ── */}
      {showEditModal && (
        <div className="app-dialog-overlay fixed inset-0 bg-black/50 z-[100] flex items-end justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:items-center">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl overflow-hidden shadow-xl max-w-md w-full max-h-[calc(100dvh-2rem)] flex flex-col">
            <div className="bg-gradient-to-r from-green-500 to-green-600 px-6 py-4 shrink-0">
              <h3 className="text-lg font-bold text-white">Edit Profile</h3>
            </div>
            <div className="p-6 space-y-4 overflow-y-auto overscroll-contain pb-0">
              <div><label className="block text-sm font-semibold text-gray-900 mb-2">Name</label><input type="text" value={editForm.name} onChange={e => { if (/^[A-Za-z\s]*$/.test(e.target.value)) setEditForm(p => ({ ...p, name: e.target.value })); }} className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500" /></div>
              <div><label className="block text-sm font-semibold text-gray-900 mb-2">Email</label><input type="email" value={editForm.email} onChange={e => setEditForm(p => ({ ...p, email: e.target.value }))} className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500" /></div>
              <div>
                <label className="block text-sm font-semibold text-gray-900 mb-2">Phone</label>
                <div className="flex gap-2">
                  <select
                    value={editPhoneCountryCode}
                    onChange={e => {
                      const nextCountryCode = e.target.value;
                      setEditPhoneCountryCode(nextCountryCode);
                      setEditForm(p => ({ ...p, phone: sanitizeLocalPhoneInput(p.phone, nextCountryCode) }));
                    }}
                    className="w-28 px-3 py-2 border border-gray-300 rounded-lg bg-white text-sm font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-500"
                  >
                    {PHONE_COUNTRIES.map(country => (
                      <option key={country.code} value={country.code}>{country.flag} +{country.code}</option>
                    ))}
                  </select>
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={editForm.phone}
                    onChange={e => setEditForm(p => ({ ...p, phone: sanitizeLocalPhoneInput(e.target.value, editPhoneCountryCode) }))}
                    maxLength={getPhoneMaxLength(editPhoneCountryCode)}
                    placeholder={getPhoneCountry(editPhoneCountryCode).placeholder}
                    className="min-w-0 flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500"
                  />
                </div>
                <p className="mt-1 text-xs font-semibold text-gray-500">{getPhoneLengthMessage(editPhoneCountryCode)}</p>
              </div>
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-sm font-semibold text-gray-900">Bio</label>
                  <span className="text-xs font-semibold text-gray-400">{editForm.bio.length}/150</span>
                </div>
                <textarea
                  value={editForm.bio}
                  maxLength={150}
                  rows={3}
                  placeholder="Add a short bio..."
                  onChange={e => setEditForm(p => ({ ...p, bio: e.target.value }))}
                  className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500 text-sm resize-none"
                />
              </div>
              <label className="flex w-full min-w-0 items-center justify-between gap-3 overflow-hidden rounded-xl border border-green-100 bg-green-50/70 p-4 cursor-pointer">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-gray-900 break-words">Enable calls from followers</p>
                  <p className="text-xs text-gray-500 mt-0.5 break-words">Only accepted followers can call when this is on.</p>
                </div>
                <input
                  type="checkbox"
                  checked={editForm.calling_enabled}
                  onChange={e => setEditForm(p => ({ ...p, calling_enabled: e.target.checked }))}
                  className="sr-only"
                />
                <span className={`relative h-9 w-[76px] flex-shrink-0 overflow-hidden rounded-full border p-1 shadow-sm transition-all duration-300 ${
                  editForm.calling_enabled
                    ? 'border-green-400 bg-gradient-to-r from-green-500 to-emerald-600 text-white shadow-green-200'
                    : 'border-gray-200 bg-gray-200 text-gray-500'
                }`}>
                  <span className={`absolute inset-y-0 flex items-center text-[10px] font-black uppercase tracking-normal ${editForm.calling_enabled ? 'left-3' : 'right-3'}`}>
                    {editForm.calling_enabled ? 'On' : 'Off'}
                  </span>
                  <span className={`absolute left-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-white text-sm shadow-md ring-1 ring-black/5 transition-transform duration-300 ${
                    editForm.calling_enabled ? 'translate-x-10 text-green-600' : 'translate-x-0 text-gray-500'
                  }`}>
                    <i className={`ph-bold ${editForm.calling_enabled ? 'ph-phone-call' : 'ph-phone-slash'} text-sm`}></i>
                  </span>
                </span>
              </label>
              <div>
                {userRole==='farmer'&&<div className="mb-5 rounded-xl border border-green-100 bg-green-50 p-4"><h3 className="font-bold text-green-900">Home location for Digital FPO</h3><p className="mt-1 mb-3 text-xs text-gray-600">Select your State, then District, then Mandal / Taluk. Saving your profile automatically assigns you to the selected Mandal / Taluk FPO, including if you are currently unassigned.</p><DistrictSelect state={editForm.state} district={editForm.district} onChange={(state,district)=>setEditForm(p=>({...p,state,district,taluk_id:''}))}/><TalukSelect state={editForm.state} district={editForm.district} value={editForm.taluk_id} onChange={taluk_id=>setEditForm(p=>({...p,taluk_id}))}/></div>}
                <label className="block text-sm font-semibold text-gray-900 mb-2">Location</label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    {profileLocationSearching && <div className="absolute right-3 top-2.5 w-4 h-4 border-2 border-green-500 border-t-transparent rounded-full animate-spin z-10"></div>}
                    <input type="text" placeholder="Type city or address..." value={editForm.location} onChange={e => { const val = e.target.value; setEditForm(p => ({ ...p, location: val, latitude: null, longitude: null })); setProfileLocationSuggestions([]); if (profileLocationTimeout.current) clearTimeout(profileLocationTimeout.current); if (val.trim().length < 3) return; profileLocationTimeout.current = setTimeout(async () => { setProfileLocationSearching(true); try { const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(val)}&format=json&addressdetails=1&limit=5&countrycodes=in`, { headers: { 'Accept-Language': 'en' } }); const data = await res.json(); setProfileLocationSuggestions(Array.isArray(data) ? data : []); } catch { setProfileLocationSuggestions([]); } finally { setProfileLocationSearching(false); } }, 400); }} autoComplete="off" className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500 text-sm" />
                    {profileLocationSuggestions.length > 0 && (
                      <div className="absolute top-full left-0 right-0 mt-1 bg-white rounded-xl shadow-lg border border-gray-100 overflow-hidden z-50">
                        {profileLocationSuggestions.map((item, i) => { const addr = item.address || {}; const parts = [addr.village || addr.suburb || addr.town || addr.city_district || addr.city, addr.state_district || addr.county, addr.state].filter(Boolean); const label = parts.length > 0 ? parts.join(', ') : item.display_name; return (<button key={i} type="button" onMouseDown={() => { setEditForm(f => ({ ...f, location: label, latitude: parseFloat(item.lat), longitude: parseFloat(item.lon) })); setProfileLocationSuggestions([]); }} onTouchEnd={() => { setEditForm(f => ({ ...f, location: label, latitude: parseFloat(item.lat), longitude: parseFloat(item.lon) })); setProfileLocationSuggestions([]); }} className="w-full text-left px-4 py-2.5 text-sm text-gray-800 hover:bg-gray-50 active:bg-gray-100 flex items-center gap-2 border-b border-gray-50 last:border-0"><i className="ph ph-map-pin text-green-600 flex-shrink-0"></i><span className="truncate">{label}</span></button>); })}
                      </div>
                    )}
                  </div>
                  <button type="button" disabled={profileDetectingLocation} onClick={async () => { setProfileDetectingLocation(true); try { let latitude: number; let longitude: number; if (Capacitor.isNativePlatform()) { const { Geolocation } = await import('@capacitor/geolocation'); const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 10000 }); latitude = pos.coords.latitude; longitude = pos.coords.longitude; } else { const pos = await new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 })); latitude = pos.coords.latitude; longitude = pos.coords.longitude; } try { const res = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${latitude}&lon=${longitude}&format=json`, { headers: { 'Accept-Language': 'en' } }); const data = await res.json(); const addr = data.address || {}; const parts = [addr.village || addr.suburb || addr.town || addr.city_district || addr.city, addr.state_district || addr.county, addr.state].filter(Boolean); setEditForm(f => ({ ...f, location: parts.join(', ') || `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`, latitude, longitude })); } catch { setEditForm(f => ({ ...f, location: `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`, latitude, longitude })); } } catch (err) { alert('Could not detect location. Please allow location permission and try again.'); } finally { setProfileDetectingLocation(false); } }} className="px-3 py-2 bg-green-50 text-green-700 border border-green-200 rounded-lg text-xs font-semibold hover:bg-green-100 transition whitespace-nowrap flex items-center gap-1.5 disabled:opacity-50">
                    {profileDetectingLocation ? <div className="w-3 h-3 border-2 border-green-600 border-t-transparent rounded-full animate-spin"></div> : <i className="ph-bold ph-navigation-arrow text-green-600"></i>}
                    {profileDetectingLocation ? 'Detecting...' : 'Detect'}
                  </button>
                </div>
              </div>
              <div><label className="block text-sm font-semibold text-gray-900 mb-2">Gender</label><select value={editForm.gender} onChange={e => setEditForm(p => ({ ...p, gender: e.target.value }))} className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500"><option value="">Select...</option><option value="Male">Male</option><option value="Female">Female</option><option value="Other">Other</option></select></div>
              <div><label className="block text-sm font-semibold text-gray-900 mb-2">Age</label><input type="number" inputMode="numeric" value={editForm.age} onChange={e => { const val = e.target.value.replace(/[^0-9]/g, ''); const num = parseInt(val); if (val === '' || (num >= 1 && num <= 120)) setEditForm(p => ({ ...p, age: val })); }} onKeyDown={e => ['-', '+', 'e', 'E', '.'].includes(e.key) && e.preventDefault()} className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500" /></div>
              {userRole === 'supplier' && (
                <div className="rounded-xl border border-purple-100 bg-purple-50/70 p-4">
                  <label className="block text-sm font-semibold text-gray-900 mb-2">Supplier type</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 border border-purple-100 cursor-pointer">
                      <input type="checkbox" checked={supplierTypes.includes('commodities')} onChange={() => toggleSupplierType('commodities')} className="w-4 h-4 text-purple-600 rounded" />
                      <span className="text-xs font-semibold text-gray-700">Commodities supplier</span>
                    </label>
                    <label className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 border border-purple-100 cursor-pointer">
                      <input type="checkbox" checked={supplierTypes.includes('equipment')} onChange={() => toggleSupplierType('equipment')} className="w-4 h-4 text-purple-600 rounded" />
                      <span className="text-xs font-semibold text-gray-700">Equipment supplier</span>
                    </label>
                  </div>
                  {supplierTypes.length === 0 && (
                    <p className="text-xs text-red-600 font-semibold mt-2">Choose at least one supplier type.</p>
                  )}
                </div>
              )}
              <div className="sticky bottom-0 -mx-6 mt-4 flex gap-3 border-t border-gray-100 bg-white px-6 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
                <button onClick={() => setShowEditModal(false)} className="flex-1 px-4 py-3 border-2 border-gray-300 text-gray-900 rounded-lg font-semibold hover:bg-gray-50 transition">Cancel</button>
                <button onClick={handleUpdateProfile} disabled={isUpdatingProfile} className="flex-1 px-4 py-3 bg-green-600 hover:bg-green-700 text-white rounded-lg font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed">{isUpdatingProfile ? 'Saving...' : 'Save Changes'}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Profile Image Modal */}
      {showProfileImageModal && (
        <div className="app-dialog-overlay fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4" onClick={() => setShowProfileImageModal(false)}>
          <div className="bg-white rounded-2xl overflow-hidden shadow-2xl max-w-md w-full" onClick={e => e.stopPropagation()}>
            <div className="relative bg-gradient-to-r from-green-500 to-green-600 px-6 py-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-white">Your Profile Picture</h3>
              <button onClick={() => setShowProfileImageModal(false)} className="p-1 hover:bg-white/20 rounded-lg transition"><X className="w-5 h-5 text-white" /></button>
            </div>
            <div className="p-6 flex flex-col items-center">
              {profileData?.image || user?.image ? (
                <img
                  src={profileData?.image || user?.image}
                  alt={user?.name || 'Profile'}
                  className="w-full max-h-[70vh] rounded-xl object-contain bg-gray-950 shadow-md mb-6"
                />
              ) : (
                <UserAvatar image={null} name={user?.name} size={256} className="rounded-lg mb-6" style={{ borderRadius: 12, border: '4px solid #dcfce7', boxShadow: '0 4px 6px rgba(0,0,0,0.1)' }} />
              )}
              <button onClick={handleProfilePhotoClick} disabled={isUploadingPhoto} className="w-full px-4 py-3 bg-green-600 hover:bg-green-700 text-white rounded-lg font-semibold transition active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2">
                <i className="ph-bold ph-pencil text-sm"></i><span>Change Photo</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Image Preview Modal */}
      {showImagePreview && previewImage && (
        <div className="app-dialog-overlay fixed inset-0 bg-black/50 z-50 flex flex-col items-center justify-center p-4">
          <div className="bg-white rounded-2xl overflow-hidden shadow-xl max-w-md w-full">
            <div className="bg-gradient-to-r from-green-500 to-green-600 px-6 py-4"><h3 className="text-lg font-bold text-white">Preview Profile Image</h3></div>
            <div className="p-6">
              <div className="mb-6 flex justify-center"><img src={previewImage} alt="Preview" className="w-48 h-48 rounded-full object-cover border-4 border-green-100" /></div>
              <div className="text-center mb-6"><p className="text-sm text-gray-600 mb-2">This will be your new profile image</p><p className="text-xs text-gray-500">Does this look good?</p></div>
              <div className="flex gap-3">
                <button onClick={() => { setShowImagePreview(false); setPreviewImage(null); }} className="flex-1 px-4 py-3 border-2 border-gray-300 text-gray-900 rounded-lg font-semibold hover:bg-gray-50 transition active:scale-95"><i className="ph-bold ph-arrow-left text-sm mr-2"></i>Back</button>
                <button onClick={() => { setShowImagePreview(false); if (previewImage) uploadProfilePhoto(previewImage); }} disabled={isUploadingPhoto} className="flex-1 px-4 py-3 bg-green-600 hover:bg-green-700 text-white rounded-lg font-semibold transition active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2">
                  {isUploadingPhoto ? (<><div className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin"></div><span>Uploading...</span></>) : (<><i className="ph-bold ph-check-circle text-sm"></i><span>Confirm & Upload</span></>)}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {uploadError && <div className="fixed bottom-4 left-4 right-4 bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded-lg">{uploadError}</div>}

      {/* Reel Viewer */}
      {selectedReel && (
        <div className="app-dialog-overlay fixed inset-0 bg-black z-[10020] flex items-center justify-center">
          <button onClick={() => setSelectedReel(null)} className="absolute top-4 right-4 z-10 p-2 bg-white/10 hover:bg-white/20 rounded-full transition"><X className="w-6 h-6 text-white" /></button>
          <div className="relative w-full max-w-md h-full bg-black">
            <video ref={el => { if (el) videoRefsMap.current[selectedReel.id] = el; }} src={selectedReel.video_url} className="w-full h-full object-contain" autoPlay loop playsInline muted={isMuted} onClick={e => { const v = e.currentTarget; v.paused ? v.play() : v.pause(); }} />
            <div className="absolute inset-0 bg-gradient-to-t from-black via-transparent to-transparent pointer-events-none"></div>
            <div className="absolute top-4 left-4 flex items-center gap-2">
              <UserAvatar image={user?.image} name={user?.name} size={40} style={{ border: '2px solid white' }} />
              <p className="text-white font-semibold text-sm">{user?.name}</p>
            </div>
            <div className="absolute right-[max(1.25rem,env(safe-area-inset-right))] bottom-20 w-14 flex flex-col items-center gap-6 text-white">
              <div className="flex w-14 flex-col items-center gap-1"><i className="ph-bold ph-eye text-2xl drop-shadow-lg"></i><span className="max-w-full text-center text-xs font-bold drop-shadow">{selectedReel.views || 0}</span></div>
              <div className="flex w-14 flex-col items-center gap-1"><Heart className="w-7 h-7 drop-shadow-lg" fill="currentColor" stroke="currentColor" strokeWidth={1.5} /><span className="max-w-full text-center text-xs font-bold drop-shadow">{selectedReel.likes || 0}</span></div>
              <div className="flex w-14 flex-col items-center gap-1"><MessageCircle className="w-7 h-7 drop-shadow-lg" strokeWidth={1.5} /><span className="max-w-full text-center text-xs font-bold drop-shadow">{selectedReel.comments || 0}</span></div>
              <button onClick={() => { if (navigator.share) navigator.share({ title: 'Check out this reel', text: selectedReel.caption, url: buildOpenUrl('/reels', { reelId: selectedReel.id }) }); }} className="flex w-14 flex-col items-center gap-1 hover:scale-110 active:scale-95 transition-transform"><Send className="w-7 h-7 drop-shadow-lg" strokeWidth={1.5} /><span className="max-w-full text-center text-xs font-bold drop-shadow">Share</span></button>
            </div>
            <button onClick={() => setIsMuted(!isMuted)} className="absolute bottom-24 left-4 p-3 bg-white/10 hover:bg-white/20 rounded-full transition"><i className={`ph-bold ${isMuted ? 'ph-speaker-simple-slash' : 'ph-speaker-simple-high'} text-white text-xl`}></i></button>
            <button onClick={() => handleDeleteReel(selectedReel.id)} disabled={deletingReelId === selectedReel.id} className="absolute bottom-24 left-20 p-3 bg-red-600/80 hover:bg-red-600 rounded-full transition disabled:opacity-50">
              {deletingReelId === selectedReel.id ? <div className="w-5 h-5 rounded-full border-2 border-white border-t-transparent animate-spin"></div> : <Trash2 className="w-5 h-5 text-white" />}
            </button>
            {selectedReel.caption && <div className="absolute bottom-4 left-4 right-20 bg-black/50 backdrop-blur-sm p-3 rounded-lg"><p className="text-white text-sm">{selectedReel.caption}</p></div>}
          </div>
        </div>
      )}

      <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileSelect} className="hidden" />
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
      {/* ── Follow Requests Notification Bell ── */}


{/* ── Follow Requests Modal ── */}

    </div>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<div className="w-full min-h-[100dvh] bg-gray-50 flex items-center justify-center"><div className="flex flex-col items-center gap-3"><div className="w-12 h-12 rounded-full border-4 border-green-600 border-t-transparent animate-spin"></div><p className="text-gray-600 text-sm font-medium">Loading...</p></div></div>}>
      <ProfileContent />
    </Suspense>
  );
}
