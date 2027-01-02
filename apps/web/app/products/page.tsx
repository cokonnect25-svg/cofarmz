'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, MapPin, Package, Search, Store, X, User, Sprout, BadgeCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { getApiUrl } from '@/lib/api';
import UserAvatar from '@/app/components/UserAvatar';
import { getBrowserPosition } from '@/lib/browser-location';

type Product = {
  id: number;
  user_id: string;
  name: string;
  category: string | null;
  description: string | null;
  price: number | string;
  unit: string;
  quantity: number | string | null;
  image_url: string | null;
  seller_name: string | null;
  seller_location: string | null;
  seller_image: string | null;
  seller_latitude?: number | string | null;
  seller_longitude?: number | string | null;
};

type CropListing = {
  id: number;
  user_id: string;
  crop_name: string;
  image_url: string | null;
  grade: string | null;
  is_harvested: boolean;
  quantity: number | string;
  unit: string;
  comment: string | null;
  seller_name: string | null;
  seller_location: string | null;
  seller_image: string | null;
  seller_latitude?: number | string | null;
  seller_longitude?: number | string | null;
  expected_yield_date: string | null;
  state: string | null;
  district: string | null;
  taluk: string | null;
};
type CropAggregate = { state: string | null; district: string | null; district_id?: number | string | null; taluk: string | null; crop_name: string; count: number; total_weight_kg: number | string; total_bags: number | string };
type FpoLocation = { id: number; state: string; district: string };
type AggregationTaluk = { id: number; name: string; districtId: number };

const formatAggregateWeight = (weightKg: number | string) => {
  const kg = Number(weightKg);
  if (!Number.isFinite(kg) || kg <= 0) return null;
  if (kg >= 1000) return { quantity: kg / 1000, unit: 'tons' };
  if (kg >= 100) return { quantity: kg / 100, unit: 'quintals' };
  return { quantity: kg, unit: 'kg' };
};

const PRODUCT_CATEGORIES = ['Grains & cereals', 'Vegetables', 'Fruits', 'Pulses & legumes', 'Seeds', 'Spices', 'Dairy', 'Flowers', 'Other'];

const displayUnit = (unit: string) => unit === 'litre' ? 'L' : unit;

const marketplaceImageUrl = (source: string) => `/api/marketplace/image?src=${encodeURIComponent(source)}`;

const distanceKm = (viewer: { latitude: number; longitude: number } | null, sellerLatitude?: number | string | null, sellerLongitude?: number | string | null) => {
  const latitude = Number(sellerLatitude);
  const longitude = Number(sellerLongitude);
  if (!viewer || sellerLatitude == null || sellerLongitude == null || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const dLat = radians(latitude - viewer.latitude);
  const dLon = radians(longitude - viewer.longitude);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(viewer.latitude)) * Math.cos(radians(latitude)) * Math.sin(dLon / 2) ** 2;
  return Math.round(6371 * 2 * Math.asin(Math.sqrt(a)));
};

export default function ProductsPage() {
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [cropListings, setCropListings] = useState<CropListing[]>([]);
  const [cropAggregation, setCropAggregation] = useState<CropAggregate[]>([]);
  const [showCropAggregation, setShowCropAggregation] = useState(false);
  const [aggregationStates, setAggregationStates] = useState<string[]>([]);
  const [aggregationDistrictIds, setAggregationDistrictIds] = useState<string[]>([]);
  const [aggregationTalukIds, setAggregationTalukIds] = useState<string[]>([]);
  const [aggregationTaluks, setAggregationTaluks] = useState<AggregationTaluk[]>([]);
  const [expandedAggregation, setExpandedAggregation] = useState<Record<string, boolean>>({});
  const [activeTab, setActiveTab] = useState<'products' | 'crops'>('products');
  const [cropSort, setCropSort] = useState('newest');
  const [search, setSearch] = useState('');
  const [productCategory, setProductCategory] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [productSort, setProductSort] = useState('newest');
  const [viewerLocation, setViewerLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const [existingCategories, setExistingCategories] = useState<string[]>([]);
  const [yieldFrom, setYieldFrom] = useState('');
  const [yieldTo, setYieldTo] = useState('');
  const [cropGrade, setCropGrade] = useState('');
  const [cropGrades, setCropGrades] = useState<string[]>([]);
  const [minimumQuantity, setMinimumQuantity] = useState('');
  const [quantityUnit, setQuantityUnit] = useState('');
  const [talukId, setTalukId] = useState('');
  const [locations, setLocations] = useState<FpoLocation[]>([]);
  const [selectedState, setSelectedState] = useState('');
  const [selectedDistrict, setSelectedDistrict] = useState('');
  const [taluks, setTaluks] = useState<Array<{id:number; name:string}>>([]);
  const [loading, setLoading] = useState(true);
  const [loadingCrops, setLoadingCrops] = useState(false);
  const [error, setError] = useState('');
  const [cropError, setCropError] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [selectedCrop, setSelectedCrop] = useState<CropListing | null>(null);

  const aggregationDistrictOptions = useMemo(() => locations.filter(location => aggregationStates.length === 0 || aggregationStates.includes(location.state)), [locations, aggregationStates]);
  const aggregationTalukOptions = useMemo(() => aggregationTaluks.filter(taluk => aggregationDistrictIds.includes(String(taluk.districtId))), [aggregationTaluks, aggregationDistrictIds]);
  const groupedCropAggregation = useMemo(() => {
    const stateGroups = new Map<string, Map<string, { district: string; mandals: Map<string, CropAggregate[]> }>>();
    for (const row of cropAggregation) {
      const state = row.state || 'Location not set';
      const district = row.district || 'District not set';
      const taluk = row.taluk || 'Mandal / Taluk not set';
      const districtKey = row.district_id == null ? district : String(row.district_id);
      if (!stateGroups.has(state)) stateGroups.set(state, new Map());
      const districts = stateGroups.get(state)!;
      if (!districts.has(districtKey)) districts.set(districtKey, { district, mandals: new Map() });
      const mandals = districts.get(districtKey)!.mandals;
      if (!mandals.has(taluk)) mandals.set(taluk, []);
      mandals.get(taluk)!.push(row);
    }
    return Array.from(stateGroups, ([state, districts]) => ({
      state,
      districts: Array.from(districts.values()).map(({ district, mandals }) => ({
        district,
        mandals: Array.from(mandals, ([taluk, crops]) => ({ taluk, crops })),
      })),
    }));
  }, [cropAggregation]);

  const toggleAggregationSelection = (values: string[], setValues: (next: string[]) => void, value: string) => {
    setValues(values.includes(value) ? values.filter(item => item !== value) : [...values, value]);
  };

  const toggleAggregationNode = (key: string) => setExpandedAggregation(current => ({ ...current, [key]: !current[key] }));
  const aggregationCount = (rows: CropAggregate[]) => rows.reduce((total, row) => total + Number(row.count || 0), 0);

  useEffect(() => {
    let active = true;
    getBrowserPosition()
      .then(position => {
        if (active) setViewerLocation({ latitude: position.coords.latitude, longitude: position.coords.longitude });
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const loadProducts = useCallback(async (term = '') => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (term.trim()) params.set('search', term.trim());
      if (productCategory) params.set('category', productCategory);
      if (minPrice) params.set('minPrice', minPrice);
      if (maxPrice) params.set('maxPrice', maxPrice);
      if (selectedState) params.set('state', selectedState);
      if (selectedDistrict) params.set('district', selectedDistrict);
      if (talukId) params.set('talukId', talukId);
      if (productSort === 'nearest' && viewerLocation) {
        params.set('sort', 'nearest');
        params.set('latitude', String(viewerLocation.latitude));
        params.set('longitude', String(viewerLocation.longitude));
      } else if (productSort !== 'nearest') params.set('sort', productSort);
      const suffix = params.size ? `?${params}` : '';
      const response = await fetch(getApiUrl(`/api/farmer-products${suffix}`));
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load products');
      setProducts(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load products');
    } finally {
      setLoading(false);
    }
  }, [productCategory, minPrice, maxPrice, productSort, viewerLocation, selectedState, selectedDistrict, talukId]);

  const chooseProductSort = async (sort: string) => {
    setProductSort(sort);
    if (sort !== 'nearest' || viewerLocation) return;
    try {
      const position = await getBrowserPosition();
      setViewerLocation({ latitude: position.coords.latitude, longitude: position.coords.longitude });
    } catch {
      setProductSort('newest');
    }
  };

  const chooseCropSort = async (sort: string) => {
    setCropSort(sort);
    if (sort !== 'nearest' || viewerLocation) return;
    try {
      const position = await getBrowserPosition();
      setViewerLocation({ latitude: position.coords.latitude, longitude: position.coords.longitude });
    } catch {
      setCropSort('newest');
    }
  };

  const loadCropListings = useCallback(async (term = '') => {
    setLoadingCrops(true);
    setCropError('');
    try {
      const params = new URLSearchParams();
      if (term.trim()) params.set('search', term.trim());
      if (yieldFrom) params.set('dateFrom', yieldFrom);
      if (yieldTo) params.set('dateTo', yieldTo);
      if (aggregationStates.length) params.set('aggregationStates', aggregationStates.join(','));
      if (aggregationDistrictIds.length) params.set('aggregationDistrictIds', aggregationDistrictIds.join(','));
      if (aggregationTalukIds.length) params.set('aggregationTalukIds', aggregationTalukIds.join(','));
      if (cropGrade) params.set('grade', cropGrade);
      if (minimumQuantity && quantityUnit) params.set('minQuantity', minimumQuantity);
      if (quantityUnit) params.set('quantityUnit', quantityUnit);
      if (cropSort === 'nearest' && viewerLocation) {
        params.set('sort', 'nearest');
        params.set('latitude', String(viewerLocation.latitude));
        params.set('longitude', String(viewerLocation.longitude));
      }
      const suffix = params.size ? `?${params}` : '';
      const response = await fetch(getApiUrl(`/api/farmer-crops/marketplace${suffix}`));
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load crop listings');
      setCropListings(Array.isArray(data) ? data : Array.isArray(data.crops) ? data.crops : []);
      setCropAggregation(Array.isArray(data.aggregation) ? data.aggregation : []);
    } catch (err) {
      setCropListings([]);
      setCropAggregation([]);
      setCropError(err instanceof Error ? err.message : 'Could not load crop listings');
    } finally {
      setLoadingCrops(false);
    }
  }, [yieldFrom, yieldTo, cropGrade, minimumQuantity, quantityUnit, cropSort, viewerLocation, aggregationStates, aggregationDistrictIds, aggregationTalukIds]);

  useEffect(() => {
    fetch(getApiUrl('/api/farmer-products?categoriesOnly=1')).then(r => r.json()).then(data => setExistingCategories(Array.isArray(data) ? data : [])).catch(() => setExistingCategories([]));
    fetch(getApiUrl('/api/farmer-crops/marketplace?gradesOnly=1')).then(r => r.json()).then(data => setCropGrades(Array.isArray(data) ? data : [])).catch(() => setCropGrades([]));
  }, []);

  useEffect(() => {
    fetch(getApiUrl('/api/fpo-locations')).then(r => r.json()).then((data) => {
      setLocations(Array.isArray(data) ? data : []);
    }).catch(() => setLocations([]));
  }, []);

  useEffect(() => {
    if (!selectedState || !selectedDistrict) { setTaluks([]); return; }
    fetch(getApiUrl(`/api/fpo-taluks?state=${encodeURIComponent(selectedState)}&district=${encodeURIComponent(selectedDistrict)}`)).then(r => r.json()).then(data => setTaluks(Array.isArray(data) ? data : [])).catch(() => setTaluks([]));
  }, [selectedState, selectedDistrict]);

  useEffect(() => {
    const selectedDistricts = locations.filter(location => aggregationDistrictIds.includes(String(location.id)));
    if (!selectedDistricts.length) { setAggregationTaluks([]); setAggregationTalukIds(current => current.length ? [] : current); return; }
    let active = true;
    Promise.all(selectedDistricts.map(async location => {
      const response = await fetch(getApiUrl(`/api/fpo-taluks?state=${encodeURIComponent(location.state)}&district=${encodeURIComponent(location.district)}`));
      const data = response.ok ? await response.json() : [];
      return Array.isArray(data) ? data.map((taluk: {id:number; name:string}) => ({ ...taluk, districtId: location.id })) : [];
    })).then(groups => {
      if (active) setAggregationTaluks(groups.flat());
    }).catch(() => { if (active) setAggregationTaluks([]); });
    return () => { active = false; };
  }, [locations, aggregationDistrictIds]);

  useEffect(() => {
    if (activeTab !== 'products') return;
    const timer = window.setTimeout(() => loadProducts(search), 300);
    return () => window.clearTimeout(timer);
  }, [search, loadProducts, activeTab]);

  useEffect(() => {
    if (activeTab !== 'crops') return;
    const timer = window.setTimeout(() => loadCropListings(search), 300);
    return () => window.clearTimeout(timer);
  }, [search, loadCropListings, activeTab, yieldFrom, yieldTo, talukId, selectedState, selectedDistrict, aggregationStates, aggregationDistrictIds, aggregationTalukIds]);

  // Lock background scroll while the modal is open, and allow Escape to close it
  useEffect(() => {
    if (!selectedProduct && !selectedCrop) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedProduct(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [selectedProduct, selectedCrop]);

  return (
    <main className="min-h-screen bg-gray-50 pb-4">
      <section className={`border-b border-green-100 bg-gradient-to-br from-green-700 to-emerald-600 px-4 text-white ${activeTab === 'crops' ? 'py-4 sm:py-5' : 'py-6 sm:py-9'}`}>
        <div className="mx-auto max-w-6xl">
          <div className="mb-5 flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-2xl bg-white/15"><Store className="h-6 w-6" /></span><div><h1 className="text-2xl font-black sm:text-3xl">Marketplace</h1><p className="text-sm text-green-50">Find farm products and fresh harvested crops</p></div></div>
          <div className="mb-4 inline-flex rounded-2xl border border-white/20 bg-white/10 p-1" role="tablist" aria-label="Marketplace categories">
            <button role="tab" aria-selected={activeTab === 'products'} onClick={() => { setActiveTab('products'); setSearch(''); }} className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${activeTab === 'products' ? 'bg-white text-green-800 shadow' : 'text-white hover:bg-white/10'}`}><Package className="h-4 w-4" />Products</button>
            <button role="tab" aria-selected={activeTab === 'crops'} onClick={() => { setActiveTab('crops'); setSearch(''); }} className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${activeTab === 'crops' ? 'bg-white text-green-800 shadow' : 'text-white hover:bg-white/10'}`}><Sprout className="h-4 w-4" />Crops</button>
          </div>
          <label className="relative block max-w-2xl">
            <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
            <input value={search} onChange={event => setSearch(event.target.value)} placeholder={activeTab === 'products' ? 'Search products, categories, sellers or locations…' : 'Search crops, farmers or locations…'} className="w-full rounded-2xl border-0 bg-white py-3.5 pl-12 pr-11 text-sm font-medium text-gray-900 shadow-lg outline-none ring-green-300 focus:ring-4" />
            {search && <button onClick={() => setSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-gray-400 hover:bg-gray-100" aria-label="Clear search"><X className="h-4 w-4" /></button>}
          </label>
          {activeTab === 'products' && <div className="mt-3 -mx-4 overflow-x-auto overscroll-x-contain px-4 pb-3 sm:mx-0 sm:px-0 hide-scrollbar scroll-smooth snap-x snap-proximity" role="region" aria-label="Product filters and sort" tabIndex={0}>
            <div className="flex w-max min-w-full gap-3 [&>*]:snap-start [&>label]:rounded-2xl [&>label]:border [&>label]:border-white/25 [&>label]:bg-white/10 [&>label]:p-3 [&>label]:shadow-sm [&>label]:backdrop-blur-sm">
              <label className="w-44 shrink-0 text-xs font-bold text-white">Category<select aria-label="Filter products by category" value={productCategory} onChange={event => setProductCategory(event.target.value)} className="mt-1 block w-full rounded-xl border-0 bg-white px-3 py-2.5 text-sm font-medium text-gray-800"><option value="">All categories</option>{Array.from(new Set([...PRODUCT_CATEGORIES, ...existingCategories])).sort().map(category => <option key={category} value={category}>{category}</option>)}</select></label>
              <label className="w-36 shrink-0 text-xs font-bold text-white">Minimum price<input aria-label="Minimum price" type="number" min="0" step="0.01" value={minPrice} onChange={event => setMinPrice(event.target.value)} placeholder="Any" className="mt-1 block w-full rounded-xl border-0 bg-white px-3 py-2.5 text-sm font-medium text-gray-800" /></label>
              <label className="w-36 shrink-0 text-xs font-bold text-white">Maximum price<input aria-label="Maximum price" type="number" min={minPrice || '0'} step="0.01" value={maxPrice} onChange={event => setMaxPrice(event.target.value)} placeholder="Any" className="mt-1 block w-full rounded-xl border-0 bg-white px-3 py-2.5 text-sm font-medium text-gray-800" /></label>
              <label className="w-44 shrink-0 text-xs font-bold text-white">Sort products<select aria-label="Sort products" value={productSort} onChange={event => { void chooseProductSort(event.target.value); }} className="mt-1 block w-full rounded-xl border-0 bg-white px-3 py-2.5 text-sm font-medium text-gray-800"><option value="newest">Newest first</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option><option value="nearest">Nearest match</option></select></label>
            </div>
          </div>}
          {activeTab === 'crops' && <div className="mt-3 -mx-4 overflow-x-auto overscroll-x-contain px-4 pb-3 sm:mx-0 sm:px-0 hide-scrollbar scroll-smooth snap-x snap-proximity" role="region" aria-label="Crop filters and sort" tabIndex={0}>
            <div className="flex w-max min-w-full gap-3 [&>*]:snap-start [&>label]:rounded-2xl [&>label]:border [&>label]:border-white/25 [&>label]:bg-white/10 [&>label]:p-3 [&>label]:shadow-sm [&>label]:backdrop-blur-sm">
              <label className="w-40 shrink-0 text-xs font-bold text-white">Sort crops<select aria-label="Sort crops" value={cropSort} onChange={event => { void chooseCropSort(event.target.value); }} className="mt-1 block w-full rounded-xl border-0 bg-white px-3 py-2.5 text-sm font-medium text-gray-800"><option value="newest">Newest first</option><option value="nearest">Nearest first</option></select></label>
              <label className="w-40 shrink-0 text-xs font-bold text-white">Yield date from<input aria-label="Yield date from" type="date" value={yieldFrom} onChange={event => setYieldFrom(event.target.value)} className="mt-1 block w-full rounded-xl border-0 bg-white px-3 py-2.5 text-sm font-medium text-gray-800" /></label>
              <label className="w-40 shrink-0 text-xs font-bold text-white">Yield date to<input aria-label="Yield date to" type="date" min={yieldFrom || undefined} value={yieldTo} onChange={event => setYieldTo(event.target.value)} className="mt-1 block w-full rounded-xl border-0 bg-white px-3 py-2.5 text-sm font-medium text-gray-800" /></label>
              <label className="w-36 shrink-0 text-xs font-bold text-white">Grade<select aria-label="Filter crops by grade" value={cropGrade} onChange={event => setCropGrade(event.target.value)} className="mt-1 block w-full rounded-xl border-0 bg-white px-3 py-2.5 text-sm font-medium text-gray-800"><option value="">All grades</option>{cropGrades.map(grade => <option key={grade}>{grade}</option>)}</select></label>
              <label className="w-40 shrink-0 text-xs font-bold text-white">Minimum quantity<input aria-label="Minimum crop quantity" disabled={!quantityUnit} type="number" min="0" step="0.01" value={minimumQuantity} onChange={event => setMinimumQuantity(event.target.value)} placeholder="Any" className="mt-1 block w-full rounded-xl border-0 bg-white px-3 py-2.5 text-sm font-medium text-gray-800 disabled:opacity-70" /></label>
              <label className="w-36 shrink-0 text-xs font-bold text-white">Quantity unit<select aria-label="Crop quantity unit" value={quantityUnit} onChange={event => { setQuantityUnit(event.target.value); if (!event.target.value) setMinimumQuantity(''); }} className="mt-1 block w-full rounded-xl border-0 bg-white px-3 py-2.5 text-sm font-medium text-gray-800"><option value="">Any unit</option><option value="kg">kg</option><option value="tons">tons</option><option value="quintals">quintals</option><option value="bags">bags</option></select></label>
            </div>
          </div>}
          {activeTab === 'products' && <div className="mt-2 -mx-4 overflow-x-auto overscroll-x-contain px-4 pb-3 sm:mx-0 sm:px-0 hide-scrollbar scroll-smooth snap-x snap-proximity" role="region" aria-label="Marketplace location filters" tabIndex={0}>
            <div className="flex w-max gap-3 [&>*]:snap-start [&>label]:rounded-2xl [&>label]:border [&>label]:border-white/25 [&>label]:bg-white/10 [&>label]:p-3 [&>label]:shadow-sm [&>label]:backdrop-blur-sm [&>label:last-child]:w-56">
              <label className="w-40 shrink-0 text-xs font-bold text-white">State<select aria-label="Filter marketplace by state" value={selectedState} onChange={event => { setSelectedState(event.target.value); setSelectedDistrict(''); setTalukId(''); }} className="mt-1 block w-full rounded-xl border-0 bg-white px-3 py-2.5 text-sm font-medium text-gray-800"><option value="">All states</option>{Array.from(new Set(locations.map(item => item.state))).sort().map(state => <option key={state}>{state}</option>)}</select></label>
              <label className="w-40 shrink-0 text-xs font-bold text-white">District<select aria-label="Filter marketplace by district" disabled={!selectedState} value={selectedDistrict} onChange={event => { setSelectedDistrict(event.target.value); setTalukId(''); }} className="mt-1 block w-full rounded-xl border-0 bg-white px-3 py-2.5 text-sm font-medium text-gray-800"><option value="">All districts</option>{Array.from(new Set(locations.filter(item => item.state === selectedState).map(item => item.district))).sort().map(district => <option key={district}>{district}</option>)}</select></label>
              <label className="w-44 shrink-0 text-xs font-bold text-white">Mandal / Taluk<select aria-label="Filter marketplace by mandal or taluk" disabled={!selectedDistrict} value={talukId} onChange={event => setTalukId(event.target.value)} className="mt-1 block w-full rounded-xl border-0 bg-white px-3 py-2.5 text-sm font-medium text-gray-800"><option value="">All mandals / taluks</option>{taluks.map(taluk => <option key={taluk.id} value={taluk.id}>{taluk.name}</option>)}</select></label>
            </div>
          </div>}
          {activeTab === 'crops' && <div className="mt-3 rounded-2xl border border-white/20 bg-white/10 p-3" aria-label="Select multiple crop locations">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1 text-white"><div><h2 className="text-sm font-extrabold">Filter crops by location</h2><p className="mt-0.5 text-xs text-green-50">Choose multiple options in each dropdown.</p></div><button type="button" onClick={() => { setAggregationStates([]); setAggregationDistrictIds([]); setAggregationTalukIds([]); }} className="rounded-lg border border-white/30 px-3 py-1.5 text-xs font-bold transition hover:bg-white/15">Clear selections</button></div>
            <div className="-mx-1 flex gap-2 overflow-x-auto overscroll-x-contain px-1 pb-1 hide-scrollbar scroll-smooth snap-x snap-proximity [&>*]:snap-start">
              <details className="group relative w-40 shrink-0 snap-start">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl bg-white px-3 py-2.5 text-sm font-bold text-gray-800 shadow-sm [&::-webkit-details-marker]:hidden"><span>State</span><span className="ml-auto truncate text-xs font-semibold text-green-700">{aggregationStates.length ? `${aggregationStates.length} selected` : 'All states'}</span><ChevronDown className="h-4 w-4 shrink-0 text-gray-500 transition group-open:rotate-180" /></summary>
                <div className="absolute left-0 right-0 z-40 mt-1 max-h-64 overflow-y-auto rounded-xl border border-gray-200 bg-white p-2 text-gray-800 shadow-xl">{Array.from(new Set(locations.map(location => location.state))).sort().map(state => <label key={state} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-green-50"><input type="checkbox" checked={aggregationStates.includes(state)} onChange={() => { const next = aggregationStates.includes(state) ? aggregationStates.filter(value => value !== state) : [...aggregationStates, state]; setAggregationStates(next); const allowed = locations.filter(location => next.length === 0 || next.includes(location.state)).map(location => String(location.id)); setAggregationDistrictIds(current => current.filter(id => allowed.includes(id))); setAggregationTalukIds([]); }} className="h-4 w-4 accent-green-700" />{state}</label>)}{locations.length === 0 && <p className="px-2 py-2 text-xs text-gray-500">Loading locations…</p>}</div>
              </details>
              <details className="group relative w-40 shrink-0 snap-start">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl bg-white px-3 py-2.5 text-sm font-bold text-gray-800 shadow-sm [&::-webkit-details-marker]:hidden"><span>District</span><span className="ml-auto truncate text-xs font-semibold text-green-700">{aggregationDistrictIds.length ? `${aggregationDistrictIds.length} selected` : 'All districts'}</span><ChevronDown className="h-4 w-4 shrink-0 text-gray-500 transition group-open:rotate-180" /></summary>
                <div className="absolute left-0 right-0 z-40 mt-1 max-h-64 overflow-y-auto rounded-xl border border-gray-200 bg-white p-2 text-gray-800 shadow-xl">{aggregationDistrictOptions.length ? aggregationDistrictOptions.map(location => <label key={location.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-green-50"><input type="checkbox" checked={aggregationDistrictIds.includes(String(location.id))} onChange={() => { toggleAggregationSelection(aggregationDistrictIds, setAggregationDistrictIds, String(location.id)); setAggregationTalukIds([]); }} className="h-4 w-4 accent-green-700" /><span className="min-w-0 flex-1 truncate">{location.district}</span><span className="shrink-0 text-[10px] text-gray-400">{location.state}</span></label>) : <p className="px-2 py-2 text-xs text-gray-500">Choose a state to see districts.</p>}</div>
              </details>
              <details className="group relative w-40 shrink-0 snap-start">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl bg-white px-3 py-2.5 text-sm font-bold text-gray-800 shadow-sm [&::-webkit-details-marker]:hidden"><span>Mandal / Taluk</span><span className="ml-auto truncate text-xs font-semibold text-green-700">{aggregationTalukIds.length ? `${aggregationTalukIds.length} selected` : 'All mandals'}</span><ChevronDown className="h-4 w-4 shrink-0 text-gray-500 transition group-open:rotate-180" /></summary>
                <div className="absolute left-0 right-0 z-40 mt-1 max-h-64 overflow-y-auto rounded-xl border border-gray-200 bg-white p-2 text-gray-800 shadow-xl">{aggregationDistrictIds.length === 0 ? <p className="px-2 py-2 text-xs text-gray-500">Choose districts to see mandals.</p> : aggregationTalukOptions.length ? aggregationTalukOptions.map(taluk => <label key={`${taluk.districtId}-${taluk.id}`} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-green-50"><input type="checkbox" checked={aggregationTalukIds.includes(String(taluk.id))} onChange={() => toggleAggregationSelection(aggregationTalukIds, setAggregationTalukIds, String(taluk.id))} className="h-4 w-4 accent-green-700" /><span className="min-w-0 flex-1 truncate">{taluk.name}</span><span className="shrink-0 text-[10px] text-gray-400">{locations.find(location => location.id === taluk.districtId)?.district}</span></label>) : <p className="px-2 py-2 text-xs text-gray-500">No mandals found for selected districts.</p>}</div>
              </details>
            </div>
          </div>}
        </div>
      </section>

      {activeTab === 'products' ? <section className="mx-auto max-w-6xl p-3 sm:p-6">
        {!loading && !error && <p className="mb-3 text-xs font-bold uppercase tracking-wide text-gray-500">{products.length} product{products.length === 1 ? '' : 's'} found</p>}
        {error ? <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">{error}<button onClick={() => loadProducts(search)} className="ml-2 font-bold underline">Try again</button></div>
        : loading ? <div className="grid grid-cols-2 gap-3 sm:gap-5">{[1,2,3,4].map(item => <div key={item} className="overflow-hidden rounded-2xl bg-white"><div className="aspect-square animate-pulse bg-gray-200" /><div className="space-y-2 p-3"><div className="h-4 w-3/4 animate-pulse rounded bg-gray-200" /><div className="h-3 w-1/2 animate-pulse rounded bg-gray-100" /></div></div>)}</div>
        : products.length === 0 ? <div className="rounded-3xl border border-dashed border-gray-300 bg-white px-5 py-16 text-center"><Package className="mx-auto mb-3 h-12 w-12 text-gray-300" /><h2 className="text-lg font-black text-gray-900">No products found</h2><p className="mt-1 text-sm text-gray-500">{search ? 'Try another product name, category, seller or location.' : 'Products will appear here after farmers or buyers add them.'}</p></div>
        : <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
          {products.map((product, index) => {
            const distance = distanceKm(viewerLocation, product.seller_latitude, product.seller_longitude);
            return (
            <article
              key={product.id}
              onClick={() => setSelectedProduct(product)}
              role="button"
              tabIndex={0}
              onKeyDown={event => { if (event.key === 'Enter') setSelectedProduct(product); }}
              className="min-w-0 cursor-pointer overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
            >
              <div className="aspect-square bg-green-50">{product.image_url ? <img src={marketplaceImageUrl(product.image_url)} alt={product.name} loading={index < 4 ? 'eager' : 'lazy'} fetchPriority={index < 4 ? 'high' : 'auto'} decoding="async" className="h-full w-full object-cover" onError={event => { if (event.currentTarget.src !== product.image_url) event.currentTarget.src = product.image_url!; }} /> : <div className="grid h-full place-items-center"><Package className="h-12 w-12 text-green-200" /></div>}</div>
              <div className="p-3 sm:p-4">
                {product.category && <p className="mb-1 truncate text-[10px] font-black uppercase tracking-wide text-green-700">{product.category}</p>}
                <h2 className="truncate text-sm font-black text-gray-900 sm:text-base">{product.name}</h2>
                <p className="mt-1 truncate text-base font-black text-green-700 sm:text-lg">₹{Number(product.price).toLocaleString('en-IN')}<span className="text-[10px] font-semibold text-gray-500"> / {Number(product.quantity || 1).toLocaleString()} {displayUnit(product.unit)}</span></p>
                <button
                  onClick={event => { event.stopPropagation(); router.push(`/farmer-profile?id=${product.user_id}`); }}
                  className="mt-3 flex w-full min-w-0 items-center gap-2 border-t border-gray-100 pt-3 text-left"
                >
                  <UserAvatar image={product.seller_image || ''} name={product.seller_name || 'Seller'} size={28} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-bold text-gray-800">{product.seller_name || 'Seller'}</span>{product.seller_location && <span className="flex items-center gap-0.5 truncate text-[9px] text-gray-500"><MapPin className="h-2.5 w-2.5 flex-shrink-0" />{product.seller_location}</span>}</span>
                  {distance != null && <span className="ml-auto inline-flex flex-shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-extrabold text-emerald-800 shadow-sm"><MapPin className="h-3 w-3" />{distance} km away</span>}
                </button>
              </div>
            </article>
          );})}
        </div>}
      </section> : <section className="mx-auto max-w-6xl p-3 sm:p-6">
        {yieldFrom && yieldTo && <label className="mb-4 flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-bold text-green-900">
          <input type="checkbox" checked={showCropAggregation} onChange={event => setShowCropAggregation(event.target.checked)} className="h-4 w-4 rounded border-green-400 text-green-700 focus:ring-green-600" />
          aggregate for the selected yield date range
        </label>}
        {yieldFrom && yieldTo && showCropAggregation && !loadingCrops && !cropError && <div className="mb-4 rounded-3xl border border-green-200 bg-gradient-to-br from-green-50 to-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><h2 className="text-base font-black text-green-950">Crop aggregation by location</h2><p className="mt-1 text-xs font-medium text-green-800">Select multiple locations, then expand State → District → Mandal / Taluk to view crop totals.</p></div>
            <p className="rounded-full border border-green-200 bg-white px-3 py-1.5 text-xs font-bold text-green-800">{cropAggregation.length} crop groups · {aggregationCount(cropAggregation).toLocaleString('en-IN')} batches</p>
          </div>

          <div className="mt-4 grid gap-3 lg:grid-cols-3">
            <section className="rounded-2xl border border-green-100 bg-white p-3 shadow-sm">
              <div className="mb-2 flex items-center justify-between"><h3 className="text-xs font-black uppercase tracking-wide text-gray-700">States</h3><span className="text-[11px] font-semibold text-green-700">{aggregationStates.length ? `${aggregationStates.length} selected` : 'All states'}</span></div>
              <div className="max-h-36 space-y-1 overflow-y-auto pr-1">{Array.from(new Set(locations.map(location => location.state))).sort().map(state => <label key={state} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-gray-700 transition hover:bg-green-50"><input type="checkbox" checked={aggregationStates.includes(state)} onChange={() => { const next = aggregationStates.includes(state) ? aggregationStates.filter(value => value !== state) : [...aggregationStates, state]; setAggregationStates(next); const allowed = locations.filter(location => next.length === 0 || next.includes(location.state)).map(location => String(location.id)); setAggregationDistrictIds(current => current.filter(id => allowed.includes(id))); setAggregationTalukIds([]); }} className="h-4 w-4 rounded accent-green-700" />{state}</label>)}</div>
            </section>
            <section className="rounded-2xl border border-green-100 bg-white p-3 shadow-sm">
              <div className="mb-2 flex items-center justify-between"><h3 className="text-xs font-black uppercase tracking-wide text-gray-700">Districts</h3><span className="text-[11px] font-semibold text-green-700">{aggregationDistrictIds.length ? `${aggregationDistrictIds.length} selected` : 'All districts'}</span></div>
              <div className="max-h-36 space-y-1 overflow-y-auto pr-1">{aggregationDistrictOptions.length ? aggregationDistrictOptions.map(location => <label key={location.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-gray-700 transition hover:bg-green-50"><input type="checkbox" checked={aggregationDistrictIds.includes(String(location.id))} onChange={() => { toggleAggregationSelection(aggregationDistrictIds, setAggregationDistrictIds, String(location.id)); setAggregationTalukIds([]); }} className="h-4 w-4 rounded accent-green-700" /><span className="min-w-0 flex-1 truncate">{location.district}</span><span className="shrink-0 text-[10px] text-gray-400">{location.state}</span></label>) : <p className="px-2 py-3 text-xs text-gray-400">Choose a state to see its districts.</p>}</div>
            </section>
            <section className="rounded-2xl border border-green-100 bg-white p-3 shadow-sm">
              <div className="mb-2 flex items-center justify-between"><h3 className="text-xs font-black uppercase tracking-wide text-gray-700">Mandals / Taluks</h3><span className="text-[11px] font-semibold text-green-700">{aggregationTalukIds.length ? `${aggregationTalukIds.length} selected` : 'All mandals / taluks'}</span></div>
              <div className="max-h-36 space-y-1 overflow-y-auto pr-1">{aggregationDistrictIds.length === 0 ? <p className="px-2 py-3 text-xs text-gray-400">Choose districts to see mandals / taluks.</p> : aggregationTalukOptions.length ? aggregationTalukOptions.map(taluk => <label key={`${taluk.districtId}-${taluk.id}`} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-gray-700 transition hover:bg-green-50"><input type="checkbox" checked={aggregationTalukIds.includes(String(taluk.id))} onChange={() => toggleAggregationSelection(aggregationTalukIds, setAggregationTalukIds, String(taluk.id))} className="h-4 w-4 rounded accent-green-700" /><span className="min-w-0 flex-1 truncate">{taluk.name}</span><span className="shrink-0 text-[10px] text-gray-400">{locations.find(location => location.id === taluk.districtId)?.district}</span></label>) : <p className="px-2 py-3 text-xs text-gray-400">No mandals / taluks found for the selected districts.</p>}</div>
            </section>
          </div>

          {groupedCropAggregation.length ? <div className="mt-4 space-y-2">
            {groupedCropAggregation.map(stateGroup => {
              const stateRows = stateGroup.districts.flatMap(districtGroup => districtGroup.mandals.flatMap(mandalGroup => mandalGroup.crops));
              const stateKey = JSON.stringify(['state', stateGroup.state]);
              const stateOpen = !!expandedAggregation[stateKey];
              return <section key={stateGroup.state} className="overflow-hidden rounded-2xl border border-green-200 bg-white shadow-sm">
                <button aria-expanded={stateOpen} onClick={() => toggleAggregationNode(stateKey)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-green-50"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-green-100 text-green-800"><MapPin className="h-4 w-4" /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-black text-green-950">{stateGroup.state}</span><span className="text-xs font-medium text-gray-500">{stateGroup.districts.length} districts · {aggregationCount(stateRows).toLocaleString('en-IN')} batches</span></span><ChevronDown className={`h-4 w-4 text-green-700 transition-transform ${stateOpen ? 'rotate-180' : ''}`} /></button>
                {stateOpen && <div className="space-y-2 border-t border-green-100 bg-green-50/40 p-2 sm:p-3">{stateGroup.districts.map(districtGroup => {
                  const districtRows = districtGroup.mandals.flatMap(mandalGroup => mandalGroup.crops);
              const districtKey = JSON.stringify(['district', stateGroup.state, districtGroup.district]);
                  const districtOpen = !!expandedAggregation[districtKey];
                  return <section key={`${stateGroup.state}-${districtGroup.district}`} className="overflow-hidden rounded-xl border border-gray-200 bg-white">
                    <button aria-expanded={districtOpen} onClick={() => toggleAggregationNode(districtKey)} className="flex w-full items-center gap-3 px-3 py-3 text-left transition hover:bg-gray-50"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-700"><MapPin className="h-4 w-4" /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold text-gray-900">{districtGroup.district}</span><span className="text-xs text-gray-500">{districtGroup.mandals.length} mandals / taluks · {aggregationCount(districtRows).toLocaleString('en-IN')} batches</span></span><ChevronDown className={`h-4 w-4 text-gray-500 transition-transform ${districtOpen ? 'rotate-180' : ''}`} /></button>
                    {districtOpen && <div className="space-y-2 border-t border-gray-100 p-2">{districtGroup.mandals.map(mandalGroup => {
                      const mandalKey = JSON.stringify(['mandal', stateGroup.state, districtGroup.district, mandalGroup.taluk]);
                      const mandalOpen = !!expandedAggregation[mandalKey];
                      return <section key={`${districtGroup.district}-${mandalGroup.taluk}`} className="overflow-hidden rounded-xl border border-gray-100 bg-gray-50">
                        <button aria-expanded={mandalOpen} onClick={() => toggleAggregationNode(mandalKey)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-green-50"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-white text-green-700"><Sprout className="h-4 w-4" /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-gray-800">{mandalGroup.taluk}</span><span className="text-xs text-gray-500">{aggregationCount(mandalGroup.crops).toLocaleString('en-IN')} batches</span></span><ChevronDown className={`h-4 w-4 text-gray-500 transition-transform ${mandalOpen ? 'rotate-180' : ''}`} /></button>
                        {mandalOpen && <div className="grid gap-2 border-t border-gray-100 bg-white p-2 sm:grid-cols-2 lg:grid-cols-3">{mandalGroup.crops.map(item => { const weight = formatAggregateWeight(item.total_weight_kg); return <div key={`${mandalGroup.taluk}-${item.crop_name}`} className="rounded-xl border border-green-100 bg-green-50/50 px-3 py-2.5"><p className="truncate text-sm font-black text-green-950">{item.crop_name}</p><p className="mt-1 text-xs font-semibold text-green-800">{Number(item.count).toLocaleString('en-IN')} batch{Number(item.count) === 1 ? '' : 'es'}{weight && <> · {weight.quantity.toLocaleString('en-IN', { maximumFractionDigits: 2 })} {weight.unit}</>}{Number(item.total_bags) > 0 && <> · {Number(item.total_bags).toLocaleString('en-IN', { maximumFractionDigits: 2 })} bags</>}</p></div>; })}</div>}
                      </section>;
                    })}</div>}
                  </section>;
                })}</div>}
              </section>;
            })}
          </div> : <p className="mt-4 rounded-2xl border border-dashed border-green-200 bg-white p-5 text-center text-sm text-green-800">No crop listings match the selected dates and locations.</p>}
        </div>}
        {!loadingCrops && !cropError && <p className="mb-3 text-xs font-bold uppercase tracking-wide text-gray-500">{cropListings.length} crop batch{cropListings.length === 1 ? '' : 'es'} available</p>}
        {cropError ? <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">{cropError}<button onClick={() => loadCropListings(search)} className="ml-2 font-bold underline">Try again</button></div>
        : loadingCrops ? <div className="grid grid-cols-2 gap-3 sm:gap-5">{[1,2,3,4].map(item => <div key={item} className="overflow-hidden rounded-2xl bg-white"><div className="aspect-square animate-pulse bg-gray-200" /><div className="space-y-2 p-3"><div className="h-4 w-3/4 animate-pulse rounded bg-gray-200" /><div className="h-3 w-1/2 animate-pulse rounded bg-gray-100" /></div></div>)}</div>
        : cropListings.length === 0 ? <div className="rounded-3xl border border-dashed border-gray-300 bg-white px-5 py-8 text-center"><Sprout className="mx-auto mb-2 h-10 w-10 text-green-200" /><h2 className="text-lg font-black text-gray-900">No harvested crops found</h2><p className="mt-1 text-sm text-gray-500">{search ? 'Try another crop, farmer or location.' : 'Farmers’ harvested crop batches will appear here when listed.'}</p></div>
        : <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
          {cropListings.map((crop, index) => {
            const distance = distanceKm(viewerLocation, crop.seller_latitude, crop.seller_longitude);
            const CropStatusIcon = crop.is_harvested ? BadgeCheck : Sprout;
            return (
            <article key={crop.id} role="button" tabIndex={0} onClick={() => setSelectedCrop(crop)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedCrop(crop); } }} aria-label={`View ${crop.crop_name} crop listing details`} className="min-w-0 cursor-pointer overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-700">
              <div className="relative aspect-square bg-green-50">{crop.image_url ? <img src={marketplaceImageUrl(crop.image_url)} alt={crop.crop_name} loading={index < 4 ? 'eager' : 'lazy'} fetchPriority={index < 4 ? 'high' : 'auto'} decoding="async" className="h-full w-full object-cover" onError={event => { if (event.currentTarget.src !== crop.image_url) event.currentTarget.src = crop.image_url!; }} /> : <div className="grid h-full place-items-center"><Sprout className="h-12 w-12 text-green-200" /></div>}<span className={`absolute left-2 top-2 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold shadow-sm ${crop.is_harvested ? 'bg-white/95 text-green-800' : 'bg-sky-50 text-sky-800'}`}><CropStatusIcon className="h-3.5 w-3.5" />{crop.is_harvested ? 'Harvested' : 'Growing · yet to harvest'}</span></div>
              <div className="p-3 sm:p-4">
                {crop.grade && <p className="mb-1 truncate text-[10px] font-black uppercase tracking-wide text-green-700">Grade {crop.grade}</p>}
                <h2 className="truncate text-sm font-black text-gray-900 sm:text-base">{crop.crop_name}</h2>
                {crop.expected_yield_date && <p className="mt-1 text-[10px] font-semibold text-gray-500">Yield date: {new Date(`${String(crop.expected_yield_date).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN')}</p>}
                <p className="mt-1 text-base font-black text-green-700 sm:text-lg">{Number(crop.quantity).toLocaleString('en-IN')} <span className="text-[10px] font-semibold text-gray-500">{displayUnit(crop.unit)} available</span></p>
                {crop.comment && <p className="mt-2 line-clamp-3 break-words text-xs leading-relaxed text-gray-600">{crop.comment}</p>}
                <button onClick={event => { event.stopPropagation(); setSelectedCrop(crop); }} className="mt-3 flex w-full min-w-0 items-center gap-2 border-t border-gray-100 pt-3 text-left">
                  <UserAvatar image={crop.seller_image || ''} name={crop.seller_name || 'Farmer'} size={28} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-bold text-gray-800">{crop.seller_name || 'Farmer'}</span>{crop.seller_location && <span className="flex items-center gap-0.5 truncate text-[9px] text-gray-500"><MapPin className="h-2.5 w-2.5 flex-shrink-0" />{crop.seller_location}</span>}</span>
                  {distance != null && <span className="ml-auto inline-flex flex-shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-extrabold text-emerald-800 shadow-sm"><MapPin className="h-3 w-3" />{distance} km away</span>}
                </button>
              </div>
            </article>
          );})}
        </div>}
      </section>}

      {/* Product detail modal */}
      {selectedProduct && (
        <div
          className="app-dialog-overlay fixed inset-0 z-[200] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
          onClick={() => setSelectedProduct(null)}
        >
          <div
            className="mb-[calc(76px+env(safe-area-inset-bottom))] max-h-[calc(90vh-76px-env(safe-area-inset-bottom))] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:mb-0 sm:max-h-[90vh] sm:rounded-3xl"
            onClick={event => event.stopPropagation()}
          >
            <div className="relative">
              <div className="aspect-square w-full bg-green-50 sm:rounded-t-3xl">
                {selectedProduct.image_url ? (
                  <img src={selectedProduct.image_url} alt={selectedProduct.name} className="h-full w-full object-cover sm:rounded-t-3xl" />
                ) : (
                  <div className="grid h-full place-items-center"><Package className="h-16 w-16 text-green-200" /></div>
                )}
              </div>
              <button
                onClick={() => setSelectedProduct(null)}
                aria-label="Close"
                className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-white/90 text-gray-700 shadow hover:bg-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6">
              {selectedProduct.category && (
                <p className="mb-1 text-xs font-black uppercase tracking-wide text-green-700">{selectedProduct.category}</p>
              )}
              <h2 className="text-xl font-black text-gray-900">{selectedProduct.name}</h2>
              <p className="mt-1 text-2xl font-black text-green-700">
                ₹{Number(selectedProduct.price).toLocaleString('en-IN')}
                <span className="text-xs font-semibold text-gray-500"> / {Number(selectedProduct.quantity || 1).toLocaleString()} {displayUnit(selectedProduct.unit)}</span>
              </p>

              {selectedProduct.description && (
                <p className="mt-4 text-sm leading-relaxed text-gray-600">{selectedProduct.description}</p>
              )}

              <div className="mt-5 rounded-2xl border border-gray-100 bg-gray-50 p-4">
                <p className="mb-3 flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wide text-gray-500">
                  <User className="h-3.5 w-3.5" /> Listed by
                </p>
                <button
                  onClick={() => router.push(`/farmer-profile?id=${selectedProduct.user_id}`)}
                  className="flex w-full items-center gap-3 text-left"
                >
                  <UserAvatar image={selectedProduct.seller_image || ''} name={selectedProduct.seller_name || 'Seller'} size={44} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-gray-900">{selectedProduct.seller_name || 'Seller'}</span>
                    {selectedProduct.seller_location && (
                      <span className="flex items-center gap-1 truncate text-xs text-gray-500">
                        <MapPin className="h-3 w-3 flex-shrink-0" />{selectedProduct.seller_location}
                      </span>
                    )}
                  </span>
                  <span className="flex-shrink-0 rounded-full bg-green-700 px-3 py-1.5 text-xs font-bold text-white">View profile</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {selectedCrop && (
        <div className="app-dialog-overlay fixed inset-0 z-[210] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" onClick={() => setSelectedCrop(null)}>
          <div role="dialog" aria-modal="true" aria-label={`${selectedCrop.crop_name} crop details`} className="mb-[calc(76px+env(safe-area-inset-bottom))] max-h-[calc(90vh-76px-env(safe-area-inset-bottom))] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:mb-0 sm:max-h-[90vh] sm:rounded-3xl" onClick={event => event.stopPropagation()}>
            <div className="relative aspect-[4/3] bg-green-50 sm:rounded-t-3xl">
              {selectedCrop.image_url ? <img src={marketplaceImageUrl(selectedCrop.image_url)} alt={selectedCrop.crop_name} className="h-full w-full object-cover sm:rounded-t-3xl" /> : <div className="grid h-full place-items-center"><Sprout className="h-16 w-16 text-green-200" /></div>}
              <span className={`absolute left-3 top-3 inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold shadow-sm ${selectedCrop.is_harvested ? 'bg-white/95 text-green-800' : 'bg-sky-50 text-sky-800'}`}><Sprout className="h-4 w-4" />{selectedCrop.is_harvested ? 'Harvested' : 'Growing · yet to harvest'}</span>
              <button onClick={() => setSelectedCrop(null)} aria-label="Close crop details" className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-white/90 text-gray-700 shadow hover:bg-white"><X className="h-5 w-5" /></button>
            </div>
            <div className="p-5 sm:p-6">
              {selectedCrop.grade && <p className="mb-1 text-xs font-black uppercase tracking-wide text-green-700">Grade {selectedCrop.grade}</p>}
              <h2 className="text-2xl font-black text-gray-900">{selectedCrop.crop_name}</h2>
              <p className="mt-1 text-2xl font-black text-green-700">{Number(selectedCrop.quantity).toLocaleString('en-IN')} <span className="text-sm font-semibold text-gray-500">{displayUnit(selectedCrop.unit)} available</span></p>
              <dl className="mt-4 grid grid-cols-2 gap-3 rounded-2xl border border-green-100 bg-green-50/70 p-4 text-sm">
                <div><dt className="text-xs font-semibold text-gray-500">Listing status</dt><dd className="mt-0.5 font-bold text-gray-900">{selectedCrop.is_harvested ? 'Harvested' : 'Growing'}</dd></div>
                {selectedCrop.expected_yield_date && <div><dt className="text-xs font-semibold text-gray-500">Yield date</dt><dd className="mt-0.5 font-bold text-gray-900">{new Date(`${String(selectedCrop.expected_yield_date).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN')}</dd></div>}
                {(selectedCrop.taluk || selectedCrop.district || selectedCrop.state) && <div className="col-span-2"><dt className="text-xs font-semibold text-gray-500">Location</dt><dd className="mt-0.5 font-bold text-gray-900">{[selectedCrop.taluk, selectedCrop.district, selectedCrop.state].filter(Boolean).join(', ')}</dd></div>}
              </dl>
              {selectedCrop.comment && <div className="mt-4"><h3 className="text-xs font-black uppercase tracking-wide text-gray-500">Crop details</h3><p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-gray-700">{selectedCrop.comment}</p></div>}
              <div className="mt-5 rounded-2xl border border-gray-100 bg-gray-50 p-4">
                <p className="mb-3 flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wide text-gray-500"><User className="h-3.5 w-3.5" /> Crop owner</p>
                <button onClick={() => { setSelectedCrop(null); router.push(`/farmer-profile?id=${selectedCrop.user_id}`); }} className="flex w-full items-center gap-3 text-left">
                  <UserAvatar image={selectedCrop.seller_image || ''} name={selectedCrop.seller_name || 'Farmer'} size={44} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold text-gray-900">{selectedCrop.seller_name || 'Farmer'}</span>{selectedCrop.seller_location && <span className="mt-0.5 flex items-center gap-1 truncate text-xs text-gray-500"><MapPin className="h-3 w-3 flex-shrink-0" />{selectedCrop.seller_location}</span>}</span>
                  <span className="flex-shrink-0 rounded-full bg-green-700 px-3 py-1.5 text-xs font-bold text-white">View profile</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
